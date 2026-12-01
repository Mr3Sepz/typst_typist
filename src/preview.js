import { AnnotationMode, getDocument, PDFWorker as DocumentWorker } from 'pdfjs-dist';
import Worker from 'pdfjs-dist/build/pdf.worker.mjs?worker';
import { sameImageGrid, sameLayoutGroup } from './page-model.js';

const worker = new DocumentWorker({ port: new Worker() });
const openPdf = data => getDocument({ data: new Uint8Array(data), worker, isEvalSupported: false, useSystemFonts: true });
const rectOf = (viewport, bounds) => {
  const [x, y, x2, y2] = viewport.convertToViewportRectangle(bounds);
  return { left: Math.min(x, x2), top: Math.min(y, y2), width: Math.abs(x2 - x), height: Math.abs(y2 - y) };
};
const percent = n => `${n * 100}%`;
const pointIn = (rect, x, y) => x >= rect.left && y >= rect.top && x <= rect.left + rect.width && y <= rect.top + rect.height;

function position(element, rect, size) {
  element.style.left = percent(rect.left / size.width);
  element.style.top = percent(rect.top / size.height);
  element.style.width = percent(rect.width / size.width);
  element.style.height = percent(rect.height / size.height);
}

function union(rects) {
  const left = Math.min(...rects.map(rect => rect.left));
  const top = Math.min(...rects.map(rect => rect.top));
  const right = Math.max(...rects.map(rect => rect.left + rect.width));
  const bottom = Math.max(...rects.map(rect => rect.top + rect.height));
  return { left, top, width: right - left, height: bottom - top };
}

function pdfItemRect(viewport, item, styles) {
  const [x, y] = item.transform.slice(4);
  const height = Math.hypot(item.transform[2], item.transform[3]);
  const ascent = styles[item.fontName]?.ascent ?? .8;
  return rectOf(viewport, [x, y - height * (1 - ascent), x + item.width, y + height * ascent]);
}

async function samePagePaint(marked, viewport, canvas) {
  const scratch = document.createElement('canvas');
  scratch.width = canvas.width;
  scratch.height = canvas.height;
  await marked.render({ canvas: scratch, viewport, annotationMode: AnnotationMode.DISABLE }).promise;
  const { width, height } = canvas;
  const a = new Uint32Array(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer);
  const b = new Uint32Array(scratch.getContext('2d').getImageData(0, 0, width, height).data.buffer);
  return a.every((pixel, index) => pixel === b[index]);
}

async function pageAreas(page, marked, viewport, drawViewport, canvas, mapping) {
  if (!mapping?.targets.length) return [];
  const byId = new Map();
  if (marked && marked.view.every((coordinate, i) => coordinate === page.view[i]) && marked.rotate === page.rotate) {
    try {
      const links = (await marked.getAnnotations()).filter(link => link.url?.startsWith(mapping.namespace));
      if (links.length && await samePagePaint(marked, drawViewport, canvas)) {
        for (const link of links) {
          const id = Number(link.url.slice(mapping.namespace.length));
          const target = mapping.targets[id];
          if (!target || !link.rect?.every(Number.isFinite)) continue;
          const rect = rectOf(viewport, link.rect);
          if (rect.width < 1 || rect.height < 1) continue;
          if (!byId.has(id)) byId.set(id, { target, rects: [] });
          byId.get(id).rects.push(rect);
        }
      }
    } catch {
      // The visible page always comes from the original, unmarked PDF.
    }
  }
  const areas = [...byId.values()];
  if (!areas.length) return areas;
  const text = await page.getTextContent();
  for (const area of areas) {
    area.bounds = union(area.rects);
    if (area.target.type === 'image') continue;
    const item = text.items.find(item => {
      if (!item.str?.trim()) return false;
      const rect = pdfItemRect(viewport, item, text.styles);
      return area.rects.some(box => pointIn(box, rect.left + rect.width / 2, rect.top + rect.height / 2));
    });
    area.font = item ? { size: Math.hypot(item.transform[2], item.transform[3]), family: text.styles[item.fontName]?.fontFamily } : null;
  }
  return areas;
}

export class Preview {
  constructor(viewport, pages, onPage, callbacks) {
    this.viewport = viewport;
    this.pages = pages;
    this.onPage = onPage;
    this.callbacks = callbacks;
    this.zoom = 1;
    this.arrange = false;
    this.version = 0;
    this.current = 1;
    this.observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) this.draw(entry.target);
    }, { root: viewport, rootMargin: '350px' });
    viewport.addEventListener('scroll', () => this.updateCurrent(), { passive: true });
    viewport.addEventListener('pointerdown', event => {
      if (!event.target.closest('.image-hit, .page-image-actions')) this.clearImageActions();
    });
    new ResizeObserver(() => this.fit()).observe(viewport);
  }

  invalidate() {
    this.pages.classList.add('inactive-areas');
    this.cancelDrag();
    this.clearImageActions();
  }

  reset() {
    ++this.version;
    this.invalidate();
    this.observer.disconnect();
    this.document = null;
    this.mapped = null;
    this.loading?.destroy().catch(() => {});
    this.loadingMap?.destroy().catch(() => {});
    this.loading = null;
    this.loadingMap = null;
    this.pages.replaceChildren();
    this.current = 1;
    this.onPage(0, 0);
  }

  async show(data, mapData, mapping) {
    const version = ++this.version;
    const loading = openPdf(data);
    const marked = mapData ? openPdf(mapData) : null;
    // Attach the rejection handler before awaiting the first document.
    const mapDocument = marked?.promise.catch(() => null);
    const old = this.loading;
    const oldMap = this.loadingMap;
    this.loading = loading;
    this.loadingMap = marked;
    try {
      const document = await loading.promise;
      const page = await document.getPage(1);
      const mapped = await mapDocument;
      if (version !== this.version) return;
      this.observer.disconnect();
      this.document = document;
      this.mapped = mapped?.numPages === document.numPages ? mapped : null;
      this.mapping = mapping;
      const { width, height } = page.getViewport({ scale: 1 });
      const count = document.numPages;
      while (this.pages.children.length > count) this.pages.lastElementChild.remove();
      while (this.pages.children.length < count) {
        const sheet = window.document.createElement('div');
        sheet.className = 'pdf-sheet';
        sheet.dataset.page = String(this.pages.children.length + 1);
        sheet.style.aspectRatio = `${width}/${height}`;
        sheet.setAttribute('aria-label', `Seite ${sheet.dataset.page}`);
        const layers = window.document.createElement('div');
        layers.className = 'page-areas';
        sheet.append(layers);
        this.pages.append(sheet);
      }
      this.fit();
      for (const sheet of this.pages.children) {
        sheet.querySelector('.page-areas').replaceChildren();
        this.observer.observe(sheet);
      }
      this.updateCurrent();
    } finally {
      old?.destroy().catch(() => {});
      oldMap?.destroy().catch(() => {});
    }
  }

  async draw(sheet) {
    if (!this.document || sheet.drawVersion === this.version) return;
    const version = this.version;
    sheet.drawVersion = version;
    const pageNumber = Number(sheet.dataset.page);
    try {
      const page = await this.document.getPage(pageNumber);
      if (version !== this.version || !sheet.isConnected) return;
      const original = page.getViewport({ scale: 1 });
      sheet.pageSize = { width: original.width, height: original.height };
      const target = Math.min(2300, Math.max(sheet.clientWidth, 650) * Math.min(devicePixelRatio || 1, 2));
      const viewport = page.getViewport({ scale: target / original.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE }).promise;
      if (version !== this.version || !sheet.isConnected) return;
      const old = sheet.querySelector('canvas.page-paint');
      canvas.className = 'page-paint';
      if (old) old.replaceWith(canvas);
      else sheet.prepend(canvas);
      sheet.style.aspectRatio = `${original.width}/${original.height}`;
      const marked = await this.mapped?.getPage(pageNumber).catch(() => null);
      const areas = await pageAreas(page, marked, original, viewport, canvas, this.mapping);
      if (version !== this.version || !sheet.isConnected) return;
      const current = this.callbacks.isCurrent(this.mapping);
      this.paintAreas(sheet, original, areas, current);
      if (current) this.pages.classList.remove('inactive-areas');
      this.callbacks.onRender?.(sheet, original, areas);
    } catch {
      if (version === this.version) sheet.setAttribute('aria-label', `Seite ${sheet.dataset.page} konnte nicht angezeigt werden`);
    }
  }

  paintAreas(sheet, size, areas, current) {
    const layer = sheet.querySelector('.page-areas');
    layer.replaceChildren();
    if (!current) return;
    for (const area of areas) {
      const { target } = area;
      const isImage = target.type === 'image';
      area.rects.forEach((rect, index) => {
        const handle = document.createElement('button');
        handle.type = 'button';
        handle.className = `page-hit ${isImage ? 'image-hit' : 'text-hit'}`;
        handle.setAttribute('aria-label', isImage ? 'Bild auswählen und verschieben' : `Text bearbeiten · ${target.label}`);
        handle.dataset.target = target.key;
        if (index) handle.tabIndex = -1;
        position(handle, rect, size);
        if (isImage) this.imageHandle(handle, sheet, size, area, areas);
        else handle.addEventListener('click', event => {
          if (!this.callbacks.isCurrent(this.mapping)) return;
          this.callbacks.onText(sheet, size, area, event);
        });
        layer.append(handle);
      });
    }
    this.paintLayout(layer, size, areas);
  }

  imageHandle(handle, sheet, size, area, areas) {
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !this.callbacks.isCurrent(this.mapping)) return;
      event.preventDefault();
      this.cancelDrag();
      this.clearImageActions();
      handle.focus({ preventScroll: true });
      this.callbacks.onSelect(area.target);
      const bounds = sheet.getBoundingClientRect();
      const px = bounds.width / size.width;
      const py = bounds.height / size.height;
      const start = { x: event.clientX, y: event.clientY };
      const { left, top, width, height } = area.bounds;
      const canvas = sheet.querySelector('.page-paint');
      let ghost;
      let swap;
      let dx = 0;
      let dy = 0;
      const move = next => {
        if (next.pointerId !== event.pointerId) return;
        const x = next.clientX - start.x;
        const y = next.clientY - start.y;
        if (!ghost && Math.hypot(x, y) < 4) return;
        if (!ghost) {
          ghost = document.createElement('canvas');
          ghost.className = 'page-image-ghost';
          ghost.width = Math.max(1, Math.round(width / size.width * canvas.width));
          ghost.height = Math.max(1, Math.round(height / size.height * canvas.height));
          ghost.getContext('2d').drawImage(canvas, left / size.width * canvas.width, top / size.height * canvas.height, ghost.width, ghost.height, 0, 0, ghost.width, ghost.height);
          position(ghost, area.bounds, size);
          sheet.append(ghost);
          handle.classList.add('dragging');
        }
        dx = Math.max(-left, Math.min(size.width - left - width, x / px));
        dy = Math.max(-top, Math.min(size.height - top - height, y / py));
        ghost.style.transform = `translate(${dx * px}px, ${dy * py}px)`;
        swap = areas.find(candidate => candidate.target.type === 'image' && sameImageGrid(area.target, candidate.target) &&
          candidate.rects.some(rect => pointIn(rect, (next.clientX - bounds.left) / px, (next.clientY - bounds.top) / py)));
        for (const button of sheet.querySelectorAll('.image-hit')) button.classList.toggle('drop-swap', button.dataset.target === swap?.target.key);
      };
      const cleanup = () => {
        ghost?.remove();
        handle.classList.remove('dragging');
        for (const button of sheet.querySelectorAll('.drop-swap')) button.classList.remove('drop-swap');
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('lostpointercapture', cleanup);
        if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
        this.drag = null;
      };
      const end = next => {
        if (next.pointerId !== event.pointerId) return;
        const moved = ghost && (swap || dx || dy);
        cleanup();
        if (!this.callbacks.isCurrent(this.mapping)) return;
        if (moved) this.callbacks.onMove(area.target, dx, dy, swap?.target);
        else this.showImageActions(handle, sheet, size, area);
      };
      handle.setPointerCapture(event.pointerId);
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('lostpointercapture', cleanup);
      this.drag = cleanup;
    });
    handle.addEventListener('keydown', event => {
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (event.key === 'Escape') { this.cancelDrag(); this.clearImageActions(); }
      if (['Enter', ' '].includes(event.key) && this.callbacks.isCurrent(this.mapping)) {
        event.preventDefault();
        this.callbacks.onSelect(area.target);
        this.showImageActions(handle, sheet, size, area, true);
      }
      if (!Object.hasOwn(directions, event.key) || !this.callbacks.isCurrent(this.mapping)) return;
      event.preventDefault();
      const [x, y] = directions[event.key];
      const step = event.shiftKey ? 10 : 2;
      this.callbacks.onMove(area.target, x * step, y * step);
    });
  }

  clearImageActions() {
    this.imageActions?.remove();
    this.selectedImage?.classList.remove('selected-image');
    this.imageActions = null;
    this.selectedImage = null;
  }

  showImageActions(handle, sheet, size, area, focus = false) {
    this.clearImageActions();
    handle.classList.add('selected-image');
    this.selectedImage = handle;
    if (!area.target.sourceRange) return;
    const actions = document.createElement('div');
    actions.className = 'page-image-actions';
    actions.style.left = percent(area.bounds.left / size.width);
    actions.style.top = percent(Math.max(0, area.bounds.top - 20) / size.height);
    const replace = document.createElement('button');
    replace.type = 'button';
    replace.className = 'button';
    replace.textContent = 'Bild ersetzen';
    replace.addEventListener('click', () => {
      if (this.callbacks.isCurrent(this.mapping)) this.callbacks.onReplace(area.target);
    });
    actions.append(replace);
    sheet.append(actions);
    this.imageActions = actions;
    if (focus) replace.focus({ preventScroll: true });
  }

  paintLayout(layer, size, areas) {
    const cells = new Map();
    for (const area of areas) {
      const { target } = area;
      for (let info = target.layout; info; info = info.parent) {
        const key = `${target.blockId}:${info.group}:${info.cell}`;
        if (!cells.has(key)) cells.set(key, { ...info, blockId: target.blockId, key, rects: [] });
        cells.get(key).rects.push(...area.rects);
      }
    }
    const candidates = [...cells.values()];
    const used = [];
    for (const cell of candidates) {
      if (!candidates.some(other => sameLayoutGroup(cell, other))) continue;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'page-layout-cell';
      node.textContent = '⠿';
      node.title = 'Layoutzelle ziehen';
      node.setAttribute('aria-label', 'Layoutzelle verschieben');
      node.dataset.cell = cell.key;
      cell.bounds = union(cell.rects);
      let left = Math.max(0, cell.bounds.left - 14);
      const top = Math.max(0, cell.bounds.top - 9);
      while (used.some(point => Math.abs(point[0] - left) < 14 && Math.abs(point[1] - top) < 12)) left += 15;
      used.push([left, top]);
      node.style.left = percent(left / size.width);
      node.style.top = percent(top / size.height);
      cell.node = node;
      layer.append(node);
    }
    for (const cell of candidates) {
      if (!cell.node) continue;
      const neighbors = candidates.filter(other => other.node && sameLayoutGroup(cell, other));
      cell.node.addEventListener('pointerdown', event => this.dragCell(cell, neighbors, size, layer, event));
      cell.node.addEventListener('keydown', event => {
        if (event.key === 'Escape') this.cancelDrag();
        if (!this.callbacks.isCurrent(this.mapping)) return;
        const after = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        const before = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
        const which = after ? neighbors.find(other => other.cell > cell.cell) : before ? neighbors.findLast(other => other.cell < cell.cell) : null;
        if (which) {
          event.preventDefault();
          this.callbacks.onArrange(cell, which);
        }
      });
    }
  }

  dragCell(cell, neighbors, size, layer, event) {
    if (event.button !== 0 || !this.callbacks.isCurrent(this.mapping)) return;
    event.preventDefault();
    this.cancelDrag();
    cell.node.focus({ preventScroll: true });
    const bounds = layer.getBoundingClientRect();
    const hint = document.createElement('div');
    hint.className = 'page-cell-drop';
    hint.hidden = true;
    layer.append(hint);
    let target;
    const move = next => {
      if (next.pointerId !== event.pointerId) return;
      const x = (next.clientX - bounds.left) / bounds.width * size.width;
      const y = (next.clientY - bounds.top) / bounds.height * size.height;
      target = neighbors.find(other => pointIn(other.bounds, x, y) || document.elementFromPoint(next.clientX, next.clientY) === other.node);
      hint.hidden = !target;
      if (target) position(hint, target.bounds, size);
    };
    const cleanup = () => {
      hint.remove();
      cell.node.removeEventListener('pointermove', move);
      cell.node.removeEventListener('pointerup', end);
      cell.node.removeEventListener('lostpointercapture', cleanup);
      if (cell.node.hasPointerCapture(event.pointerId)) cell.node.releasePointerCapture(event.pointerId);
      this.drag = null;
    };
    const end = next => {
      if (next.pointerId !== event.pointerId) return;
      cleanup();
      if (target && this.callbacks.isCurrent(this.mapping)) this.callbacks.onArrange(cell, target);
    };
    cell.node.setPointerCapture(event.pointerId);
    cell.node.addEventListener('pointermove', move);
    cell.node.addEventListener('pointerup', end);
    cell.node.addEventListener('lostpointercapture', cleanup);
    this.drag = cleanup;
  }

  setArrange(active) {
    this.arrange = active;
    this.clearImageActions();
    this.cancelDrag();
    this.pages.classList.toggle('edit-layout', active);
  }

  cancelDrag() { this.drag?.(); }

  updateCurrent() {
    if (!this.document) return;
    const y = this.viewport.getBoundingClientRect().top + 52;
    const first = [...this.pages.children].find(sheet => sheet.getBoundingClientRect().bottom > y);
    this.current = Number(first?.dataset.page) || 1;
    this.onPage(this.current, this.document.numPages);
  }

  fit() {
    this.pages.style.setProperty('--sheet-width', `${Math.min(800, Math.max(170, this.viewport.clientWidth - 54)) * this.zoom}px`);
  }

  setZoom(value) {
    this.zoom = Math.max(.5, Math.min(2, value));
    this.fit();
    return this.zoom;
  }

  jump(change) {
    const target = Math.max(1, Math.min(this.document?.numPages ?? 1, this.current + change));
    this.pages.children[target - 1]?.scrollIntoView({ block: 'start' });
  }
}
