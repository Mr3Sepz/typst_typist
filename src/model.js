let nextId = 0;
const id = () => `block-${++nextId}`;
const spaces = new Set(['Space', 'Parbreak']);
const comments = new Set(['LineComment', 'BlockComment']);
const settings = new Set(['LetBinding', 'SetRule', 'ShowRule', 'ModuleImport', 'ModuleInclude']);
const fmt = { strong: 'bold', emph: 'italic', underline: 'underline', strike: 'strike' };
const markup = node => node?.children.find(child => child.kind === 'Markup');
const argsOf = node => node?.children.find(child => child.kind === 'Args');
const contents = node => node?.children.filter(child => child.kind === 'ContentBlock') ?? [];
const valueOf = node => node?.children.at(-1);
const textNode = text => ({ type: 'text', text });

// typst-syntax reports UTF-8 byte ranges. JS editors and slices use UTF-16 offsets.
export function syntax(parse, source) {
  const { root, errors } = parse(source);
  const offsets = [0];
  let units = 0;
  for (const char of source) {
    const code = char.codePointAt(0);
    units += char.length;
    if (code > 0x7f) offsets.push(units - char.length);
    if (code > 0x7ff) offsets.push(units - char.length);
    if (code > 0xffff) offsets.push(units - char.length);
    offsets.push(units);
  }
  function map(node) {
    node.range = node.range.map(offset => offsets[offset]);
    node.children?.forEach(map);
  }
  map(root);
  errors.forEach(map);
  return { root, errors };
}

const raw = (s, n) => s.slice(...n.range);
const callee = (s, n) => n?.kind === 'FuncCall' ? raw(s, n.children[0]) : '';

function tokens(nodes) {
  const result = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.kind === 'Hash' && nodes[i + 1]?.range[0] === node.range[1]) {
      const expr = nodes[++i];
      const semicolon = nodes[i + 1];
      const end = semicolon?.kind === 'Semicolon' ? nodes[++i].range[1] : expr.range[1];
      result.push({ kind: 'Code', expr, range: [node.range[0], end] });
    } else {
      result.push(node);
    }
  }
  return result;
}

const lineStart = (s, index) => s.lastIndexOf('\n', index - 1) + 1;
function ownLine(s, node) {
  const [start, end] = node.range;
  const next = s.indexOf('\n', end);
  return !s.slice(lineStart(s, start), start).trim() && !s.slice(end, next === -1 ? s.length : next).trim();
}

function classify(source, nodes) {
  const [node] = nodes;
  if (nodes.length !== 1) return 'paragraph';
  if (comments.has(node.kind)) return 'comment';
  if (node.kind === 'Heading') return 'heading';
  if (node.kind === 'ListItem') return 'bullet';
  if (node.kind === 'EnumItem') return 'numbered';
  if (node.kind === 'TermItem') return 'block';
  if (node.kind === 'Equation' && /^\$\s/.test(raw(source, node))) return 'math';
  if (node.kind !== 'Code') return 'paragraph';
  if (settings.has(node.expr.kind)) return 'setting';
  const name = callee(source, node.expr);
  if (Object.hasOwn(fmt, name)) return 'paragraph';
  if (name === 'image' && argsOf(node.expr)?.children.some(child => child.kind === 'Str')) return 'image';
  if (name === 'pagebreak') return 'pagebreak';
  return 'block';
}

function partition(source, children) {
  const groups = [];
  let pending = [];
  function flush() {
    while (spaces.has(pending.at(-1)?.kind)) pending.pop();
    if (pending.length) groups.push(pending);
    pending = [];
  }
  for (const node of tokens(children)) {
    if (node.kind === 'Parbreak') {
      flush();
    } else if (['Heading', 'ListItem', 'EnumItem', 'TermItem'].includes(node.kind) || (!spaces.has(node.kind) && ownLine(source, node) && classify(source, [node]) !== 'paragraph')) {
      flush();
      groups.push([node]);
    } else if (pending.length || !spaces.has(node.kind)) {
      pending.push(node);
    }
  }
  flush();
  return groups;
}

export function readDocument(parse, source) {
  const { root, errors } = syntax(parse, source);
  let end = 0;
  const blocks = partition(source, root.children).map(group => {
    const start = group[0].range[0];
    const leading = source.slice(end, start);
    end = group.at(-1).range[1];
    const kind = classify(source, group);
    return { id: id(), kind, leading, raw: source.slice(start, end) };
  });
  return { blocks, tail: source.slice(end), errors };
}

export const writeDocument = doc => doc.blocks.map(block => block.leading + block.raw).join('') + doc.tail;
export const editRange = (source, [start, end], text) => source.slice(0, start) + text + source.slice(end);

export function insertBlocks(doc, index, blocks) {
  const added = blocks.map((block, offset) => ({ ...block, leading: index || offset ? '\n\n' : '' }));
  doc.blocks.splice(index, 0, ...added);
  const next = doc.blocks[index + added.length];
  if (next && added.length && !/\n\s*\n/.test(next.leading)) next.leading = `\n\n${next.leading.trim()}`;
  return added;
}

export function moveBlock(doc, index, to) {
  const { blocks } = doc;
  if (index === to || index < 0 || to < 0 || to >= blocks.length || index >= blocks.length) return false;
  const separators = blocks.map(block => block.leading);
  blocks.splice(to, 0, blocks.splice(index, 1)[0]);
  for (let i = Math.min(index, to); i <= Math.max(index, to) + 1 && i < blocks.length; i++) {
    const separator = separators[i];
    blocks[i].leading = !i || /\n\s*\n/.test(separator) ? separator : `\n\n${separator.trim()}`;
  }
  return true;
}

export function getBlock(parse, block) {
  const s = block.raw;
  const nodes = tokens(syntax(parse, s).root.children);
  const first = nodes[0];
  const expr = first?.expr;
  const call = callee(s, expr);
  const argList = argsOf(expr);
  const file = (call === 'image') ? argList?.children.find(child => child.kind === 'Str') : null;
  const body = ['heading', 'bullet', 'numbered'].includes(block.kind) ? markup(first)?.children ?? nodes : nodes;
  return {
    nodes: body,
    marker: first?.children?.find(child => /Marker$/.test(child.kind))?.text,
    call,
    expr,
    image: file ? readString(raw(s, file)) : null,
  };
}

function readString(source) {
  try { return JSON.parse(source); } catch { return source.slice(1, -1); }
}

export function labelFor(source, node) {
  if (node?.kind === 'Code') return callee(source, node.expr) || node.expr.kind;
  if (node?.kind === 'Equation') return 'Formel';
  if (node?.kind === 'Label') return 'Textmarke';
  if (comments.has(node?.kind)) return 'Kommentar';
  return raw(source, node).replace(/\s+/g, ' ').slice(0, 40);
}

export function inlineJSON(source, input) {
  const out = [];
  function add(nodes, marks = []) {
    for (const node of nodes) {
      if (['Space', 'Text', 'SmartQuote', 'Escape'].includes(node.kind)) {
        const literal = raw(source, node);
        const unicode = node.kind === 'Escape' && literal.match(/^\\u\{([a-f0-9]+)\}$/i);
        const text = node.kind === 'Space' ? ' ' : unicode ? String.fromCodePoint(Number.parseInt(unicode[1], 16)) : node.kind === 'Escape' ? literal.slice(1) : literal;
        if (text) out.push({ ...textNode(text), ...(marks.length ? { marks } : {}) });
      } else if (node.kind === 'Linebreak') {
        out.push({ type: 'hardBreak' });
      } else if (node.kind === 'Strong' || node.kind === 'Emph') {
        add(tokens(markup(node)?.children ?? []), [...marks, { type: node.kind === 'Strong' ? 'bold' : 'italic' }]);
      } else {
        const name = node.kind === 'Code' ? callee(source, node.expr) : '';
        const args = argsOf(node.expr);
        const inner = contents(args)[0];
        if (Object.hasOwn(fmt, name) && inner && args.children.length === 1) {
          add(tokens(markup(inner)?.children ?? []), [...marks, { type: fmt[name] }]);
        } else {
          const label = labelFor(source, node);
          out.push({ type: 'typstSpan', attrs: { raw: raw(source, node), label, plain: ['Escape', 'Shorthand', 'Link'].includes(node.kind) } });
        }
      }
    }
  }
  add(input);
  return out;
}

export function markupJSON(source, nodes) {
  const paragraphs = [{ type: 'paragraph', content: [] }];
  let pending = [];
  for (const node of nodes) {
    if (node.kind === 'Parbreak') {
      paragraphs.at(-1).content = inlineJSON(source, pending);
      paragraphs.push({ type: 'paragraph', content: [] });
      pending = [];
    } else {
      pending.push(node);
    }
  }
  paragraphs.at(-1).content = inlineJSON(source, pending);
  return { type: 'doc', content: paragraphs };
}

export const richBlock = kind => ['paragraph', 'heading', 'bullet', 'numbered'].includes(kind);
export const isSetup = block => ['setting', 'comment'].includes(block.kind);
export function escapeMarkup(text) {
  return text.replace(/[\\#[\]$*_@<>~`]/g, '\\$&')
    .replace(/\/(?=[/*])/g, '\\/')
    .replace(/https?(?=:)/gi, '$&\\')
    .replace(/-(?=-)/g, '\\-');
}

export function writeRich(doc, kind = 'paragraph', marker) {
  const markName = { bold: 'strong', italic: 'emph', underline: 'underline', strike: 'strike' };
  function paragraph(node) {
    return (node.content ?? []).map(part => {
      if (part.type === 'hardBreak') return kind === 'paragraph' ? '\\\n' : ' ';
      if (part.type === 'typstSpan') return part.attrs.raw;
      const text = escapeMarkup(part.text ?? '');
      return (part.marks ?? []).reduce((value, { type }) => markName[type] ? `#${markName[type]}[${value}]` : value, text);
    }).join('').replace(/^(\s*)([-+=/])(?=\s)/, '$1\\$2').replace(/^(\s*\d+)\.(?=\s)/, '$1\\.');
  }
  const text = doc.content.map(paragraph).join(kind === 'paragraph' ? '\n\n' : ' ');
  const prefix = kind === 'heading' ? `${marker || '='} ` : kind === 'bullet' ? '- ' : kind === 'numbered' ? `${marker || '+'} ` : '';
  return text ? prefix + text : '';
}

const titleNames = new Set(['title', 'titel', 'label', 'text', 'frage', 'antwort', 'inhalt', 'aufgabe', 'description', 'alt', 'name']);
const noStrings = new Set(['image', 'read', 'csv', 'json', 'yaml', 'toml', 'xml', 'bibliography', 'link', 'rgb', 'luma', 'color', 'eval', 'plugin', 'raw', 'typist-image-origin']);
const scalarLabels = {
  punkte: 'Punkte', anzahl: 'Anzahl', abstand: 'Zeilenabstand', spalten: 'Spalten', zeilen: 'Zeilen', groesse: 'Kästchengröße',
  anzeigen: 'Lösung anzeigen', width: 'Breite', height: 'Höhe', paper: 'Papierformat', margin: 'Seitenrand',
  flipped: 'Querformat', gutter: 'Abstand', columns: 'Spalten', rows: 'Zeilen', inset: 'Innenabstand', size: 'Schriftgröße',
  richtig: 'Richtig', breite: 'Lückenbreite', systeme: 'Notensysteme', linienabstand: 'Linienabstand', systemabstand: 'Systemabstand', takte: 'Takte pro System',
};

export function inspectBlock(parse, block, { page = false } = {}) {
  const s = block.raw;
  const root = syntax(parse, s).root;
  const fields = [];
  const arrangements = [];
  const images = [];
  const markupCalls = new WeakSet();
  const fieldEdge = node => spaces.has(node?.kind) || node?.kind === 'Linebreak';
  function fieldFromMarkup(nodes, label, layout) {
    const group = partition(s, nodes);
    for (const parts of group) {
      let run = [];
      function save() {
        while (fieldEdge(run[0])) run.shift();
        while (fieldEdge(run.at(-1))) run.pop();
        const meaningful = run.some(node => node.kind === 'Text' && raw(s, node).trim() || ['Strong', 'Emph', 'Code'].includes(node.kind));
        if (meaningful && classify(s, run) === 'paragraph') {
          fields.push({ type: 'rich', label, range: [run[0].range[0], run.at(-1).range[1]], content: markupJSON(s, run), ...(page && layout ? { layout } : {}) });
        }
        run = [];
      }
      for (const part of parts) {
        if (part.kind === 'Code' && !Object.hasOwn(fmt, callee(s, part.expr)) || ['Heading', 'ListItem', 'EnumItem', 'TermItem'].includes(part.kind) || comments.has(part.kind)) save();
        else run.push(part);
      }
      save();
    }
  }
  const isImage = node => /^(?:std\.)?image(?:\.decode)?$/.test(callee(s, node));
  const clipped = node => /^(?:std\.)?(?:box|block)$/.test(callee(s, node)) && argsOf(node)?.children.some(child =>
    child.kind === 'Named' && child.children[0].text === 'clip' && valueOf(child).text === 'true');
  function singleImage(node) {
    const count = part => isImage(part) ? 1 : part.children.reduce((sum, child) => sum + count(child), 0);
    return count(node) === 1;
  }
  function walk(node, scope = '', visitMarkup = true, layout = null, picture = {}) {
    if (!node || comments.has(node.kind) || ['LetBinding', 'ShowRule', 'ModuleImport', 'ModuleInclude', 'Closure', 'Raw'].includes(node.kind)) return;
    if (node.kind === 'Markup') {
      if (page) {
        for (const token of tokens(node.children)) {
          if (token.expr?.kind === 'FuncCall') markupCalls.add(token.expr);
        }
      }
      if (visitMarkup) fieldFromMarkup(node.children, scope || 'Text', layout);
    }
    if (['Strong', 'Emph'].includes(node.kind)) return;
    if (node.kind === 'FuncCall' || node.kind === 'SetRule') {
      const call = callee(s, node) || node.children.find(child => child.kind === 'Ident')?.text || scope;
      const args = argsOf(node);
      if (!args || Object.hasOwn(fmt, call)) return;
      if (page && isImage(node)) {
        const first = args.children.find(child => !spaces.has(child.kind) && !comments.has(child.kind) && !['LeftParen', 'Named', 'Comma', 'RightParen'].includes(child.kind));
        const sourceRange = !call.endsWith('.decode') && first?.kind === 'Str' ? first.range : null;
        images.push({ type: 'image', range: node.range, layout, sourceRange, ...picture });
        return;
      }
      if (page && ['std.move', 'std.scale', 'typist-image-origin'].includes(call)) {
        const inner = args.children.find(child => isImage(child) || clipped(child) && singleImage(child) || call === 'std.move' && callee(s, child) === 'std.scale');
        if (inner) {
          const named = new Map(args.children.filter(child => child.kind === 'Named').map(child => [child.children[0].text, raw(s, valueOf(child))]));
          const offset = name => named.get(name)?.match(/^(-?\d+(?:\.\d+)?)pt$/)?.[1];
          const x = offset('dx');
          const y = offset('dy');
          const factor = named.get('x')?.match(/^(\d+(?:\.\d+)?)%$/)?.[1];
          const id = args.children.find(child => child.kind === 'Str')?.text?.match(/^"(typist-image-[0-9a-f-]{36})"$/)?.[1];
          if (call === 'std.move' && x != null && y != null && named.size === 2) {
            walk(inner, scope, true, layout, { ...picture, movement: { range: node.range, x: Number(x), y: Number(y) } });
            return;
          }
          if (call === 'std.scale' && Number(factor) > 0 && named.get('y') === `${factor}%` && named.size === 4 &&
              named.get('origin')?.replace(/\s/g, '') === 'std.top+std.left' && named.get('reflow') === 'false') {
            walk(inner, scope, true, layout, { ...picture, scaling: { range: node.range, factor: Number(factor) / 100 } });
            return;
          }
          if (call === 'typist-image-origin' && id && named.size === 0) {
            walk(inner, scope, true, layout, { ...picture, floatingId: id });
            return;
          }
        }
      }
      if (page && !picture.frame && clipped(node) && singleImage(node)) picture = { ...picture, frame: node.range };
      const positional = contents(args);
      const isLayout = ['grid', 'table', 'stack'].includes(call);
      const closing = args.children.find(child => child.kind === 'RightParen')?.range[0];
      const cells = isLayout ? args.children.filter(child => ['ContentBlock', 'CodeBlock', 'FuncCall'].includes(child.kind)) : [];
      const stringFields = [];
      if (cells.length > 1) {
        const compatible = cells.filter(part => part.kind === 'ContentBlock' || cells.every(other => other.range[1] <= closing));
        if (compatible.length > 1) arrangements.push({ label: `${call} · Reihenfolge`, cells: compatible.map(part => ({ range: part.range, label: raw(s, markup(part) ?? part).trim().replace(/\s+/g, ' ').slice(0, 64) })) });
      }
      for (const part of args.children) {
        const cell = page && cells.includes(part)
          ? { group: node.range[0], cell: part.range[0], range: part.range, bracketed: part.kind === 'ContentBlock', parenthesized: part.range[1] <= closing, parent: layout } : layout;
        if (part.kind === 'Named') {
          const name = part.children[0].text;
          const value = valueOf(part);
          const text = raw(s, value);
          if (Object.hasOwn(scalarLabels, name) && ['Int', 'Numeric', 'Float', 'Bool', 'Str', 'None', 'Auto'].includes(value.kind)) {
            fields.push({ type: value.kind === 'Bool' ? 'boolean' : 'scalar', label: scalarLabels[name], range: value.range, value: text });
          } else if (value.kind === 'Str' && titleNames.has(name)) {
            const field = { type: 'string', label: name, range: value.range, value: readString(text) };
            stringFields.push(field);
            fields.push(field);
          } else {
            walk(value, name, true, layout, picture);
          }
        } else if (part.kind === 'Str' && !noStrings.has(call.replace(/^std\./, '')) && node.kind === 'FuncCall') {
          const text = readString(raw(s, part));
          if (text.trim() && !/^(?:#|@|https?:)|[/\\]|\.(?:png|svg|typ|pdf)$/i.test(text)) {
            const field = { type: 'string', label: `${call} · Text`, range: part.range, value: text };
            stringFields.push(field);
            fields.push(field);
          }
        } else if (part.kind === 'ContentBlock') {
          const index = positional.indexOf(part);
          const label = ['aufgabe', 'merkkasten', 'typist-aufgabe', 'typist-merkkasten'].includes(call) ? (index === 0 ? 'Titel' : 'Inhalt') : `${call} · Text`;
          walk(part, label, true, cell, picture);
        } else {
          walk(part, call, true, cell, picture);
        }
      }
      const directText = /^(?:std\.)?text$/.test(call);
      if (page && stringFields.length === 1 && (directText || markupCalls.has(node))) {
        Object.assign(stringFields[0], { callRange: node.range, layout, matchString: !directText });
      }
      return;
    }
    node.children.forEach(child => walk(child, scope, true, layout, picture));
  }
  walk(root, '', page);
  const unique = [...new Map(fields.map(field => [field.range.join(':'), field])).values()];
  return { fields: unique, arrangements, images };
}

export function setArgument(parse, block, name, value) {
  const { expr } = getBlock(parse, block);
  const args = argsOf(expr);
  if (!args) return block.raw;
  const existing = args.children.find(node => node.kind === 'Named' && node.children[0]?.text === name);
  if (existing) return editRange(block.raw, valueOf(existing).range, value);
  const opening = args.children.find(node => node.kind === 'LeftParen');
  if (!opening) return editRange(block.raw, [args.range[0], args.range[0]], `(${name}: ${value})`);
  const insertAt = opening.range[1];
  const next = args.children.find((node, index) => index > 0 && !spaces.has(node.kind) && !comments.has(node.kind));
  return editRange(block.raw, [insertAt, insertAt], `${name}: ${value}${next?.kind === 'RightParen' ? '' : ', '}`);
}

export function swapRanges(source, first, second) {
  const a = source.slice(...first);
  const b = source.slice(...second);
  return editRange(editRange(source, second, a), first, b);
}

export function safeScalar(parse, value) {
  const { root, errors } = syntax(parse, `#f(${value})`);
  const args = argsOf(root.children[1]);
  const values = args?.children.filter(child => !spaces.has(child.kind) && !['LeftParen', 'RightParen'].includes(child.kind)) ?? [];
  return !errors.length && root.children.length === 2 && values.length === 1 && ['Int', 'Numeric', 'Float', 'Bool', 'Str', 'None', 'Auto'].includes(values[0].kind);
}
