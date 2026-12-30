// The level as the Rust core describes it, and a small copy of its box rules (fits, drop)
// so the landing preview can follow the finger without a round trip. The core checks the
// finished box again before it counts.

export type Cell = [number, number, number];

export interface Orient {
  m: number[][];
  cells: Cell[];
}

export interface PieceDef {
  id: number;
  kind: string;
  color: string;
  size: number;
  orients: Orient[];
  spin: number[];
  tip: number[];
  start: number;
}

export interface LevelDef {
  n: number;
  date: string | null;
  dims: Cell;
  container: "tray" | "box" | "suitcase" | "boot" | "truck";
  name: string;
  tip: boolean;
  pieces: PieceDef[];
}

export interface Placed {
  id: number;
  o: number;
  at: Cell;
}

export interface Hint {
  action: "remove" | "place";
  id: number;
  o?: number;
  at?: Cell;
}

export interface GameState {
  level: number;
  stars: number;
  starsByLevel: number[];
  hints: number;
  daily: { last: string; streak: number; best: number };
  boxes: number;
}

export function extent(cells: Cell[]): Cell {
  const e: Cell = [0, 0, 0];
  for (const c of cells) for (let a = 0; a < 3; a++) e[a] = Math.max(e[a], c[a] + 1);
  return e;
}

export class Grid {
  cells: Int16Array;
  constructor(public dims: Cell) {
    this.cells = new Int16Array(dims[0] * dims[1] * dims[2]).fill(-1);
  }
  idx(x: number, y: number, z: number): number {
    const [w, d, h] = this.dims;
    if (x < 0 || y < 0 || z < 0 || x >= w || y >= d || z >= h) return -1;
    return (z * d + y) * w + x;
  }
  get(x: number, y: number, z: number): number | null {
    const i = this.idx(x, y, z);
    return i < 0 ? null : this.cells[i];
  }
  fits(shape: Cell[], at: Cell): boolean {
    return shape.every((c) => this.get(c[0] + at[0], c[1] + at[1], c[2] + at[2]) === -1);
  }
  put(shape: Cell[], at: Cell, id: number): void {
    for (const c of shape) this.cells[this.idx(c[0] + at[0], c[1] + at[1], c[2] + at[2])] = id;
  }
  clear(id: number): void {
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === id) this.cells[i] = -1;
  }
  /** Where a shape lands when dropped from above at column (x, y), or null if it can't go in. */
  dropZ(shape: Cell[], x: number, y: number): number | null {
    const e = extent(shape);
    if (e[2] > this.dims[2]) return null;
    let z = this.dims[2] - e[2];
    if (!this.fits(shape, [x, y, z])) return null;
    while (z > 0 && this.fits(shape, [x, y, z - 1])) z--;
    return z;
  }
  full(): boolean {
    return this.cells.every((v) => v >= 0);
  }
  /** Whether anything sits on top of the piece (so it can't be lifted out). */
  covered(id: number): boolean {
    const [w, d, h] = this.dims;
    for (let z = 0; z < h - 1; z++)
      for (let y = 0; y < d; y++)
        for (let x = 0; x < w; x++) {
          if (this.get(x, y, z) !== id) continue;
          const above = this.get(x, y, z + 1);
          if (above !== null && above >= 0 && above !== id) return true;
        }
    return false;
  }
}
