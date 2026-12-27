// Pieces shared by the newer maps: single shelf faces, genre signs, decorative books and textures.
// A "face" is one 5-shelf bay that the catalog fills. Two faces back to back make a double-sided bookcase.
import * as THREE from 'three';
import { canvasTexture, rng } from '../textures.js';

export const std = o => new THREE.MeshStandardMaterial(o);
export const flat = color => new THREE.MeshBasicMaterial({ color, toneMapped: false });
export const FACE_DEPTH = 0.36;
export const SHELF_Y = [2.14, 1.70, 1.26, 0.82, 0.38];

/** World position of a point given in a face's local frame. */
const toWorld = (x, z, ry, lx, lz) =>
  [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];

/**
 * One shelf face whose FRONT centre is at (x, 0, z), looking along local +z.
 * Returns the slot for the map contract. `strip` adds a light bar under every shelf.
 */
export function shelfFace(kit, info, { x, z, ry, shelfY = SHELF_Y, height, frame, board, back, strip }) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = ry; kit.root.add(g);
  const W = info.shelfWidth, D = FACE_DEPTH, o = { parent: g };
  kit.occluders.push(kit.box(W + 0.02, height, 0.03, back, 0, height / 2, -D + 0.015, o));
  for (const e of [-1, 1]) kit.box(0.08, height, D, frame, e * (W / 2 + 0.04), height / 2, -D / 2, o);
  for (const y of shelfY) kit.box(W, 0.04, D - 0.04, board, 0, y - 0.02, -D / 2 - 0.005, o);
  const bottom = shelfY[shelfY.length - 1] - 0.04;
  kit.box(W, bottom, D - 0.06, frame, 0, bottom / 2, -D / 2 - 0.02, o);          // plinth
  kit.box(W + 0.16, 0.07, D, frame, 0, height - 0.035, -D / 2, o);                // top
  if (strip) {
    // under the board above each row; the tallest book (0.36 m) stays clear of it
    const tops = [height - 0.07, ...shelfY.slice(0, -1).map(y => y - 0.04)];
    for (const y of tops) kit.box(W - 0.04, 0.01, 0.025, strip, 0, y - 0.006, -0.025, { parent: g, shadow: false });
  }
  return { position: new THREE.Vector3(x, 0, z), rotationY: ry };
}

/** Collider covering a face (or anything given in the face's local frame). */
export function faceCollider(kit, { x, z, ry }, halfWidth, depth = FACE_DEPTH) {
  const a = toWorld(x, z, ry, -halfWidth, 0), b = toWorld(x, z, ry, halfWidth, -depth);
  kit.colliders.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) });
}

/** A canvas-textured plane that is redrawn when the hall changes (never merged). */
export function board(parent, w, h, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ roughness: 0.55 }));
  m.position.set(x, y, z); m.rotation.y = ry; parent.add(m);
  m.userData.paint = (draw, px = 400) => {
    m.material.map?.dispose();
    m.material.map = canvasTexture(Math.round(w * px), Math.round(h * px), draw);
    m.material.needsUpdate = true;
  };
  return m;
}

/**
 * signs: [{ mesh, slots: [slotIndex, ...] }]. draw(g, w, h, faces) gets the cabinets on those slots.
 * Returns setSigns(cabinets) for the map contract.
 */
export function signSetter(signs, draw) {
  return cabinets => {
    const bySlot = new Map(cabinets.map(c => [c.slot, c]));
    for (const { mesh, slots } of signs) {
      const faces = slots.map(s => bySlot.get(s));
      mesh.visible = faces.some(Boolean);
      if (mesh.visible) mesh.userData.paint((g, w, h) => draw(g, w, h, faces));
    }
  };
}

/** Two-face sign: one bookcase, front and back genre. */
export function pairSign(colors) {
  return (g, w, h, faces) => {
    g.fillStyle = colors.bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = colors.line; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = colors.ink; g.textAlign = 'center';
    faces.forEach((c, f) => {
      if (!c) return;
      const y = h * (0.2 + f * 0.45);
      g.font = `bold ${h * 0.11}px Georgia`; g.fillText(c.genre, w / 2, y, w - 40);
      g.font = `${h * 0.085}px Georgia`; g.fillText(c.range, w / 2, y + h * 0.12, w - 40);
      g.font = `italic ${h * 0.06}px Georgia`; g.fillText(f ? 'far side' : 'this side of the entrance', w / 2, y + h * 0.21, w - 40);
    });
  };
}

const SPINES = [0x8c2f2a, 0x1f4a6e, 0x2d6045, 0xc28a2c, 0x5b2a55, 0x222226, 0xd9d2c0, 0xb44e2a, 0x2a6a6a, 0x6b6346];
const unit = new THREE.BoxGeometry(1, 1, 1);

/** Decorative (not clickable) books along shelves. rows: [{x, y, z, ry, width}] */
export function decorBooks(parent, rows, seed = 5) {
  const r = rng(seed), list = [];
  for (const row of rows) {
    for (let at = -row.width / 2; at < row.width / 2 - 0.07;) {
      const t = 0.025 + r() * 0.04, h = 0.24 + r() * 0.1;
      if (r() < 0.06) { at += 0.1; continue; }
      const [x, z] = toWorld(row.x, row.z, row.ry, at + t / 2, -0.1);
      list.push({ x, y: row.y + h / 2, z, ry: row.ry, t, h, color: SPINES[r() * SPINES.length | 0] });
      at += t + 0.003;
    }
  }
  const mesh = new THREE.InstancedMesh(unit, std({ roughness: 0.65 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((b, i) => {
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(b.x, b.y, b.z), q.setFromAxisAngle(up, b.ry), new THREE.Vector3(b.t, b.h, 0.18)));
    mesh.setColorAt(i, new THREE.Color(b.color));
  });
  parent.add(mesh);
  return mesh;
}

/** Straight planks running along the v axis of the plane. */
export function planks(base, repeat, seed = 9) {
  return canvasTexture(512, 512, g => {
    const r = rng(seed), W = 64;
    for (let i = 0; i < 8; i++) {
      for (let y = -r() * 300; y < 512; y += 300) {
        const k = 0.88 + r() * 0.22;
        g.fillStyle = `rgb(${base.map(v => Math.min(255, v * k) | 0)})`; g.fillRect(i * W, y, W, 300);
        g.fillStyle = `rgba(70,40,15,0.35)`; g.fillRect(i * W, y, W, 1.5);
        for (let n = 0; n < 14; n++) {
          g.fillStyle = `rgba(90,50,20,${0.05 + r() * 0.1})`;
          g.fillRect(i * W + r() * W, y + r() * 200, 1 + r() * 2, 40 + r() * 100);
        }
      }
      g.fillStyle = 'rgba(60,35,15,0.4)'; g.fillRect(i * W, 0, 1.5, 512);
    }
  }, repeat);
}

/** Horizontal floor plane. */
export function floor(kit, w, d, material, x = 0, y = 0, z = 0) {
  const f = kit.mesh(new THREE.PlaneGeometry(w, d), material, x, y, z);
  f.rotation.x = -Math.PI / 2; f.castShadow = false;
  return f;
}

export function lights(scene, root, { sky, ground, ambient, sun, sunColor, points = [], pointColor, intensity = 14, distance = 14 }) {
  root.add(new THREE.HemisphereLight(sky, ground, ambient));
  const d = new THREE.DirectionalLight(sunColor, sun);
  d.position.set(-6, 18, 9);
  d.castShadow = true;
  d.shadow.mapSize.set(4096, 4096);
  Object.assign(d.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 60 });
  d.shadow.bias = -0.0004; d.shadow.normalBias = 0.02;
  root.add(d);
  for (const p of points) {
    const l = new THREE.PointLight(pointColor, intensity, distance, 1.8);
    l.position.set(...p); root.add(l);
  }
}

export function atmosphere(scene, color, near = 28, far = 80, environment = 0.25) {
  scene.background = new THREE.Color(color);
  scene.fog = new THREE.Fog(color, near, far);
  scene.environmentIntensity = environment;
}

/**
 * Ten double-sided bookcases each side of a central aisle (same slot numbering as the Base map).
 * `inner` is the distance from the aisle's centre line to the near end of the shelves.
 */
export function aisleRows(kit, info, { inner, caseZ, face, lane: laneX = inner - 1.1 }) {
  const perSide = info.cabinetsPerHall / 4, half = info.cabinetsPerHall / 2;
  const centre = inner + info.shelfWidth / 2;
  const slots = new Array(info.cabinetsPerHall), cases = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < perSide; i++) {
      const x = side * centre, z = caseZ(i), base = (side < 0 ? 0 : half) + i * 2;
      slots[base] = shelfFace(kit, info, { ...face, x, z: z + FACE_DEPTH, ry: 0 });
      slots[base + 1] = shelfFace(kit, info, { ...face, x, z: z - FACE_DEPTH, ry: Math.PI });
      cases.push({ side, i, x, z, slots: [base, base + 1] });
    }
  }
  const route = (from, index) => {
    const s = slots[index], side = Math.sign(s.position.x), lane = side * laneX;
    const z = s.position.z + (s.rotationY ? -0.55 : 0.55);
    return [new THREE.Vector3(from.x, 0, from.z), new THREE.Vector3(lane, 0, from.z),
            new THREE.Vector3(lane, 0, z), new THREE.Vector3(s.position.x, 0, z)];
  };
  const directions = ({ hall, slot, shelf, position }) => {
    const side = slot < half ? 'left' : 'right', bookcase = Math.floor((slot % half) / 2) + 1;
    const which = slot % 2 === 0 ? 'the face you see as you walk in' : 'the far face (walk past it, then turn around)';
    return `Hall ${hall + 1}, ${side} side, bookcase ${bookcase} from the entrance, ${which}. ` +
      `Shelf ${shelf + 1} from the top, book ${position} from the left.`;
  };
  return { slots, cases, route, directions };
}
