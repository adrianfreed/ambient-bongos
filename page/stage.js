/* stage.js: the bongos that are there, side by side, however many. Struck halves light up, and the openings between the drums glow with what
   the microphone hears. It draws only when something has changed. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { buildBongos } from './bongo.js';

// How they stand and from where one looks, in a window that is wider than high, and in one that is higher than wide: sets in a row, of which an adapter
// has four, and the way to the eye, a player's height above the drums, or more from above, so that the rows fill the window
const SHAPES = [{ row: 4, from: new THREE.Vector3(0, 0.5, 1).normalize() }, { row: 2, from: new THREE.Vector3(0, 1.3, 1).normalize() }];
const APART = [0.06, 0.7];               // between two sets side by side, and between two rows, m: the one in front does not hide the one behind
const AFTER_MS = 300;                    // drawn on after the last change, until a strike's light is out (bongo.js, FLASH_MS)

export class Stage {
  /** struck(set, half): a drum was clicked. */
  constructor(canvas, labels, struck) {
    this.labels = labels; this.sets = new Map(); this.until = 0; this.asked = false;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = this.scene = new THREE.Scene(); scene.background = new THREE.Color(0x17130f);
    scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5;
    const sun = this.sun = new THREE.DirectionalLight(0xfff0dc, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); scene.add(sun, sun.target);
    const desk = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x33261b, roughness: 0.9 }));
    desk.rotation.x = -Math.PI / 2; desk.receiveShadow = true; scene.add(desk); scene.fog = new THREE.Fog(0x17130f, 3, 12);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.01, 60);

    const ray = new THREE.Raycaster(), at = new THREE.Vector2();
    canvas.addEventListener('pointerdown', e => {          // before OrbitControls hears of it: on a drum it is a strike, beside them it turns the view
      const b = canvas.getBoundingClientRect(); at.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(at, this.camera);
      const o = ray.intersectObjects([...this.sets.values()].map(s => s.model.g))[0]?.object; this.controls.enabled = o?.userData.half === undefined;
      if (!this.controls.enabled) for (const [n, s] of this.sets) if (s.model.g.getObjectById(o.id)) struck(n, o.userData.half);
    }, { capture: true });
    const c = this.controls = new OrbitControls(this.camera, canvas); c.enablePan = false; c.maxPolarAngle = 1.45; c.minPolarAngle = 0.2;
    c.addEventListener('change', () => this.draw(0));
    new ResizeObserver(() => this.frame()).observe(canvas);
  }

  /** Which sets are there. */
  lineUp(numbers) {
    for (const [n, s] of this.sets) if (!numbers.includes(n)) { this.scene.remove(s.model.g); s.label.remove(); this.sets.delete(n); }
    for (const n of numbers) if (!this.sets.has(n)) {
      const model = buildBongos(), label = document.createElement('span'); label.textContent = `Set ${n + 1}`; this.labels.append(label); this.scene.add(model.g); this.sets.set(n, { model, label, mic: 0 });
    }
    this.frame();
  }
  /** Side by side in rows, and the camera so far away that all of them are to be seen, whatever the window's shape. */
  frame() {
    const { renderer, camera, sun } = this, { clientWidth: w, clientHeight: h } = renderer.domElement; if (!w || !h || !this.sets.size) return;
    const all = [...this.sets].sort(([a], [b]) => a - b).map(([, s]) => s), { row: n, from } = SHAPES[+(h > w)], rows = Math.ceil(all.length / n), wide = all[0].model.width + APART[0], size = [Math.min(n, all.length) * wide, (rows - 1) * APART[1]];
    all.forEach((s, i) => { const row = Math.floor(i / n), here = Math.min(n, all.length - row * n); s.model.g.position.set((i % n - (here - 1) / 2) * wide, 0, ((rows - 1) / 2 - row) * APART[1]); });
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const half = Math.tan(camera.fov * Math.PI / 360), far = Math.max((size[0] / 2 + 0.03) / (half * camera.aspect), 0.2 / half, (size[1] / 2 * from.y + 0.17) / half) + size[1] / 2 + 0.15;
    this.controls.target.set(0, 0.08, 0); camera.position.copy(this.controls.target).addScaledVector(from, far); camera.updateProjectionMatrix(); this.controls.update();
    this.scene.fog.near = 1.5 * far; this.scene.fog.far = 6 * far;
    const reach = Math.max(size[0], size[1]) / 2 + 0.35; sun.position.set(0.8, 1.9, 1).multiplyScalar(reach + 0.6); Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: 6 * reach + 4 }); sun.shadow.camera.updateProjectionMatrix();
    this.draw(0);
  }

  btn(n, v) { this.sets.get(n)?.model.buttons(v); this.draw(AFTER_MS); }
  hit(n, half) { this.sets.get(n)?.model.hit(half, performance.now()); this.draw(AFTER_MS); }
  mic(n, level) { const s = this.sets.get(n); if (s && Math.abs(level - s.mic) > 2) { s.model.mic(s.mic = level); this.draw(0); } }

  /** Where a half of a drum's head is in the canvas, px: for test/page.mjs. */
  where(n, half) {
    let m; this.sets.get(n).model.g.traverse(o => { if (o.userData.half === half) m = o; }); m.updateWorldMatrix(true, false); m.geometry.computeBoundingSphere();
    const p = m.localToWorld(m.geometry.boundingSphere.center.clone()).project(this.camera), { clientWidth: w, clientHeight: h } = this.renderer.domElement; return [(p.x + 1) / 2 * w, (1 - p.y) / 2 * h];
  }

  draw(ms) {
    this.until = Math.max(this.until, performance.now() + ms); if (this.asked) return; this.asked = true;
    requestAnimationFrame(now => {
      this.asked = false; for (const { model } of this.sets.values()) model.tick(now);
      this.renderer.render(this.scene, this.camera);
      const { clientWidth: w, clientHeight: h } = this.renderer.domElement, p = new THREE.Vector3();
      for (const { model, label } of this.sets.values()) { p.copy(model.g.position); p.z += 0.12; p.project(this.camera); label.style.transform = `translate(${(p.x + 1) / 2 * w}px, ${(1 - p.y) / 2 * h}px) translate(-50%, 60%)`; }
      if (performance.now() < this.until) this.draw(0);
    });
  }
}
