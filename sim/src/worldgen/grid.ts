/** Helpers for row-major raster grids of cells. 4-connectivity throughout. */

export interface Dims {
  width: number;
  height: number;
}

export function neighbours4(index: number, { width, height }: Dims, out: number[]): number {
  const x = index % width;
  const y = (index - x) / width;
  let n = 0;
  if (y > 0) out[n++] = index - width;
  if (x > 0) out[n++] = index - 1;
  if (x < width - 1) out[n++] = index + 1;
  if (y < height - 1) out[n++] = index + width;
  return n;
}

/** Label connected components of cells where `inside[i]` is true. Others get -1. */
export function labelComponents(
  inside: readonly boolean[],
  dims: Dims,
): { labels: number[]; count: number; sizes: number[] } {
  const labels: number[] = new Array<number>(inside.length).fill(-1);
  const sizes: number[] = [];
  const nb: number[] = [0, 0, 0, 0];
  let count = 0;
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || labels[start] !== -1) continue;
    const stack = [start];
    labels[start] = count;
    let size = 0;
    while (stack.length > 0) {
      const cell = stack.pop() as number;
      size++;
      const n = neighbours4(cell, dims, nb);
      for (let k = 0; k < n; k++) {
        const next = nb[k] as number;
        if (inside[next] && labels[next] === -1) {
          labels[next] = count;
          stack.push(next);
        }
      }
    }
    sizes.push(size);
    count++;
  }
  return { labels, count, sizes };
}

/** Steps from each cell to the nearest cell where `source[i]` is true (BFS, 4-connected). */
export function distanceFrom(source: readonly boolean[], dims: Dims): number[] {
  const dist: number[] = new Array<number>(source.length).fill(-1);
  let frontier: number[] = [];
  for (let i = 0; i < source.length; i++) {
    if (source[i]) {
      dist[i] = 0;
      frontier.push(i);
    }
  }
  const nb: number[] = [0, 0, 0, 0];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const cell of frontier) {
      const n = neighbours4(cell, dims, nb);
      for (let k = 0; k < n; k++) {
        const c = nb[k] as number;
        if (dist[c] === -1) {
          dist[c] = (dist[cell] as number) + 1;
          next.push(c);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

/** Min-heap of (priority, item) pairs with deterministic tie-breaking on item. */
export class MinHeap {
  private priorities: number[] = [];
  private items: number[] = [];

  get size(): number {
    return this.items.length;
  }

  private less(i: number, j: number): boolean {
    const pi = this.priorities[i] as number;
    const pj = this.priorities[j] as number;
    return pi < pj || (pi === pj && (this.items[i] as number) < (this.items[j] as number));
  }

  private swap(i: number, j: number): void {
    [this.priorities[i], this.priorities[j]] = [
      this.priorities[j] as number,
      this.priorities[i] as number,
    ];
    [this.items[i], this.items[j]] = [this.items[j] as number, this.items[i] as number];
  }

  push(priority: number, item: number): void {
    this.priorities.push(priority);
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): { priority: number; item: number } | undefined {
    if (this.items.length === 0) return undefined;
    const top = { priority: this.priorities[0] as number, item: this.items[0] as number };
    const lastP = this.priorities.pop() as number;
    const lastI = this.items.pop() as number;
    if (this.items.length > 0) {
      this.priorities[0] = lastP;
      this.items[0] = lastI;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.less(l, m)) m = l;
        if (r < this.items.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
}
