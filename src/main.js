import initParser, { parse } from '@r4ai/typst-ast-web';
import parserUrl from '@r4ai/typst-ast-web/typst_ast_bg.wasm?url';
import library from '../templates/unterricht.typ?raw';
import example from '../templates/beispiel.typ?raw';
import imagePlacement from './image-placement.typ?raw';
import { renderIcons } from './icons.js';
import { Preview } from './preview.js';
import { pageTargets, positionedImage, swapImages, transformImage } from './page-model.js';
import { floatImage, updateImagePlacement } from './image-placement.js';
import { teachingDialog, teachingTools } from './teaching-tools.js';
import { richEditor } from './rich.js';
import {
  readDocument, writeDocument, getBlock, richBlock, isSetup, markupJSON, writeRich, inspectBlock,
  insertBlocks, moveBlock, editRange, escapeMarkup, setArgument, safeScalar, swapRanges,
} from './model.js';
import './style.css';

const $ = id => document.getElementById(id);
const api = window.typist;
const sheet = $('sheet');
const code = $('code');
const tools = $('tools');
const props = $('properties');
const labels = {
  aufgabe: ['Aufgabe', 'clipboard-list'], antwortlinien: ['Antwortlinien', 'notebook-pen'],
  karofeld: ['Karofeld', 'grid-3x3'], merkkasten: ['Merkkasten', 'lightbulb'], loesung: ['Lösung', 'square-check-big'],
  image: ['Bild', 'image'], pagebreak: ['Seitenumbruch', 'separator-horizontal'],
};
const ownNames = /\b(aufgabe|antwortlinien|karofeld|merkkasten|loesung|auswahl|wahlantwort|luecke|lueckentext|unterrichtstabelle|koordinatengitter|notenlinien)\b/g;
const useOwnNames = source => source.replace(ownNames, 'typist-$1');
const ownLibrary = useOwnNames(library).replace(/^\/\/[^\n]*/, '// Typst Typist · Bausteine für Arbeitsblätter');
const sample = ownLibrary + '\n' + useOwnNames(example.replace(/^#import[^\n]*\n/, ''));
const blank = '#set page(paper: "a4", margin: 20mm)\n#set text(lang: "de", size: 11pt)\n\n= Neues Arbeitsblatt\n\n';
let session;
let source = '';
let saved = '';
let title;
let model;
let selected = null;
let active = null;
let setup = false;
let mode = 'visual';
let tab = 'start';
let right = 'blocks';
let hiddenRight = true;
let inlineEdit = null;
let dialogOpen = false;
let undo = [];
let redo = [];
let lastChange = {};
let previewToken = 0;
let previewTimer;
let previewBusy = false;
let previewQueued = false;
let dragged = null;
let movingImage = false;

function el(tag, className = '', text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}
function icon(name) {
  const node = el('i');
  node.dataset.icon = name;
  return node;
}
function button(text, symbol, action, onlyIcon = false) {
  const node = el('button', onlyIcon ? 'icon-button' : 'button');
  node.type = 'button';
  node.dataset.action = action;
  if (symbol) node.append(icon(symbol));
  if (!onlyIcon) node.append(document.createTextNode(text));
  else {
    node.title = text;
    node.setAttribute('aria-label', text);
  }
  return node;
}
function status(message, error = false) {
  $('status-message').firstElementChild.classList.toggle('error', error);
  $('status-message').lastElementChild.textContent = message;
}
const focusedBlock = () => model?.blocks.find(block => block.id === selected);
const blockIndex = block => model.blocks.indexOf(block);
const hasChanges = () => source !== saved;
const summarize = doc => (doc.content ?? []).map(paragraph => (paragraph.content ?? []).map(node => node.text ?? (node.attrs?.plain ? node.attrs.label : '')).join('')).join(' ').trim();
const blockLabel = (block, detail) => labels[detail.call.replace(/^typist-/, '')] ?? ({
  setting: [detail.expr?.kind === 'SetRule' ? 'Setzregel' : 'Typst-Einstellung', 'settings-2'],
  comment: ['Kommentar', 'file-code-2'], math: ['Formel', 'file-text'],
}[block.kind] ?? [teachingTools[detail.call.replace(/^typist-/, '')] || detail.call || 'Typst-Block', 'columns-2']);

function updateTitle() {
  const heading = model?.blocks.find(block => block.kind === 'heading');
  const fallback = heading ? summarize(markupJSON(heading.raw, getBlock(parse, heading).nodes)) : '';
  $('title').textContent = title ?? (fallback || 'Arbeitsblatt');
  $('save-state').textContent = hasChanges() ? 'Ungespeichert' : session?.name ? 'Gespeichert' : 'Lokal';
  document.title = `${hasChanges() ? '• ' : ''}${$('title').textContent} · Typst Typist`;
}
function updateCode() {
  if (code.value !== source && mode === 'code') code.value = source;
  $('line-numbers').textContent = Array.from({ length: code.value.split('\n').length }, (_, i) => i + 1).join('\n');
  $('line-numbers').scrollTop = code.scrollTop;
}
function commit(next, group) {
  if (next === source) return;
  const now = performance.now();
  if (!group || lastChange.group !== group || now - lastChange.time > 600) {
    undo.push(source);
    if (undo.length > 100) undo.shift();
  }
  lastChange = { group, time: now };
  redo.length = 0;
  source = next;
  updateTitle();
  updateCode();
  updateToolState();
  queuePreview();
}
function commitModel(group) {
  commit(writeDocument(model), group);
}
function changeHistory(direction) {
  const from = direction === 'undo' ? undo : redo;
  const to = direction === 'undo' ? redo : undo;
  if (!from.length) return;
  const index = model?.blocks.indexOf(focusedBlock());
  finishEditing();
  to.push(source);
  source = from.pop();
  lastChange = {};
  model = readDocument(parse, source);
  selected = model.blocks[index]?.id ?? null;
  updateCode();
  refresh();
  queuePreview();
}

const preview = new Preview($('preview-scroll'), $('pdf-pages'), (number, count) => {
  $('page-count').textContent = count ? `${number} / ${count}` : '–';
  document.querySelector('[data-action="prev-page"]').disabled = number <= 1;
  document.querySelector('[data-action="next-page"]').disabled = number >= count;
}, {
  isCurrent: mapping => mode === 'visual' && mapping?.token === previewToken && mapping.source === source && mapping.sessionId === session?.id,
  onZoom: value => { $('zoom').textContent = value === 1 ? 'Breite' : `${Math.round(value * 100)} %`; },
  onText: openPageText,
  onSelect: target => {
    finishEditing();
    select(target.blockId);
  },
  onMove: movePageImage,
  onReplace: replacePageImage,
  onArrange: swapPageCells,
  onRender: (page, size, areas) => {
    if (!inlineEdit || inlineEdit.host.parentElement !== page) return;
    const area = areas.find(item => item.target.key === inlineEdit.key);
    if (area) anchorEditor(inlineEdit.host, page, size, area);
  },
});
function showDiagnostics(diagnostics) {
  const container = $('diagnostics');
  const list = (diagnostics ?? []).slice(0, 8);
  container.hidden = list.length === 0;
  container.replaceChildren(...list.map(({ message, line }) => el('p', '', `${Number.isInteger(line) ? `Zeile ${line + 1} · ` : ''}${message}`)));
}
function queuePreview(delay = 350) {
  ++previewToken;
  preview.invalidate();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, delay);
}
async function renderPreview() {
  if (!session) return;
  if (previewBusy) {
    previewQueued = true;
    return;
  }
  previewBusy = true;
  const token = previewToken;
  try {
    const input = source;
    const sessionId = session.id;
    const mapping = mode === 'visual' && !model.errors.length
      ? { ...pageTargets(parse, model, input, `https://typist.invalid/edit/${crypto.randomUUID()}/`), source: input, sessionId, token }
      : null;
    const result = await api.preview(sessionId, input, mapping?.mappedSource);
    if (token !== previewToken) return;
    showDiagnostics(result.diagnostics);
    if (result.pdf) {
      await preview.show(result.pdf, result.mapPdf, mapping);
      if (token !== previewToken) return;
      $('render-state').hidden = true;
      status('Bereit');
    } else {
      if (!$('pdf-pages').children.length) $('render-state').textContent = 'Vorschau nicht verfügbar';
      status('Typst meldet einen Fehler', true);
    }
  } catch (error) {
    if (token !== previewToken) return;
    showDiagnostics([{ message: error.message }]);
    status('Vorschau nicht verfügbar', true);
  } finally {
    previewBusy = false;
    if (previewQueued) {
      previewQueued = false;
      queuePreview(50);
    }
  }
}

function showRich(target, doc) {
  target.replaceChildren(...doc.content.map(paragraph => {
    const p = el('p');
    for (const part of paragraph.content ?? []) {
      if (part.type === 'hardBreak') p.append(el('br'));
      else if (part.type === 'typstSpan') p.append(el('span', part.attrs.plain ? 'typst-literal' : 'typst-inline', part.attrs.label));
      else {
        let node = document.createTextNode(part.text);
        for (const mark of part.marks ?? []) {
          const tag = ({ bold: 'strong', italic: 'em', underline: 'u', strike: 's' })[mark.type];
          if (!tag) continue;
          const wrapper = el(tag);
          wrapper.append(node);
          node = wrapper;
        }
        p.append(node);
      }
    }
    if (!p.childNodes.length) p.append(el('span', 'empty-text', 'Text eingeben …'));
    return p;
  }));
}
function richDoc(block) {
  return markupJSON(block.raw, getBlock(parse, block).nodes);
}
function finishEditing() {
  const pageEdit = inlineEdit;
  inlineEdit = null;
  pageEdit?.host.remove();
  if (!active) {
    if (pageEdit) updateToolState();
    return;
  }
  const previous = active;
  active = null;
  const content = previous.editor.getJSON();
  previous.editor.destroy();
  if (previous.host.isConnected && !pageEdit) showRich(previous.host, content);
  updateToolState();
}
function mountEditor(host, doc, update, oneLine = false) {
  if (active?.host === host) return active.editor;
  finishEditing();
  host.replaceChildren();
  const editor = richEditor(host, doc, update, oneLine);
  active = { host, editor };
  editor.on('selectionUpdate', updateToolState);
  editor.on('transaction', updateToolState);
  updateToolState();
  return editor;
}
function anchorEditor(host, page, size, area) {
  const { left, top, width, height } = area.bounds;
  const font = area.font?.size ?? 11;
  host.style.left = `${Math.max(0, left - 2) / size.width * 100}%`;
  host.style.top = `${Math.max(0, top + Math.max(0, height - font) * (area.rects.length === 1 ? .2 : 0)) / size.height * 100}%`;
  host.style.width = `${Math.min(size.width - left, Math.max(font * 3, width + font * 1.15)) / size.width * 100}%`;
  host.style.fontSize = `${font / size.width * 100}cqw`;
  host.style.fontFamily = area.font?.family ?? 'serif';
  const canvas = page.querySelector('.page-paint');
  if (canvas) {
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((left - 1) / size.width * canvas.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((top + .2) / size.height * canvas.height)));
    const pixel = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
    host.style.backgroundColor = pixel[0] + pixel[1] + pixel[2] > 305 ? `rgb(${pixel[0]} ${pixel[1]} ${pixel[2]})` : '#f7fbf6';
  }
}
function openPageText(page, size, area, event) {
  const { target } = area;
  const block = model.blocks.find(item => item.id === target.blockId);
  if (!block) return;
  finishEditing();
  select(block.id);
  const field = { ...target, range: [...target.range] };
  const host = el('div', 'page-inline-editor');
  page.append(host);
  anchorEditor(host, page, size, area);
  host.addEventListener('keydown', key => {
    if (key.key !== 'Escape') return;
    key.preventDefault();
    finishEditing();
  });
  if (field.type === 'string') {
    inlineEdit = { key: target.key, host, plain: true };
    const input = el('textarea');
    input.setAttribute('aria-label', 'Text auf der Seite bearbeiten');
    input.value = field.value;
    input.rows = Math.max(1, area.rects.length);
    input.addEventListener('input', () => patchField(block, field, JSON.stringify(input.value), [field]));
    host.append(input);
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    updateToolState();
    return;
  }
  const editor = mountEditor(host, field.content, content => {
    patchField(block, field, writeRich(content), [field]);
  });
  inlineEdit = { key: target.key, host };
  const position = event.detail ? editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos : null;
  editor.commands.focus(position ?? 'end', { scrollIntoView: false });
}
function movePageImage(target, change) {
  const block = model.blocks.find(item => item.id === target.blockId);
  if (!block) return;
  if (change.destination) return moveImageBetweenPages(target, change);
  finishEditing();
  const { dx = 0, dy = 0, factor = 1, swap } = change;
  if (target.placement) {
    const placement = target.placement;
    const next = updateImagePlacement(source, placement, { x: placement.x + dx, y: placement.y + dy, factor: placement.factor * factor });
    model = readDocument(parse, next);
    selected = null;
    commit(next);
  } else {
    block.raw = swap ? swapImages(block.raw, target, swap) : transformImage(block.raw, target, change);
    commitModel();
  }
  refresh();
  status(swap ? 'Bilder getauscht' : factor !== 1 ? 'Bildgröße geändert' : 'Bild verschoben');
}

async function moveImageBetweenPages(target, { destination, bounds }) {
  if (movingImage) return;
  const snapshot = source;
  const sessionId = session.id;
  const id = target.floatingId ?? `typist-image-${crypto.randomUUID()}`;
  movingImage = true;
  status(`Bild wird auf Seite ${destination.page} verschoben …`);
  try {
    const next = floatImage(parse, model, source, target, bounds, destination, id, imagePlacement);
    const proposed = readDocument(parse, next);
    const mapping = pageTargets(parse, proposed, next, `https://typist.invalid/edit/${crypto.randomUUID()}/`);
    const placed = mapping.targets.find(item => item.floatingId === id);
    const result = placed && !proposed.errors.length ? await api.preview(sessionId, next, mapping.mappedSource) : null;
    const verified = result && await preview.containsTarget(result.mapPdf, mapping.namespace, placed.id, destination.page);
    if (source !== snapshot || session.id !== sessionId || mode !== 'visual') return;
    if (!verified) {
      status('Das Seitenlayout konnte das Bild an dieser Stelle nicht aufnehmen.', true);
      return;
    }
    finishEditing();
    model = proposed;
    selected = placed.blockId;
    commit(next);
    refresh();
    preview.goTo(destination.page);
    status(`Bild auf Seite ${destination.page} verschoben`);
  } catch (error) {
    if (source === snapshot && session.id === sessionId) status(error.message, true);
  } finally {
    movingImage = false;
  }
}

function replacePageImage(target) {
  const block = model.blocks.find(item => item.id === target.blockId);
  if (!block || !target.sourceRange) return;
  return withDialog(async () => {
    const snapshot = source;
    const [image] = await api.pickImages(session.id, true);
    if (!image || snapshot !== source) return;
    block.raw = editRange(block.raw, target.sourceRange, JSON.stringify(image.path));
    commitModel();
    refresh();
    status('Bild ersetzt');
  });
}
function swapPageCells(first, second) {
  const block = model.blocks.find(item => item.id === first.blockId);
  if (!block) return;
  const [a, b] = [first.range, second.range].sort((x, y) => x[0] - y[0]);
  if (a[1] > b[0]) return;
  finishEditing();
  block.raw = swapRanges(block.raw, a, b);
  commitModel();
  select(block.id);
  refresh();
  status('Layoutzellen getauscht');
}
function editBlock(block, host, point) {
  if (active?.host === host) return;
  const marker = getBlock(parse, block).marker;
  const editor = mountEditor(host, richDoc(block), content => {
    block.raw = writeRich(content, block.kind, marker);
    commitModel(block.id);
  }, block.kind !== 'paragraph');
  if (point) {
    const position = editor.view.posAtCoords({ left: point.clientX, top: point.clientY });
    editor.commands.focus(position?.pos ?? 'end');
  } else editor.commands.focus('end');
}
function renderBlock(block) {
  const detail = getBlock(parse, block);
  const root = el('article', 'block');
  root.dataset.id = block.id;
  root.dataset.kind = block.kind;
  root.classList.toggle('selected', selected === block.id);
  const body = el('div', 'block-body');
  const controls = el('div', 'block-controls');
  if (richBlock(block.kind)) {
    body.classList.add('rich-content');
    if (block.kind === 'heading') root.classList.add('block-heading');
    if (detail.marker?.length > 1) root.classList.add('secondary');
    if (['bullet', 'numbered'].includes(block.kind)) {
      root.classList.add('block-list');
      root.dataset.marker = block.kind === 'bullet' ? '•' : detail.marker === '+' ? '1.' : detail.marker;
    }
    showRich(body, markupJSON(block.raw, detail.nodes));
    body.tabIndex = 0;
    body.setAttribute('aria-label', 'Text bearbeiten');
    body.addEventListener('click', event => { select(block.id); editBlock(block, body, event); });
    body.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target === body) {
        event.preventDefault();
        select(block.id);
        editBlock(block, body);
      }
    });
  } else {
    root.classList.add('block-special', isSetup(block) ? block.kind : 'call');
    const [label, symbol] = blockLabel(block, detail);
    const heading = el('div', 'block-label');
    heading.append(icon(symbol), document.createTextNode(label));
    body.append(heading);
    const info = inspectBlock(parse, block);
    const texts = info.fields.filter(field => field.type === 'rich' || field.type === 'string').map(field => field.content ? summarize(field.content) : field.value).filter(Boolean);
    const scalars = info.fields.filter(field => field.type === 'scalar').map(field => `${field.label} ${field.value}`).join(' · ');
    if (detail.image) {
      const image = el('img');
      image.alt = detail.image.split('/').at(-1);
      body.append(image);
      api.image(session.id, detail.image).then(url => { if (url && image.isConnected) image.src = url; }).catch(() => {});
      body.append(el('div', 'block-meta', image.alt));
    } else if (texts.length) {
      body.append(el('div', 'block-detail', texts.slice(0, 3).join('\n')));
    } else if (!scalars && !['pagebreak'].includes(block.kind)) {
      body.append(el('div', 'block-detail', block.raw.trim().split('\n')[0].slice(0, 105)));
    }
    if (scalars) body.append(el('div', 'block-meta', scalars));
    body.tabIndex = 0;
    body.setAttribute('aria-label', `${label} bearbeiten`);
    const open = () => { select(block.id); setRight('properties'); };
    body.addEventListener('click', open);
    body.addEventListener('keydown', event => { if (event.key === 'Enter') open(); });
  }
  if (!isSetup(block)) {
    const grip = button('Block ziehen', 'grip-vertical', 'grip', true);
    grip.classList.add('grip');
    grip.draggable = true;
    grip.addEventListener('dragstart', event => {
      dragged = block.id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', block.id);
    });
    grip.addEventListener('dragend', () => { dragged = null; sheet.classList.remove('drag-over'); });
    controls.append(grip, button('Nach oben', 'arrow-up', 'up', true), button('Nach unten', 'arrow-down', 'down', true), button('Block duplizieren', 'copy', 'duplicate', true));
  }
  const remove = button('Block entfernen', 'trash-2', 'remove', true);
  remove.classList.add('danger');
  controls.append(remove);
  root.append(body, controls);
  return root;
}
function renderOutline() {
  const container = $('outline');
  container.replaceChildren();
  for (const block of model.blocks) {
    const detail = getBlock(parse, block);
    const heading = block.kind === 'heading';
    if (!heading && !/(?:aufgabe|exercise|task|question)/i.test(detail.call)) continue;
    const name = heading ? summarize(richDoc(block)) : summarize(inspectBlock(parse, block).fields.find(field => field.type === 'rich')?.content ?? {});
    const node = el('button');
    node.append(icon(heading ? 'heading' : 'clipboard-list'), el('span', '', name || 'Aufgabe'));
    node.setAttribute('aria-current', selected === block.id);
    node.addEventListener('click', () => {
      if (mode === 'code') setMode('visual');
      const current = model.blocks.find(item => item.id === block.id) ?? model.blocks.find(item => item.raw === block.raw);
      if (!current) return;
      select(current.id);
      const hit = $('pdf-pages').querySelector(`[data-target^="${current.id}:"]`);
      if (hit) hit.scrollIntoView({ block: 'center', behavior: 'smooth' });
      else {
        setRight('blocks');
        sheet.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
      }
    });
    container.append(node);
  }
  if (!container.childNodes.length) container.append(el('p', '', 'Keine Überschriften'));
  renderIcons(container);
}
function renderSheet() {
  const error = $('editor-error');
  const broken = model.errors.length > 0;
  error.hidden = !broken;
  sheet.hidden = broken;
  error.replaceChildren();
  if (broken) {
    error.append(el('p', '', 'Typst meldet einen Syntaxfehler. Bearbeite die betroffene Stelle im Quellcode.'), el('p', '', model.errors[0].message), button('Quellcode öffnen', 'code-xml', 'code'));
    renderIcons(error);
    return;
  }
  const blocks = model.blocks.filter(block => setup || !isSetup(block));
  sheet.replaceChildren(...blocks.map(renderBlock));
  const add = button('Absatz hinzufügen', 'plus', 'paragraph');
  add.classList.add('quiet', 'insert-end');
  sheet.append(add);
  renderIcons(sheet);
}
function select(id) {
  if (selected === id) return;
  finishEditing();
  selected = id;
  for (const card of sheet.querySelectorAll('.block')) card.classList.toggle('selected', card.dataset.id === id);
  renderOutline();
  if (!hiddenRight && right === 'properties') renderProperties();
  updateToolState();
}
function refresh() {
  finishEditing();
  if (mode === 'visual' && !hiddenRight && right === 'blocks') renderSheet();
  renderOutline();
  if (!hiddenRight && right === 'properties') renderProperties();
  updateTitle();
  updateToolState();
  $('word-count').textContent = `${model.blocks.filter(block => !isSetup(block)).length} Blöcke`;
}
function patchField(block, field, value, ranges) {
  const [start, end] = field.range;
  block.raw = editRange(block.raw, field.range, value);
  const shift = value.length - (end - start);
  for (const other of ranges) {
    if (other === field) other.range[1] += shift;
    else if (other.range[0] >= end) other.range = other.range.map(offset => offset + shift);
    else if (other.range[0] <= start && other.range[1] >= end) other.range[1] += shift;
  }
  commitModel(`${block.id}-field-${start}`);
  const card = sheet.querySelector(`[data-id="${block.id}"]`);
  if (card && mode === 'visual' && !richBlock(block.kind)) {
    const replacement = renderBlock(block);
    card.replaceWith(replacement);
    renderIcons(replacement);
  }
  renderOutline();
  if (inlineEdit && !hiddenRight && right === 'properties') renderProperties();
}
function renderProperties() {
  props.replaceChildren();
  const block = focusedBlock();
  if (!block) {
    props.append(el('p', 'help', 'Wähle einen Block im Dokument.'));
    return;
  }
  const detail = getBlock(parse, block);
  const { fields, arrangements } = inspectBlock(parse, block);
  const ranges = [...fields, ...arrangements.flatMap(item => item.cells)];
  props.append(el('h3', '', richBlock(block.kind) ? 'Block' : blockLabel(block, detail)[0]));
  if (/^typist-(auswahl|lueckentext|unterrichtstabelle)$/.test(detail.call)) {
    const tool = detail.call.slice(7);
    const edit = button(`${teachingTools[tool]} bearbeiten`, 'pen-line', 'edit-teaching');
    edit.classList.add('outlined');
    edit.addEventListener('click', () => useTeachingTool(tool, block));
    props.append(edit);
  }
  if (detail.expr?.kind === 'SetRule' && /^#set\s+page\s*\(/.test(block.raw)) renderPageDefaults(block, fields);
  for (const field of fields) {
    const label = el('label', `field ${field.type}`);
    const name = el('span', '', field.label);
    if (field.type === 'rich') {
      const host = el('div', 'field-editor rich-content');
      host.tabIndex = 0;
      showRich(host, field.content);
      const open = () => {
        let doc = field.content;
        if (active?.host === host) return;
        const editor = mountEditor(host, doc, value => {
          doc = value;
          field.content = value;
          patchField(block, field, writeRich(value), ranges);
        });
        editor.commands.focus('end');
      };
      host.addEventListener('click', open);
      host.addEventListener('focus', open);
      label.append(name, host);
    } else {
      const input = el('input');
      input.type = field.type === 'boolean' ? 'checkbox' : 'text';
      input.checked = field.value === 'true';
      input.value = field.value;
      input.addEventListener('change', () => {
        const value = field.type === 'boolean' ? String(input.checked) : field.type === 'string' ? JSON.stringify(input.value) : input.value.trim();
        if (field.type === 'scalar' && !safeScalar(parse, value)) {
          input.value = field.value;
          status('Gib einen einzelnen Wert ein, etwa 65%, 20mm oder 3.', true);
          return;
        }
        patchField(block, field, value, ranges);
        field.value = input.value;
      });
      label.append(...(field.type === 'boolean' ? [input, name] : [name, input]));
    }
    props.append(label);
  }
  if (detail.call === 'image' && !fields.some(field => field.label === 'Breite')) {
    const label = el('label', 'field');
    const input = el('input');
    input.value = '100%';
    input.addEventListener('change', () => {
      if (!safeScalar(parse, input.value.trim())) return;
      block.raw = setArgument(parse, block, 'width', input.value.trim());
      commitModel();
      refresh();
    });
    label.append(el('span', '', 'Breite'), input);
    props.append(label);
  }
  for (const arrangement of arrangements) {
    const section = el('section', 'arrangement');
    section.append(el('h3', '', arrangement.label));
    arrangement.cells.forEach((cell, index, cells) => {
      const row = el('div', 'arrangement-row');
      row.append(el('span', '', cell.label || `Zelle ${index + 1}`));
      for (const [direction, name] of [[-1, 'arrow-up'], [1, 'arrow-down']]) {
        const move = button(direction < 0 ? 'Zelle nach oben' : 'Zelle nach unten', name, 'move-cell', true);
        const neighbor = cells[index + direction];
        move.disabled = !neighbor;
        move.addEventListener('click', () => {
          const [first, second] = [cell.range, neighbor.range].sort((a, b) => a[0] - b[0]);
          block.raw = swapRanges(block.raw, first, second);
          commitModel();
          refresh();
        });
        row.append(move);
      }
      section.append(row);
    });
    props.append(section);
  }
  if (!fields.length && !arrangements.length && !richBlock(block.kind) && block.kind !== 'image') {
    props.append(el('p', 'help', 'Diesen Block kannst du im Quellcode bearbeiten.'), button('Quellcode öffnen', 'code-xml', 'code'));
  }
  if (!isSetup(block)) {
    const row = el('div', 'arrangement');
    row.append(button('Nach oben', 'arrow-up', 'up'), button('Nach unten', 'arrow-down', 'down'));
    props.append(row);
  }
  renderIcons(props);
}

function renderRibbon() {
  const groups = [];
  const group = (...items) => {
    const area = el('div', 'tool-group');
    area.append(...items);
    groups.push(area);
  };
  const formatting = (label, symbol, name) => button(label, symbol, `format-${name}`, true);
  group(button('Rückgängig', 'undo-2', 'undo', true), button('Wiederholen', 'redo-2', 'redo', true));
  if (mode === 'code') {
    group(button('Speichern unter', 'save', 'save-as'), button('Projektordner', 'folder-open', 'root'));
  } else if (tab === 'start') {
    const style = el('select');
    style.id = 'text-style';
    style.setAttribute('aria-label', 'Absatzstil');
    for (const [value, name] of [['paragraph', 'Absatz'], ['heading', 'Überschrift 1'], ['subheading', 'Überschrift 2']]) {
      const option = el('option', '', name);
      option.value = value;
      style.append(option);
    }
    style.addEventListener('change', () => applyStyle(style.value));
    group(style, formatting('Fett', 'bold', 'bold'), formatting('Kursiv', 'italic', 'italic'), formatting('Unterstrichen', 'underline', 'underline'), formatting('Durchgestrichen', 'strikethrough', 'strike'));
    group(button('Aufzählung', 'list', 'bullet', true), button('Nummerierung', 'list-ordered', 'numbered', true));
    group(button('Bild', 'image', 'image'), button('Aufgabe', 'clipboard-list', 'aufgabe'));
  } else if (tab === 'insert') {
    group(button('Bild', 'image', 'image'), button('Absatz', 'plus', 'paragraph'), button('Seitenumbruch', 'separator-horizontal', 'pagebreak'));
    group(...Object.entries(labels).filter(([key]) => !['image', 'pagebreak'].includes(key)).map(([key, [label, symbol]]) => button(label, symbol, key)));
    const teaching = el('select');
    teaching.setAttribute('aria-label', 'Unterrichtswerkzeuge');
    teaching.append(new Option('Unterrichtswerkzeuge', ''));
    for (const [tool, label] of Object.entries(teachingTools)) teaching.append(new Option(label, tool));
    teaching.addEventListener('change', () => {
      const tool = teaching.value;
      teaching.value = '';
      if (tool) useTeachingTool(tool);
    });
    group(teaching);
  } else {
    group(button('Zellen tauschen', 'grid-3x3', 'arrange-page'), button('Nach oben', 'arrow-up', 'up'), button('Nach unten', 'arrow-down', 'down'));
    group(button('Seiteneinstellungen', 'panel-top', 'page-settings'), button('Eigenschaften', 'sliders-horizontal', 'properties'), button('Projektordner', 'folder-open', 'root'));
  }
  tools.replaceChildren(...groups);
  renderIcons(tools);
  updateToolState();
}
function updateToolState() {
  const selectedBlock = focusedBlock();
  const editor = active?.editor;
  for (const node of tools.querySelectorAll('button[data-action]')) {
    const action = node.dataset.action;
    if (action === 'undo') node.disabled = !undo.length;
    else if (action === 'redo') node.disabled = !redo.length;
    else if (action === 'arrange-page') {
      node.classList.toggle('active', preview.arrange);
      node.setAttribute('aria-pressed', preview.arrange);
    } else if (action.startsWith('format-')) {
      const mark = action.slice(7);
      node.disabled = !!inlineEdit?.plain || !editor && (!selectedBlock || !richBlock(selectedBlock.kind));
      const on = Boolean(editor?.isActive(mark));
      node.classList.toggle('active', on);
      node.setAttribute('aria-pressed', on);
    } else if (['up', 'down'].includes(action)) node.disabled = !selectedBlock || isSetup(selectedBlock);
    else if (['bullet', 'numbered'].includes(action)) node.classList.toggle('active', selectedBlock?.kind === action);
  }
  const style = $('text-style');
  if (style) {
    style.disabled = !selectedBlock || !richBlock(selectedBlock.kind);
    style.value = selectedBlock?.kind === 'heading' ? (getBlock(parse, selectedBlock).marker?.length > 1 ? 'subheading' : 'heading') : 'paragraph';
  }
}
function setMode(next) {
  if (mode === next) return;
  finishEditing();
  mode = next;
  preview.setArrange(false);
  $('preview-pane').hidden = mode === 'code';
  $('editor-scroll').hidden = mode === 'code' || right !== 'blocks';
  $('code-wrap').hidden = mode !== 'code';
  $('blocks-toggle').disabled = mode === 'code';
  $('editor-label').textContent = mode === 'code' ? 'Typst-Quellcode' : 'Dokument';
  for (const node of document.querySelectorAll('[data-mode]')) node.setAttribute('aria-pressed', node.dataset.mode === mode);
  if (mode === 'visual') {
    const previous = focusedBlock();
    model = readDocument(parse, source);
    selected = model.blocks.find(block => block.raw === previous?.raw)?.id ?? null;
    refresh();
  } else {
    showRight(false);
    updateCode();
    code.focus();
  }
  renderRibbon();
  queuePreview(50);
}
function setRight(next) {
  if (right !== next || next === 'properties') finishEditing();
  right = next;
  if (hiddenRight) showRight(true);
  else paintRight();
}
function paintRight() {
  $('editor-scroll').hidden = right !== 'blocks';
  props.hidden = right !== 'properties';
  for (const node of document.querySelectorAll('[data-right]')) node.setAttribute('aria-pressed', node.dataset.right === right);
  if (right === 'properties') renderProperties();
  else renderSheet();
}
function showRight(show) {
  hiddenRight = !show;
  $('right-panel').hidden = hiddenRight;
  $('blocks-toggle').setAttribute('aria-expanded', show);
  $('workspace').classList.toggle('wide', hiddenRight);
  if (show) paintRight();
  preview.fit();
}
function toggleRight() { showRight(hiddenRight); }
function scrollBlock(block, edit = false) {
  const body = sheet.querySelector(`[data-id="${block.id}"] .block-body`);
  body?.scrollIntoView({ block: 'nearest' });
  if (edit && body && richBlock(block.kind)) editBlock(block, body);
}
function blockFrom(text, kind) {
  const block = readDocument(parse, text || 'Text').blocks[0];
  return text ? block : { ...block, raw: '', kind: kind ?? block.kind };
}
function insert(text, { after = focusedBlock(), empty = false, focus = false } = {}) {
  if (mode !== 'visual' || model.errors.length) return;
  if (focus && (hiddenRight || right !== 'blocks')) setRight('blocks');
  const list = (Array.isArray(text) ? text : [text]).map(item => blockFrom(item, empty ? 'paragraph' : undefined));
  const index = after ? blockIndex(after) + 1 : model.blocks.length;
  const [block] = insertBlocks(model, index, list);
  selected = block.id;
  commitModel();
  refresh();
  scrollBlock(block, focus);
  return block;
}
function ensureTeachingLibrary() {
  const defined = new Set(model.blocks.map(block => block.raw.match(/^#let\s+(typist-[a-z-]+)\s*\(/)?.[1]).filter(Boolean));
  const libraryBlocks = readDocument(parse, ownLibrary).blocks;
  const newBlocks = defined.size ? libraryBlocks.filter(block => {
    const name = block.raw.match(/^#let\s+(typist-[a-z-]+)\s*\(/)?.[1];
    return name && !defined.has(name);
  }) : libraryBlocks;
  if (!newBlocks.length) return;
  const first = model.blocks.findIndex(block => !isSetup(block));
  insertBlocks(model, first < 0 ? model.blocks.length : first, newBlocks);
}
function insertResource(name) {
  if (mode !== 'visual' || model.errors.length) return;
  const snippets = {
    aufgabe: '#typist-aufgabe(punkte: none)[Neue Aufgabe][Beschreibe, was zu tun ist.]',
    antwortlinien: '#typist-antwortlinien(anzahl: 3, abstand: 8mm)',
    karofeld: '#typist-karofeld(spalten: 20, zeilen: 5, groesse: 5mm)',
    merkkasten: '#typist-merkkasten[Merke][Hier steht die Zusammenfassung.]',
    loesung: '#typist-loesung(anzeigen: false)[Hier steht die Lösung.]',
    koordinatengitter: '#typist-koordinatengitter(spalten: 12, zeilen: 8, groesse: 6mm)',
    notenlinien: '#typist-notenlinien(systeme: 3, linienabstand: 1.75mm, systemabstand: 8mm, takte: 4)',
  };
  ensureTeachingLibrary();
  const block = insert(snippets[name]);
  if (block) {
    setRight('properties');
    props.querySelector('.field-editor')?.focus();
  }
}
function useTeachingTool(tool, block = null) {
  if (mode !== 'visual' || model.errors.length) return;
  if (['koordinatengitter', 'notenlinien'].includes(tool)) return insertResource(tool);
  return withDialog(async () => {
    const snapshot = source;
    finishEditing();
    const text = await teachingDialog(parse, tool, block);
    if (!text || source !== snapshot) return;
    if (block) {
      block.raw = text;
      commitModel();
      refresh();
    } else {
      ensureTeachingLibrary();
      insert(text);
      setRight('properties');
    }
  });
}
function applyStyle(style) {
  const block = focusedBlock();
  if (!block || !richBlock(block.kind)) return;
  const doc = active?.host.closest('.block')?.dataset.id === block.id ? active.editor.getJSON() : richDoc(block);
  block.kind = style === 'subheading' ? 'heading' : style;
  block.raw = writeRich(doc, block.kind, style === 'subheading' ? '==' : undefined);
  commitModel();
  refresh();
  if (!hiddenRight && right === 'blocks') scrollBlock(block, true);
}
function applyFormat(mark) {
  if (inlineEdit?.plain) return;
  if (!active && focusedBlock() && richBlock(focusedBlock().kind)) {
    setRight('blocks');
    scrollBlock(focusedBlock(), true);
  }
  active?.editor.chain().focus().toggleMark(mark).run();
}
function reorder(block, direction) {
  if (!block || isSetup(block)) return;
  const index = blockIndex(block);
  let target = index + direction;
  while (model.blocks[target] && isSetup(model.blocks[target])) target += direction;
  if (moveBlock(model, index, target)) {
    selected = block.id;
    commitModel();
    refresh();
    scrollBlock(block);
  }
}
function renderPageDefaults(block, fields) {
  for (const [name, labelText, defaultValue] of [['paper', 'Papierformat', 'a4'], ['margin', 'Seitenrand', '20mm'], ['flipped', 'Querformat', 'false']]) {
    if (fields.some(field => field.label === labelText)) continue;
    const label = el('label', `field ${name === 'flipped' ? 'boolean' : ''}`);
    const input = el('input');
    input.type = name === 'flipped' ? 'checkbox' : 'text';
    input.placeholder = defaultValue;
    input.addEventListener('change', () => {
      const value = name === 'flipped' ? String(input.checked) : name === 'paper' ? JSON.stringify(input.value.trim()) : input.value.trim();
      if (!safeScalar(parse, value)) { status('Gib einen gültigen Seitenwert ein.', true); return; }
      block.raw = setArgument(parse, block, name, value);
      if (!model.blocks.includes(block)) {
        const index = model.blocks.findIndex(item => !isSetup(item));
        const [added] = insertBlocks(model, index === -1 ? model.blocks.length : index, [block]);
        selected = added.id;
        setup = true;
      }
      commitModel();
      refresh();
    });
    const caption = el('span', '', labelText);
    label.append(...(name === 'flipped' ? [input, caption] : [caption, input]));
    props.append(label);
  }
}
function showPageSettings() {
  if (mode !== 'visual' || model.errors.length) return;
  const index = model.blocks.findIndex(block => !isSetup(block));
  const setupBlocks = index === -1 ? model.blocks : model.blocks.slice(0, index);
  const block = setupBlocks.findLast(item => /^#set\s+page\s*\(/.test(item.raw));
  if (block) {
    setup = true;
    selected = block.id;
    refresh();
    setRight('properties');
    scrollBlock(block);
  } else {
    setRight('properties');
    props.replaceChildren(el('h3', '', 'Seiteneinstellungen'));
    renderPageDefaults(blockFrom('#set page()'), []);
  }
}

function zoom(change) {
  preview.setZoom(change === 0 ? 1 : preview.zoom * 1.18 ** change);
}
function suggestName(extension) {
  return `${$('title').textContent.replace(/\.typ$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'Arbeitsblatt'}.${extension}`;
}
async function save(saveAs = false) {
  const snapshot = source;
  const result = await api.save(session.id, snapshot, suggestName('typ'), saveAs);
  if (!result) return false;
  Object.assign(session, result);
  title = result.name;
  saved = snapshot;
  updateTitle();
  status('Typst-Datei gespeichert');
  queuePreview(50);
  return true;
}
async function mayDiscard() {
  if (!hasChanges()) return true;
  const choice = await api.unsaved();
  if (choice === 'save') return (await save()) && !hasChanges();
  return choice === 'discard';
}
function load(document, fallback) {
  finishEditing();
  preview.setArrange(false);
  session = document;
  source = document.name ? document.source : fallback;
  saved = source;
  title = document.name;
  undo = [];
  redo = [];
  lastChange = {};
  setup = false;
  selected = null;
  model = readDocument(parse, source);
  setMode('visual');
  right = 'blocks';
  showRight(false);
  updateTitle();
  refresh();
  preview.reset();
  showDiagnostics([]);
  $('editor-scroll').scrollTop = 0;
  $('render-state').textContent = 'Vorschau wird erstellt …';
  $('render-state').hidden = false;
  queuePreview(40);
}
async function withDialog(callback) {
  if (dialogOpen || !session) return;
  dialogOpen = true;
  try { await callback(); }
  catch (error) { status(error.message.replace(/^Error invoking remote method '[^']+': Error: /, ''), true); }
  finally { dialogOpen = false; }
}
function insertImages(images, after, position) {
  if (!images.length) return;
  const first = model.blocks.findIndex(block => !isSetup(block));
  // Inserting before the first content block gives us a stable origin on page one.
  const firstBlock = model.blocks[first];
  if (position && position.page === 1 && firstBlock && getBlock(parse, firstBlock).call !== 'page') {
    const width = Math.min(115, position.width * .25);
    const blocks = images.map((image, index) => {
      const x = Math.min(position.x + index * 12, position.width - width);
      const y = Math.min(position.y + index * 12, position.height - width / 2);
      return blockFrom(positionedImage(image.path, Math.max(0, x), Math.max(0, y), width));
    });
    const [added] = insertBlocks(model, first, blocks);
    selected = added.id;
    commitModel();
    refresh();
    status('Bild auf Seite eingefügt');
  } else {
    insert(images.map(image => `#image(${JSON.stringify(image.path)}, width: 65%)`), { after });
  }
}
async function action(name, trigger) {
  const block = trigger?.closest('.block') ? model.blocks.find(item => item.id === trigger.closest('.block').dataset.id) : focusedBlock();
  if (name.startsWith('format-')) return applyFormat(name.slice(7));
  if (name === 'undo' || name === 'redo') return changeHistory(name);
  if (name === 'open' || name === 'new') return withDialog(async () => {
    if (!await mayDiscard()) return;
    const result = name === 'open' ? await api.open() : await api.newDocument();
    if (result) load(result, blank);
  });
  if (name === 'save' || name === 'save-as') return withDialog(() => save(name === 'save-as'));
  if (name === 'close') return withDialog(async () => { if (await mayDiscard()) await api.close(); });
  if (name === 'root') return withDialog(async () => {
    const root = await api.chooseRoot(session.id);
    if (!root) return;
    session.root = root;
    status('Projektordner gewählt');
    refresh();
    queuePreview(30);
  });
  if (name === 'export') return withDialog(async () => {
    status('PDF wird erstellt …');
    const result = await api.exportPdf(session.id, source, suggestName('pdf'));
    if (result?.diagnostics) {
      if (mode === 'code') setMode('visual');
      showDiagnostics(result.diagnostics);
      status('PDF-Export fehlgeschlagen', true);
    } else status(result ? `PDF gespeichert · ${result.name}` : 'Bereit');
  });
  if (name === 'image') return withDialog(async () => insertImages(await api.pickImages(session.id), block));
  if (name === 'code') return setMode('code');
  if (name === 'properties') return setRight('properties');
  if (name === 'toggle-preview') return toggleRight();
  if (name === 'prev-page' || name === 'next-page') return preview.jump(name === 'prev-page' ? -1 : 1);
  if (name.startsWith('zoom-')) return zoom(name === 'zoom-out' ? -1 : name === 'zoom-in' ? 1 : 0);
  if (name === 'setup') {
    setup = !setup;
    $('setup-toggle').setAttribute('aria-pressed', setup);
    return refresh();
  }
  if (mode !== 'visual' || model.errors.length) return;
  if (name === 'arrange-page') {
    finishEditing();
    preview.setArrange(!preview.arrange);
    updateToolState();
    return status(preview.arrange ? 'Zieh eine Layoutzelle auf eine andere Zelle desselben Rasters.' : 'Bereit');
  }
  if (name === 'page-settings') return showPageSettings();
  if (name === 'up' || name === 'down') return reorder(block, name === 'up' ? -1 : 1);
  if (name === 'duplicate' && block) return insert(block.raw, { after: block });
  if (name === 'remove' && block) {
    model.blocks.splice(blockIndex(block), 1);
    selected = null;
    commitModel();
    return refresh();
  }
  if (name === 'paragraph') return insert('', { after: trigger?.classList.contains('insert-end') ? null : block, empty: true, focus: true });
  if (name === 'pagebreak') return insert('#pagebreak()');
  if (['bullet', 'numbered'].includes(name)) {
    if (block && richBlock(block.kind)) return applyStyle(block.kind === name ? 'paragraph' : name);
    return insert(name === 'bullet' ? '- Listeneintrag' : '+ Listeneintrag', { focus: true });
  }
  if (Object.hasOwn(labels, name)) return insertResource(name);
}

const previewScroll = $('preview-scroll');
previewScroll.addEventListener('pointerdown', event => {
  if (inlineEdit && !event.target.closest('.page-inline-editor, .page-hit')) finishEditing();
});
previewScroll.addEventListener('dragover', event => {
  if (mode === 'visual' && !model.errors.length && event.dataTransfer.types.includes('Files')) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
});
previewScroll.addEventListener('drop', event => {
  if (mode !== 'visual' || model.errors.length || !event.dataTransfer.files.length) return;
  event.preventDefault();
  const hit = event.target.closest('.page-hit');
  const block = hit && model.blocks.find(item => hit.dataset.target.startsWith(`${item.id}:`));
  const page = event.target.closest('.pdf-sheet');
  const bounds = page?.getBoundingClientRect();
  const size = page?.pageSize;
  const position = size && {
    page: Number(page.dataset.page), ...size,
    x: (event.clientX - bounds.left) / bounds.width * size.width,
    y: (event.clientY - bounds.top) / bounds.height * size.height,
  };
  dropImages([...event.dataTransfer.files], block || focusedBlock(), position);
});
$('workspace').addEventListener('dragover', event => {
  if (mode !== 'visual' || model?.errors.length || !sheet.contains(event.target)) return;
  if (!dragged && !event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = dragged ? 'move' : 'copy';
  sheet.classList.add('drag-over');
});
sheet.addEventListener('dragleave', event => { if (!sheet.contains(event.relatedTarget)) sheet.classList.remove('drag-over'); });
sheet.addEventListener('drop', event => {
  sheet.classList.remove('drag-over');
  if ((!dragged && !event.dataTransfer.files.length) || mode !== 'visual' || model.errors.length) return;
  event.preventDefault();
  event.stopPropagation();
  const card = event.target.closest('.block');
  const target = model.blocks.find(block => block.id === card?.dataset.id);
  if (dragged) {
    const block = model.blocks.find(item => item.id === dragged);
    dragged = null;
    if (!block || block === target) return;
    const index = blockIndex(block);
    const bounds = card?.getBoundingClientRect();
    const before = bounds && event.clientY < bounds.top + bounds.height / 2;
    let to = target ? blockIndex(target) + (before ? 0 : 1) : model.blocks.length;
    if (index < to) to--;
    if (moveBlock(model, index, to)) {
      selected = block.id;
      commitModel();
      refresh();
    }
  } else {
    dropImages([...event.dataTransfer.files], target);
  }
});
function dropImages(files, after, position) {
  withDialog(async () => {
    const supported = files.filter(file => /\.(?:png|jpe?g|gif|svg|webp)$/i.test(file.name));
    if (!supported.length) { status('Wähle ein Bild in PNG, JPEG, GIF, SVG oder WebP.', true); return; }
    if (supported.reduce((sum, file) => sum + file.size, 0) > 128 * 1024 * 1024 || supported.some(file => file.size > 30 * 1024 * 1024)) {
      status('Ein Bild darf höchstens 30 MB groß sein.', true);
      return;
    }
    const images = await Promise.all(supported.map(async file => ({ name: file.name, content: new Uint8Array(await file.arrayBuffer()) })));
    insertImages(await api.addImages(session.id, images), after, position);
  });
}
// A file dropped outside the editable sheet should never replace the window.
window.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
window.addEventListener('drop', event => { if (event.dataTransfer.files.length) event.preventDefault(); });
document.addEventListener('click', event => {
  const trigger = event.target.closest('button');
  if (!trigger) return;
  if (trigger.dataset.action) action(trigger.dataset.action, trigger);
  if (trigger.dataset.tab) {
    if (mode === 'code') setMode('visual');
    tab = trigger.dataset.tab;
    if (tab !== 'layout') preview.setArrange(false);
    for (const node of document.querySelectorAll('[data-tab]')) node.setAttribute('aria-selected', node.dataset.tab === tab);
    renderRibbon();
  }
  if (trigger.dataset.mode) setMode(trigger.dataset.mode);
  if (trigger.dataset.right) setRight(trigger.dataset.right);
});
tools.addEventListener('mousedown', event => { if (event.target.closest('button') && active) event.preventDefault(); });
document.addEventListener('keydown', event => {
  if (mode !== 'visual' || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
  const keys = { '+': 1, '=': 1, '-': -1, '0': 0 };
  if (!Object.hasOwn(keys, event.key)) return;
  event.preventDefault();
  zoom(keys[event.key]);
});
code.addEventListener('input', () => commit(code.value, 'code'));
code.addEventListener('scroll', () => { $('line-numbers').scrollTop = code.scrollTop; });
code.addEventListener('keydown', event => {
  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end');
    commit(code.value, 'code');
  }
});

try {
  const response = await fetch(parserUrl);
  if (!response.ok) throw new Error('Der Typst-Parser fehlt.');
  await initParser({ module_or_path: await response.arrayBuffer() });
  renderIcons();
  load(await api.initialize(), sample);
  renderRibbon();
  api.onAction(action);
} catch (error) {
  $('render-state').textContent = 'Typst Typist konnte nicht gestartet werden.';
  status(error.message, true);
  console.error(error);
}
