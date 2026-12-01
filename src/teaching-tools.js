import { escapeMarkup, getBlock, markupJSON } from './model.js';

export const teachingTools = {
  auswahl: 'Ankreuzaufgabe',
  lueckentext: 'Lückentext',
  unterrichtstabelle: 'Tabelle',
  vokabeltabelle: 'Vokabeltabelle',
  messwerttabelle: 'Messwerttabelle',
  koordinatengitter: 'Koordinatengitter',
  notenlinien: 'Notenlinien',
};

const tableHeaders = {
  unterrichtstabelle: ['Spalte 1', 'Spalte 2'],
  vokabeltabelle: ['Wort', 'Übersetzung'],
  messwerttabelle: ['Versuch', 'Messwert', 'Einheit'],
};

const markupOf = node => node?.children.find(child => child.kind === 'Markup');
const argsOf = node => node?.children.find(child => child.kind === 'Args');
const named = (args, name) => args?.children.find(child => child.kind === 'Named' && child.children[0]?.text === name)?.children.at(-1)?.text;
const partsOf = args => args?.children.filter(node => ['ContentBlock', 'FuncCall'].includes(node.kind)) ?? [];
const phrase = text => `[${escapeMarkup(text).replace(/\r?\n/g, '\n ')}]`;

function existingCell(source, node) {
  const body = markupOf(node);
  const doc = markupJSON(source, body?.children ?? []);
  const text = doc.content.map(paragraph => paragraph.content.map(part => part.text ?? part.attrs?.label ?? '\n').join('')).join('\n\n');
  return { text, raw: source.slice(...node.range) };
}

const cellCode = field => field.original?.text === field.value ? field.original.raw : phrase(field.value);

function element(tag, label = '', type) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (type) node.type = type;
  return node;
}
function cellInput(label, existing, multiline = false) {
  const input = element(multiline ? 'textarea' : 'input');
  input.setAttribute('aria-label', label);
  input.value = existing.text;
  input.original = existing.raw ? existing : null;
  if (multiline) input.rows = 7;
  return input;
}
function labeled(label, input) {
  const field = element('label');
  field.className = 'field';
  field.append(element('span', label), input);
  return field;
}
function check(label, checked) {
  const input = element('input', '', 'checkbox');
  input.checked = checked;
  const field = element('label');
  field.className = 'teaching-check';
  field.append(input, document.createTextNode(label));
  return { input, field };
}

function choiceForm(body, source, args) {
  const parts = partsOf(args);
  const question = cellInput('Frage', parts[0] ? existingCell(source, parts[0]) : { text: '' });
  question.placeholder = 'Welche Antwort ist richtig?';
  question.required = true;
  const answers = element('div');
  const solution = check('Richtige Antworten in der Druckfassung markieren', named(args, 'anzeigen') === 'true');
  function addAnswer(cell = { text: '' }, correct = false) {
    const row = element('div');
    row.className = 'teaching-answer';
    const text = cellInput('Antwort', cell);
    text.required = true;
    text.placeholder = 'Antwort';
    const flag = check('Richtig', correct);
    const remove = element('button', 'Entfernen', 'button');
    remove.className = 'button quiet';
    remove.addEventListener('click', () => {
      if (answers.children.length > 2) row.remove();
      for (const button of answers.querySelectorAll('button')) button.disabled = answers.children.length <= 2;
    });
    row.append(text, flag.field, remove);
    row.field = { text, correct: flag.input };
    answers.append(row);
    for (const button of answers.querySelectorAll('button')) button.disabled = answers.children.length <= 2;
    return text;
  }
  for (const part of parts.slice(1)) {
    const option = argsOf(part);
    const text = partsOf(option)[0];
    if (text) addAnswer(existingCell(source, text), named(option, 'richtig') === 'true');
  }
  while (answers.children.length < 2) addAnswer();
  const add = element('button', 'Antwort hinzufügen', 'button');
  add.className = 'button outlined';
  add.addEventListener('click', () => addAnswer().focus());
  body.append(labeled('Frage', question), answers, add, solution.field);
  return () => {
    const options = [...answers.children].map(({ field }) => `typist-wahlantwort(richtig: ${field.correct.checked})${cellCode(field.text)}`);
    return `#typist-auswahl(anzeigen: ${solution.input.checked}, ${cellCode(question)},\n  ${options.join(',\n  ')},\n)`;
  };
}

function blankForm(body, source, args) {
  const parts = partsOf(args);
  const current = parts.map(part => {
    if (part.kind === 'ContentBlock') return existingCell(source, part).text;
    const answer = partsOf(argsOf(part))[0];
    return answer ? `[${existingCell(source, answer).text}]` : '';
  }).join('');
  const text = cellInput('Text mit Lücken', { text: current }, true);
  text.placeholder = 'Der längste Fluss Deutschlands ist der [Rhein].';
  text.required = true;
  const mark = element('button', 'Auswahl als Lücke markieren', 'button');
  mark.className = 'button outlined';
  mark.addEventListener('click', () => {
    const selection = text.value.slice(text.selectionStart, text.selectionEnd);
    if (selection.trim() && !selection.includes('\n')) {
      const start = text.selectionStart + selection.length - selection.trimStart().length;
      const end = text.selectionEnd - (selection.length - selection.trimEnd().length);
      text.setRangeText(`[${selection.trim()}]`, start, end, 'end');
      text.setCustomValidity('');
    }
    text.focus();
  });
  text.addEventListener('input', () => text.setCustomValidity(''));
  const solution = check('Lücken in der Druckfassung ausfüllen', named(args, 'anzeigen') === 'true');
  body.append(labeled('Text mit Lücken', text), mark, solution.field);
  return () => {
    const pieces = text.value.split(/(\[[^\[\]\n]+\])/u).filter(Boolean);
    if (!pieces.some(part => part.startsWith('[') && part.endsWith(']'))) {
      text.setCustomValidity('Markiere mindestens ein Lückenwort.');
      text.reportValidity();
      return null;
    }
    const code = current && text.value === current ? parts.map(part => source.slice(...part.range)) : pieces.map(part => {
      if (!part.startsWith('[') || !part.endsWith(']')) return phrase(part);
      const answer = part.slice(1, -1);
      return `typist-luecke(breite: ${Math.max(14, Math.min(95, 4 + answer.length * 2.8))}mm)${phrase(answer)}`;
    });
    return `#typist-lueckentext(anzeigen: ${solution.input.checked},\n  ${code.join(',\n  ')},\n)`;
  };
}

function tableForm(body, kind, source, args) {
  let columns = Number(named(args, 'spalten')) || tableHeaders[kind].length;
  const cells = partsOf(args).filter(part => part.kind === 'ContentBlock').map(part => existingCell(source, part));
  if (!cells.length) cells.push(...tableHeaders[kind].map(text => ({ text })), ...Array.from({ length: columns * 3 }, () => ({ text: '' })));
  let rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, row) =>
    Array.from({ length: columns }, (_, col) => cells[row * columns + col] ?? { text: '' }));
  const grid = element('div');
  grid.className = 'teaching-table';
  const actions = element('div');
  actions.className = 'teaching-actions';
  const rowPlus = element('button', 'Zeile hinzufügen', 'button');
  const rowMinus = element('button', 'Letzte Zeile entfernen', 'button');
  const columnPlus = element('button', 'Spalte hinzufügen', 'button');
  const columnMinus = element('button', 'Letzte Spalte entfernen', 'button');
  for (const button of [rowPlus, rowMinus, columnPlus, columnMinus]) button.className = 'button outlined';
  actions.append(rowPlus, rowMinus, columnPlus, columnMinus);
  body.append(grid, actions);
  function draw() {
    grid.style.setProperty('--teaching-columns', columns);
    grid.replaceChildren(...rows.flatMap((row, i) => row.map((cell, j) => {
      const input = cellInput(i ? `Zeile ${i}, Spalte ${j + 1}` : `Überschrift ${j + 1}`, cell);
      input.addEventListener('input', () => { cell.text = input.value; cell.raw = cellCode(input); });
      return input;
    })));
    rowMinus.disabled = rows.length <= 2;
    columnMinus.disabled = columns <= 1;
  }
  rowPlus.addEventListener('click', () => { rows.push(Array.from({ length: columns }, () => ({ text: '' }))); draw(); grid.children[(rows.length - 1) * columns].focus(); });
  rowMinus.addEventListener('click', () => { if (rows.length > 2) rows.pop(); draw(); });
  columnPlus.addEventListener('click', () => { columns++; rows.forEach(row => row.push({ text: '' })); draw(); grid.children[columns - 1].focus(); });
  columnMinus.addEventListener('click', () => { if (columns > 1) { columns--; rows.forEach(row => row.pop()); } draw(); });
  draw();
  return () => `#typist-unterrichtstabelle(spalten: ${columns},\n  ${rows.map(row => row.map(cell => cell.raw ?? phrase(cell.text)).join(', ')).join(',\n  ')},\n)`;
}

export function teachingDialog(parse, kind, block = null) {
  const raw = block?.raw ?? '';
  const args = block ? argsOf(getBlock(parse, block).expr) : null;
  const dialog = element('dialog');
  dialog.className = 'teaching-dialog';
  const form = element('form');
  const heading = element('h2', `${teachingTools[kind]} ${block ? 'bearbeiten' : 'einfügen'}`);
  const body = element('div');
  body.className = 'teaching-body';
  const build = kind === 'auswahl' ? choiceForm(body, raw, args) : kind === 'lueckentext' ? blankForm(body, raw, args) : tableForm(body, kind, raw, args);
  const footer = element('div');
  footer.className = 'teaching-footer';
  const cancel = element('button', 'Abbrechen', 'button');
  cancel.className = 'button outlined';
  cancel.addEventListener('click', () => dialog.close());
  const apply = element('button', block ? 'Übernehmen' : 'Einfügen', 'submit');
  apply.className = 'button primary';
  footer.append(cancel, apply);
  form.append(heading, body, footer);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise(resolve => {
    form.addEventListener('submit', event => {
      event.preventDefault();
      const source = build();
      if (source) {
        dialog.close();
        resolve(source);
      }
    });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(null); }, { once: true });
    dialog.showModal();
  });
}
