//! Cells, the 24 ways a piece can face, and dropping a piece into a box from above.
//! Coordinates: x across the box, y front to back, z up.

use std::collections::{HashMap, HashSet};

pub type Cell = [i32; 3];
pub type Mat = [[i32; 3]; 3];

pub const IDENT: Mat = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/// A quarter turn about the vertical (z) axis.
pub const SPIN: Mat = [[0, -1, 0], [1, 0, 0], [0, 0, 1]];
/// A quarter turn about the x axis: tips a piece forward onto its side.
pub const TIP: Mat = [[1, 0, 0], [0, 0, -1], [0, 1, 0]];

pub fn mul(a: &Mat, b: &Mat) -> Mat {
    let mut m = [[0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            m[i][j] = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    m
}

pub fn apply(m: &Mat, c: &Cell) -> Cell {
    [
        m[0][0] * c[0] + m[0][1] * c[1] + m[0][2] * c[2],
        m[1][0] * c[0] + m[1][1] * c[1] + m[1][2] * c[2],
        m[2][0] * c[0] + m[2][1] * c[1] + m[2][2] * c[2],
    ]
}

/// All 24 rotations of a cube, identity first.
pub fn rotations() -> Vec<Mat> {
    let mut out = vec![IDENT];
    let mut i = 0;
    while i < out.len() {
        for g in [SPIN, TIP] {
            let m = mul(&g, &out[i]);
            if !out.contains(&m) {
                out.push(m);
            }
        }
        i += 1;
    }
    out
}

/// Shifts cells so the smallest coordinate on each axis is 0, and sorts them.
pub fn normalize(cells: &[Cell]) -> Vec<Cell> {
    let mn = [0, 1, 2].map(|a| cells.iter().map(|c| c[a]).min().unwrap_or(0));
    let mut v: Vec<Cell> = cells.iter().map(|c| [c[0] - mn[0], c[1] - mn[1], c[2] - mn[2]]).collect();
    v.sort();
    v
}

pub fn extent(cells: &[Cell]) -> Cell {
    [0, 1, 2].map(|a| cells.iter().map(|c| c[a]).max().unwrap_or(0) + 1)
}

/// The different ways a shape can face. `spin[o]` and `tip[o]` give the orientation after a
/// quarter turn about the vertical axis or a tip forward. Orientation 0 is the shape as given.
#[derive(Clone, Debug)]
pub struct Orients {
    pub mats: Vec<Mat>,
    pub cells: Vec<Vec<Cell>>,
    pub spin: Vec<usize>,
    pub tip: Vec<usize>,
}

impl Orients {
    pub fn of(shape: &[Cell]) -> Orients {
        let base = normalize(shape);
        let mut mats = vec![];
        let mut cells: Vec<Vec<Cell>> = vec![];
        let mut index: HashMap<Vec<Cell>, usize> = HashMap::new();
        for m in rotations() {
            let c = normalize(&base.iter().map(|c| apply(&m, c)).collect::<Vec<_>>());
            if !index.contains_key(&c) {
                index.insert(c.clone(), cells.len());
                mats.push(m);
                cells.push(c);
            }
        }
        let turn = |g: &Mat, o: usize| -> usize {
            let c = normalize(&cells[o].iter().map(|c| apply(g, c)).collect::<Vec<_>>());
            index[&c]
        };
        let spin = (0..cells.len()).map(|o| turn(&SPIN, o)).collect();
        let tip = (0..cells.len()).map(|o| turn(&TIP, o)).collect();
        Orients { mats, cells, spin, tip }
    }

    /// Orientations reachable by spinning only (no tipping) from orientation 0.
    pub fn upright(&self) -> Vec<usize> {
        let mut v = vec![0];
        let mut o = self.spin[0];
        while o != 0 && !v.contains(&o) {
            v.push(o);
            o = self.spin[o];
        }
        v
    }
}

/// The box: which piece fills each cell (-1 for empty).
#[derive(Clone, Debug)]
pub struct Grid {
    pub dims: Cell,
    pub cells: Vec<i32>,
}

impl Grid {
    pub fn new(dims: Cell) -> Grid {
        Grid { dims, cells: vec![-1; (dims[0] * dims[1] * dims[2]) as usize] }
    }
    pub fn idx(&self, c: &Cell) -> Option<usize> {
        let d = self.dims;
        if c.iter().any(|&v| v < 0) || c[0] >= d[0] || c[1] >= d[1] || c[2] >= d[2] {
            return None;
        }
        Some(((c[2] * d[1] + c[1]) * d[0] + c[0]) as usize)
    }
    pub fn get(&self, c: &Cell) -> Option<i32> {
        self.idx(c).map(|i| self.cells[i])
    }
    /// Whether the shape fits with its corner at `at` (inside the box, nothing in the way).
    pub fn fits(&self, shape: &[Cell], at: &Cell) -> bool {
        shape.iter().all(|c| self.get(&[c[0] + at[0], c[1] + at[1], c[2] + at[2]]) == Some(-1))
    }
    pub fn put(&mut self, shape: &[Cell], at: &Cell, id: i32) {
        for c in shape {
            let i = self.idx(&[c[0] + at[0], c[1] + at[1], c[2] + at[2]]).expect("inside the box");
            self.cells[i] = id;
        }
    }
    pub fn clear(&mut self, id: i32) {
        for v in self.cells.iter_mut() {
            if *v == id {
                *v = -1;
            }
        }
    }
    /// Where a shape lands when dropped from above the box at column (x, y): it starts with
    /// its top level with the box's top and falls until something stops it. None if it can't
    /// go in there at all (too tall, off the edge, or blocked at the top).
    pub fn drop_z(&self, shape: &[Cell], x: i32, y: i32) -> Option<i32> {
        let e = extent(shape);
        if e[2] > self.dims[2] {
            return None;
        }
        let mut z = self.dims[2] - e[2];
        if !self.fits(shape, &[x, y, z]) {
            return None;
        }
        while z > 0 && self.fits(shape, &[x, y, z - 1]) {
            z -= 1;
        }
        Some(z)
    }
    pub fn full(&self) -> bool {
        self.cells.iter().all(|&v| v >= 0)
    }
}

/// Six neighbours of a cell.
pub fn neighbours(c: &Cell) -> [Cell; 6] {
    [
        [c[0] + 1, c[1], c[2]],
        [c[0] - 1, c[1], c[2]],
        [c[0], c[1] + 1, c[2]],
        [c[0], c[1] - 1, c[2]],
        [c[0], c[1], c[2] + 1],
        [c[0], c[1], c[2] - 1],
    ]
}

pub fn connected(cells: &[Cell]) -> bool {
    if cells.is_empty() {
        return false;
    }
    let set: HashSet<Cell> = cells.iter().copied().collect();
    let mut seen = HashSet::from([cells[0]]);
    let mut stack = vec![cells[0]];
    while let Some(c) = stack.pop() {
        for n in neighbours(&c) {
            if set.contains(&n) && seen.insert(n) {
                stack.push(n);
            }
        }
    }
    seen.len() == set.len()
}
