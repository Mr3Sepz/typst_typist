const { app, BrowserWindow, Menu, dialog, ipcMain, utilityProcess, protocol, net } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');

const maxSource = 8 * 1024 * 1024;
const maxImage = 30 * 1024 * 1024;
const maxPendingImages = 128 * 1024 * 1024;
const imageTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };
const typstFilter = { name: 'Typst-Dokument', extensions: ['typ'] };
const imageFilter = { name: 'Bilder', extensions: Object.keys(imageTypes) };
const appDirectory = path.join(__dirname, '../dist');
const editorUrl = 'typist://app/index.html';
protocol.registerSchemesAsPrivileged([{
  scheme: 'typist', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true },
}]);
const assetsDir = 'typist-assets';
let window;
let session;
let scratchRoot;
let mayClose = false;
let compiler;
let rendering = null;
let requestId = 0;

const hash = data => createHash('sha256').update(data).digest('hex');
const isInside = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

function windowAction(action) {
  window?.webContents.send('document:action', action);
}

function installMenu() {
  const action = (label, accelerator, name) => ({ label, accelerator, click: () => windowAction(name) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Datei', submenu: [
      action('Neu', 'CmdOrCtrl+N', 'new'),
      action('Öffnen …', 'CmdOrCtrl+O', 'open'),
      action('Projektordner wählen …', null, 'root'),
      { type: 'separator' },
      action('Speichern', 'CmdOrCtrl+S', 'save'),
      action('Speichern unter …', 'CmdOrCtrl+Shift+S', 'save-as'),
      action('Als PDF exportieren …', 'CmdOrCtrl+P', 'export'),
      { type: 'separator' },
      { role: 'close', label: 'Fenster schließen' },
    ] },
    { label: 'Bearbeiten', submenu: [
      action('Rückgängig', 'CmdOrCtrl+Z', 'undo'),
      action('Wiederholen', 'CmdOrCtrl+Shift+Z', 'redo'),
      { type: 'separator' },
      { role: 'cut', label: 'Ausschneiden' },
      { role: 'copy', label: 'Kopieren' },
      { role: 'paste', label: 'Einfügen' },
      { role: 'selectAll', label: 'Alles auswählen' },
    ] },
  ]));
}

function createWindow() {
  mayClose = false;
  window = new BrowserWindow({
    width: 1440, height: 940, minWidth: 850, minHeight: 620, backgroundColor: '#f1f3f0',
    title: 'Typst Typist', autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('close', event => {
    if (mayClose) return;
    event.preventDefault();
    windowAction('close');
  });
  window.on('closed', () => { window = null; });
  window.loadURL(editorUrl);
}

function requireSession(id) {
  if (!session || session.id !== id) throw new Error('Das Dokument wurde inzwischen gewechselt.');
  return session;
}

function validateSource(source) {
  if (typeof source !== 'string' || Buffer.byteLength(source) > maxSource) {
    throw new Error('Die Typst-Datei darf höchstens 8 MB groß sein.');
  }
}

function state(file = null, source = '', originalHash = null) {
  const id = randomUUID();
  session = { id, file, root: file ? path.dirname(file) : scratchRoot, assets: new Map(), originalHash };
  return { id, source, name: file && path.basename(file), root: file && session.root };
}

function entry(active) {
  return active.file ?? path.join(scratchRoot, `${active.id}.typ`);
}

function processRender(input) {
  if (rendering) {
    return rendering.promise.catch(() => {}).then(() => processRender(input));
  }
  if (!compiler) {
    compiler = utilityProcess.fork(path.join(__dirname, 'compiler.cjs'), [], { serviceName: 'Typst-Vorschau' });
    compiler.on('message', ({ id, value, error }) => {
      if (id !== rendering?.id) return;
      if (error) rendering.reject(new Error(error));
      else rendering.resolve(value);
    });
    const runningCompiler = compiler;
    compiler.on('exit', () => {
      if (runningCompiler !== compiler) return;
      compiler = null;
      rendering?.reject(new Error('Der Typst-Compiler wurde beendet.'));
    });
  }
  const id = ++requestId;
  let timeout;
  const promise = new Promise((resolve, reject) => {
    rendering = { id, resolve, reject };
    timeout = setTimeout(() => {
      compiler?.kill();
      compiler = null;
      reject(new Error('Typst hat die Vorschau nach 35 Sekunden abgebrochen.'));
    }, 35000);
    compiler.postMessage({ ...input, id });
  }).finally(() => {
    clearTimeout(timeout);
    if (rendering?.id === id) rendering = null;
  });
  rendering.promise = promise;
  return promise;
}

async function compile(active, source, mappedSource) {
  validateSource(source);
  if (mappedSource && Buffer.byteLength(mappedSource) > maxSource * 2) mappedSource = null;
  const file = entry(active);
  const assets = [...active.assets].filter(([name]) => source.includes(name))
    .map(([name, content]) => [path.join(path.dirname(file), name), content]);
  return processRender({ root: active.root, file, source, assets, mappedSource });
}

async function atomicWrite(file, data) {
  const temp = path.join(path.dirname(file), `.typist-${randomUUID()}.tmp`);
  let mode;
  try {
    mode = (await fs.stat(file)).mode & 0o777;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    await fs.writeFile(temp, data, { flag: 'wx', mode });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

function imageType(filename) {
  return imageTypes[path.extname(filename).slice(1).toLowerCase()];
}

async function readImage(file) {
  const info = await fs.stat(file);
  if (!info.isFile() || info.size > maxImage) throw new Error('Ein Bild darf höchstens 30 MB groß sein.');
  return fs.readFile(file);
}

function attachImages(active, images) {
  const existingSize = [...active.assets.values()].reduce((sum, image) => sum + image.length, 0);
  const addedSize = images.reduce((sum, [, image]) => sum + image.byteLength, 0);
  if (existingSize + addedSize > maxPendingImages) throw new Error('Bitte speichere das Dokument, bevor du weitere Bilder einfügst.');
  return images.map(([name, content]) => {
    if (!imageType(name) || !content.byteLength || content.byteLength > maxImage) {
      throw new Error('Wähle ein Bild im Format PNG, JPEG, GIF, SVG oder WebP mit höchstens 30 MB.');
    }
    const safeName = path.basename(name).normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g, '-').slice(-80);
    const relative = `${assetsDir}/${randomUUID()}-${safeName}`;
    active.assets.set(relative, Buffer.from(content));
    return { path: relative, name: path.basename(name) };
  });
}

async function writeAssets(active, source, folder) {
  const references = new Set(source.match(/typist-assets\/[a-f0-9-]{36}-[\w.-]+/g) ?? []);
  const sameFolder = active.file && path.dirname(active.file) === folder;
  for (const relative of references) {
    let content = active.assets.get(relative);
    if (!content && !sameFolder && active.file) {
      const existing = await fs.realpath(path.join(path.dirname(active.file), relative)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (existing && isInside(active.root, existing)) content = await readImage(existing);
    }
    if (!content) continue;
    const created = path.join(folder, assetsDir);
    await fs.mkdir(created, { recursive: true });
    if (await fs.realpath(created) !== path.join(await fs.realpath(folder), assetsDir)) {
      throw new Error('Der Bilderordner verweist auf einen anderen Speicherort.');
    }
    const target = path.join(folder, relative);
    try {
      await fs.writeFile(target, content, { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST' || !(await readImage(target)).equals(content)) throw error;
    }
  }
  return references;
}

function handle(channel, callback) {
  ipcMain.handle(`document:${channel}`, (event, ...args) => {
    const frame = event.senderFrame;
    if (!frame || frame !== window?.webContents.mainFrame || frame.url !== editorUrl) {
      throw new Error('Unerwartete Quelle für eine Dateianfrage.');
    }
    return callback(...args);
  });
}

handle('initialize', () => state());
handle('new', () => state());
handle('open', async () => {
  const result = await dialog.showOpenDialog(window, { filters: [typstFilter], properties: ['openFile'] });
  if (result.canceled) return null;
  const file = await fs.realpath(result.filePaths[0]);
  const info = await fs.stat(file);
  if (!info.isFile() || info.size > maxSource) throw new Error('Wähle eine Typst-Datei mit höchstens 8 MB.');
  const data = await fs.readFile(file);
  return state(file, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data), hash(data));
});
handle('choose-root', async id => {
  const active = requireSession(id);
  if (!active.file) throw new Error('Speichere das Dokument zuerst als Typst-Datei.');
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Typst-Projektordner wählen', defaultPath: active.root, properties: ['openDirectory'],
  });
  if (canceled) return null;
  const root = await fs.realpath(filePaths[0]);
  if (!isInside(root, active.file)) throw new Error('Die Typst-Datei muss im gewählten Projektordner liegen.');
  active.root = root;
  return root;
});
handle('save', async (id, source, suggestedName, saveAs) => {
  const active = requireSession(id);
  validateSource(source);
  let file = active.file;
  if (!file || saveAs) {
    const result = await dialog.showSaveDialog(window, { filters: [typstFilter], defaultPath: file ?? suggestedName });
    if (result.canceled) return null;
    file = path.resolve(result.filePath);
    if (!file.toLowerCase().endsWith('.typ')) file += '.typ';
    file = path.join(await fs.realpath(path.dirname(file)), path.basename(file));
  }
  if (active.file === file) {
    const current = await fs.readFile(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!current || hash(current) !== active.originalHash) {
      throw new Error('Die Datei wurde außerhalb von Typst Typist verändert. Speichere deine Fassung mit „Speichern unter“ in einer neuen Datei.');
    }
  }
  const folder = path.dirname(file);
  const stored = await writeAssets(active, source, folder);
  await atomicWrite(file, source);
  for (const relative of stored) active.assets.delete(relative);
  if (!active.file || !isInside(active.root, file)) active.root = folder;
  active.file = file;
  active.originalHash = hash(source);
  return { name: path.basename(file), root: active.root };
});
handle('preview', (id, source, mappedSource) => compile(requireSession(id), source, mappedSource));
handle('export-pdf', async (id, source, suggestedName) => {
  const active = requireSession(id);
  const result = await compile(active, source);
  if (!result.pdf) return { diagnostics: result.diagnostics };
  const name = active.file?.replace(/\.typ$/i, '.pdf') ?? suggestedName;
  const output = await dialog.showSaveDialog(window, { defaultPath: name, filters: [{ name: 'PDF-Dokument', extensions: ['pdf'] }] });
  if (output.canceled) return null;
  const file = /\.pdf$/i.test(output.filePath) ? output.filePath : `${output.filePath}.pdf`;
  await atomicWrite(file, result.pdf);
  return { name: path.basename(file) };
});
handle('pick-images', async (id, single = false) => {
  const active = requireSession(id);
  const result = await dialog.showOpenDialog(window, { filters: [imageFilter], properties: single ? ['openFile'] : ['openFile', 'multiSelections'] });
  if (result.canceled) return [];
  const images = [];
  for (const file of result.filePaths) images.push([path.basename(file), await readImage(file)]);
  return attachImages(active, images);
});
handle('add-images', (id, images) => attachImages(requireSession(id), images.map(({ name, content }) => [name, content])));
handle('image', async (id, relative) => {
  const active = requireSession(id);
  const type = imageType(relative);
  if (!type || relative.startsWith('@') || relative.includes('\0')) return null;
  let bytes = active.assets.get(relative);
  if (!bytes) {
    const parent = path.dirname(entry(active));
    const candidate = relative.startsWith('/') ? path.resolve(active.root, `.${relative}`) : path.resolve(parent, relative);
    if (!isInside(active.root, candidate)) return null;
    const real = await fs.realpath(candidate).catch(() => null);
    if (!real || !isInside(active.root, real)) return null;
    bytes = await readImage(real);
  }
  return `data:${type};base64,${bytes.toString('base64')}`;
});
handle('unsaved', async () => {
  const result = await dialog.showMessageBox(window, {
    type: 'question', buttons: ['Speichern', 'Verwerfen', 'Abbrechen'], defaultId: 0, cancelId: 2,
    message: 'Änderungen an diesem Dokument speichern?',
  });
  return ['save', 'discard', 'cancel'][result.response];
});
handle('close', () => { mayClose = true; window.close(); });

app.whenReady().then(async () => {
  scratchRoot = await fs.mkdtemp(path.join(app.getPath('temp'), 'typst-typist-'));
  protocol.handle('typist', request => {
    const url = new URL(request.url);
    const requested = path.resolve(appDirectory, `.${decodeURIComponent(url.pathname)}`);
    if (url.host !== 'app' || !isInside(appDirectory, requested)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(requested).href);
  });
  installMenu();
  createWindow();
  app.on('activate', () => { if (!window) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => {
  compiler?.kill();
  if (scratchRoot) require('node:fs').rmSync(scratchRoot, { recursive: true, force: true });
});
