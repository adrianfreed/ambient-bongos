// bongo.js: Nintendo's DK Bongos, drawn, and what moves on them. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE.
//
// buildBongos() -> { g, width, buttons([leftFar, leftNear, rightFar, rightNear, start]), hit(0..3), mic(0..255), tick(now) }
// a half of a head carries its number, 0..3, as userData.half
// g stands on y = 0, metres, in three.js axes: x right, y up, the player at +z.
//
// Where the numbers come from:
//   measured    proportions, in drum widths (the wood at its widest), off "Donkey Kong bongos.jpg" by the Digital Game Museum, CC BY 2.0,
//               https://commons.wikimedia.org/wiki/File:Donkey_Kong_bongos.jpg, taken nearly square on: 343 px of its 1300 px width
//   by eye      the top, which a cover hides there, from "DK Bongos.JPG" by Guilherme Schmitt, CC BY-SA 3.0,
//               https://commons.wikimedia.org/wiki/File:DK_Bongos.JPG; roundings, depths, colours
//   placeholder DRUM_M, the size: no source found, not measured
// No part of either photo is in the drawing. The maker's badge is left as a plain plate.
import * as THREE from 'three';

export const DRUM_M = 0.16;                    // PLACEHOLDER: one drum's width at its widest. Measure one
const P = {
  apart: 1.12,                                 // the drums' axes: 384 px
  foot: -0.54, top: 0.56,                      // the barrel's ends from the middle between the two hoops: 183 px; the top by eye
  endR: 0.445, midR: 0.5,                      // wood radius at the ends (their hoops' 158 px less the hoop) and in the middle (171.5 px)
  hoops: [[-0.54, -0.455], [-0.263, -0.183], [0.183, 0.263], [0.45, 0.56]],   // 28, 27, 27 px high; the top one by eye
  hoopT: 0.01,                                 // 3.5 px
  rivets: [-16, -2], rivetGap: 0.095,          // degrees round from the front, left drum and right, as they look there: 48 px and 6 px left of the axis; 32 px apart
  headR: 0.445, headUp: 0.03, dome: 0.03,      // by eye
  box: { w: 0.22, lo: -0.29, hi: 0.28, front: 0.3 },     // 76 px wide, 197 px high; how far it stands forward by eye
  start: { d: 0.12, y: 0.098 }, badge: { w: 0.15, h: 0.13, y: -0.17 },
  press: 0.007,                                // how far a struck half and Start are drawn to go in: by eye
};
const HEAD = 0xece6d8, LIT = new THREE.Color(0xff9a1f), IDLE = new THREE.Color(HEAD), WOODEN = new THREE.Color(0xa5602c);   // the page's colour for what is struck
const FLASH_MS = 180;                          // a hit's flash fades over this: a choice, so that a short tap can be seen
const MIC_REST = 12;                           // just above a quiet room's 10 or 11 (recordings/summary.txt): a choice

const woodR = y => P.endR + (P.midR - P.endR) * (1 - (y / 0.55) ** 2);
const std = (color, roughness, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });
let wood = null;
function woodPicture() {                       // staves and grain, made here: the same every time
  const c = document.createElement('canvas'), W = c.width = 1024, H = c.height = 256, x = c.getContext('2d');
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const staves = 20;
  for (let i = 0; i < staves; i++) {
    const a = i * W / staves, w = W / staves, l = 40 + 7 * rnd();
    x.fillStyle = `hsl(${19 + 4 * rnd()} 66% ${l}%)`; x.fillRect(a, 0, w + 1, H);
    for (let k = 0; k < 26; k++) {
      const u = a + rnd() * w; x.strokeStyle = `hsla(16 70% ${l - 14}% / ${0.12 + 0.25 * rnd()})`; x.lineWidth = 0.6 + rnd();
      x.beginPath(); x.moveTo(u, 0); x.bezierCurveTo(u + 5 * rnd(), H / 3, u - 5 * rnd(), 2 * H / 3, u + 3 * rnd(), H); x.stroke();
    }
    x.fillStyle = 'rgba(60,24,8,.55)'; x.fillRect(a - 0.8, 0, 1.6, H);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
const lathe = (pts, mat, from = 0, by = 2 * Math.PI, n = 96) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * DRUM_M, y * DRUM_M)), n, from, by), mat);
  m.castShadow = m.receiveShadow = true; return m;
};
function slab(w, h, z0, z1, round, mat) {      // a rounded block standing in x and y, from z0 to z1
  const s = new THREE.Shape(), a = w / 2 - round, b = h / 2 - round, bev = round * 0.6;
  s.absarc(a, b, round - bev, 0, Math.PI / 2); s.absarc(-a, b, round - bev, Math.PI / 2, Math.PI);
  s.absarc(-a, -b, round - bev, Math.PI, 1.5 * Math.PI); s.absarc(a, -b, round - bev, 1.5 * Math.PI, 2 * Math.PI);
  const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - 2 * bev, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 8 });
  g.translate(0, 0, z0 + bev); g.scale(DRUM_M, DRUM_M, DRUM_M);
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}

export function buildBongos() {
  wood ??= woodPicture();
  const g = new THREE.Group(), body = new THREE.Group(), D = DRUM_M; g.add(body); body.position.y = -P.foot * D;
  const M = { wood: std(0xffffff, 0.55, { map: wood }), hoop: std(0x3d4a47, 0.6, { metalness: 0.15 }), box: std(0xb0491c, 0.6), button: std(WOODEN, 0.5),
              plate: std(0xc9291c, 0.5), dark: std(0x1c0d06, 0.9) };
  const pads = [], arc = [];
  for (let i = 0; i <= 24; i++) { const y = P.foot + (P.top - P.foot) * i / 24; arc.push([woodR(y), y]); }
  [-1, 1].forEach((side, k) => {
    const drum = new THREE.Group(); drum.position.x = side * P.apart / 2 * D; body.add(drum);
    drum.add(lathe([[0, P.foot], ...arc], M.wood));
    for (const [a, b] of P.hoops) {
      const at = y => woodR(y) + P.hoopT, mid = (a + b) / 2, e = 0.006;
      drum.add(lathe([[woodR(a) - 0.01, a], [at(a) - e, a], [at(a), a + e], [at(mid), mid], [at(b), b - e], [at(b) - e, b], [woodR(b) - 0.01, b]], M.hoop));
    }
    for (const [a, b] of P.hoops.slice(1, 3)) for (const s of [-0.5, 0.5]) {
      const y = (a + b) / 2, r = woodR(y) + P.hoopT, t = P.rivets[k] * Math.PI / 180 + s * P.rivetGap / r;
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.014 * D, 16, 10), M.hoop); rivet.scale.set(1, 1, 0.6);
      rivet.position.set(r * Math.sin(t) * D, y * D, r * Math.cos(t) * D); rivet.rotation.y = t; drum.add(rivet);
    }
    // the head, two halves with the line between them across it: the far one, then the near one, as /btn has them
    for (const near of [false, true]) {
      const pts = [], R = P.headR; for (let i = 0; i <= 14; i++) { const r = R * 0.96 * i / 14; pts.push([r, P.top + P.headUp + P.dome * (1 - (r / R) ** 2)]); }
      pts.push([R, P.top + P.headUp - 0.02], [R, P.top - 0.03]);
      const mat = std(HEAD, 0.75, { side: THREE.DoubleSide });
      const m = lathe(pts.reverse(), mat, near ? -Math.PI / 2 : Math.PI / 2, Math.PI, 48);
      m.position.z = (near ? 1 : -1) * 0.003 * D; m.receiveShadow = false;   // it shaded itself in stripes
      m.userData.half = pads.length; drum.add(m); pads.push({ m, mat, held: 0, at: -1e9 });
    }
    drum.add(lathe([[P.headR - 0.01, P.top - 0.02], [0, P.top - 0.02]], M.dark));      // what shows in the line
  });
  const b = P.box, box = slab(b.w, b.hi - b.lo, -b.front, b.front, 0.025, M.box); box.position.y = (b.hi + b.lo) / 2 * D; body.add(box);
  const start = new THREE.Mesh(new THREE.CylinderGeometry(P.start.d / 2 * D, P.start.d / 2 * D, 0.06 * D, 48), M.button.clone());
  start.rotation.x = Math.PI / 2; start.castShadow = true;
  const startZ = b.front * D; start.position.set(0, P.start.y * D, startZ); body.add(start);
  const well = new THREE.Mesh(new THREE.RingGeometry(P.start.d / 2 * D, (P.start.d / 2 + 0.008) * D, 48), M.dark); well.position.set(0, P.start.y * D, startZ + 0.0002); body.add(well);
  const plate = slab(P.badge.w, P.badge.h, b.front - 0.01, b.front + 0.008, 0.025, M.plate); plate.position.y = P.badge.y * D; body.add(plate);
  // the openings on top of the box, taken to be the microphone's: they light with its level
  const ear = std(0x1c0d06, 0.8, { emissive: 0xff9a1f, emissiveIntensity: 0 });
  for (const x of [-0.035, 0, 0.035]) {
    const slot = new THREE.Mesh(new THREE.CapsuleGeometry(0.008 * D, 0.03 * D, 4, 8), ear); slot.rotation.x = Math.PI / 2; slot.position.set(x * D, b.hi * D, 0.2 * D); body.add(slot);
  }
  return {
    g, width: (P.apart + 1.35) * D,
    buttons(v) { pads.forEach((p, i) => { p.held = v[i]; }); start.position.z = startZ - (v[4] ? P.press * D : 0); start.material.color.copy(v[4] ? LIT : WOODEN); },
    hit(i) { if (pads[i]) pads[i].at = Infinity; },
    mic(v) { ear.emissiveIntensity = 2 * Math.sqrt(Math.max(0, v - MIC_REST) / (255 - MIC_REST)); },
    /** Before a picture is drawn, now in ms; gives whether a light is fading, and another picture wanted. A strike's light begins with the first picture of it, however late that is. */
    tick(now) {
      let fading = false;
      for (const p of pads) { p.at = Math.min(p.at, now); const f = Math.max(0, 1 - (now - p.at) / FLASH_MS); fading ||= f > 0; p.mat.color.lerpColors(IDLE, LIT, Math.max(p.held ? 0.85 : 0, f)); p.m.position.y = p.held || f > 0.5 ? -P.press * D : 0; }
      return fading;
    },
  };
}
