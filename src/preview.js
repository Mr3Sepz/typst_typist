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
const pointerInPage = (event, bounds, size) => ({
  x: (event.clientX - bounds.left) / bounds.width * size.width,
  y: (event.clientY - bounds.top) / bounds.height * size.height,
});

function position(element, rect, size) {
  element.style.left = percent(rect.left / size.width);
  element.style.top = percent(rect.top / size.height);
  element.style.width = percent(rect.width / size.width);
  element.style.height = percent(rect.height / size.height);
}

function positionImageGhost(ghost, bounds, size, rect, factor = 1) {
  const scale = bounds.width / size.width;
  ghost.style.left = `${bounds.left + rect.left * scale}px`;
  ghost.style.top = `${bounds.top + rect.top * scale}px`;
  ghost.style.width = `${rect.width * scale * factor}px`;
  ghost.style.height = `${rect.height * scale * factor}px`;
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

const normalizedText = value => value.normalize('NFKC').replaceAll('\u00ad', '').replace(/\s+/gu, ' ').trim();

function literalRects(value, fragments, linked) {
  const expected = normalizedText(value);
  const nearby = fragments.filter(({ rect }) => linked.some(box => pointIn(box, rect.left + rect.width / 2, rect.top + rect.height / 2)));
  const matches = [];
  for (let start = 0; start < nearby.length; start++) {
    if (!nearby[start].item.str.trim()) continue;
    let text = '';
    for (let end = start; end < nearby.length; end++) {
      const { item } = nearby[end];
      text += item.str + (item.hasEOL ? ' ' : '');
      const normalized = normalizedText(text);
      if (normalized === expected) {
        matches.push(nearby.slice(start, end + 1).filter(part => part.item.str.trim()).map(part => part.rect));
        break;
      }
      if (!expected.startsWith(normalized)) break;
    }
  }
  return matches.length === 1 ? matches[0] : [];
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
  const fragments = text.items.filter(item => item.str && item.width > 0).map(item => ({ item, rect: pdfItemRect(viewport, item, text.styles) }));
  const verified = areas.filter(area => {
    if (area.target.matchString) area.rects = literalRects(area.target.value, fragments, area.rects);
    return area.rects.length > 0;
  });
  for (const area of verified) {
    area.bounds = union(area.rects);
    if (area.target.type === 'image') continue;
    const item = fragments.find(({ item, rect }) => item.str.trim() &&
      area.rects.some(box => pointIn(box, rect.left + rect.width / 2, rect.top + rect.height / 2)))?.item;
    area.font = item ? { size: Math.hypot(item.transform[2], item.transform[3]), family: text.styles[item.fontName]?.fontFamily } : null;
  }
  return verified;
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
      for (const entry of entries) if (entry.isIntersecting) {
        this.draw(entry.target);
        this.redraw(entry.target);
      }
    }, { root: viewport, rootMargin: '350px' });
    viewport.addEventListener('scroll', () => this.updateCurrent(), { passive: true });
    viewport.addEventListener('wheel', event => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      const change = Math.max(-180, Math.min(180, event.deltaY * units));
      this.setZoom(this.zoom * Math.exp(-change * .0035), event);
    }, { passive: false });
    viewport.addEventListener('pointerdown', event => {
      if (!event.target.closest('.image-hit, .page-image-actions, .image-resize')) this.clearImageActions();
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
    clearTimeout(this.zoomTimer);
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
      this.firstPageSize = { width, height };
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
      sheet.paintVersion = version;
      const current = this.callbacks.isCurrent(this.mapping);
      this.paintAreas(sheet, original, areas, current);
      if (current) this.pages.classList.remove('inactive-areas');
      this.callbacks.onRender?.(sheet, original, areas);
    } catch {
      if (version === this.version) sheet.setAttribute('aria-label', `Seite ${sheet.dataset.page} konnte nicht angezeigt werden`);
    }
  }

  async redraw(sheet) {
    if (sheet.paintVersion !== this.version || sheet.zoomDrawing) return;
    const canvas = sheet.querySelector('.page-paint');
    const width = Math.min(3200, Math.max(sheet.clientWidth, 650) * Math.min(devicePixelRatio || 1, 2));
    if (!canvas || width <= canvas.width * 1.15 && width >= canvas.width * .55) return;
    const version = this.version;
    sheet.zoomDrawing = true;
    try {
      const page = await this.document.getPage(Number(sheet.dataset.page));
      const viewport = page.getViewport({ scale: width / sheet.pageSize.width });
      const replacement = document.createElement('canvas');
      replacement.width = Math.ceil(viewport.width);
      replacement.height = Math.ceil(viewport.height);
      await page.render({ canvas: replacement, viewport, annotationMode: AnnotationMode.DISABLE }).promise;
      if (version !== this.version || !canvas.isConnected) return;
      replacement.className = 'page-paint';
      canvas.replaceWith(replacement);
    } catch {
      // The previous raster can still be displayed while the document changes.
    } finally {
      sheet.zoomDrawing = false;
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
      this.dragImage(handle, sheet, size, area, areas, event);
    });
    handle.addEventListener('keydown', event => {
      if (event.key === 'Escape') { this.cancelDrag(); this.clearImageActions(); }
      if (!this.callbacks.isCurrent(this.mapping)) return;
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        this.callbacks.onSelect(area.target);
        this.showImageActions(handle, sheet, size, area, true);
      }
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!Object.hasOwn(directions, event.key)) return;
      event.preventDefault();
      const [x, y] = directions[event.key];
      const step = event.shiftKey ? 10 : 2;
      this.callbacks.onMove(area.target, { dx: x * step, dy: y * step });
    });
  }

  imageGhost(sheet, size, rect) {
    const canvas = sheet.querySelector('.page-paint');
    const ghost = document.createElement('canvas');
    ghost.className = 'page-image-ghost';
    ghost.width = Math.max(1, Math.round(rect.width / size.width * canvas.width));
    ghost.height = Math.max(1, Math.round(rect.height / size.height * canvas.height));
    ghost.getContext('2d').drawImage(canvas, rect.left / size.width * canvas.width, rect.top / size.height * canvas.height,
      ghost.width, ghost.height, 0, 0, ghost.width, ghost.height);
    document.body.append(ghost);
    return ghost;
  }

  followPointer(handle, event, move, finish, clear) {
    handle.setPointerCapture(event.pointerId);
    const update = next => { if (next.pointerId === event.pointerId) move(next); };
    const release = next => {
      if (next.pointerId !== event.pointerId) return;
      clean();
      if (this.callbacks.isCurrent(this.mapping)) finish(next);
    };
    const clean = () => {
      handle.removeEventListener('pointermove', update);
      handle.removeEventListener('pointerup', release);
      handle.removeEventListener('lostpointercapture', clean);
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      this.drag = null;
      clear();
    };
    handle.addEventListener('pointermove', update);
    handle.addEventListener('pointerup', release);
    handle.addEventListener('lostpointercapture', clean);
    this.drag = clean;
  }

  dragImage(handle, sheet, size, area, areas, event) {
    const start = sheet.getBoundingClientRect();
    const rect = area.bounds;
    const grabX = ((event.clientX - start.left) / start.width * size.width - rect.left) / rect.width;
    const grabY = ((event.clientY - start.top) / start.height * size.height - rect.top) / rect.height;
    const origin = Number(sheet.dataset.page);
    let pointer = event;
    let ghost;
    let animation;
    let highlighted;
    let destination;
    let swap;
    const update = () => {
      const viewport = this.viewport.getBoundingClientRect();
      const under = pointIn({ left: viewport.left, top: viewport.top, width: viewport.width, height: viewport.height }, pointer.clientX, pointer.clientY)
        ? document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest('.pdf-sheet') : null;
      highlighted?.classList.remove('image-drop-page');
      highlighted = under && under !== sheet ? under : null;
      highlighted?.classList.add('image-drop-page');
      const page = under ?? sheet;
      const bounds = page.getBoundingClientRect();
      const pageSize = page.pageSize ?? this.firstPageSize;
      const point = pointerInPage(pointer, bounds, pageSize);
      const factor = Math.min(1, pageSize.width / rect.width, pageSize.height / rect.height);
      const width = rect.width * factor;
      const height = rect.height * factor;
      const x = Math.max(0, Math.min(pageSize.width - width, point.x - width * grabX));
      const y = Math.max(0, Math.min(pageSize.height - height, point.y - height * grabY));
      destination = under ? { page: Number(page.dataset.page), x, y, factor } : null;
      swap = under === sheet ? areas.find(candidate => candidate.target.type === 'image' && sameImageGrid(area.target, candidate.target) &&
        candidate.rects.some(box => pointIn(box, point.x, point.y))) : null;
      for (const button of sheet.querySelectorAll('.image-hit')) button.classList.toggle('drop-swap', button.dataset.target === swap?.target.key);
      const scale = bounds.width / pageSize.width;
      ghost.style.left = `${under ? bounds.left + x * scale : pointer.clientX - width * scale * grabX}px`;
      ghost.style.top = `${under ? bounds.top + y * scale : pointer.clientY - height * scale * grabY}px`;
      ghost.style.width = `${width * scale}px`;
      ghost.style.height = `${height * scale}px`;
    };
    const scroll = () => {
      const bounds = this.viewport.getBoundingClientRect();
      if (pointer.clientX >= bounds.left - 10 && pointer.clientX <= bounds.right + 10) {
        const margin = 68;
        const speed = pointer.clientY < bounds.top + margin ? Math.max(-30, (pointer.clientY - bounds.top - margin) * .38)
          : pointer.clientY > bounds.bottom - margin ? Math.min(30, (pointer.clientY - bounds.bottom + margin) * .38) : 0;
        const before = this.viewport.scrollTop;
        if (speed) this.viewport.scrollTop += speed;
        if (before !== this.viewport.scrollTop) update();
      }
      animation = requestAnimationFrame(scroll);
    };
    this.followPointer(handle, event, next => {
      pointer = next;
      if (!ghost && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 4) return;
      if (!ghost) {
        ghost = this.imageGhost(sheet, size, rect);
        handle.classList.add('dragging');
        animation = requestAnimationFrame(scroll);
      }
      update();
    }, () => {
      if (!ghost) this.showImageActions(handle, sheet, size, area);
      else if (destination?.page === origin) this.callbacks.onMove(area.target, { dx: destination.x - rect.left, dy: destination.y - rect.top, swap: swap?.target });
      else if (destination) this.callbacks.onMove(area.target, { destination, bounds: rect });
    }, () => {
      cancelAnimationFrame(animation);
      ghost?.remove();
      highlighted?.classList.remove('image-drop-page');
      handle.classList.remove('dragging');
      for (const button of sheet.querySelectorAll('.drop-swap')) button.classList.remove('drop-swap');
    });
  }

  clearImageActions() {
    this.imageActions?.remove();
    this.imageSizer?.remove();
    this.selectedImage?.classList.remove('selected-image');
    this.imageActions = null;
    this.imageSizer = null;
    this.selectedImage = null;
  }

  showImageActions(handle, sheet, size, area, focus = false) {
    this.clearImageActions();
    handle.classList.add('selected-image');
    this.selectedImage = handle;
    const grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'image-resize';
    grip.setAttribute('aria-label', 'Bildgröße ändern');
    grip.title = 'Bildgröße ändern';
    grip.style.left = percent((area.bounds.left + area.bounds.width) / size.width);
    grip.style.top = percent((area.bounds.top + area.bounds.height) / size.height);
    grip.addEventListener('pointerdown', event => this.resizeImage(grip, sheet, size, area, event));
    grip.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.cancelDrag();
      if (!this.callbacks.isCurrent(this.mapping) || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const grow = ['ArrowUp', 'ArrowRight'].includes(event.key);
      this.callbacks.onMove(area.target, { factor: grow ? 1.05 : 1 / 1.05 });
    });
    sheet.append(grip);
    this.imageSizer = grip;
    const actions = document.createElement('div');
    actions.className = 'page-image-actions';
    actions.style.left = percent(area.bounds.left / size.width);
    actions.style.top = percent(Math.max(0, area.bounds.top - 23) / size.height);
    if (area.target.sourceRange) {
      const replace = document.createElement('button');
      replace.type = 'button';
      replace.className = 'button';
      replace.textContent = 'Bild ersetzen';
      replace.addEventListener('click', () => {
        if (this.callbacks.isCurrent(this.mapping)) this.callbacks.onReplace(area.target);
      });
      actions.append(replace);
    }
    if (this.document?.numPages > 1) {
      const picker = document.createElement('select');
      picker.setAttribute('aria-label', 'Bild auf eine andere Seite verschieben');
      picker.append(new Option('Auf Seite …', ''));
      const original = Number(sheet.dataset.page);
      for (let page = 1; page <= this.document.numPages; page++) {
        if (page !== original) picker.append(new Option(`Seite ${page}`, String(page)));
      }
      picker.addEventListener('change', async () => {
        const page = Number(picker.value);
        if (!page || !this.callbacks.isCurrent(this.mapping)) return;
        const mapping = this.mapping;
        try {
          const pdfPage = await this.document.getPage(page);
          if (!this.callbacks.isCurrent(mapping)) return;
          const viewport = pdfPage.getViewport({ scale: 1 });
          const rect = area.bounds;
          const factor = Math.min(1, viewport.width / rect.width, viewport.height / rect.height);
          const x = Math.max(0, Math.min(rect.left, viewport.width - rect.width * factor));
          const y = Math.max(0, Math.min(rect.top, viewport.height - rect.height * factor));
          this.callbacks.onMove(area.target, { destination: { page, x, y, factor }, bounds: rect });
        } catch {
          // Changing the document closes the page picker and its PDF.
        } finally {
          picker.value = '';
        }
      });
      actions.append(picker);
    }
    if (actions.children.length) sheet.append(actions);
    this.imageActions = actions;
    if (focus) grip.focus({ preventScroll: true });
  }

  resizeImage(grip, sheet, size, area, event) {
    if (event.button !== 0 || !this.callbacks.isCurrent(this.mapping)) return;
    event.preventDefault();
    this.cancelDrag();
    const rect = area.bounds;
    const from = pointerInPage(event, sheet.getBoundingClientRect(), size);
    const min = Math.min(1, 14 / Math.min(rect.width, rect.height));
    const max = Math.max(min, Math.min((size.width - rect.left) / rect.width, (size.height - rect.top) / rect.height));
    const ghost = this.imageGhost(sheet, size, rect);
    positionImageGhost(ghost, sheet.getBoundingClientRect(), size, rect);
    let factor = 1;
    this.followPointer(grip, event, pointer => {
      const bounds = sheet.getBoundingClientRect();
      const onto = pointerInPage(pointer, bounds, size);
      const change = ((onto.x - from.x) * rect.width + (onto.y - from.y) * rect.height) / (rect.width ** 2 + rect.height ** 2);
      factor = Math.max(min, Math.min(max, 1 + change));
      positionImageGhost(ghost, bounds, size, rect, factor);
    }, () => {
      if (Math.abs(factor - 1) > .005) this.callbacks.onMove(area.target, { factor });
    }, () => ghost.remove());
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

  async containsTarget(pdf, namespace, id, page) {
    if (!pdf) return false;
    const loading = openPdf(pdf);
    try {
      const document = await loading.promise;
      if (page > document.numPages || document.numPages !== this.document?.numPages) return false;
      const target = await document.getPage(page);
      return (await target.getAnnotations()).some(link => link.url === `${namespace}${id}`);
    } catch {
      return false;
    } finally {
      await loading.destroy().catch(() => {});
    }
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

  setZoom(value, pointer) {
    const next = Math.max(.4, Math.min(4, value));
    if (next === this.zoom) return;
    const viewport = this.viewport.getBoundingClientRect();
    const x = pointer?.clientX ?? viewport.left + viewport.width / 2;
    const y = pointer?.clientY ?? viewport.top + viewport.height / 2;
    const sheet = [...this.pages.children].find(page => {
      const bounds = page.getBoundingClientRect();
      return bounds.top <= y && y <= bounds.bottom;
    }) ?? this.pages.children[this.current - 1];
    const old = sheet?.getBoundingClientRect();
    this.cancelDrag();
    this.zoom = next;
    this.fit();
    if (old?.width && old.height) {
      const changed = sheet.getBoundingClientRect();
      this.viewport.scrollLeft += changed.left + (x - old.left) * changed.width / old.width - x;
      this.viewport.scrollTop += changed.top + (y - old.top) * changed.height / old.height - y;
    }
    this.callbacks.onZoom(next);
    this.updateCurrent();
    clearTimeout(this.zoomTimer);
    this.zoomTimer = setTimeout(() => {
      const visible = this.viewport.getBoundingClientRect();
      for (const page of this.pages.children) {
        const bounds = page.getBoundingClientRect();
        if (bounds.bottom > visible.top && bounds.top < visible.bottom) this.redraw(page);
      }
    }, 165);
  }

  jump(change) {
    const target = Math.max(1, Math.min(this.document?.numPages ?? 1, this.current + change));
    this.goTo(target);
  }

  goTo(page) {
    this.pages.children[page - 1]?.scrollIntoView({ block: 'start', inline: 'nearest' });
  }
}
