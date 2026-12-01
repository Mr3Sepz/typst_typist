const { NodeCompiler } = require('@myriaddreamin/typst-ts-node-compiler');

let compiler;
let compilerRoot;

function render({ root, file, source, assets }) {
  if (root !== compilerRoot) {
    compiler = NodeCompiler.create({ workspace: root });
    compilerRoot = root;
  }
  compiler.resetShadow();
  compiler.addSource(file, source);
  for (const [assetPath, content] of assets) {
    compiler.mapShadow(assetPath, Buffer.from(content));
  }

  const result = compiler.compile({ mainFilePath: file, resetRead: true });
  const diagnostics = (result.takeDiagnostics()?.shortDiagnostics ?? []).map(item => ({
    message: item.message ?? String(item),
    severity: item.severity ?? 'error',
    path: item.path,
    line: item.range?.start?.line,
  }));
  const document = result.result;
  if (!document) {
    return { diagnostics: diagnostics.length ? diagnostics : [{ severity: 'error', message: 'Typst konnte das Dokument nicht setzen.' }] };
  }
  return { pdf: new Uint8Array(compiler.pdf(document)), pages: document.numOfPages, diagnostics };
}

process.parentPort.on('message', ({ data }) => {
  try {
    process.parentPort.postMessage({ id: data.id, value: render(data) });
  } catch (error) {
    process.parentPort.postMessage({ id: data.id, error: error.message });
  }
});
