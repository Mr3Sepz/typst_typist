import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@r4ai/typst-ast-node';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readDocument } from '../src/model.js';
import { floatImage } from '../src/image-placement.js';
import { pageTargets } from '../src/page-model.js';

const namespace = 'https://typist.invalid/edit/placement/';
const helper = readFileSync(new URL('../src/image-placement.typ', import.meta.url), 'utf8');
const asset = '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="blue"/></svg>';
const id = 'typist-image-01234567-aaaa-bbbb-cccc-012345678901';

test('moves a compiled image to the chosen physical page with its existing foreground', async () => {
  const initial = `#set page(margin: 12mm, foreground: context [Seite #here().page()])
#page[Quelle \n\n #image("test-photo.svg", width: 90pt)]
#page[Ziel]`;
  const model = readDocument(parse, initial);
  const photo = pageTargets(parse, model, initial, namespace).targets.find(item => item.type === 'image');
  const first = floatImage(parse, model, initial, photo, { width: 90, height: 60 }, { page: 2, x: 130, y: 120, factor: 1 }, id, helper);
  const update = readDocument(parse, first);
  const mapping = pageTargets(parse, update, first, namespace);
  const placement = mapping.targets.find(item => item.floatingId === id);
  assert.equal(placement.placement.page, 2);
  assert.match(first, /foreground: \(context \[Seite #here\(\)\.page\(\)\]\) \+ typist-image-layer/);
  assert.equal((first.match(/test-photo\.svg/g) ?? []).length, 1);
  const compiler = NodeCompiler.create();
  const file = join(process.cwd(), 'test-placement.typ');
  compiler.mapShadow(join(process.cwd(), 'test-photo.svg'), Buffer.from(asset));
  compiler.addSource(file, mapping.mappedSource);
  const result = compiler.compile({ mainFilePath: file });
  assert(result.result, JSON.stringify(result.takeError()?.shortDiagnostics));
  const loading = getDocument({ data: new Uint8Array(compiler.pdf(result.result)) });
  try {
    const document = await loading.promise;
    assert.equal(document.numPages, 2);
    const from = await document.getPage(1);
    const to = await document.getPage(2);
    const url = `${namespace}${placement.id}`;
    assert(!(await from.getAnnotations()).some(link => link.url === url));
    const link = (await to.getAnnotations()).find(link => link.url === url);
    assert(link);
    const [x, y1, right, y2] = to.getViewport({ scale: 1 }).convertToViewportRectangle(link.rect);
    assert(Math.abs(x - 130) < .1 && Math.abs(Math.min(y1, y2) - 120) < .1);
    assert(Math.abs(right - x - 90) < .1 && Math.abs(Math.abs(y1 - y2) - 60) < .1);
  } finally {
    await loading.destroy();
  }
  const again = floatImage(parse, update, first, placement, { width: 90, height: 60 }, { page: 1, x: 65, y: 45, factor: .8 }, id, helper);
  assert.equal(pageTargets(parse, readDocument(parse, again), again, namespace).targets.find(item => item.floatingId === id).placement.factor, .8);
  assert.equal((again.match(/#let typist-image-layer/g) ?? []).length, 1);
});
