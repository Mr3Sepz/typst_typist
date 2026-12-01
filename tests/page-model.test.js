import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '@r4ai/typst-ast-node';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import { readDocument } from '../src/model.js';
import { moveImage, pageTargets, positionedImage, sameImageGrid, sameLayoutGroup, swapImages } from '../src/page-model.js';

const namespace = 'https://typist.invalid/edit/test/';
const map = source => pageTargets(parse, readDocument(parse, source), source, namespace);
const fixture = `#set page(margin: 12mm)
#let aufgabe(body) = block(fill: yellow)[#body]
= Übung
#aufgabe[Ein *kurzer* Text 🌱.]
#grid(columns: (1fr, 1fr),
  [#block(width: 56pt, height: 36pt, clip: true)[#image("rot.svg", width: 56pt)]],
  [#image("blau.svg", width: 56pt)],
)`;

test('marks editable task text and image cells in a separate source', () => {
  const { mappedSource, targets } = map(fixture);
  assert.equal(targets.filter(target => target.type === 'image').length, 2);
  assert.match(mappedSource, /#aufgabe\[#std\.link\("https:\/\/typist\.invalid\/edit\/test\/\d+"\)\[Ein \*kurzer\* Text 🌱\.\]\]/);
  assert.doesNotMatch(fixture, /typist\.invalid/);
  assert.equal(readDocument(parse, mappedSource).errors.length, 0);
  const compiler = NodeCompiler.create();
  const file = `${process.cwd()}/test-page.typ`;
  for (const [name, fill] of [['rot.svg', 'red'], ['blau.svg', 'blue']]) {
    compiler.mapShadow(`${process.cwd()}/${name}`, Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="56" height="36"><rect width="56" height="36" fill="${fill}"/></svg>`));
  }
  for (const source of [fixture, mappedSource, fixture.replace('= Übung', `${positionedImage('rot.svg', 150, 100, 50)}\n\n= Übung`)]) {
    compiler.addSource(file, source);
    const result = compiler.compile({ mainFilePath: file });
    assert(result.result, JSON.stringify(result.takeError()?.shortDiagnostics));
    assert.equal(result.result.numOfPages, 1);
  }
});

test('moves a clipped image with its frame and updates its existing offset on subsequent drags', () => {
  const source = '#block(width: 36pt, height: 24pt, clip: true)[#image("rot.svg", width: 45pt)]';
  const [image] = map(source).targets;
  assert.equal(source.slice(...image.sourceRange), '"rot.svg"');
  const moved = moveImage(source, image, 12, -9);
  assert.match(moved, /^#std\.move\(dx: 12pt, dy: -9pt, block\(/);
  const [next] = map(moved).targets;
  assert.equal(moveImage(moved, next, -12, 9), source);
});

test('swaps just the selected images within their shared grid', () => {
  const block = '#grid(columns: 2, [#image("rot.svg")], [#image("blau.svg")])';
  const [red, blue] = map(block).targets;
  assert(sameImageGrid(red, blue));
  assert(sameLayoutGroup({ ...red.layout, blockId: red.blockId }, { ...blue.layout, blockId: blue.blockId }));
  assert.equal(swapImages(block, red, blue), '#grid(columns: 2, [#image("blau.svg")], [#image("rot.svg")])');
});
