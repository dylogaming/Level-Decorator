// Level Decorator web demo engine: the panel's /api in the browser, the snap math from ld_core.py (box and Smart face
// snapping, turn, flip), the level as three.js pieces, one undo stack. All math in Unreal space (cm, Z up);
// three.js gets (x, z, y) * 0.01, the same mapping the UE glTF exporter writes.
import * as THREE from "three";
import { GLTFLoader } from "./lib/GLTFLoader.js";

// ---------- Unreal-space vector math ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return mul(a, 1 / l); };
// rotations are [X, Y, Z] column vectors
const mv = (R, v) => add(add(mul(R[0], v[0]), mul(R[1], v[1])), mul(R[2], v[2]));
const mm = (A, B) => [mv(A, B[0]), mv(A, B[1]), mv(A, B[2])];
const tr = R => [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];
const rz = deg => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [[c, s, 0], [-s, c, 0], [0, 0, 1]]; };
const r3 = v => v.map(x => Math.round(x * 1000) / 1000);

const POINT_KEYS = ["X", "Y", "XY", "Z", "XZ", "YZ", "XYZ", "Back", "Left", "Right"];
const OFFSET_AXES = ["X", "Y", "Z", "Back", "XY", "XZ", "YZ", "XYZ"];
const GAP = 0.5;
const FACE_GAP = { Y: [0, GAP, 0], Left: [GAP, -GAP, 0], Right: [GAP, GAP, 0] };
const DEFAULTS = { debug: true, select_next: true, radius: 12.0, build_type: "", apply_to: "assets", center_z_bottom: true,
  snap_faces: true, bounds: false, bounds_opacity: 0.5, attach: true, delete_kids: true, ground: false };
const CHOICES = { build_type: ["", "Wall", "Wall-Filler", "Fence"], apply_to: ["assets", "actor", "both"] };
const TYPES = ["", "Wall", "Wall-Filler", "Fence"];
// Meshes list Smart filter, same words as ld_core.MESH_TYPES
const MESH_TYPES = [["Fences", /^(fence|gate|railing|handrail|guardrail|hedge|barrier)s?$/], ["Walls", /^(\w*wall|facade)s?$/],
  ["Pillars", /^(pillar|column|pole|post|beam)s?$/], ["Doors", /^(door|doorway|trapdoor)s?$/], ["Windows", /^(window|windowsill)s?$/],
  ["Stairs", /^(stair|staircase|stairway|step|ladder|ramp)s?$/], ["Roofs", /^(roof|rooftop|ceiling|chimney)s?$/],
  ["Paths", /^(\w*path|pathway|bridge|road|sidewalk)s?$/], ["Floors", /^(floor|flooring|ground|tile|platform)s?$/],
  ["Buildings", /^(house|building|tower|hut|cabin|barn|shed|stable|enclosure)s?$/],
  ["Nature", /^(tree|treestump|stump|rock|stone|boulder|cliff|bush|shrub|grass|flower|mushroom|plant|fern|log)s?$/]];
const PT_COLORS = { Z: 0x7cc0ff, XZ: 0xff8a7a, YZ: 0x6ee7a8, XYZ: 0xffd36b, Back: 0x2a6fd8, X: 0xd23c3c, Y: 0x1f9e5f, XY: 0xd08a10 };
const SEL_COLOR = 0xf59e0b, PREVIEW_COLOR = 0x4caf7d;
const LEVEL = "/Game/LevelDecorator/Demo/Maps/Demo.Demo:PersistentLevel.";

function meshType(path) {
  const name = path.split("/").pop().split(".")[0].replace(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase();
  const words = name.replace(/(?<![a-z])no[ _]\w+/g, "").match(/[a-z]+/g) || [];
  for (const [kind, rx] of MESH_TYPES) if (words.some(w => rx.test(w))) return kind;
  return "";
}

// ---------- snap frame (ld_core.Source) ----------
function source(p, snap, offsets) {
  const md = p.md, b = md.basis, sc = p.S;
  const ax = b.longy ? [Math.abs(sc[1]), Math.abs(sc[0]), Math.abs(sc[2])] : [Math.abs(sc[0]), Math.abs(sc[1]), Math.abs(sc[2])];
  const src = { p, md, longy: b.longy, yaw: b.yaw, shift: {}, snap: false,
    size: [b.s[0] * ax[0], b.s[1] * ax[1], b.s[2] * ax[2]],
    loc: add(p.L, mv(p.R, [b.o[0] * sc[0], b.o[1] * sc[1], b.o[2] * sc[2]])),
    R: mm(p.R, rz(b.yaw)) };
  if (snap) snapToFaces(src);
  const toC = rz(-b.yaw);
  for (const [key, axis] of OFFSET_AXES.map(k => [k, k]).concat([["Left", "X"], ["Right", "XY"]])) {
    const v = offsets[axis];
    if (v) src.shift[key] = add(src.shift[key] || [0, 0, 0], mv(toC, v));
  }
  return src;
}
const world = (src, c) => add(src.loc, mv(src.R, c));
function points(src) {
  const [L, D, H] = src.size;
  const base = { Back: [0, 0, 0], X: [L, 0, 0], Y: [0, D, 0], XY: [L, D, 0], Z: [0, 0, H], XZ: [L, 0, H], YZ: [0, D, H], XYZ: [L, D, H] };
  const out = {};
  for (const k in base) out[k] = add(base[k], src.shift[k] || [0, 0, 0]);
  return out;
}
function srcPoint(src, key) {
  const [L, D] = src.size;
  const base = { Left: [L, 0, 0], Right: [L, D, 0] }[key];
  return world(src, base ? add(base, src.shift[key] || [0, 0, 0]) : points(src)[key]);
}
function snapToFaces(src) {
  const s = src.md.basis.s;
  let [x0, x1, y0, y1] = src.md.faces;
  const fx = s[0] ? src.size[0] / s[0] : 1, fy = s[1] ? src.size[1] / s[1] : 1;
  x0 *= fx; x1 = x1 * fx - src.size[0]; y0 *= fy; y1 = y1 * fy - src.size[1];
  const T = { X: [x1, y0], Back: [x0, y0], Y: [x0, y1], Z: [x0, y0], XYZ: [x1, y1], XY: [x1, y1], XZ: [x1, y0], YZ: [x0, y1], Left: [x1, y0], Right: [x1, y1] };
  for (const k in T) if (T[k][0] || T[k][1]) src.shift[k] = add(src.shift[k] || [0, 0, 0], [T[k][0], T[k][1], 0]);
  const fz = s[2] ? src.size[2] / s[2] : 1;
  for (const k in src.md.ctops) {
    const dz = src.md.ctops[k] * fz - src.size[2];
    if (Math.abs(dz) > 0.01) src.shift[k] = add(src.shift[k] || [0, 0, 0], [0, 0, dz]);
  }
  src.snap = true;
}
function shifted(src, key, md) {
  let s = src.shift[key];
  if (src.snap) {
    const S = md.basis.s, [x0, x1, y0, y1] = md.faces;
    const T = { X: [-x0, -y0], Back: [S[0] - x1, -y0], Y: [-x0, -y0], Z: [-x0, -y0], XYZ: [-x0, -y0], XY: [-x0, -y0], XZ: [-x0, -y0],
      YZ: [-x0, -y0], Left: [y0, -x0], Right: [S[1] - y1, x0] }[key];
    if (T[0] || T[1]) s = add(s || [0, 0, 0], [T[0], T[1], 0]);
  }
  if (!s) return src;
  return Object.assign({}, src, { loc: world(src, s), shift: {} });
}
// ld_core.placement(): world transform of md snapped to src at key
function placement(src, key, md) {
  const { o, yaw, s: S } = md.basis, [L, D, H] = src.size;
  const T = { X: [[L, 0, 0], 0], Y: [[0, D, 0], 0], Z: [[0, 0, H], 0], XYZ: [[L, D, H], 0], XY: [[L, D, 0], 0], XZ: [[L, 0, H], 0],
    YZ: [[0, D, H], 0], Back: [[-S[0], 0, 0], 0], Left: [[L, 0, 0], 90], Right: [[L - S[1], D, 0], -90] }[key];
  if (!T) throw new Error("unknown point");
  const p = add(T[0], FACE_GAP[key] || [0, 0, 0]);
  const Rl = mm(rz(T[1]), rz(-yaw));
  return { L: world(src, add(p, mv(Rl, mul(o, -1)))), R: mm(src.R, Rl), S: [1, 1, 1] };
}
function turned(xf, pivot, src, deg) {
  if (!deg) return xf;
  const T = mm(src.R, mm(rz(deg), tr(src.R)));
  return { L: add(pivot, mv(T, sub(xf.L, pivot))), R: mm(T, xf.R), S: xf.S };
}
function pieceXf(src, key, md, flip, turn) {
  const hinge = srcPoint(src, key);
  let xf = placement(shifted(src, key, md), key, md);
  if (flip) {
    const c = mul(add(md.min, md.max), 0.5);
    xf = turned(xf, add(xf.L, mv(xf.R, [c[0] * xf.S[0], c[1] * xf.S[1], c[2] * xf.S[2]])), src, 180);
  }
  return turned(xf, hinge, src, turn);
}

// ---------- Drawing (ld_core.fence_line / run_pieces): any mesh laid end to end along a drawn line, on flat ground ----------
const FENCE_STRETCH = 0.10, RUN_MAX = 64;
const lineEnds = md => { const s = md.basis.s; return [[0, s[1] / 2], [s[0], s[1] / 2]]; };  // a non-fence's ends (the demo kit has no fences)
const lineSpan = md => { const [a, b] = lineEnds(md); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
// ld_core.fence_xf: start end on world point a, far end on b, stretched along its length to fit
function lineXf(md, a, b) {
  const { o, yaw } = md.basis, [[x0, y0], [x1, y1]] = lineEnds(md);
  const ex = x1 - x0, ey = y1 - y0, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], flat = Math.hypot(dx, dy);
  const run = Math.sqrt(Math.max(flat * flat + dz * dz - ey * ey, 1e-6)), k = run / ex;
  const pitch = Math.asin(Math.max(-1, Math.min(1, dz / run))), skew = Math.atan2(ey, run * Math.cos(pitch));
  const yw = Math.atan2(dy, dx) - skew, cy = Math.cos(yw), sy = Math.sin(yw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const Rw = [[cp * cy, cp * sy, sp], [-sy, cy, 0], [-sp * cy, -sp * sy, cp]];  // Unreal rotator (pitch, yaw): rows are its axes
  const toC = rz(-yaw);
  const f = local => { const c = mv(toC, sub(local, o)); return add(a, mv(Rw, [(c[0] - x0) * k, c[1] - y0, c[2]])); };
  const L = f([0, 0, 0]), ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(e => sub(f(e), L));
  const S = ax.map(len);
  return { L, R: ax.map((v, i) => mul(v, 1 / S[i])), S };
}
// ld_core.fence_choice: (mesh, count, stretch) whose stretch is closest to none; the first mesh wins ties
function lineChoice(mds, length) {
  let best = null;
  mds.forEach(m => {
    const span = lineSpan(m);
    if (span <= 1) return;
    const n = Math.max(1, Math.round(length / span)), k = length / (n * span), over = Math.abs(k - 1) > FENCE_STRETCH ? 1 : 0;
    if (!best || over < best.over || over === best.over && Math.abs(k - 1) < Math.abs(best.k - 1)) best = { m, n, k, over };
  });
  return best;
}
// ld_core.corner_reach: solid pieces at a corner reach on to its outside; a square corner butts
function cornerReach(pts, segs) {
  const out = segs.map(() => [0, 0]);
  for (let i = 1; i < segs.length; i++) {
    const c0 = segs[i - 1], c1 = segs[i];
    if (!c0 || !c1) continue;
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    const d = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
    const turn = Math.abs(((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
    if (turn < Math.PI / 180 || turn > 150 * Math.PI / 180) continue;
    const e = Math.max(c0.m.basis.s[1], c1.m.basis.s[1]) / 2 * Math.tan(turn / 2);
    out[i - 1][1] = e;
    out[i][0] = Math.abs(turn - Math.PI / 2) < Math.PI / 180 ? -e : e;
  }
  return out;
}
// ld_core.run_pieces on flat ground: [[md, xf]] along world points pts, each segment filled with the piece that fits best
function runPieces(mds, pts) {
  mds = mds.filter(m => lineSpan(m) > 1);
  if (!mds.length) throw new Error("Pick a mesh");
  const segs = pts.slice(1).map((b, i) => lineChoice(mds, Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1])));
  const reach = cornerReach(pts, segs), out = [];
  segs.forEach((c, i) => {
    const a = pts[i], b = pts[i + 1], flat = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!c || flat < 1e-6) return;
    const u = [(b[0] - a[0]) / flat, (b[1] - a[1]) / flat, 0], [r0, r1] = reach[i];
    const ps = [sub(a, mul(u, r0))];
    for (let j = 1; j < c.n; j++) ps.push(add(a, mul(sub(b, a), j / c.n)));
    ps.push(add(b, mul(u, r1)));
    for (let j = 1; j < ps.length; j++) out.push([c.m, lineXf(c.m, ps[j - 1], ps[j])]);
  });
  return out;
}
const isXY = q => Array.isArray(q) && q.length === 2 && q.every(v => typeof v === "number" && isFinite(v) && Math.abs(v) < 1e7);

// ---------- the prototype grid look (world aligned, like Unreal's MI_PrototypeGrid; a baked texture comes out flat) ----------
let GRID_TEX = null;
function gridTexture() {
  if (GRID_TEX) return GRID_TEX;
  const c = document.createElement("canvas"), n = 256;
  c.width = c.height = n;
  const g = c.getContext("2d");
  g.fillStyle = "#d2d2d2"; g.fillRect(0, 0, n, n);
  g.fillStyle = "#c6c6c6"; g.fillRect(0, 0, n / 2, n / 2); g.fillRect(n / 2, n / 2, n / 2, n / 2);
  g.strokeStyle = "#a6a6a6"; g.lineWidth = 3; g.strokeRect(0, 0, n, n);
  GRID_TEX = new THREE.CanvasTexture(c);
  GRID_TEX.wrapS = GRID_TEX.wrapT = THREE.RepeatWrapping;
  GRID_TEX.colorSpace = THREE.SRGBColorSpace;
  GRID_TEX.anisotropy = 8;
  return GRID_TEX;
}
export function gridMaterial(color, emissive) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 });
  if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = 0.55; }
  m.onBeforeCompile = sh => {
    sh.uniforms.gridMap = { value: gridTexture() };
    sh.vertexShader = "varying vec3 vGW; varying vec3 vGN;\n" + sh.vertexShader.replace("#include <worldpos_vertex>",
      "#include <worldpos_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGN = normalize(mat3(modelMatrix) * objectNormal);");
    sh.fragmentShader = "uniform sampler2D gridMap; varying vec3 vGW; varying vec3 vGN;\n" + sh.fragmentShader.replace("#include <map_fragment>",
      "vec3 gn = abs(normalize(vGN)); vec2 guv = gn.x > gn.y && gn.x > gn.z ? vGW.zy : (gn.y > gn.z ? vGW.xz : vGW.xy);\n diffuseColor *= texture2D(gridMap, guv);");
  };
  m.customProgramCacheKey = () => "ldgrid";
  return m;
}
const KIT_MAT = () => gridMaterial(0xffffff);

// ---------- three.js view of Unreal transforms ----------
const P = v => [v[0], v[2], v[1]];
function setMatrix(obj, xf) {
  const c0 = P(mul(xf.R[0], xf.S[0])), c1 = P(mul(xf.R[2], xf.S[2])), c2 = P(mul(xf.R[1], xf.S[1])), t = P(mul(xf.L, 0.01));
  obj.matrixAutoUpdate = false;
  obj.matrix.set(c0[0], c1[0], c2[0], t[0], c0[1], c1[1], c2[1], t[1], c0[2], c1[2], c2[2], t[2], 0, 0, 0, 1);
  obj.matrixWorldNeedsUpdate = true;
}
const toThree = v => new THREE.Vector3(v[0] * 0.01, v[2] * 0.01, v[1] * 0.01);

export class Engine {
  constructor(scene) {
    this.scene = scene;
    this.kit = new Map();      // mesh path -> {md, proto (three Object3D), edges}
    this.pieces = [];          // every selectable actor (level kit row and placed pieces)
    this.spawned = [];         // placed by the tool, index = Outliner id
    this.sel = [];
    this.picked = [];
    this.settings = Object.assign({}, DEFAULTS);
    this.offsets = {};         // mesh path -> {axis: [x, y, z]}
    this.tags = {};            // mesh path -> Build Type
    this.undoStack = []; this.redoStack = [];
    this.rev = 0; this.waiters = [];
    this.keys = { ctrl: false, alt: false };
    this.preview = null; this.previewPick = null; this.lastRoll = null;
    this.lines = new Map(); this.hidden = [];  // drawn lines: id -> {z, base, pieces}; built pieces hidden while a drag previews
    this.dots = new THREE.Group(); scene.add(this.dots);
    this.onChange = null;
  }

  async load(base) {
    const idx = await (await fetch(base + "actors.json")).json();
    const loader = new GLTFLoader();
    await Promise.all(idx.kit.map(async k => {
      const [md, gl] = await Promise.all([fetch(base + k.json).then(r => r.json()), loader.loadAsync(base + k.glb)]);
      const proto = gl.scene, edges = [];
      proto.updateMatrixWorld(true);
      proto.traverse(o => {
        if (o.isMesh) {
          o.castShadow = o.receiveShadow = true;
          o.material = KIT_MAT();
          edges.push({ geo: new THREE.EdgesGeometry(o.geometry, 25), matrix: o.matrixWorld.clone() });
        }
      });
      this.kit.set(md.path, { md, proto, edges });
    }));
    for (const a of idx.actors) {
      const k = this.kit.get(a.mesh);
      if (k) this.addPiece({ label: a.label, md: k.md, L: a.loc, R: [a.x, a.y, a.z], S: a.scale, tool: false });
    }
    return idx;
  }

  // ---------- pieces ----------
  uniqueLabel(name) {
    const used = new Set(this.pieces.filter(p => p.alive).map(p => p.label));
    if (!used.has(name)) return name;
    for (let n = 2; ; n++) if (!used.has(name + n)) return name + n;
  }
  makeObject(md, look) {
    const k = this.kit.get(md.path), g = k.proto.clone(true);
    const lines = new THREE.Group();
    for (const e of k.edges) {
      const l = new THREE.LineSegments(e.geo, new THREE.LineBasicMaterial({ color: look === "preview" ? PREVIEW_COLOR : SEL_COLOR, depthTest: false, transparent: true }));
      l.matrixAutoUpdate = false; l.matrix.copy(e.matrix); l.renderOrder = 5; l.raycast = () => {};
      lines.add(l);
    }
    lines.visible = look === "preview";
    g.add(lines);
    g.userData.lines = lines;
    if (look === "preview") {
      const pm = gridMaterial(0xc8f0d6, 0x1d5a3a);
      g.traverse(o => { if (o.isMesh) { o.material = pm; o.raycast = () => {}; } });
    }
    return g;
  }
  addPiece(o) {
    const p = Object.assign({ id: this.pieces.length, alive: true, base: null, from: null, tool: false }, o);
    p.label = this.uniqueLabel(p.label);
    p.path = LEVEL + p.label + "_" + p.id;
    p.obj = this.makeObject(p.md);
    p.obj.traverse(m => { if (m.isMesh) m.userData.piece = p; });
    setMatrix(p.obj, p);
    this.scene.add(p.obj);
    this.pieces.push(p);
    return p;
  }
  setAlive(p, on) {
    p.alive = on;
    if (on) this.scene.add(p.obj); else this.scene.remove(p.obj);
  }
  baseOf(p) { return p.base && p.base.alive ? p.base : null; }
  under(a, b) { for (let i = 0; i < 64 && a; i++) { if (a === b) return true; a = this.baseOf(a); } return false; }

  // ---------- selection, picks, change feed ----------
  setSelection(list) {
    this.sel = list.filter(p => p && p.alive);
    for (const p of this.pieces) p.obj.userData.lines.visible = this.sel.includes(p);
    this.drawDots();
    this.changed();
  }
  selectedMeshes() { return this.picked.map(p => this.kit.get(p)).filter(Boolean).map(k => k.md); }
  sourcePiece() { return this.sel.find(p => p.alive) || null; }
  source(p) {
    p = p || this.sourcePiece();
    return p ? source(p, this.settings.snap_faces, this.offsets[p.md.path] || {}) : null;
  }
  changed() {
    this.rev++;
    const w = this.waiters; this.waiters = [];
    for (const f of w) f();
    if (this.onChange) this.onChange();
  }
  waitChange(rev) {
    if (rev !== this.rev) return Promise.resolve({ rev: this.rev });
    return new Promise(res => {
      const done = () => { clearTimeout(t); res({ rev: this.rev }); };
      const t = setTimeout(() => { this.waiters = this.waiters.filter(f => f !== done); res({ rev: this.rev }); }, 15000);
      this.waiters.push(done);
    });
  }
  drawDots() {
    for (const c of this.dots.children) c.geometry.dispose();
    this.dots.clear();
    const src = this.settings.debug ? this.source() : null;
    if (!src) return;
    const r = this.settings.radius * 0.01, pts = points(src);
    for (const k in PT_COLORS) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: PT_COLORS[k], depthTest: false, transparent: true }));
      m.position.copy(toThree(world(src, pts[k])));
      m.renderOrder = 10; m.raycast = () => {};
      m.userData.key = k;
      this.dots.add(m);
    }
  }

  // ---------- undo ----------
  commit(name, doIt, undoIt) {
    doIt();
    this.undoStack.push({ name, doIt, undoIt });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.changed();
  }
  undo() {
    const t = this.undoStack.pop();
    if (!t) return false;
    this.clearPreview();
    t.undoIt(); this.redoStack.push(t); this.drawDots(); this.changed();
    return true;
  }
  redo() {
    const t = this.redoStack.pop();
    if (!t) return false;
    this.clearPreview();
    t.doIt(); this.undoStack.push(t); this.drawDots(); this.changed();
    return true;
  }

  // ---------- placing ----------
  roll() {
    const pool = this.selectedMeshes().filter(m => !this.settings.build_type || this.tags[m.path] === this.settings.build_type);
    if (!pool.length) throw new Error(this.settings.build_type ? "No selected asset tagged " + this.settings.build_type : "Select a valid asset");
    const rest = pool.length > 1 ? pool.filter(m => m !== this.lastRoll) : pool;
    this.lastRoll = rest[Math.floor(Math.random() * rest.length)];
    return this.lastRoll;
  }
  clearPreview() {
    if (this.preview) { this.scene.remove(this.preview); this.preview = null; }
  }
  place(key, preview, turn, flip) {
    const src = this.source();
    if (!src) return { ok: false, error: "Select a mesh" };
    let md;
    try {
      const pp = this.previewPick;
      md = pp && pp.key === key && pp.bt === this.settings.build_type && this.selectedMeshes().includes(pp.md) ? pp.md : this.roll();
    } catch (e) { this.clearPreview(); return { ok: false, error: e.message }; }
    const xf = pieceXf(src, key, md, !!flip, turn || 0);
    this.clearPreview();
    if (preview) {
      this.preview = this.makeObject(md, "preview");
      setMatrix(this.preview, xf);
      this.scene.add(this.preview);
      this.previewPick = { key, bt: this.settings.build_type, md };
      this.lastXf = { key, xf, md: md.path, turn: turn || 0, flip: !!flip };
      if (this.onChange) this.onChange();
      return { ok: true };
    }
    this.previewPick = null;
    const before = this.sel.slice(), on = src.p;
    let p = null;
    this.commit("Add " + key, () => {
      if (!p) {
        p = this.addPiece({ label: md.name, md, L: xf.L, R: xf.R, S: xf.S, tool: true, base: on, from: on });
        this.spawned.push(p);
      } else this.setAlive(p, true);
      if (this.settings.select_next) this.setSelection([p]); else this.drawDots();
    }, () => { this.setAlive(p, false); this.setSelection(before); });
    return { ok: true, name: p.label };
  }

  // ---------- Drawing (ld_core.fence_line, _lay, top_map) ----------
  unhideDrawn() {
    for (const p of this.hidden) p.obj.visible = true;
    this.hidden = [];
  }
  // preview or build [[md, xf]]; a build is one undo step and takes the place of replace's pieces; ln.pieces follows it
  lay(pieces, base, preview, label, replace, ln) {
    this.clearPreview();
    this.previewPick = null;
    if (preview) {
      const g = new THREE.Group();
      for (const [md, xf] of pieces) { const o = this.makeObject(md, "preview"); setMatrix(o, xf); g.add(o); }
      this.preview = g;
      this.scene.add(g);
      if (this.onChange) this.onChange();
      return { ok: true, count: pieces.length };
    }
    const before = this.sel.slice(), made = [];
    this.commit(label, () => {
      for (const p of replace) this.setAlive(p, false);
      if (!made.length) for (const [md, xf] of pieces) {
        const p = this.addPiece({ label: md.name, md, L: xf.L, R: xf.R, S: xf.S, tool: true, base, from: base });
        this.spawned.push(p);
        made.push(p);
      } else for (const p of made) this.setAlive(p, true);
      if (ln) ln.pieces = made;
      if (made.length && this.settings.select_next) this.setSelection([made[made.length - 1]]); else this.setSelection(this.sel.filter(p => p.alive));
    }, () => {
      for (const p of made) this.setAlive(p, false);
      for (const p of replace) this.setAlive(p, true);
      if (ln) ln.pieces = replace;
      this.setSelection(before.filter(p => p.alive));
    });
    return { ok: true, count: made.length };
  }
  fenceLine(pts, preview, line, hide) {
    const ln = line != null ? this.lines.get(line) : null;
    if (line != null && !ln) return { ok: false, error: "That line is gone" };
    const old = ln ? ln.pieces.filter(p => p.alive) : [];
    const src = ln ? null : this.source();
    const z = ln ? ln.z : src ? src.loc[2] : 0;
    let base = ln ? ln.base : src ? src.p : null;
    if (base && (!base.alive || old.includes(base))) base = null;
    if (preview && hide) {
      for (const p of old) if (!this.hidden.includes(p)) { p.obj.visible = false; this.hidden.push(p); }
    } else this.unhideDrawn();
    if (pts.length < 2) {
      if (preview) { this.clearPreview(); if (this.onChange) this.onChange(); return { ok: true, count: 0, line }; }
      if (old.length) this.lay([], null, false, "Drawing", old, ln);
      if (ln) ln.pts = pts.map(q => q.slice());
      return { ok: true, count: 0, line };
    }
    let pieces;
    try { pieces = runPieces(this.selectedMeshes(), pts.map(q => [q[0], q[1], z])); }
    catch (e) { this.clearPreview(); if (this.onChange) this.onChange(); return { ok: false, error: e.message }; }
    if (preview) return Object.assign(this.lay(pieces, base, true, "Drawing", []), { line });
    let l = ln;
    if (!l) { line = Math.max(0, ...this.lines.keys()) + 1; l = { z, base, pieces: [] }; this.lines.set(line, l); }
    l.pts = pts.map(q => q.slice());  // the map gets its lines back on reopen, to draw on from their ends
    return Object.assign(this.lay(pieces, base, false, "Drawing", old, l), { line });
  }
  topMap(radius, center) {
    const src = this.source();
    const c = center || (src ? [src.p.L[0], src.p.L[1]] : [0, 0]);
    if (radius <= 0) radius = src ? Math.max(1200, 3 * Math.max(src.size[0], src.size[1])) : 2000;
    const boxes = [], snaps = [];
    for (const p of this.pieces) {
      if (!p.alive) continue;
      const { min: a, max: b } = p.md;
      const pts = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]].map(([x, y]) => add(p.L, mv(p.R, [x * p.S[0], y * p.S[1], a[2] * p.S[2]])));
      const far = pts.map(q => Math.max(Math.abs(q[0] - c[0]), Math.abs(q[1] - c[1])));
      if (Math.min(...far) > radius * 1.5 || Math.max(...far) > radius * 6) continue;  // off the map, or bigger than it
      boxes.push({ p: pts.map(q => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]), fence: false, sel: !!(src && p === src.p) });
      // what a drawn point snaps to: its corners, and its ends and middle on the line Drawing lays
      const { o, yaw, s } = p.md.basis, Ry = rz(yaw);
      const mid = [0, s[0] / 2, s[0]].map(x => { const l = add(o, mv(Ry, [x, s[1] / 2, 0])); return add(p.L, mv(p.R, [l[0] * p.S[0], l[1] * p.S[1], l[2] * p.S[2]])); });
      pts.forEach(q => snaps.push([Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, 0]));
      mid.forEach(q => snaps.push([Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, 1]));  // 1: on the line Drawing lays
      if (boxes.length >= 400) break;
    }
    const fm = this.selectedMeshes();
    const lines = [...this.lines].filter(([, l]) => l.pts && l.pieces.some(p => p.alive)).map(([id, l]) => ({ id, pts: l.pts }));
    return { ok: true, center: c.map(v => Math.round(v * 10) / 10), radius, boxes, posts: [], snaps, lines,
      fences: fm.slice(0, 3).map(m => m.name), span: fm.length ? Math.round(lineSpan(fm[0]) * 100) / 100 : 0 };
  }

  // ---------- Outliner ----------
  row(p, sel) {
    const up = this.baseOf(p);
    return { me: p.path, up: up ? up.path : "", label: p.label, path: p.md.path, name: p.md.name, sel: sel.has(p) };
  }
  placed() {
    const sel = new Set(this.sel), out = [];
    this.spawned.forEach((p, i) => { if (p.alive) out.push(Object.assign(this.row(p, sel), { i, home: p.from && p.from.alive ? p.from.label : "" })); });
    return out.slice(-200);
  }
  parents() {
    const mine = new Set(this.spawned.filter(p => p.alive)), sel = new Set(this.sel), seen = new Set(), out = [];
    for (const p of this.spawned) {
      if (!p.alive) continue;
      let up = this.baseOf(p);
      while (up && !mine.has(up) && !seen.has(up)) { seen.add(up); out.push(this.row(up, sel)); up = this.baseOf(up); }
    }
    return out;
  }
  parentActor(path) {
    for (const p of this.spawned) {
      let up = p.alive ? this.baseOf(p) : null;
      for (let i = 0; i < 64 && up; i++) { if (up.path === path) return up; up = this.baseOf(up); }
    }
    throw new Error("not a parent of a placed piece");
  }
  spawnedAction(action, ids, paths, kids) {
    let live;
    if (ids == null && !(paths && paths.length)) { live = this.spawned.filter(p => p.alive); kids = false; }
    else live = (ids || []).map(i => this.spawned[i]).filter(p => p && p.alive).concat((paths || []).map(x => this.parentActor(x)));
    if (action === "select") {
      const before = this.sel.slice();
      this.commit("Select placed", () => this.setSelection(live), () => this.setSelection(before));
      return { ok: true, count: live.length };
    }
    if (action === "delete") {
      if (kids == null ? this.settings.delete_kids : kids) live = live.concat(this.spawned.filter(a => a.alive && !live.includes(a) && live.some(r => this.under(a, r))));
      const before = this.sel.slice(), loose = this.pieces.filter(k => k.alive && !live.includes(k) && live.includes(k.base)).map(k => [k, k.base]);
      this.commit("Delete placed", () => {
        for (const [k] of loose) k.base = null;
        for (const p of live) this.setAlive(p, false);
        this.setSelection(this.sel.filter(p => p.alive));
      }, () => {
        for (const p of live) this.setAlive(p, true);
        for (const [k, b] of loose) k.base = b;
        this.setSelection(before);
      });
      return { ok: true, count: live.length };
    }
    throw new Error("bad action");
  }
  attach(ids, parentPath, home) {
    const kids = ids.map(i => this.spawned[i]).filter(p => p && p.alive), was = kids.map(k => k.base);
    let to = null;
    if (!home && parentPath) { to = this.pieces.find(p => p.alive && p.path === parentPath); if (!to) throw new Error("not found"); }
    this.commit(home ? "Relink" : "Link", () => {
      for (const k of kids) {
        const t = home ? (k.from && k.from.alive ? k.from : null) : to;
        if (!t || !this.under(t, k)) k.base = t;
      }
    }, () => kids.forEach((k, i) => { k.base = was[i]; }));
    return { ok: true, count: kids.length };
  }
  removeLast() {
    const p = [...this.spawned].reverse().find(x => x.alive);
    if (!p) return { ok: false, error: "Nothing to remove" };
    this.commit("Remove", () => { this.setAlive(p, false); this.setSelection(this.sel.filter(x => x.alive)); }, () => this.setAlive(p, true));
    return { ok: true };
  }

  // ---------- state the panel draws ----------
  targets(src) { return this.settings.apply_to === "actor" ? (src ? [src.md] : []) : this.selectedMeshes(); }
  offs(path) { const o = this.offsets[path] || {}, out = {}; for (const a in o) out[a] = r3(o[a]); return out; }
  state() {
    const src = this.source(), sel = this.selectedMeshes();
    const out = { version: "demo", settings: this.settings, placed: this.placed(), parents: this.parents(),
      assets: sel.slice(0, 3).map(m => m.name), asset_count: sel.length, ui: 1, gap: false, link_to: null };
    if (src) {
      out.source = { name: src.p.label, mesh: src.md.name, size: src.size.map(v => Math.round(v * 10) / 10), turned: src.longy,
        points: Object.keys(points(src)).sort(), type: this.tags[src.md.path] || "", offsets: this.offs(src.md.path) };
    }
    const tg = this.targets(src), types = new Set(tg.map(m => this.tags[m.path] || ""));
    out.target = { count: tg.length, name: tg.length ? tg[0].name : "", type: types.size === 1 ? [...types][0] : null, offsets: tg.length ? this.offs(tg[0].path) : {} };
    out.view = tg.slice(0, 50).map(m => ({ path: m.path, name: m.name }));
    out.picks = sel.map(m => m.path);
    out.asset = sel.length ? { path: sel[0].path, name: sel[0].name } : null;
    out.view_actor = src ? [{ path: src.md.path, name: src.md.name }] : [];
    return JSON.parse(JSON.stringify(out));
  }
  meshData(path) {
    const k = this.kit.get(path);
    if (!k) throw new Error("not a selected or placed mesh");
    const md = k.md, out = { path: md.path, name: md.name, v: md.v, i: md.i, offsets: this.offs(path), min: md.min, max: md.max, pivot: md.pivot };
    if (this.settings.snap_faces) out.points = md.points;
    else {
      const { o, yaw, s } = md.basis, R = rz(yaw), pts = {};
      const canon = { X: [s[0], 0, 0], Y: [0, s[1], 0], Z: [0, 0, s[2]], XYZ: s, Back: [0, 0, 0], XY: [s[0], s[1], 0], XZ: [s[0], 0, s[2]], YZ: [0, s[1], s[2]] };
      for (const c in canon) pts[c] = r3(add(o, mv(R, canon[c])));
      out.points = pts;
    }
    return out;
  }

  // ---------- the panel's /api ----------
  setOption(k, v) {
    if (!(k in DEFAULTS) || typeof v !== typeof DEFAULTS[k]) throw new Error("bad option");
    if (k === "radius") v = Math.max(1, Math.min(200, v));
    if (k === "bounds_opacity") v = Math.max(0.05, Math.min(1, v));
    if (CHOICES[k] && !CHOICES[k].includes(v)) throw new Error("bad option");
    this.settings = Object.assign({}, this.settings, { [k]: v });
    this.drawDots(); this.changed();
    return { ok: true, settings: this.settings };
  }
  vec3(v) {
    if (!(Array.isArray(v) && v.length === 3 && v.every(x => typeof x === "number" && isFinite(x) && Math.abs(x) < 1e6))) throw new Error("bad vector");
    return v;
  }
  setOffset(path, axis, v) {
    if (!OFFSET_AXES.includes(axis)) throw new Error("bad axis");
    const o = this.offsets[path] = this.offsets[path] || {};
    if (Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]) < 1e-6) delete o[axis]; else o[axis] = v.slice();
  }
  async api(method, url, body) {
    const u = new URL(url, location.href), path = u.pathname.replace(/^.*\/api\//, "/api/"), q = u.searchParams;
    try {
      if (method === "GET") {
        if (path === "/api/state") return [200, this.state()];
        if (path === "/api/wait") return [200, await this.waitChange(parseInt(q.get("rev") || "-1", 10))];
        if (path === "/api/keys") return [200, { ctrl: this.keys.ctrl, alt: this.keys.alt, right: false }];
        if (path === "/api/meshes") {
          const ps = [...this.kit.keys()].sort(), types = {};
          for (const p of ps) { const t = meshType(p); if (t) types[p] = t; }
          return [200, { ok: true, meshes: ps, kinds: MESH_TYPES.map(m => m[0]), types }];
        }
        if (path === "/api/thumb") { const k = this.kit.get(q.get("path") || ""); return [200, { img: k ? k.md.thumb : "" }]; }
        if (path === "/api/mesh") return [200, this.meshData(q.get("path") || "")];
        if (path === "/api/ui") return [200, { blob: "" }];  // the panel keeps its own layout in this browser
        return [404, { error: "not found" }];
      }
      const b = body || {};
      if (path === "/api/preview" || path === "/api/spawn") {
        const turn = b.turn || 0;
        if (!POINT_KEYS.includes(b.key) || typeof turn !== "number" || !isFinite(turn) || Math.abs(turn) > 360) return [400, { error: "bad key" }];
        return [200, this.place(b.key, path === "/api/preview", turn, !!b.flip)];
      }
      if (path === "/api/clear") { this.clearPreview(); this.unhideDrawn(); this.previewPick = null; if (this.onChange) this.onChange(); return [200, { ok: true }]; }
      if (path === "/api/option") return [200, this.setOption(b.key, (b.key === "radius" || b.key === "bounds_opacity") ? Number(b.value) : b.value)];
      if (path === "/api/pick") {
        if (!Array.isArray(b.paths) || !b.paths.every(p => this.kit.has(p))) return [200, { ok: false, error: "Mesh not found" }];
        this.picked = b.paths.slice(); this.previewPick = null; this.changed();
        return [200, { ok: true }];
      }
      if (path === "/api/spawned") return [200, this.spawnedAction(b.action, b.ids, b.paths, b.kids)];
      if (path === "/api/select_parent") {
        const a = this.parentActor(b.path), before = this.sel.slice();
        this.commit("Select placed", () => this.setSelection([a]), () => this.setSelection(before));
        return [200, { ok: true, count: 1 }];
      }
      if (path === "/api/attach") return [200, this.attach(b.ids || [], b.parent || "", b.home === true)];
      if (path === "/api/remove_last") return [200, this.removeLast()];
      if (path === "/api/tag") {
        if (!TYPES.includes(b.value)) return [400, { error: "bad tag" }];
        const tg = this.targets(this.source());
        if (!tg.length) return [200, { ok: false, error: this.settings.apply_to === "assets" ? "Select assets" : "Select a mesh" }];
        for (const m of tg) this.tags[m.path] = b.value;
        this.changed(); return [200, { ok: true, count: tg.length }];
      }
      if (path === "/api/mesh_offset") {
        if (!this.kit.has(b.path)) return [400, { error: "not a selected or placed mesh" }];
        const old = (this.offsets[b.path] || {})[b.axis] || [0, 0, 0];
        this.setOffset(b.path, b.axis, this.vec3(b.value)); this.drawDots(); this.changed();
        return [200, { ok: true, old }];
      }
      if (path === "/api/offset") {
        const tg = this.targets(this.source());
        if (!tg.length) return [200, { ok: false, error: "Select a mesh" }];
        for (const m of tg) this.setOffset(m.path, b.axis, this.vec3(b.value));
        this.drawDots(); this.changed(); return [200, { ok: true, count: tg.length }];
      }
      if (path === "/api/offset_all") {
        const d = this.vec3(b.value), tg = this.targets(this.source());
        if (!tg.length) return [200, { ok: false, error: "Select a mesh" }];
        for (const m of tg) for (const a of OFFSET_AXES) this.setOffset(m.path, a, add((this.offsets[m.path] || {})[a] || [0, 0, 0], d));
        this.drawDots(); this.changed(); return [200, { ok: true, count: tg.length }];
      }
      if (["/api/ui", "/api/client", "/api/browse", "/api/browse_tool", "/api/folders", "/api/active"].includes(path)) return [200, { ok: true }];
      if (["/api/pivot", "/api/pivot_set", "/api/pivot_move"].includes(path)) return [200, { ok: false, error: "Pivot edits run in Unreal" }];
      if (path === "/api/fence_line") {
        const pts = b.points, line = b.line == null ? null : b.line;
        if (line !== null && !Number.isInteger(line) || typeof (b.hide || false) !== "boolean" || typeof (b.preview || false) !== "boolean") return [400, { error: "bad line" }];
        if (!Array.isArray(pts) || pts.length < (line === null ? 2 : 0) || pts.length > RUN_MAX || !pts.every(isXY)) return [400, { error: "bad points" }];
        return [200, this.fenceLine(pts, !!b.preview, line, !!b.hide)];
      }
      if (path === "/api/top_map") {
        const r = b.radius == null ? 2000 : b.radius, cen = b.center == null ? null : b.center;
        if (typeof r !== "number" || !isFinite(r)) return [400, { error: "bad radius" }];
        if (cen !== null && !isXY(cen)) return [400, { error: "bad center" }];
        return [200, this.topMap(r <= 0 ? 0 : Math.max(200, Math.min(20000, r)), cen)];
      }
      if (path === "/api/close_gap") return [200, { ok: false, error: "Pick two open ends" }];  // the demo kit has no fences
      if (path === "/api/sequence") return [200, { ok: false, error: "Sequences run in Unreal" }];
      return [404, { error: "not found" }];
    } catch (e) {
      return [400, { error: e.message }];
    }
  }
}

export const LD = { pieceXf, source, points, world, toThree, srcPoint };
