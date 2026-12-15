import type { View } from './landLayer';

export interface NationLabel {
  name: string;
  /** Centre and size of the nation, in map cells. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Number of provinces, for scaling the small label. */
  size: number;
}

/**
 * Nation names as HTML over the map, so the text is re-rasterised by the browser at any zoom and
 * never blurry. Small names show when the map is zoomed far out; the nation under the pointer shows
 * its name large, bold and italic across its shape (semi-transparent), as in the hover look.
 */
export class NationLabels {
  readonly root: HTMLDivElement;
  private small: HTMLDivElement[] = [];
  private big: HTMLDivElement;
  private labels: NationLabel[] = [];
  private hover = -1;
  private view: View = { x: 0, y: 0, pxPerCell: 1 };
  private zoom = 1;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'nation-labels';
    this.big = document.createElement('div');
    this.big.className = 'nation-name-big';
    this.root.appendChild(this.big);
  }

  setNations(labels: NationLabel[]): void {
    this.labels = labels;
    while (this.small.length < labels.length) {
      const d = document.createElement('div');
      d.className = 'nation-name-small';
      this.root.appendChild(d);
      this.small.push(d);
    }
    this.small.forEach((d, i) => {
      d.textContent = labels[i]?.name ?? '';
      d.style.display = i < labels.length ? '' : 'none';
    });
    this.layout();
  }

  setHover(i: number): void {
    if (i === this.hover) return;
    this.hover = i;
    this.layout();
  }

  /** `zoom` is 1 when the whole map is fitted; small names show below `SHOW_BELOW`. */
  setView(v: View, zoom: number): void {
    this.view = v;
    this.zoom = zoom;
    this.layout();
  }

  private layout(): void {
    const { x, y, pxPerCell } = this.view;
    const showSmall = this.zoom < 2.2;
    this.labels.forEach((l, i) => {
      const d = this.small[i];
      if (!d) return;
      const px = x + l.cx * pxPerCell;
      const py = y + l.cy * pxPerCell;
      d.style.display = showSmall && i !== this.hover ? '' : 'none';
      d.style.transform = `translate(-50%, -50%) translate(${px}px, ${py}px)`;
      d.style.fontSize = `${Math.round(11 + Math.min(5, l.size / 4))}px`;
    });
    const h = this.labels[this.hover];
    if (!h) {
      this.big.style.display = 'none';
      return;
    }
    const wPx = h.w * pxPerCell;
    const hPx = h.h * pxPerCell;
    const letters = Math.max(3, h.name.length);
    const size = Math.max(14, Math.min((wPx * 0.9) / (letters * 0.72), hPx * 0.55));
    this.big.textContent = h.name.toUpperCase();
    this.big.style.display = 'block';
    this.big.style.fontSize = `${size}px`;
    this.big.style.transform = `translate(-50%, -50%) translate(${x + h.cx * pxPerCell}px, ${y + h.cy * pxPerCell}px)`;
  }
}
