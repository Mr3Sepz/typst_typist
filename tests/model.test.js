import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from '@r4ai/typst-ast-node';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import { readDocument, writeDocument, getBlock, markupJSON, writeRich, inspectBlock, moveBlock, setArgument, editRange, swapRanges } from '../src/model.js';

const path = relative => fileURLToPath(new URL(relative, import.meta.url));
function compile(source) {
  const workspace = path('../templates');
  const file = path('../templates/beispiel.typ');
  const compiler = NodeCompiler.create({ workspace });
  if (source !== undefined) compiler.addSource(file, source);
  const result = compiler.compile({ mainFilePath: file });
  assert(result.result, JSON.stringify(result.takeError()?.shortDiagnostics));
  return compiler.pdf(result.result);
}

test('opening and saving preserves comments, Unicode, custom calls and newlines', () => {
  const source = '\uFEFF// Kommentar\r\n#set page(margin: 12mm)\r\n#let f(x) = block[ #x ]\r\n\r\n= Äußere 🌱\r\n\r\n#f[Text #sym.alpha.]\r\n\r\n';
  assert.equal(writeDocument(readDocument(parse, source)), source);
});

test('editing a custom task only replaces the selected text range', () => {
  const source = '#aufgabe(punkte: 2)[Löse 🌱][\n  #grid(columns: 2, [Eins], [Zwei])\n]';
  const block = readDocument(parse, source).blocks[0];
  const inspection = inspectBlock(parse, block);
  const field = inspection.fields.find(field => field.label === 'Titel');
  assert.equal(source.slice(...field.range), 'Löse 🌱');
  assert.equal(editRange(source, field.range, 'Neue Aufgabe'), source.replace('Löse 🌱', 'Neue Aufgabe'));
  const [a, b] = inspection.arrangements[0].cells;
  assert.equal(swapRanges(source, a.range, b.range), source.replace('[Eins], [Zwei]', '[Zwei], [Eins]'));
  assert.equal(setArgument(parse, block, 'punkte', '3'), source.replace('punkte: 2', 'punkte: 3'));
});

test('moving adjacent text and calls keeps valid, separate blocks', () => {
  const source = '= Thema\n#pagebreak()\n\nErster Text\n\nZweiter Text';
  const doc = readDocument(parse, source);
  moveBlock(doc, 3, 1);
  const moved = readDocument(parse, writeDocument(doc));
  assert.deepEqual(moved.blocks.map(block => block.raw), ['= Thema', 'Zweiter Text', '#pagebreak()', 'Erster Text']);
});

test('rich edits preserve embedded code and escape Typst syntax in newly typed text', () => {
  const [block] = readDocument(parse, 'Mischung *gut* #sym.alpha').blocks;
  const content = markupJSON(block.raw, getBlock(parse, block).nodes);
  content.content[0].content.unshift({ type: 'text', text: '1. # Preis: $5 [ok] // ' });
  const source = writeRich(content);
  assert.match(source, /^1\\\. \\# Preis: \\\$5 \\\[ok\\\] \\\/\//);
  assert.match(source, /#strong\[gut\] #sym\.alpha$/);
  assert.equal(readDocument(parse, source).errors.length, 0);
  assert.equal(compile(source).subarray(0, 4).toString(), '%PDF');
});

test('the Typst compiler renders the public examples and editable teaching controls', () => {
  const source = readFileSync(path('../templates/beispiel.typ'), 'utf8');
  const edited = source.replace('punkte: 2', 'punkte: 5').replace('anzeigen: false', 'anzeigen: true');
  for (const input of [source, edited]) assert.equal(compile(input).subarray(0, 4).toString(), '%PDF');
});
