import { editRange, setArgument, syntax } from './model.js';

export const pt = value => `${Math.round(value * 10) / 10}pt`;
export const ratio = value => `${Math.round(value * 10000) / 100}%`;
export const imageRange = target => target.frame ?? target.range;
export const transformedRange = target => target.movement?.range ?? target.scaling?.range ?? imageRange(target);

const layerName = 'typist-image-layer';
const placementName = 'typist-image-placement';
const literal = /^-?\d+(?:\.\d+)?$/;

function placementCode(id, { page, x, y, factor }) {
  return `${placementName}(${JSON.stringify(id)}, ${page}, ${pt(x)}, ${pt(y)}, ${ratio(factor)})`;
}

export function imagePlacements(parse, model) {
  const placements = new Map();
  let offset = 0;
  let insertAt = null;
  for (const block of model.blocks) {
    offset += block.leading.length;
    if (block.kind === 'setting' && new RegExp(`^#let\\s+${layerName}\\s*=`).test(block.raw)) {
      const { root } = syntax(parse, block.raw);
      const binding = root.children.find(node => node.kind === 'LetBinding');
      const content = binding?.children.find(node => node.kind === 'ContentBlock');
      const markup = content?.children.find(node => node.kind === 'Markup');
      if (markup) {
        insertAt = offset + markup.range[1];
        for (const call of markup.children) {
          if (call.kind !== 'FuncCall' || call.children[0]?.text !== placementName) continue;
          const args = call.children.find(node => node.kind === 'Args');
          const values = args.children.filter(node => ['Str', 'Numeric', 'Int', 'Unary'].includes(node.kind))
            .map(node => block.raw.slice(...node.range));
          const [name, page, x, y, factor] = values;
          const id = name?.match(/^"(typist-image-[0-9a-f-]{36})"$/)?.[1];
          if (!id || !/^\d+$/.test(page) || !x?.endsWith('pt') || !y?.endsWith('pt') || !factor?.endsWith('%')) continue;
          if (![x.slice(0, -2), y.slice(0, -2), factor.slice(0, -1)].every(value => literal.test(value))) continue;
          const close = args.children.find(node => node.kind === 'RightParen');
          if (!close) continue;
          placements.set(id, {
            id, page: Number(page), x: Number.parseFloat(x), y: Number.parseFloat(y), factor: Number.parseFloat(factor) / 100,
            range: call.range.map(position => offset + position), markerAt: offset + close.range[0],
          });
        }
      }
      break;
    }
    offset += block.raw.length;
  }
  return { placements, insertAt };
}

function addForegroundLayer(parse, source, helper, entry) {
  const { root } = syntax(parse, source);
  const insertions = [];
  function scan(node) {
    if (['FuncCall', 'SetRule'].includes(node.kind)) {
      const args = node.children.find(child => child.kind === 'Args');
      const callee = args && node.children.slice(0, node.children.indexOf(args))
        .find(child => ['Ident', 'FieldAccess'].includes(child.kind));
      const foreground = args?.children.find(child => child.kind === 'Named' && child.children[0].text === 'foreground');
      if (callee && /^(?:std\.)?page$/.test(source.slice(...callee.range)) && foreground) {
        const [start, end] = foreground.children.at(-1).range;
        insertions.push({ index: start, text: '(' }, { index: end, text: `) + ${layerName}` });
      }
    }
    node.children.forEach(scan);
  }
  scan(root);
  // Individual page settings can specify a foreground of their own. Compose
  // the images with it so original page furniture stays visible.
  for (const { index, text } of insertions.sort((a, b) => b.index - a.index)) {
    source = editRange(source, [index, index], text);
  }
  const bom = source.startsWith('\ufeff') ? '\ufeff' : '';
  return `${bom}${helper.trimEnd()}\n\n#let ${layerName} = [\n  #${entry}\n]\n#set std.page(foreground: ${layerName})\n\n${source.slice(bom.length)}`;
}

export function updateImagePlacement(source, placement, changes) {
  return editRange(source, placement.range, placementCode(placement.id, { ...placement, ...changes }));
}

export function floatImage(parse, model, source, target, bounds, destination, id, helper) {
  if (target.placement) return updateImagePlacement(source, target.placement, {
    ...destination, factor: target.placement.factor * destination.factor,
  });
  const { insertAt } = imagePlacements(parse, model);
  const factor = target.scaling?.factor ?? 1;
  let offset = 0;
  const block = model.blocks.find(item => {
    offset += item.leading.length;
    if (item.id === target.blockId) return true;
    offset += item.raw.length;
    return false;
  });
  if (!block) return source;
  const original = `#${block.raw.slice(...imageRange(target))}`;
  const width = setArgument(parse, { raw: original }, 'width', pt(bounds.width / factor));
  const sized = setArgument(parse, { raw: width }, 'height', pt(bounds.height / factor));
  const origin = `typist-image-origin(${JSON.stringify(id)}, ${sized.slice(1)})`;
  const range = transformedRange(target).map(position => offset + position);
  const entry = placementCode(id, { ...destination, factor: factor * destination.factor });
  if (insertAt == null) return addForegroundLayer(parse, editRange(source, range, origin), helper, entry);
  const change = origin.length - (range[1] - range[0]);
  const location = insertAt + (range[1] <= insertAt ? change : 0);
  return editRange(editRange(source, range, origin), [location, location], `  #${entry}\n`);
}
