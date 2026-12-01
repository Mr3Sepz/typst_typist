import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import PDFWorker from 'pdfjs-dist/build/pdf.worker.mjs?worker';

GlobalWorkerOptions.workerPort = new PDFWorker();

export class Preview {
  constructor(viewport, pages, onPage) {
    this.viewport = viewport;
    this.pages = pages;
    this.onPage = onPage;
    this.zoom = 1;
    this.version = 0;
    this.current = 1;
    this.observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) this.draw(entry.target);
    }, { root: viewport, rootMargin: '350px' });
    viewport.addEventListener('scroll', () => this.updateCurrent(), { passive: true });
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(viewport);
  }

  reset() {
    ++this.version;
    this.observer.disconnect();
    this.document = null;
    this.loading?.destroy().catch(() => {});
    this.loading = null;
    this.pages.replaceChildren();
    this.current = 1;
    this.onPage(0, 0);
  }

  async show(data) {
    const version = ++this.version;
    const loading = getDocument({ data: new Uint8Array(data), isEvalSupported: false, useSystemFonts: true });
    const old = this.loading;
    this.loading = loading;
    try {
      const document = await loading.promise;
      if (version !== this.version) return;
      const page = await document.getPage(1);
      if (version !== this.version) return;
      this.observer.disconnect();
      this.document = document;
      const { width, height } = page.getViewport({ scale: 1 });
      const count = document.numPages;
      const scroll = this.viewport.scrollTop;
      this.pages.replaceChildren(...Array.from({ length: count }, (_, index) => {
        const canvas = window.document.createElement('canvas');
        canvas.className = 'pdf-sheet';
        canvas.dataset.page = String(index + 1);
        canvas.style.aspectRatio = `${width}/${height}`;
        canvas.setAttribute('aria-label', `Seite ${index + 1}`);
        return canvas;
      }));
      this.fit();
      for (const canvas of this.pages.children) this.observer.observe(canvas);
      this.viewport.scrollTop = scroll;
      this.updateCurrent();
    } catch (error) {
      if (version === this.version) throw error;
    } finally {
      old?.destroy().catch(() => {});
    }
  }

  async draw(canvas) {
    if (!this.document || canvas.dataset.drawn) return;
    canvas.dataset.drawn = 'true';
    const version = this.version;
    try {
      const page = await this.document.getPage(Number(canvas.dataset.page));
      if (version !== this.version || !canvas.isConnected) return;
      const original = page.getViewport({ scale: 1 });
      const target = Math.min(2300, Math.max(canvas.clientWidth, 650) * Math.min(devicePixelRatio || 1, 2));
      const viewport = page.getViewport({ scale: target / original.width });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.aspectRatio = `${original.width}/${original.height}`;
      await page.render({ canvas, viewport }).promise;
    } catch (error) {
      if (version === this.version) {
        canvas.removeAttribute('data-drawn');
        canvas.setAttribute('aria-label', `Seite ${canvas.dataset.page} konnte nicht angezeigt werden`);
      }
    }
  }

  updateCurrent() {
    if (!this.document) return;
    const y = this.viewport.getBoundingClientRect().top + 52;
    const first = [...this.pages.children].find(canvas => canvas.getBoundingClientRect().bottom > y);
    this.current = Number(first?.dataset.page) || 1;
    this.onPage(this.current, this.document.numPages);
  }

  fit() {
    this.pages.style.setProperty('--sheet-width', `${Math.max(170, this.viewport.clientWidth - 48) * this.zoom}px`);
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
