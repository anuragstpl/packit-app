// The 3D view: the box on a table at the top, the pieces still to pack in a tray view at the
// bottom (drawn with its own camera into the lower part of the same canvas), dragging pieces
// from the tray into the box with a landing preview, drops, lifting pieces out, hints, and
// the box closing when it's full.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { extent, Grid, type Cell, type LevelDef, type PieceDef, type Placed } from "./model";

// Core space is x across, y front to back, z up; three.js is y up. Cells map (x, y, z) -> (x, z, y).
const P = (c: Cell): THREE.Vector3 => new THREE.Vector3(c[0], c[2], c[1]);

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Rotation for an orientation, in three.js space. */
function quatOf(m: number[][]): THREE.Quaternion {
  // M3 = P M P with P swapping y and z.
  const r = [
    [m[0][0], m[0][2], m[0][1]],
    [m[2][0], m[2][2], m[2][1]],
    [m[1][0], m[1][2], m[1][1]],
  ];
  const m4 = new THREE.Matrix4().set(r[0][0], r[0][1], r[0][2], 0, r[1][0], r[1][1], r[1][2], 0, r[2][0], r[2][1], r[2][2], 0, 0, 0, 0, 1);
  return new THREE.Quaternion().setFromRotationMatrix(m4);
}

// ---- materials ---------------------------------------------------------------------------

const patternCache = new Map<string, THREE.Texture>();
function pattern(kind: string): THREE.Texture | null {
  if (patternCache.has(kind)) return patternCache.get(kind)!;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 128, 128);
  const dark = "rgba(0,0,0,0.13)";
  const light = "rgba(255,255,255,0.0)";
  g.fillStyle = dark;
  g.strokeStyle = dark;
  switch (kind) {
    case "book":
      g.lineWidth = 4;
      for (let y = 20; y < 128; y += 18) g.strokeRect(10, y, 108, 1);
      g.fillRect(0, 0, 18, 128);
      break;
    case "sock":
    case "tiffin":
      for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 12);
      break;
    case "shoe":
    case "toy":
      for (let y = 16; y < 128; y += 32) for (let x = 16; x < 128; x += 32) (g.beginPath(), g.arc(x + ((y / 32) % 2) * 16, y, 7, 0, 7), g.fill());
      break;
    case "jar":
    case "mug":
      g.fillRect(0, 10, 128, 22);
      g.fillRect(0, 96, 128, 10);
      break;
    case "bag":
      for (let i = 0; i < 128; i += 32) (g.fillRect(i, 0, 14, 128), g.fillRect(0, i, 128, 14));
      break;
    case "box":
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.fillRect(52, 0, 24, 128);
      break;
    case "kit":
      g.fillStyle = "rgba(255,255,255,0.85)";
      g.fillRect(52, 28, 24, 72);
      g.fillRect(28, 52, 72, 24);
      break;
    case "torch":
      g.fillRect(0, 50, 128, 28);
      break;
    default:
      g.fillStyle = light;
  }
  // Soft edge shading so each cube face reads.
  const grad = g.createRadialGradient(64, 64, 30, 64, 64, 92);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.10)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  patternCache.set(kind, t);
  return t;
}

function cardTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? "rgba(120,80,30,0.10)" : "rgba(255,255,255,0.25)";
    g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1);
  }
  for (let x = 0; x < 256; x += 8) {
    g.fillStyle = "rgba(120,80,30,0.035)";
    g.fillRect(x, 0, 3, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function woodTexture(base: string, grain: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 140; i++) {
    const y = Math.random() * 512;
    g.strokeStyle = grain;
    g.globalAlpha = 0.05 + Math.random() * 0.08;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 4);
    g.stroke();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---- pieces ------------------------------------------------------------------------------

const cubeGeo = new RoundedBoxGeometry(0.94, 0.94, 0.94, 3, 0.13);

interface PieceView {
  def: PieceDef;
  o: number;
  /** Rotates about the piece's centre; holds the mesh. */
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  where: "tray" | "box" | "air";
  placed: Placed | null;
  slot: number;
  // animation
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  qFrom: THREE.Quaternion;
  qTo: THREE.Quaternion;
  qt: number;
  squash: number;
  pulse: number;
}

function pieceMesh(def: PieceDef): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } {
  const base = def.orients[0].cells;
  const e = P(extent(base)).multiplyScalar(0.5);
  const parts = base.map((c) => {
    const g = cubeGeo.clone();
    const p = P(c).addScalar(0.5).sub(e);
    g.translate(p.x, p.y, p.z);
    return g;
  });
  const geo = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  const glossy = def.kind === "phone" || def.kind === "jar" || def.kind === "ball";
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(def.color),
    map: pattern(def.kind),
    roughness: glossy ? 0.28 : def.kind === "pillow" || def.kind === "sock" ? 0.85 : 0.55,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, mat };
}

// ---- the scene ---------------------------------------------------------------------------

export interface SceneEvents {
  /** A piece landed in the box. */
  placed(p: Placed): void;
  /** A piece was lifted back out. */
  lifted(id: number): void;
  /** Tried to lift a piece with something on top. */
  blocked(): void;
  /** A piece was selected in the tray (or nothing). */
  selected(id: number | null): void;
}

export class PackScene {
  renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private trayScene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  private trayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -20, 20);
  private boxRoot = new THREE.Group();
  private lid: THREE.Object3D[] = [];
  private lidOpen: number[] = [];
  private lidAxis: Array<"x" | "z"> = [];
  private lidClose = 0;
  private pieces: PieceView[] = [];
  private ghost: THREE.Mesh | null = null;
  private ghostMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, roughness: 1 });
  private hintGhost: THREE.Mesh | null = null;
  private dust: Array<{ m: THREE.Mesh; v: THREE.Vector3; life: number }> = [];
  private confetti: THREE.InstancedMesh | null = null;
  private confettiV: Array<{ p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3 }> = [];
  private time = 0;
  grid: Grid;
  level!: LevelDef;
  private w = 1;
  private h = 1;
  private trayTop = 1; // px from top where the tray view starts
  private cols = 4;
  private rows = 1;
  private camTarget = new THREE.Vector3();
  private camDist = 10;
  private slotPx = 100;
  selected: PieceView | null = null;
  private drag: { pv: PieceView; startX: number; startY: number; moved: boolean; x: number; y: number } | null = null;
  private dropCell: Cell | null = null;
  locked = false;
  private ro: ResizeObserver;
  private ray = new THREE.Raycaster();
  private tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, -0.55, 0, "XYZ"));

  constructor(private canvas: HTMLCanvasElement, private ev: SceneEvents, private demo = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = env;
    this.trayScene.environment = env;
    this.scene.environmentIntensity = 0.55;
    this.trayScene.environmentIntensity = 0.75;
    this.grid = new Grid([1, 1, 1]);

    // Room
    this.scene.background = new THREE.Color("#F4E8D6");
    this.scene.fog = new THREE.Fog("#F4E8D6", 22, 48);
    const table = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64),
      new THREE.MeshStandardMaterial({ map: (() => { const t = woodTexture("#C99A6B", "#6E4526"); t.repeat.set(4, 4); return t; })(), roughness: 0.8 }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.18;
    table.receiveShadow = true;
    this.scene.add(table);
    this.scene.add(new THREE.HemisphereLight("#fff6e8", "#8a6a4a", 0.9));
    const sun = new THREE.DirectionalLight("#fff3e0", 2.2);
    sun.position.set(-5, 12, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -7;
    sun.shadow.camera.right = 7;
    sun.shadow.camera.top = 7;
    sun.shadow.camera.bottom = -7;
    sun.shadow.bias = -0.0008;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    this.scene.add(this.boxRoot);

    this.trayScene.add(new THREE.HemisphereLight("#ffffff", "#b08a68", 1.1));
    const tl = new THREE.DirectionalLight("#ffffff", 1.6);
    tl.position.set(-2, 4, 6);
    this.trayScene.add(tl);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    canvas.addEventListener("pointerdown", this.down);
    window.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up);
    window.addEventListener("pointercancel", this.up);
  }

  dispose(): void {
    this.ro.disconnect();
    this.canvas.removeEventListener("pointerdown", this.down);
    window.removeEventListener("pointermove", this.move);
    window.removeEventListener("pointerup", this.up);
    window.removeEventListener("pointercancel", this.up);
    this.renderer.dispose();
  }

  /** Height of the tray view in CSS px, from the bottom of the canvas. */
  trayHeight(): number {
    return this.h - this.trayTop;
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.renderer.setSize(this.w, this.h, false);
    this.layout();
  }

  // ---- level setup ----

  load(level: LevelDef, placed: Placed[] = []): void {
    this.level = level;
    this.grid = new Grid(level.dims);
    for (const pv of this.pieces) pv.pivot.removeFromParent();
    this.pieces = [];
    this.selected = null;
    this.locked = false;
    this.lidClose = 0;
    this.clearHint();
    this.buildBox(level);
    level.pieces.forEach((def, i) => {
      const { mesh, mat } = pieceMesh(def);
      const pivot = new THREE.Group();
      pivot.add(mesh);
      const pv: PieceView = {
        def, o: def.start, pivot, mesh, mat, where: "tray", placed: null, slot: i,
        from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, dur: 0.3,
        qFrom: new THREE.Quaternion(), qTo: new THREE.Quaternion(), qt: 1, squash: 0, pulse: 0,
      };
      pivot.quaternion.copy(this.trayQuat(pv));
      this.trayScene.add(pivot);
      this.pieces.push(pv);
    });
    for (const p of placed) {
      const pv = this.pieces[p.id];
      pv.o = p.o;
      this.putInBox(pv, p.at, false);
    }
    this.layout();
    this.layoutTray(true);
  }

  private buildBox(lv: LevelDef): void {
    this.boxRoot.clear();
    this.lid = [];
    this.lidAxis = [];
    this.lidOpen = [];
    const [W, D, H] = lv.dims;
    const style = {
      tray: { wall: "#B9783F", floor: "#E9D2B0", h: Math.min(H, 1) * 0.55, rough: 0.6 },
      box: { wall: "#C9A06B", floor: "#D9B98A", h: H + 0.04, rough: 0.9 },
      suitcase: { wall: "#2E7D7A", floor: "#3E4A63", h: H + 0.04, rough: 0.35 },
      boot: { wall: "#B8342B", floor: "#2F3138", h: H + 0.04, rough: 0.3 },
      truck: { wall: "#C3CEDA", floor: "#8A6B4A", h: H + 0.04, rough: 0.45 },
    }[lv.container];
    const t = 0.14;
    const wallMat = new THREE.MeshStandardMaterial({
      color: style.wall,
      roughness: style.rough,
      metalness: lv.container === "truck" ? 0.35 : 0,
      map: lv.container === "tray" ? woodTexture("#ffffff", "#7a5233") : lv.container === "box" ? cardTexture() : null,
    });
    const floorMat = new THREE.MeshStandardMaterial({ color: style.floor, roughness: 0.9 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.boxRoot) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const rb = (w: number, h: number, d: number, r = 0.05) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2));
    // floor
    add(rb(W + 2 * t, t, D + 2 * t, 0.04), wallMat, W / 2, -t / 2, D / 2);
    add(new THREE.BoxGeometry(W, 0.01, D), floorMat, W / 2, 0.006, D / 2);
    // walls
    const hh = style.h;
    add(rb(W + 2 * t, hh, t), wallMat, W / 2, hh / 2, -t / 2);
    add(rb(W + 2 * t, hh, t), wallMat, W / 2, hh / 2, D + t / 2);
    add(rb(t, hh, D), wallMat, -t / 2, hh / 2, D / 2);
    add(rb(t, hh, D), wallMat, W + t / 2, hh / 2, D / 2);
    // faint cell lines on the floor
    const pts: number[] = [];
    for (let x = 1; x < W; x++) pts.push(x, 0.015, 0, x, 0.015, D);
    for (let z = 1; z < D; z++) pts.push(0, 0.015, z, W, 0.015, z);
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12 }));
    this.boxRoot.add(lines);

    // Lids and flaps turn on a hinge; closed is 0, open is the angle given.
    const hinge = (x: number, y: number, z: number, child: THREE.Mesh, axis: "x" | "z", open: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.add(child);
      g.rotation[axis] = open;
      this.boxRoot.add(g);
      this.lid.push(g);
      this.lidAxis.push(axis);
      this.lidOpen.push(open);
    };
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    if (lv.container === "box") {
      // four cardboard flaps, folded open
      hinge(W / 2, hh + 0.09, D + t, part(rb(W + 2 * t, 0.05, (D + 2 * t) / 2, 0.02), wallMat, 0, 0, -(D + 2 * t) / 4), "x", 2.0);
      hinge(W / 2, hh + 0.09, -t, part(rb(W + 2 * t, 0.05, (D + 2 * t) / 2, 0.02), wallMat, 0, 0, (D + 2 * t) / 4), "x", -2.0);
      hinge(-t, hh + 0.03, D / 2, part(rb((W + 2 * t) / 2, 0.05, D, 0.02), wallMat, (W + 2 * t) / 4, 0, 0), "z", 2.1);
      hinge(W + t, hh + 0.03, D / 2, part(rb((W + 2 * t) / 2, 0.05, D, 0.02), wallMat, -(W + 2 * t) / 4, 0, 0), "z", -2.1);
    } else if (lv.container === "suitcase" || lv.container === "boot" || lv.container === "truck") {
      // a lid / hatch / door hinged at the back
      hinge(W / 2, hh, -t, part(rb(W + 2 * t, 0.22, D + 2 * t, 0.1), wallMat, 0, 0.11, (D + 2 * t) / 2), "x", -2.25);
      if (lv.container === "suitcase") {
        const hm = new THREE.MeshStandardMaterial({ color: "#222831", roughness: 0.4 });
        add(new THREE.TorusGeometry(0.32, 0.06, 10, 24, Math.PI), hm, W / 2, hh * 0.55, D + t + 0.02);
      }
      if (lv.container === "boot") {
        const bm = new THREE.MeshStandardMaterial({ color: "#26272c", roughness: 0.6 });
        add(rb(W + 2 * t + 0.3, 0.35, 0.35, 0.12), bm, W / 2, 0.15, D + t + 0.15);
        const lm = new THREE.MeshStandardMaterial({ color: "#ff5a4a", emissive: "#a01c10", emissiveIntensity: 0.6 });
        add(rb(0.35, 0.25, 0.08, 0.04), lm, -0.05, hh * 0.7, D + t + 0.04);
        add(rb(0.35, 0.25, 0.08, 0.04), lm, W + 0.05, hh * 0.7, D + t + 0.04);
      }
      if (lv.container === "truck") {
        const rib = new THREE.MeshStandardMaterial({ color: "#B6BEC7", metalness: 0.5, roughness: 0.35 });
        for (let x = 0.5; x < W; x += 1) add(new THREE.BoxGeometry(0.06, hh, 0.04), rib, x, hh / 2, -t - 0.02);
      }
    } else {
      // tray handles
      const hm = new THREE.MeshStandardMaterial({ color: "#8b5a2b", roughness: 0.5 });
      add(rb(0.18, 0.18, D * 0.5, 0.08), hm, -t - 0.12, hh * 0.7, D / 2);
      add(rb(0.18, 0.18, D * 0.5, 0.08), hm, W + t + 0.12, hh * 0.7, D / 2);
    }
    // centre the box on the table
    this.boxRoot.position.set(-W / 2, 0, -D / 2);
  }

  // ---- layout ----

  private layout(): void {
    if (!this.level) return;
    const n = this.pieces.length;
    this.cols = n <= 3 ? n : n <= 8 ? 4 : n <= 10 ? 5 : 6;
    this.rows = Math.max(1, Math.ceil(n / Math.max(1, this.cols)));
    const slotPx = Math.min(this.w / this.cols, (this.h * 0.36) / this.rows, 118);
    this.slotPx = slotPx;
    const trayH = this.demo ? 0 : slotPx * this.rows + 18;
    this.trayTop = this.h - trayH;
    // main camera frames the box in the space above the tray
    const [W, D, H] = this.level.dims;
    const mainH = this.trayTop;
    const aspect = this.w / mainH;
    this.camera.aspect = aspect;
    // Frame the container (with its open lid) in the space above the tray.
    const pts: THREE.Vector3[] = [];
    const lidUp = this.level.container === "tray" ? 0.3 : this.level.container === "box" ? H + 0.9 : H + D * 0.75;
    for (const x of [-W / 2 - 0.25, W / 2 + 0.25])
      for (const z of [-D / 2 - 0.25, D / 2 + 0.25]) {
        pts.push(new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x, H + 0.2, z));
      }
    pts.push(new THREE.Vector3(0, lidUp, -D / 2 - (this.level.container === "box" ? 0.6 : 0.3)));
    const dir = new THREE.Vector3(0, 1.55, 1.0).normalize();
    const target = new THREE.Vector3(0, H * 0.4, 0);
    let dist = 12;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const v = new THREE.Vector3();
    const want = this.demo ? 0.66 : 0.9;
    for (let it = 0; it < 4; it++) {
      this.camera.position.copy(target).addScaledVector(dir, dist);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
      this.camera.updateProjectionMatrix();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) {
        v.copy(p).project(this.camera);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      const halfH = Math.tan(fov / 2) * dist;
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
      // in the title the box sits a little high, leaving room for the card below
      const yAim = this.demo ? 0.3 : 0;
      target.addScaledVector(right, ((x0 + x1) / 2) * halfH * aspect).addScaledVector(up, ((y0 + y1) / 2 - yAim) * halfH);
      dist *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) / want;
    }
    this.camTarget.copy(target);
    this.camDist = dist;
    this.camera.position.copy(target).addScaledVector(dir, dist);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    (this.scene.fog as THREE.Fog).near = dist * 1.8;
    (this.scene.fog as THREE.Fog).far = dist * 4;
    // tray camera: one world unit per slot
    const tw = this.w / slotPx;
    const th = trayH / slotPx;
    this.trayCam.left = -tw / 2;
    this.trayCam.right = tw / 2;
    this.trayCam.top = th / 2;
    this.trayCam.bottom = -th / 2;
    this.trayCam.position.set(0, 0, 10);
    this.trayCam.lookAt(0, 0, 0);
    this.trayCam.updateProjectionMatrix();
    this.layoutTray(false);
  }

  private trayList(): PieceView[] {
    return this.pieces.filter((p) => p.where === "tray");
  }

  private slotPos(i: number): THREE.Vector3 {
    const m = Math.max(1, this.trayList().length);
    const r = Math.floor(i / this.cols);
    const inRow = Math.min(this.cols, m - r * this.cols);
    const c = i % this.cols;
    const th = this.trayCam.top - this.trayCam.bottom;
    const x = c - (inRow - 1) / 2;
    const y = th / 2 - 9 / this.slotPx - r - 0.5;
    return new THREE.Vector3(x, y, 0);
  }

  private traySlotScale(pv: PieceView): number {
    const e = extent(pv.def.orients[pv.o].cells);
    return 0.88 / Math.max(e[0], e[1], e[2], 1.5);
  }

  private trayQuat(pv: PieceView): THREE.Quaternion {
    return this.tilt.clone().multiply(quatOf(pv.def.orients[pv.o].m));
  }

  private layoutTray(snap: boolean): void {
    this.trayList().forEach((pv, i) => {
      pv.slot = i;
      if (this.drag?.pv === pv) return;
      const to = this.slotPos(i);
      if (snap) pv.pivot.position.copy(to);
      this.animTo(pv, to, snap ? 0 : 0.28);
      pv.pivot.scale.setScalar(this.traySlotScale(pv));
    });
  }

  private animTo(pv: PieceView, to: THREE.Vector3, dur: number): void {
    pv.from.copy(pv.pivot.position);
    pv.to.copy(to);
    pv.t = dur > 0 ? 0 : 1;
    pv.dur = Math.max(0.001, dur);
    if (dur === 0) pv.pivot.position.copy(to);
  }

  // ---- box positions ----

  /** World position of a piece's centre with its lowest corner at cell `at`. */
  private centreAt(pv: PieceView, at: Cell): THREE.Vector3 {
    const e = P(extent(pv.def.orients[pv.o].cells)).multiplyScalar(0.5);
    return P(at).add(e).add(this.boxRoot.position);
  }

  private putInBox(pv: PieceView, at: Cell, animate: boolean): void {
    const shape = pv.def.orients[pv.o].cells;
    this.grid.put(shape, at, pv.def.id);
    pv.placed = { id: pv.def.id, o: pv.o, at };
    pv.where = "box";
    this.scene.add(pv.pivot);
    pv.pivot.scale.setScalar(1);
    pv.pivot.quaternion.copy(quatOf(pv.def.orients[pv.o].m));
    pv.qt = 1;
    const to = this.centreAt(pv, at);
    if (animate) {
      pv.from.copy(pv.pivot.position);
      pv.to.copy(to);
      pv.t = 0;
      pv.dur = 0.16 + 0.05 * Math.max(0, pv.from.y - to.y);
    } else pv.pivot.position.copy(to);
  }

  // ---- input ----

  private pointerNdc(x: number, y: number, top: number, height: number): THREE.Vector2 {
    return new THREE.Vector2((x / this.w) * 2 - 1, -((y - top) / height) * 2 + 1);
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private trayHit(x: number, y: number): PieceView | null {
    if (y < this.trayTop) return null;
    const ndc = this.pointerNdc(x, y, this.trayTop, this.trayHeight());
    const wx = THREE.MathUtils.lerp(this.trayCam.left, this.trayCam.right, (ndc.x + 1) / 2);
    const wy = THREE.MathUtils.lerp(this.trayCam.bottom, this.trayCam.top, (ndc.y + 1) / 2);
    let best: PieceView | null = null;
    let bd = 0.62;
    for (const pv of this.trayList()) {
      const p = this.slotPos(pv.slot);
      const d = Math.hypot(p.x - wx, p.y - wy);
      if (d < bd) {
        bd = d;
        best = pv;
      }
    }
    return best;
  }

  private boxHit(x: number, y: number): PieceView | null {
    if (y >= this.trayTop) return null;
    this.ray.setFromCamera(this.pointerNdc(x, y, 0, this.trayTop), this.camera);
    const meshes = this.pieces.filter((p) => p.where === "box").map((p) => p.mesh);
    const hit = this.ray.intersectObjects(meshes, false)[0];
    return hit ? this.pieces.find((p) => p.mesh === hit.object) ?? null : null;
  }

  private down = (e: PointerEvent) => {
    if (this.locked) return;
    const { x, y } = this.local(e);
    const t = this.trayHit(x, y);
    if (t) {
      this.drag = { pv: t, startX: x, startY: y, moved: false, x, y };
      return;
    }
    const b = this.boxHit(x, y);
    if (b) this.liftOut(b);
  };

  private move = (e: PointerEvent) => {
    if (!this.drag) return;
    const { x, y } = this.local(e);
    const d = this.drag;
    d.x = x;
    d.y = y;
    if (!d.moved && Math.hypot(x - d.startX, y - d.startY) > 10) {
      d.moved = true;
      this.select(d.pv);
    }
    if (d.moved) this.follow(d.pv, x, y);
  };

  private up = () => {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.moved) {
      // tap: select, or turn it if already selected
      if (this.selected === d.pv) this.spin();
      else this.select(d.pv);
      return;
    }
    const cell = this.dropCell;
    this.dropCell = null;
    this.hideGhost();
    if (cell && d.y < this.trayTop) {
      this.putInBox(d.pv, cell, true);
      this.clearHint();
      this.selected = null;
      this.ev.selected(null);
      this.ev.placed({ id: d.pv.def.id, o: d.pv.o, at: cell });
      this.layoutTray(false);
    } else this.backToTray(d.pv);
  };

  /** Moves a dragged piece with the finger, above the box, with its landing preview. */
  private follow(pv: PieceView, x: number, y: number): void {
    const lift = 70; // keep it above the finger
    if (y - lift >= this.trayTop) {
      // still over the tray: it floats there under the finger
      if (pv.where !== "tray" && pv.where !== "air") return;
      if (pv.pivot.parent !== this.trayScene) {
        this.trayScene.add(pv.pivot);
        pv.pivot.quaternion.copy(this.trayQuat(pv));
        pv.pivot.scale.setScalar(this.traySlotScale(pv) * 1.25);
      }
      if (pv.where !== "tray") {
        pv.where = "tray";
        pv.mat.emissive.set("#3a2a10");
        this.layoutTray(false);
      }
      const ndc = this.pointerNdc(x, y - lift, this.trayTop, this.trayHeight());
      const wx = THREE.MathUtils.lerp(this.trayCam.left, this.trayCam.right, (ndc.x + 1) / 2);
      const wy = THREE.MathUtils.lerp(this.trayCam.bottom, this.trayCam.top, (ndc.y + 1) / 2);
      pv.pivot.position.set(wx, wy, 2);
      pv.t = 1;
      this.hideGhost();
      this.dropCell = null;
      return;
    }
    if (pv.pivot.parent !== this.scene) {
      this.scene.add(pv.pivot);
      pv.pivot.scale.setScalar(1);
      pv.pivot.quaternion.copy(quatOf(pv.def.orients[pv.o].m));
    }
    if (pv.where !== "air") {
      pv.where = "air";
      this.layoutTray(false);
    }
    const [W, D, H] = this.level.dims;
    this.ray.setFromCamera(this.pointerNdc(x, y - lift, 0, this.trayTop), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(H + 0.4));
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(plane, hit)) return;
    const shape = pv.def.orients[pv.o].cells;
    const e = extent(shape);
    const cx = hit.x - this.boxRoot.position.x;
    const cy = hit.z - this.boxRoot.position.z;
    // The nearest column (within a cell or so of the finger) where the piece can go in.
    const fx = cx - e[0] / 2;
    const fy = cy - e[1] / 2;
    let best: Cell | null = null;
    let bd = 1.6;
    if (e[0] <= W && e[1] <= D) {
      for (let x = 0; x <= W - e[0]; x++)
        for (let y = 0; y <= D - e[1]; y++) {
          const d = Math.hypot(x - fx, y - fy);
          if (d >= bd) continue;
          const z = this.grid.dropZ(shape, x, y);
          if (z !== null) {
            bd = d;
            best = [x, y, z];
          }
        }
    }
    const ax = best ? best[0] : clamp(Math.round(fx), 0, Math.max(0, W - e[0]));
    const ay = best ? best[1] : clamp(Math.round(fy), 0, Math.max(0, D - e[1]));
    // float above the box at that column
    const over = this.centreAt(pv, [ax, ay, H]);
    over.y += 0.35;
    pv.pivot.position.lerp(new THREE.Vector3(over.x * 0.6 + hit.x * 0.4, over.y, over.z * 0.6 + hit.z * 0.4), 0.55);
    pv.t = 1;
    this.dropCell = best;
    if (best) {
      pv.mat.emissive.set("#3a2a10");
      this.showGhost(pv, best, true);
    } else {
      pv.mat.emissive.set("#c0281c");
      this.hideGhost();
    }
  }

  private showGhost(pv: PieceView, at: Cell, ok: boolean): void {
    if (!this.ghost || this.ghost.userData.id !== pv.def.id) {
      this.hideGhost();
      this.ghost = new THREE.Mesh(pv.mesh.geometry, this.ghostMat);
      this.ghost.userData.id = pv.def.id;
      this.scene.add(this.ghost);
    }
    this.ghostMat.color.set(ok ? "#ffffff" : "#ff5a4a");
    this.ghostMat.opacity = 0.55;
    this.ghost.quaternion.copy(quatOf(pv.def.orients[pv.o].m));
    this.ghost.position.copy(this.centreAt(pv, at));
    this.ghost.scale.setScalar(1.01);
  }

  private hideGhost(): void {
    this.ghost?.removeFromParent();
    this.ghost = null;
  }

  private backToTray(pv: PieceView): void {
    if (pv.pivot.parent !== this.trayScene) {
      this.trayScene.add(pv.pivot);
      pv.pivot.position.set(this.slotPos(pv.slot).x, 3, 1);
    }
    pv.where = "tray";
    pv.pivot.quaternion.copy(this.trayQuat(pv));
    pv.pivot.scale.setScalar(this.traySlotScale(pv));
    this.layoutTray(false);
  }

  /** Lifts a piece back out of the box into the tray (unless something is on top of it). */
  lift(id: number): void {
    const pv = this.pieces[id];
    if (pv && pv.where === "box") this.liftOut(pv);
  }

  private liftOut(pv: PieceView): void {
    if (this.grid.covered(pv.def.id)) {
      pv.pulse = 1;
      this.ev.blocked();
      return;
    }
    this.grid.clear(pv.def.id);
    pv.placed = null;
    pv.where = "tray";
    this.trayScene.add(pv.pivot);
    pv.pivot.quaternion.copy(this.trayQuat(pv));
    pv.pivot.scale.setScalar(this.traySlotScale(pv));
    pv.pivot.position.set(0, 3, 1);
    this.ev.lifted(pv.def.id);
    this.layoutTray(false);
  }

  select(pv: PieceView | null): void {
    if (this.selected && this.selected !== pv) this.selected.mat.emissive.set(0x000000);
    this.selected = pv;
    if (pv) pv.mat.emissive.set("#3a2a10");
    this.ev.selected(pv ? pv.def.id : null);
  }

  selectId(id: number): void {
    const pv = this.pieces[id];
    if (pv && pv.where === "tray") this.select(pv);
  }

  /** Turns the selected piece a quarter turn about the vertical. */
  spin(): boolean {
    return this.turn((pv) => pv.def.spin[pv.o]);
  }

  /** Tips the selected piece forward onto its side. */
  tip(): boolean {
    return this.level.tip && this.turn((pv) => pv.def.tip[pv.o]);
  }

  setOrient(id: number, o: number): void {
    const pv = this.pieces[id];
    if (pv.where !== "tray") return;
    pv.o = o;
    pv.qFrom.copy(pv.pivot.quaternion);
    pv.qTo.copy(this.trayQuat(pv));
    pv.qt = 0;
    pv.pivot.scale.setScalar(this.traySlotScale(pv));
  }

  private turn(next: (pv: PieceView) => number): boolean {
    const pv = this.selected;
    if (!pv || pv.where !== "tray") return false;
    this.setOrient(pv.def.id, next(pv));
    return true;
  }

  // ---- hints ----

  showHint(id: number, action: "remove" | "place", o?: number, at?: Cell): void {
    this.clearHint();
    const pv = this.pieces[id];
    if (action === "remove") {
      pv.pulse = 2;
      return;
    }
    if (o === undefined || !at) return;
    this.setOrient(id, o);
    this.select(pv);
    pv.pulse = 2;
    const m = new THREE.Mesh(pv.mesh.geometry, new THREE.MeshStandardMaterial({ color: "#FFD23F", emissive: "#FFB400", emissiveIntensity: 0.5, transparent: true, opacity: 0.5, depthWrite: false }));
    m.quaternion.copy(quatOf(pv.def.orients[o].m));
    const save = pv.o;
    pv.o = o;
    m.position.copy(this.centreAt(pv, at));
    pv.o = save;
    m.userData.hint = true;
    this.scene.add(m);
    this.hintGhost = m;
  }

  clearHint(): void {
    this.hintGhost?.removeFromParent();
    this.hintGhost = null;
  }

  placedList(): Placed[] {
    return this.pieces.filter((p) => p.where === "box" && p.placed).map((p) => p.placed!);
  }

  /** Puts a piece straight into the box (demo and tests). */
  autoPlace(p: Placed): void {
    const pv = this.pieces[p.id];
    pv.o = p.o;
    if (pv.pivot.parent === this.trayScene) {
      this.scene.add(pv.pivot);
      pv.pivot.position.copy(this.centreAt(pv, [p.at[0], p.at[1], this.level.dims[2] + 2]));
    }
    this.putInBox(pv, p.at, true);
    this.layoutTray(false);
  }

  /** The box closes and confetti flies. */
  celebrate(): void {
    this.locked = true;
    this.lidClose = 0.0001;
    const n = 140;
    const geo = new THREE.PlaneGeometry(0.12, 0.2);
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 });
    this.confetti = new THREE.InstancedMesh(geo, mat, n);
    const cols = ["#E4572E", "#F3A712", "#29BF12", "#2E86AB", "#A23B72", "#FFD23F", "#3DCCC7"];
    this.confettiV = [];
    for (let i = 0; i < n; i++) {
      this.confetti.setColorAt(i, new THREE.Color(cols[i % cols.length]));
      const a = Math.random() * Math.PI * 2;
      const s = 3 + Math.random() * 4;
      this.confettiV.push({
        p: new THREE.Vector3(0, this.level.dims[2] + 0.5, 0),
        v: new THREE.Vector3(Math.cos(a) * s * 0.5, 6 + Math.random() * 5, Math.sin(a) * s * 0.5),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
        w: new THREE.Vector3(Math.random() * 8, Math.random() * 8, 0),
      });
    }
    this.scene.add(this.confetti);
  }

  private puff(at: THREE.Vector3): void {
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: "#fff8ec", transparent: true, opacity: 0.8 }));
      m.position.copy(at);
      const a = (i / 8) * Math.PI * 2;
      this.dust.push({ m, v: new THREE.Vector3(Math.cos(a) * 1.4, 0.3, Math.sin(a) * 1.4), life: 0.5 });
      this.scene.add(m);
    }
  }

  // ---- frame ----

  /** Advances animations; returns ids of pieces that just landed. */
  step(dt: number): number[] {
    this.time += dt;
    const landed: number[] = [];
    for (const pv of this.pieces) {
      if (pv.t < 1) {
        const was = pv.t;
        pv.t = Math.min(1, pv.t + dt / pv.dur);
        const k = pv.where === "box" ? pv.t * pv.t : ease(pv.t);
        pv.pivot.position.lerpVectors(pv.from, pv.to, k);
        if (pv.where === "box" && was < 1 && pv.t >= 1) {
          pv.squash = 1;
          landed.push(pv.def.id);
          const base = pv.pivot.position.clone();
          base.y -= P(extent(pv.def.orients[pv.o].cells)).y / 2;
          this.puff(base);
        }
      }
      if (pv.qt < 1) {
        pv.qt = Math.min(1, pv.qt + dt / 0.18);
        pv.pivot.quaternion.slerpQuaternions(pv.qFrom, pv.qTo, ease(pv.qt));
      }
      // squash on landing
      if (pv.squash > 0) {
        pv.squash = Math.max(0, pv.squash - dt * 5);
        const s = Math.sin(pv.squash * Math.PI) * 0.12;
        pv.mesh.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5);
      } else pv.mesh.scale.setScalar(1);
      // idle bob in the tray
      if (pv.where === "tray" && this.drag?.pv !== pv && pv.t >= 1) {
        const base = this.slotPos(pv.slot);
        const sel = this.selected === pv;
        pv.pivot.position.y = base.y + Math.sin(this.time * 2 + pv.slot) * 0.03 + (sel ? 0.08 : 0);
        pv.pivot.scale.setScalar(this.traySlotScale(pv) * (sel ? 1.12 : 1));
      }
      if (pv.pulse > 0) {
        pv.pulse = Math.max(0, pv.pulse - dt * 0.8);
        const s = 0.5 + 0.5 * Math.sin(this.time * 12);
        pv.mat.emissive.setRGB(0.35 * s * Math.min(1, pv.pulse), 0.18 * s * Math.min(1, pv.pulse), 0);
        if (pv.pulse === 0) pv.mat.emissive.set(this.selected === pv ? "#3a2a10" : 0x000000);
      }
    }
    if (this.hintGhost) (this.hintGhost.material as THREE.MeshStandardMaterial).opacity = 0.3 + 0.25 * Math.sin(this.time * 6);
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.life -= dt;
      d.m.position.addScaledVector(d.v, dt);
      d.v.multiplyScalar(0.9);
      (d.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, d.life * 1.6);
      d.m.scale.setScalar(1 + (0.5 - d.life) * 3);
      if (d.life <= 0) {
        d.m.removeFromParent();
        this.dust.splice(i, 1);
      }
    }
    // lid / flaps closing
    if (this.lidClose > 0 && this.lidClose < 1) {
      this.lidClose = Math.min(1, this.lidClose + dt / 0.7);
      const k = ease(this.lidClose);
      this.lid.forEach((g, i) => (g.rotation[this.lidAxis[i]] = this.lidOpen[i] * (1 - k)));
    }
    if (this.confetti) {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      this.confettiV.forEach((c, i) => {
        c.v.y -= 9 * dt;
        c.v.multiplyScalar(0.985);
        c.p.addScaledVector(c.v, dt);
        c.r.x += c.w.x * dt;
        c.r.y += c.w.y * dt;
        q.setFromEuler(c.r);
        m.compose(c.p, q, new THREE.Vector3(1, 1, 1));
        this.confetti!.setMatrixAt(i, m);
      });
      this.confetti.instanceMatrix.needsUpdate = true;
    }
    if (this.demo && this.level) {
      // slow turntable for the title screen; the box sits a little high so the title card fits below
      const a = Math.sin(this.time * 0.25) * 0.6;
      const dir = new THREE.Vector3(Math.sin(a) * 1.0, 1.55, Math.cos(a) * 1.0).normalize();
      this.camera.position.copy(this.camTarget).addScaledVector(dir, this.camDist);
      this.camera.lookAt(this.camTarget);
    }
    this.render();
    return landed;
  }

  render(): void {
    const r = this.renderer;
    if (this.demo) {
      r.setViewport(0, 0, this.w, this.h);
      r.setClearColor("#F4E8D6");
      r.clear();
      r.render(this.scene, this.camera);
      return;
    }
    r.setScissorTest(true);
    r.setViewport(0, this.h - this.trayTop, this.w, this.trayTop);
    r.setScissor(0, this.h - this.trayTop, this.w, this.trayTop);
    r.setClearColor("#F4E8D6");
    r.clear();
    r.render(this.scene, this.camera);
    const th = this.trayHeight();
    r.setViewport(0, 0, this.w, th);
    r.setScissor(0, 0, this.w, th);
    r.setClearColor("#EAD8BE");
    r.clear();
    r.render(this.trayScene, this.trayCam);
    r.setScissorTest(false);
  }
}
