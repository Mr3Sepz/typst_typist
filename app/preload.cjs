const { contextBridge, ipcRenderer } = require('electron');

const invoke = name => (...args) => ipcRenderer.invoke(name, ...args);

contextBridge.exposeInMainWorld('typist', {
  initialize: invoke('document:initialize'),
  newDocument: invoke('document:new'),
  open: invoke('document:open'),
  chooseRoot: invoke('document:choose-root'),
  save: invoke('document:save'),
  preview: invoke('document:preview'),
  exportPdf: invoke('document:export-pdf'),
  pickImages: invoke('document:pick-images'),
  addImages: invoke('document:add-images'),
  image: invoke('document:image'),
  unsaved: invoke('document:unsaved'),
  close: invoke('document:close'),
  onAction(handler) {
    ipcRenderer.on('document:action', (_event, action) => handler(action));
  },
});
