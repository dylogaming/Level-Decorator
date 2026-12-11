// Level Decorator web demo: the level (WebForge export of the 5.9 Demo map), the kit pieces, and the real panel beside it.
import * as THREE from "three";
import { GLTFLoader } from "./lib/GLTFLoader.js";
import { Engine, LD, gridMaterial } from "./ld.js";

window.THREE = THREE;  // dylo_viewport is a classic script that reads the global
const cv = document.getElementById("cv");
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x5b86c0);
scene.fog = new THREE.Fog(0x8fb0d8, 60, 160);
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 500);
scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6355, 1.6));
const sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
sun.position.set(-18, 30, -10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 });
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);

const engine = new Engine(scene);
window.LDDemo = engine;
window.LDMath = LD;  // tests read the snap math
const status = document.getElementById("status");

async function start() {
  const [level] = await Promise.all([new GLTFLoader().loadAsync("assets/level.glb"), engine.load("assets/")]);
  level.scene.traverse(o => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    o.material = gridMaterial(0xe6e6e6);
    o.raycast = () => {};  // the floor is not a piece to build on
  });
  scene.add(level.scene);

  // start ready to build: the kit's wall selected, the wall picked in Meshes
  // a wall in open floor to build from (the Basic Kit row stands behind it, like the Demo map)
  const kitWall = engine.pieces.find(p => p.label === "SM_LD_Wall");
  const wall = engine.addPiece({ label: "SM_LD_Wall", md: kitWall.md, L: [-200, 0, 0], R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], S: [1, 1, 1] });
  engine.start = wall;
  engine.picked = [wall.md.path];
  engine.setSelection([wall]);
  frame(wall);

  const panel = document.getElementById("panel");
  panel.src = "panel/index.html?t=demo";
  status.hidden = true;
}

// ---------- viewport ----------
let vp = null;
function frame(p) {
  const box = new THREE.Box3().setFromObject(p.obj), c = box.getCenter(new THREE.Vector3());
  camera.position.set(c.x - 4.5, c.y + 5.5, c.z - 9);
  camera.lookAt(c.x + 1.5, c.y - 0.5, c.z);
}
function resize() {
  const r = cv.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(cv);

// left click selects (Ctrl or Shift adds), a drag steers the camera
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null;
cv.addEventListener("pointerdown", e => { if (e.button === 0) down = [e.clientX, e.clientY]; });
cv.addEventListener("pointerup", e => {
  if (e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) { down = null; return; }
  down = null;
  const r = cv.getBoundingClientRect();
  ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(scene.children, true).find(h => h.object.userData.piece && h.object.userData.piece.alive);
  const p = hit ? hit.object.userData.piece : null;
  if (e.ctrlKey || e.shiftKey) {
    if (!p) return;
    engine.setSelection(engine.sel.includes(p) ? engine.sel.filter(x => x !== p) : engine.sel.concat([p]));
  } else engine.setSelection(p ? [p] : []);
});

// keys in the level: Ctrl and Alt for the panel, Ctrl+Z / Ctrl+Y, Delete removes the selected placed pieces
const typing = el => el && (el.tagName === "TEXTAREA" || el.isContentEditable || el.tagName === "INPUT");
const keys = e => { engine.keys.ctrl = e.ctrlKey || e.metaKey; engine.keys.alt = e.altKey; };
addEventListener("keydown", keys, true);
addEventListener("keyup", keys, true);
addEventListener("blur", () => { engine.keys.ctrl = engine.keys.alt = false; });
addEventListener("keydown", e => {
  if (e.key === "Alt") e.preventDefault();
  if (typing(e.target)) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (k === "z" && !e.shiftKey) { e.preventDefault(); engine.undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); engine.redo(); }
  } else if (k === "delete" || k === "backspace") {
    const ids = engine.sel.map(p => engine.spawned.indexOf(p)).filter(i => i >= 0);
    if (ids.length) { e.preventDefault(); engine.spawnedAction("delete", ids, [], null); }
  }
});

// panel height: drag the grip, double-click resets
const app = document.getElementById("app"), grip = document.getElementById("grip");
// the height is stored as a share of the window (0 to 1), so it keeps its look at any window size
const MIN_PH = 380, clampPh = px => Math.max(MIN_PH, Math.min(innerHeight - 240, px));
const showShare = f => app.style.setProperty("--ph", Math.round(clampPh(f * innerHeight)) + "px");
const setPh = px => { const f = clampPh(px) / innerHeight; showShare(f); if (window.DP) DP.set("phs", Math.round(f * 1000) / 1000); };
const savedShare = () => { const f = window.DP ? DP.get("phs", 0) : 0; return typeof f === "number" && f > 0 && f < 1 ? f : 0; };
if (savedShare()) showShare(savedShare());
addEventListener("resize", () => { if (savedShare()) showShare(savedShare()); });
grip.addEventListener("pointerdown", e => {
  grip.setPointerCapture(e.pointerId);
  document.body.classList.add("sizing");
  const off = e.clientY - grip.getBoundingClientRect().top;  // the grip stays under the cursor where it was grabbed
  const move = ev => setPh(innerHeight - grip.offsetHeight - (ev.clientY - off));
  const up = () => { grip.removeEventListener("pointermove", move); document.body.classList.remove("sizing"); };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", up, { once: true });
});
grip.addEventListener("dblclick", () => { app.style.removeProperty("--ph"); if (window.DP) DP.set("phs", 0); });

const clock = new THREE.Clock();
function loop() {
  const dt = Math.min(0.05, clock.getDelta());
  if (vp) vp.update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

start().then(() => {
  vp = window.DyloViewport.attach(cv, camera, { focusBox: () => (engine.sel.length ? new THREE.Box3().setFromObject(engine.sel[0].obj) : null) });
  vp.state.scale = 10;  // metres: pan 2 cm a pixel, wheel 1 m a notch
  resize();
  loop();
}).catch(e => { status.hidden = false; status.textContent = "Could not load the level: " + e.message; console.error(e); });
