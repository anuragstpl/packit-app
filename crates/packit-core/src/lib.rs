//! Pack It 3D core: the levels (a box and the pieces that fill it exactly), the rules for
//! dropping pieces in, hints, stars, the daily box and the player's progress.
//!
//! Every level is made from its number, so it is the same on every phone. A level is made
//! by cutting the box into pieces, then checking that the pieces can really be dropped in
//! one by one from above to fill it; boxes that can't are cut again.
//!
//! Commands ([`Game::dispatch`]):
//! - `state` – next level, stars, hints left, the daily box
//! - `level {n}` – a [`Level`]: the box and the pieces, each in the way it starts in the tray
//! - `daily {date}` – today's box (date as YYYY-MM-DD, the phone's local date)
//! - `hint {n | date, placed}` – the next move towards a full box: take a piece out, or put
//!   one in (which piece, which way round, where)
//! - `finish {n | date, placed, undos}` – checks the box is exactly full, scores it, saves
//! - `solution {n | date}` – one way to fill the box (the title screen's demo, and tests)
//! - `add_hint` – a hint earned by watching a video
//! - `reset`

pub mod geom;
pub mod rng;

use geom::{connected, neighbours, normalize, Cell, Grid, Mat, Orients};
use rng::{seed_of, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

pub const START_HINTS: u32 = 3;
pub const MAX_HINTS: u32 = 9;

#[derive(Serialize, Clone, Debug)]
pub struct Orient {
    /// Rotation from the piece's own shape (rows of a 3×3 matrix, x/y/z with z up).
    pub m: Mat,
    /// Its cells, shifted so the lowest corner is at 0,0,0.
    pub cells: Vec<Cell>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Piece {
    pub id: usize,
    /// What it looks like: book, shoe, jar, toy, tiffin, bag, ball, sock…
    pub kind: String,
    pub color: String,
    pub size: usize,
    pub orients: Vec<Orient>,
    pub spin: Vec<usize>,
    pub tip: Vec<usize>,
    /// The way it faces in the tray.
    pub start: usize,
}

#[derive(Clone, Debug)]
struct Target {
    o: usize,
    at: Cell,
}

#[derive(Serialize, Clone, Debug)]
pub struct Level {
    /// Level number, or 0 for the daily box.
    pub n: u32,
    pub date: Option<String>,
    /// Width, depth, height.
    pub dims: Cell,
    /// tray, box, suitcase, boot, truck
    pub container: String,
    pub name: String,
    /// Whether pieces can be tipped over (from level 6).
    pub tip: bool,
    pub pieces: Vec<Piece>,
    #[serde(skip)]
    solution: Vec<Target>,
    #[serde(skip)]
    order: Vec<usize>,
}

/// A piece in the box: which piece, which way it faces, where its lowest corner is.
#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct Placed {
    pub id: usize,
    pub o: usize,
    pub at: Cell,
}

struct Tier {
    dims: &'static [Cell],
    container: &'static str,
    name: &'static str,
    min: usize,
    max: usize,
    tip: bool,
}

fn tier(n: u32) -> Tier {
    match n {
        0..=3 => Tier { dims: &[[3, 2, 1], [3, 3, 1], [4, 3, 1]], container: "tray", name: "Lunch tray", min: 2, max: 3, tip: false },
        4..=5 => Tier { dims: &[[3, 2, 2], [3, 3, 2]], container: "box", name: "Parcel", min: 2, max: 4, tip: false },
        6..=12 => Tier { dims: &[[3, 2, 2], [3, 3, 2], [4, 2, 2]], container: "box", name: "Parcel", min: 2, max: 4, tip: true },
        13..=25 => Tier { dims: &[[4, 3, 2], [3, 3, 3], [4, 4, 2]], container: "suitcase", name: "Suitcase", min: 3, max: 4, tip: true },
        26..=50 => Tier { dims: &[[4, 3, 3], [5, 3, 2], [4, 4, 2], [5, 4, 2]], container: "boot", name: "Car boot", min: 3, max: 5, tip: true },
        _ => Tier { dims: &[[4, 4, 3], [5, 3, 3], [5, 4, 2], [5, 4, 3]], container: "truck", name: "Moving truck", min: 3, max: 5, tip: true },
    }
}

const COLORS: [&str; 12] = [
    "#E4572E", "#F3A712", "#29BF12", "#2E86AB", "#A23B72", "#FF8C42", "#3DCCC7", "#8F5CD8", "#F25F5C", "#4F9D69", "#FFD23F", "#5B8DEF",
];

fn kind_for(size: usize, r: &mut Rng) -> &'static str {
    match size {
        1 => *r.pick(&["ball", "mug"]),
        2 => *r.pick(&["book", "sock", "phone"]),
        3 => *r.pick(&["shoe", "jar", "torch"]),
        4 => *r.pick(&["toy", "tiffin", "box"]),
        _ => *r.pick(&["bag", "pillow", "kit"]),
    }
}

/// Cuts the box into connected pieces, filling from the bottom up.
fn cut(dims: Cell, min: usize, max: usize, r: &mut Rng) -> Vec<Vec<Cell>> {
    let mut owner = Grid::new(dims);
    let mut pieces: Vec<Vec<Cell>> = vec![];
    loop {
        let free: Vec<Cell> = (0..dims[2])
            .flat_map(|z| (0..dims[1]).flat_map(move |y| (0..dims[0]).map(move |x| [x, y, z])))
            .filter(|c| owner.get(c) == Some(-1))
            .collect();
        let Some(low) = free.iter().map(|c| c[2]).min() else { break };
        let layer: Vec<Cell> = free.iter().filter(|c| c[2] == low).copied().collect();
        let start = *r.pick(&layer);
        let id = pieces.len() as i32;
        let want = r.range(min as i64, max as i64) as usize;
        let mut cells = vec![start];
        owner.put(&[[0, 0, 0]], &start, id);
        while cells.len() < want {
            let mut cand: Vec<Cell> = cells
                .iter()
                .flat_map(neighbours)
                .filter(|n| owner.get(n) == Some(-1))
                .collect();
            cand.sort();
            cand.dedup();
            if cand.is_empty() {
                break;
            }
            // Mostly grow sideways, sometimes upwards, so pieces have some height to them.
            let flat: Vec<Cell> = cand.iter().filter(|c| c[2] == start[2]).copied().collect();
            let pick = if !flat.is_empty() && r.chance(0.7) { *r.pick(&flat) } else { *r.pick(&cand) };
            owner.put(&[[0, 0, 0]], &pick, id);
            cells.push(pick);
        }
        pieces.push(cells);
    }
    // Single cells join a small neighbouring piece where they can.
    let mut i = 0;
    while i < pieces.len() {
        if pieces[i].len() == 1 && pieces.len() > 2 {
            let c = pieces[i][0];
            let mut best: Option<usize> = None;
            for n in neighbours(&c) {
                if let Some(j) = owner.get(&n) {
                    let j = j as usize;
                    if j != i && pieces[j].len() < max && best.map_or(true, |b| pieces[j].len() < pieces[b].len()) {
                        best = Some(j);
                    }
                }
            }
            if let Some(j) = best {
                pieces[j].push(c);
                pieces.remove(i);
                // renumber owners
                owner = Grid::new(dims);
                for (k, p) in pieces.iter().enumerate() {
                    for c in p {
                        owner.put(&[[0, 0, 0]], c, k as i32);
                    }
                }
                i = 0;
                continue;
            }
        }
        i += 1;
    }
    pieces
}

/// An order in which the pieces can be dropped in from above so each lands where it belongs.
fn drop_order(dims: Cell, shapes: &[Vec<Cell>], targets: &[Target]) -> Option<Vec<usize>> {
    fn go(dims: Cell, shapes: &[Vec<Cell>], t: &[Target], mask: u32, grid: &mut Grid, order: &mut Vec<usize>, dead: &mut HashSet<u32>) -> bool {
        if order.len() == shapes.len() {
            return true;
        }
        if dead.contains(&mask) {
            return false;
        }
        for i in 0..shapes.len() {
            if mask & (1 << i) != 0 {
                continue;
            }
            if grid.drop_z(&shapes[i], t[i].at[0], t[i].at[1]) == Some(t[i].at[2]) {
                grid.put(&shapes[i], &t[i].at, i as i32);
                order.push(i);
                if go(dims, shapes, t, mask | (1 << i), grid, order, dead) {
                    return true;
                }
                order.pop();
                grid.clear(i as i32);
            }
        }
        dead.insert(mask);
        false
    }
    let mut grid = Grid::new(dims);
    let mut order = vec![];
    let mut dead = HashSet::new();
    go(dims, shapes, targets, 0, &mut grid, &mut order, &mut dead).then_some(order)
}

impl Level {
    pub fn make(n: u32, date: Option<&str>) -> Level {
        // The daily box plays like a mid-game level.
        let t = tier(if date.is_some() { 20 } else { n });
        let seed = match date {
            Some(d) => seed_of(&format!("daily:{d}")),
            None => seed_of(&format!("level:{n}")),
        };
        let mut r = Rng::new(seed);
        for attempt in 0..400 {
            // The first three levels step up in size; after that, any of the tier's sizes.
            let dims = if date.is_none() && (1..=3).contains(&n) && attempt < 200 { t.dims[(n - 1) as usize] } else { *r.pick(t.dims) };
            let cut = cut(dims, t.min, t.max, &mut r);
            if cut.len() < 2 || cut.len() > 16 || !cut.iter().all(|p| connected(p)) {
                continue;
            }
            let shapes: Vec<Vec<Cell>> = cut.iter().map(|p| normalize(p)).collect();
            let targets: Vec<Target> = cut
                .iter()
                .map(|p| Target { o: 0, at: [0, 1, 2].map(|a| p.iter().map(|c| c[a]).min().unwrap()) })
                .collect();
            let Some(order) = drop_order(dims, &shapes, &targets) else { continue };
            // Tray order is shuffled; each piece starts turned some way.
            let mut ids: Vec<usize> = (0..cut.len()).collect();
            r.shuffle(&mut ids);
            let mut colors: Vec<&str> = COLORS.to_vec();
            r.shuffle(&mut colors);
            let mut pieces = vec![];
            let mut solution = vec![Target { o: 0, at: [0, 0, 0] }; cut.len()];
            let mut remap = vec![0; cut.len()];
            for (new_id, &old) in ids.iter().enumerate() {
                remap[old] = new_id;
                let o = Orients::of(&shapes[old]);
                let choices = if t.tip { (0..o.cells.len()).collect::<Vec<_>>() } else { o.upright() };
                // Early levels: pieces start the right way round.
                let start = if n > 0 && n <= 2 && date.is_none() { 0 } else { *r.pick(&choices) };
                // A start that still fits in the box's height, where possible.
                let start = if geom::extent(&o.cells[start])[2] > dims[2] { 0 } else { start };
                pieces.push(Piece {
                    id: new_id,
                    kind: kind_for(shapes[old].len(), &mut r).to_string(),
                    color: colors[new_id % colors.len()].to_string(),
                    size: shapes[old].len(),
                    orients: o.cells.iter().zip(&o.mats).map(|(c, m)| Orient { m: *m, cells: c.clone() }).collect(),
                    spin: o.spin.clone(),
                    tip: o.tip.clone(),
                    start,
                });
                solution[new_id] = targets[old].clone();
            }
            let order = order.iter().map(|&i| remap[i]).collect();
            return Level {
                n,
                date: date.map(String::from),
                dims,
                container: t.container.into(),
                name: t.name.into(),
                tip: t.tip,
                pieces,
                solution,
                order,
            };
        }
        panic!("no level could be made for {n}");
    }

    fn shape(&self, id: usize, o: usize) -> Option<&Vec<Cell>> {
        self.pieces.get(id).and_then(|p| p.orients.get(o)).map(|o| &o.cells)
    }

    fn abs_cells(&self, p: &Placed) -> Option<Vec<Cell>> {
        let s = self.shape(p.id, p.o)?;
        let mut v: Vec<Cell> = s.iter().map(|c| [c[0] + p.at[0], c[1] + p.at[1], c[2] + p.at[2]]).collect();
        v.sort();
        Some(v)
    }

    fn target_cells(&self, id: usize) -> Vec<Cell> {
        self.abs_cells(&Placed { id, o: self.solution[id].o, at: self.solution[id].at }).unwrap()
    }

    /// Puts the placed pieces in a grid, checking they're real, inside and not overlapping.
    pub fn grid_of(&self, placed: &[Placed]) -> Result<Grid, String> {
        let mut g = Grid::new(self.dims);
        let mut seen = HashSet::new();
        for p in placed {
            if !seen.insert(p.id) {
                return Err("A piece is in the box twice".into());
            }
            let s = self.shape(p.id, p.o).ok_or("No such piece")?;
            if !g.fits(s, &p.at) {
                return Err("Pieces overlap or stick out of the box".into());
            }
            g.put(s, &p.at, p.id as i32);
        }
        Ok(g)
    }

    /// The next step towards a full box.
    pub fn hint(&self, placed: &[Placed]) -> Result<Value, String> {
        let grid = self.grid_of(placed)?;
        // Which solution spots are already taken by a matching piece (pieces with the same
        // shape can swap places).
        let mut used = vec![false; self.pieces.len()];
        let mut wrong = vec![];
        for p in placed {
            let cells = self.abs_cells(p).unwrap();
            let same = (0..self.pieces.len()).find(|&j| !used[j] && self.target_cells(j) == cells && self.pieces[j].size == self.pieces[p.id].size);
            match same {
                Some(j) => used[j] = true,
                None => wrong.push(p.clone()),
            }
        }
        let top = |ps: &[Placed]| ps.iter().max_by_key(|p| p.at[2] + geom::extent(self.shape(p.id, p.o).unwrap())[2]).cloned();
        if let Some(p) = top(&wrong) {
            return Ok(json!({"action": "remove", "id": p.id}));
        }
        let placed_ids: HashSet<usize> = placed.iter().map(|p| p.id).collect();
        for &spot in &self.order {
            if used[spot] {
                continue;
            }
            let cells = self.target_cells(spot);
            // Any piece still in the tray that can fill this spot, facing some way.
            for p in &self.pieces {
                if placed_ids.contains(&p.id) || p.size != cells.len() {
                    continue;
                }
                for (o, or) in p.orients.iter().enumerate() {
                    let at = [0, 1, 2].map(|a| cells.iter().map(|c| c[a]).min().unwrap());
                    let mut mine: Vec<Cell> = or.cells.iter().map(|c| [c[0] + at[0], c[1] + at[1], c[2] + at[2]]).collect();
                    mine.sort();
                    if mine == cells && grid.drop_z(&or.cells, at[0], at[1]) == Some(at[2]) {
                        return Ok(json!({"action": "place", "id": p.id, "o": o, "at": at}));
                    }
                }
            }
        }
        // The right pieces are in, but one is in the way of a spot below it.
        if let Some(p) = placed.last() {
            return Ok(json!({"action": "remove", "id": p.id}));
        }
        Err("No hint".into())
    }
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Save {
    pub version: u32,
    /// The next level to play (levels start at 1).
    pub level: u32,
    /// Stars for each finished level, level 1 first.
    pub stars: Vec<u8>,
    pub hints: u32,
    pub hints_given: bool,
    pub daily_last: String,
    pub daily_streak: u32,
    pub daily_best: u32,
    pub boxes: u32,
}

pub struct Game {
    pub save: Save,
    dirty: bool,
}

/// Days since 1970-01-01 for a YYYY-MM-DD date.
pub fn day_number(d: &str) -> Option<i64> {
    let mut it = d.split('-').map(|s| s.parse::<i64>());
    let (y, m, dd) = (it.next()?.ok()?, it.next()?.ok()?, it.next()?.ok()?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&dd) {
        return None;
    }
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + dd - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146097 + doe - 719468)
}

pub fn stars_for(undos: u32, hints: u32) -> u8 {
    if undos == 0 && hints == 0 {
        3
    } else if undos <= 3 && hints <= 1 {
        2
    } else {
        1
    }
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        if save.version == 0 {
            save.version = 1;
        }
        if save.level == 0 {
            save.level = 1;
        }
        if !save.hints_given {
            save.hints += START_HINTS;
            save.hints_given = true;
        }
        Game { save, dirty: false }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }

    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }

    fn level_from(&self, args: &Value) -> Result<Level, String> {
        if let Some(d) = args["date"].as_str() {
            day_number(d).ok_or("Bad date")?;
            return Ok(Level::make(0, Some(d)));
        }
        let n = args["n"].as_u64().ok_or("Which level?")? as u32;
        if n == 0 || n > self.save.level {
            return Err("That level isn't open yet".into());
        }
        Ok(Level::make(n, None))
    }

    fn state(&self) -> Value {
        let s = &self.save;
        json!({
            "level": s.level,
            "stars": s.stars.iter().map(|&x| x as u32).sum::<u32>(),
            "starsByLevel": s.stars,
            "hints": s.hints,
            "daily": {"last": s.daily_last, "streak": s.daily_streak, "best": s.daily_best},
            "boxes": s.boxes,
        })
    }

    pub fn dispatch(&mut self, cmd: &str, args: &Value) -> Result<Value, String> {
        match cmd {
            "state" => Ok(self.state()),
            "level" | "daily" => Ok(serde_json::to_value(self.level_from(args)?).unwrap()),
            "hint" => {
                if self.save.hints == 0 {
                    return Err("No hints left".into());
                }
                let lv = self.level_from(args)?;
                let placed: Vec<Placed> = serde_json::from_value(args["placed"].clone()).map_err(|_| "Bad pieces")?;
                let h = lv.hint(&placed)?;
                self.save.hints -= 1;
                self.dirty = true;
                Ok(json!({"hint": h, "hints": self.save.hints}))
            }
            "solution" => {
                let lv = self.level_from(args)?;
                let v: Vec<Placed> = lv.order.iter().map(|&i| Placed { id: i, o: lv.solution[i].o, at: lv.solution[i].at }).collect();
                Ok(serde_json::to_value(v).unwrap())
            }
            "add_hint" => {
                self.save.hints = (self.save.hints + 1).min(MAX_HINTS);
                self.dirty = true;
                Ok(json!({"hints": self.save.hints}))
            }
            "finish" => {
                let lv = self.level_from(args)?;
                let placed: Vec<Placed> = serde_json::from_value(args["placed"].clone()).map_err(|_| "Bad pieces")?;
                let g = lv.grid_of(&placed)?;
                if placed.len() != lv.pieces.len() || !g.full() {
                    return Err("The box isn't full yet".into());
                }
                let undos = args["undos"].as_u64().unwrap_or(0) as u32;
                let hints = args["hints"].as_u64().unwrap_or(0) as u32;
                let stars = stars_for(undos, hints);
                self.save.boxes += 1;
                let mut out = json!({"stars": stars});
                if let Some(d) = &lv.date {
                    let today = day_number(d).unwrap();
                    if self.save.daily_last != *d {
                        let last = day_number(&self.save.daily_last);
                        self.save.daily_streak = if last == Some(today - 1) { self.save.daily_streak + 1 } else { 1 };
                        self.save.daily_best = self.save.daily_best.max(self.save.daily_streak);
                        self.save.daily_last = d.clone();
                        // A day's box done: a free hint.
                        self.save.hints = (self.save.hints + 1).min(MAX_HINTS);
                        out["bonusHint"] = json!(true);
                    }
                    out["streak"] = json!(self.save.daily_streak);
                } else {
                    let i = (lv.n - 1) as usize;
                    if self.save.stars.len() <= i {
                        self.save.stars.resize(i + 1, 0);
                    }
                    let first = self.save.stars[i] == 0;
                    out["best"] = json!(stars > self.save.stars[i]);
                    self.save.stars[i] = self.save.stars[i].max(stars);
                    if lv.n == self.save.level {
                        self.save.level += 1;
                    }
                    out["first"] = json!(first);
                    out["next"] = json!(lv.n + 1);
                    // A new kind of container opens up.
                    let next = tier(lv.n + 1);
                    if tier(lv.n).container != next.container {
                        out["unlocked"] = json!(next.name);
                    }
                }
                self.dirty = true;
                out["state"] = self.state();
                Ok(out)
            }
            "reset" => {
                self.save = Save::default();
                *self = Game::load(None);
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solve(lv: &Level) -> Vec<Placed> {
        lv.order.iter().map(|&i| Placed { id: i, o: lv.solution[i].o, at: lv.solution[i].at }).collect()
    }

    #[test]
    fn rotations_are_the_24_of_a_cube() {
        let r = geom::rotations();
        assert_eq!(r.len(), 24);
        let set: HashSet<_> = r.iter().collect();
        assert_eq!(set.len(), 24);
    }

    #[test]
    fn a_straight_three_faces_three_ways() {
        let o = Orients::of(&[[0, 0, 0], [1, 0, 0], [2, 0, 0]]);
        assert_eq!(o.cells.len(), 3);
        assert_eq!(o.upright().len(), 2);
        // Spinning four times comes back round.
        let mut x = 0;
        for _ in 0..4 {
            x = o.spin[x];
        }
        assert_eq!(x, 0);
    }

    #[test]
    fn pieces_drop_until_they_land() {
        let mut g = Grid::new([3, 3, 3]);
        let flat = vec![[0, 0, 0], [1, 0, 0]];
        assert_eq!(g.drop_z(&flat, 0, 0), Some(0));
        g.put(&flat, &[0, 0, 0], 0);
        assert_eq!(g.drop_z(&flat, 0, 0), Some(1));
        assert_eq!(g.drop_z(&flat, 1, 0), Some(1));
        assert_eq!(g.drop_z(&flat, 2, 0), None, "sticks out of the box");
        assert_eq!(g.drop_z(&[[0, 0, 0], [0, 0, 1], [0, 0, 2], [0, 0, 3]], 2, 2), None, "too tall");
    }

    #[test]
    fn every_level_can_be_packed_and_is_the_same_each_time() {
        for n in 1..=120 {
            let lv = Level::make(n, None);
            let vol: usize = lv.pieces.iter().map(|p| p.size).sum();
            assert_eq!(vol as i32, lv.dims[0] * lv.dims[1] * lv.dims[2], "level {n} fills the box");
            let placed = solve(&lv);
            let g = lv.grid_of(&placed).unwrap();
            assert!(g.full(), "level {n}");
            // Dropping in order really lands each piece in its spot.
            let mut g = Grid::new(lv.dims);
            for p in &placed {
                let s = &lv.pieces[p.id].orients[p.o].cells;
                assert_eq!(g.drop_z(s, p.at[0], p.at[1]), Some(p.at[2]), "level {n} piece {}", p.id);
                g.put(s, &p.at, p.id as i32);
            }
            let again = Level::make(n, None);
            assert_eq!(serde_json::to_string(&lv).unwrap(), serde_json::to_string(&again).unwrap());
            if !lv.tip {
                for p in &lv.pieces {
                    assert!(Orients::of(&p.orients[0].cells).upright().contains(&p.start));
                }
            }
        }
    }

    #[test]
    fn levels_get_bigger() {
        let vol = |n| {
            let d = Level::make(n, None).dims;
            d[0] * d[1] * d[2]
        };
        assert!(vol(1) <= 12);
        assert!(vol(60) >= 30);
        assert_eq!(Level::make(1, None).container, "tray");
        assert_eq!(Level::make(70, None).container, "truck");
    }

    #[test]
    fn hints_lead_to_a_full_box() {
        for n in [1, 7, 15, 30, 55] {
            let lv = Level::make(n, None);
            let mut placed: Vec<Placed> = vec![];
            // Start with a wrong piece in, to be taken out again.
            let p0 = &lv.pieces[0];
            let wrong = (0..lv.dims[0]).flat_map(|x| (0..lv.dims[1]).map(move |y| (x, y))).find_map(|(x, y)| {
                let g = lv.grid_of(&[]).unwrap();
                let z = g.drop_z(&p0.orients[p0.start].cells, x, y)?;
                let pl = Placed { id: 0, o: p0.start, at: [x, y, z] };
                (lv.abs_cells(&pl).unwrap() != lv.target_cells(0)).then_some(pl)
            });
            if let Some(w) = wrong {
                placed.push(w);
            }
            for _ in 0..60 {
                if placed.len() == lv.pieces.len() && lv.grid_of(&placed).unwrap().full() {
                    break;
                }
                let h = lv.hint(&placed).unwrap();
                let id = h["id"].as_u64().unwrap() as usize;
                if h["action"] == "remove" {
                    placed.retain(|p| p.id != id);
                } else {
                    let at: Cell = serde_json::from_value(h["at"].clone()).unwrap();
                    placed.push(Placed { id, o: h["o"].as_u64().unwrap() as usize, at });
                }
            }
            assert!(lv.grid_of(&placed).unwrap().full(), "level {n}");
        }
    }

    #[test]
    fn finishing_scores_and_opens_the_next_level() {
        let mut g = Game::load(None);
        assert_eq!(g.save.hints, START_HINTS);
        let lv = Level::make(1, None);
        let placed = serde_json::to_value(solve(&lv)).unwrap();
        assert!(g.dispatch("level", &json!({"n": 2})).is_err(), "not open yet");
        let r = g.dispatch("finish", &json!({"n": 1, "placed": placed, "undos": 0})).unwrap();
        assert_eq!(r["stars"], 3);
        assert_eq!(g.save.level, 2);
        assert!(g.take_dirty());
        // Half a box doesn't count.
        let lv2 = Level::make(2, None);
        let half = serde_json::to_value(&solve(&lv2)[..1]).unwrap();
        assert!(g.dispatch("finish", &json!({"n": 2, "placed": half})).is_err());
        // Overlapping pieces don't either.
        let mut bad = solve(&lv2);
        bad[1].at = bad[0].at;
        bad[1].o = bad[0].o;
        assert!(g.dispatch("finish", &json!({"n": 2, "placed": bad})).is_err());
        // Saved and loaded again.
        let g2 = Game::load(Some(&g.to_json()));
        assert_eq!(g2.save.level, 2);
        assert_eq!(g2.save.stars, vec![3]);
        assert_eq!(g2.save.hints, START_HINTS);
    }

    #[test]
    fn daily_boxes_build_a_streak() {
        let mut g = Game::load(None);
        for (d, want) in [("2026-12-30", 1), ("2026-12-31", 2), ("2027-01-01", 3), ("2027-01-03", 1)] {
            let lv = Level::make(0, Some(d));
            let placed = serde_json::to_value(solve(&lv)).unwrap();
            let r = g.dispatch("finish", &json!({"date": d, "placed": placed})).unwrap();
            assert_eq!(r["streak"], want, "{d}");
        }
        assert_eq!(g.save.daily_best, 3);
        assert_eq!(day_number("1970-01-02"), Some(1));
        assert_eq!(day_number("2027-03-01").unwrap() - day_number("2027-02-28").unwrap(), 1);
    }

    #[test]
    fn hints_are_used_up_and_earned() {
        let mut g = Game::load(None);
        for _ in 0..START_HINTS {
            g.dispatch("hint", &json!({"n": 1, "placed": []})).unwrap();
        }
        assert!(g.dispatch("hint", &json!({"n": 1, "placed": []})).is_err());
        g.dispatch("add_hint", &json!({})).unwrap();
        assert_eq!(g.save.hints, 1);
    }
}
