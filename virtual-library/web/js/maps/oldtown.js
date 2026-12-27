// Old Town Books: a dark-wood bookshop with a gallery above, bare bulbs over the shelves,
// bubble-glass chandeliers, stepped display tables and a bright shopfront window.
import * as THREE from 'three';
import { wood, plaster, canvasTexture, rng } from '../textures.js';
import { createKit } from './common.js';
import { std, flat, floor, board, signSetter, decorBooks, lights, atmosphere } from './shared.js';
import { storeShelves, genreTables, tableSpots, HALF_W, HALF_L } from './storefloor.js';

export const id = 'oldtown';
export const name = 'Old Town Books';
export const description = 'A snug dark-wood bookshop: gallery, hanging bulbs and a table for every genre.';

const CEIL = 5.6, GALLERY = 3.3;

export function build(scene, info) {
  atmosphere(scene, 0x1d130d, 26, 70, 0.18);
  const kit = createKit(scene);
  const { root, box, mesh, colliders, occluders } = kit;

  const dark = std({ map: wood([48, 27, 17], [1, 1], 23), roughness: 0.45 });
  const inner = std({ map: wood([74, 44, 26], [1, 1], 5), roughness: 0.7 });
  const black = std({ color: 0x231a14, roughness: 0.4, metalness: 0.3 });
  const cream = std({ map: plaster([8, 3]), roughness: 0.95 });
  const bulb = flat(0xffdc96);
  const tiles = std({ map: canvasTexture(512, 512, g => {
    const r = rng(29);
    g.fillStyle = '#4f4237'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const k = 0.9 + r() * 0.18;
      g.fillStyle = `rgb(${168 * k | 0},${143 * k | 0},${118 * k | 0})`;
      g.fillRect(i * 128 + 2, j * 128 + 2, 124, 124);
    }
  }, [8, 26]), roughness: 0.3 });

  floor(kit, HALF_W * 2, HALF_L * 2, tiles);
  floor(kit, HALF_W * 2, HALF_L * 2, std({ map: wood([88, 55, 33], [3, 9], 2), emissive: 0x1c1009, roughness: 0.9 }), 0, CEIL, 0).rotation.x = Math.PI / 2;
  for (let z = -HALF_L + 2; z < HALF_L; z += 3.32) box(HALF_W * 2, 0.24, 0.22, dark, 0, CEIL - 0.12, z, { shadow: false });

  const shop = storeShelves(kit, info, { height: 2.72, frame: dark, board: dark, back: inner });

  // white shelf labels, as in the reference
  const signs = shop.slots.map((slot, i) => {
    const { x, z } = slot.position, ry = slot.rotationY;
    const nx = Math.sin(ry), nz = Math.cos(ry);
    box(Math.abs(nz) * 3.36 + Math.abs(nx) * 0.36, 0.3, Math.abs(nx) * 3.36 + Math.abs(nz) * 0.36, dark, x - nx * 0.18, 2.87, z - nz * 0.18);
    // small arm and bare bulb above each bay
    box(Math.abs(nx) * 0.32 + 0.02, 0.02, Math.abs(nz) * 0.32 + 0.02, black, x + nx * 0.14, 3.02, z + nz * 0.14, { shadow: false });
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8), black, x + nx * 0.3, 2.94, z + nz * 0.3, false);
    mesh(new THREE.SphereGeometry(0.065, 16, 12), bulb, x + nx * 0.3, 2.83, z + nz * 0.3, false);
    return { mesh: board(root, 1.25, 0.2, x + nx * 0.006, 2.85, z + nz * 0.006, ry), slots: [i] };
  });
  const setLabels = signSetter(signs, (g, w, h, [c]) => {
    g.fillStyle = '#f1ead8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c130b'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${h * 0.42}px Georgia`; g.fillText(c.genre.toUpperCase(), w / 2, h * 0.36, w - 20);
    g.font = `${h * 0.28}px Georgia`; g.fillText(c.range, w / 2, h * 0.76, w - 20);
  });

  // ---- gallery with a black balustrade and more books (scenery) ----
  const railZ = [];
  for (let z = -HALF_L + 0.15; z < HALF_L; z += 0.24) railZ.push(z);
  const balusters = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.85, 0.035), black, railZ.length * 2);
  const m4 = new THREE.Matrix4(), decor = [];
  let n = 0;
  for (const s of [-1, 1]) {
    box(1.5, 0.18, HALF_L * 2, dark, s * (HALF_W - 0.75), GALLERY, 0, { shadow: false });
    box(0.09, 0.09, HALF_L * 2, dark, s * (HALF_W - 1.48), GALLERY + 0.98, 0, { shadow: false });
    for (const z of railZ) balusters.setMatrixAt(n++, m4.makeTranslation(s * (HALF_W - 1.48), GALLERY + 0.52, z));
    box(0.2, CEIL, HALF_L * 2, cream, s * (HALF_W + 0.1), CEIL / 2, 0, { shadow: false });
    for (let level = 0; level < 4; level++) {
      const y = GALLERY + 0.14 + level * 0.46;
      box(0.3, 0.04, HALF_L * 2 - 1, dark, s * (HALF_W - 0.15), y - 0.02, 0, { shadow: false });
      for (let z = -HALF_L + 2.2; z < HALF_L - 1; z += 3.32) {
        decor.push({ x: s * (HALF_W - 0.02), y, z, ry: -s * Math.PI / 2, width: 3 });
      }
    }
    // warm downlights under the gallery
    for (let z = -HALF_L + 2; z < HALF_L; z += 3.32) mesh(new THREE.SphereGeometry(0.05, 10, 8), bulb, s * (HALF_W - 1.2), GALLERY - 0.14, z, false);
  }
  root.add(balusters);
  decorBooks(root, decor, 77);

  // ---- back wall, shopfront and posters ----
  box(HALF_W * 2, CEIL, 0.2, dark, 0, CEIL / 2, -HALF_L - 0.1, { shadow: false });
  box(HALF_W * 2, CEIL, 0.2, cream, 0, CEIL / 2, HALF_L + 0.1, { shadow: false });
  const daylight = flat(0xeaf2f8);
  box(9, 3.2, 0.04, daylight, 0, 2.1, HALF_L - 0.03, { shadow: false });
  for (let x = -4.5; x <= 4.5; x += 1.5) box(0.09, 3.3, 0.08, dark, x, 2.1, HALF_L - 0.07);
  for (const y of [0.45, 3.2, 3.75]) box(9.1, 0.12, 0.1, dark, 0, y, HALF_L - 0.07);
  ['#8c3b2a', '#2b4a5e', '#c2a15a'].forEach((color, i) => {
    const poster = board(root, 0.9, 1.25, -3 + i * 3, 2.3, HALF_L - 0.13, Math.PI);
    poster.userData.paint((g, w, h) => {
      g.fillStyle = color; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f4ead0'; g.textAlign = 'center';
      g.font = `bold ${w * 0.13}px Georgia`;
      [['STAFF', 'PICKS'], ['STORY', 'HOUR'], ['SIGNED', 'COPIES']][i].forEach((word, k) => g.fillText(word, w / 2, h * 0.42 + k * w * 0.18));
    });
  });

  // "new titles" board on the end of the middle shelving
  board(root, 0.66, 0.42, 0, 2.2, 4 * 3.32 + 0.03).userData.paint((g, w, h) => {
    g.fillStyle = '#d9bd83'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#241608'; g.textAlign = 'center'; g.font = `bold ${h * 0.3}px Georgia`;
    g.fillText('NEW', w / 2, h * 0.42); g.fillText('TITLES', w / 2, h * 0.76, w - 20);
  });

  // ---- bubble-glass chandeliers ----
  const glass = std({ color: 0xfff4dc, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.34, depthWrite: false });
  const r = rng(63), sphere = new THREE.SphereGeometry(1, 14, 10);
  for (const x of [-3.56, 3.56]) for (const z of [14, 0, -14]) {
    mesh(new THREE.CylinderGeometry(0.012, 0.012, CEIL - 3.9, 6), black, x, (CEIL + 3.9) / 2, z, false);
    mesh(new THREE.SphereGeometry(0.14, 16, 12), bulb, x, 3.6, z, false);
    for (let k = 0; k < 26; k++) {
      const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1), d = 0.26 + r() * 0.12;
      mesh(sphere, glass, x + d * Math.sin(b) * Math.cos(a), 3.6 + d * Math.cos(b) * 0.85, z + d * Math.sin(b) * Math.sin(a), false)
        .scale.setScalar(0.09 + r() * 0.05);
    }
  }

  // ---- stepped tables, one per genre ----
  const tables = genreTables(kit, shop.slots, {
    half: { x: 0.8, z: 1.2 }, signY: 1.45, sign: { bg: '#d9bd83', ink: '#241608', line: '#5a3a18' },
    spots: [
      ...tableSpots({ y: 0.56, cols: 4, rows: 6, width: 1.5, length: 2.28 }).filter(p => Math.abs(p.x) > 0.3 || Math.abs(p.z) > 0.7),
      ...tableSpots({ y: 0.98, cols: 2, rows: 1, width: 0.6, length: 0, upright: 0 }).map(p => ({ ...p, z: 0.4 })),
      ...tableSpots({ y: 0.98, cols: 2, rows: 1, width: 0.6, length: 0 }).map(p => ({ ...p, z: -0.4 })),
    ],
    furniture(group) {
      const add = (w, h, d, mat, y) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.y = y; m.castShadow = m.receiveShadow = true; group.add(m);
      };
      add(1.3, 0.48, 2.1, black, 0.24);
      add(1.56, 0.08, 2.34, dark, 0.52);
      add(0.6, 0.36, 1.1, black, 0.74);
      add(0.72, 0.06, 1.3, dark, 0.95);
      add(0.02, 0.4, 0.02, black, 1.16);
    },
  });

  lights(scene, root, { sky: 0xffe8c8, ground: 0x4a2e1a, ambient: 1.4, sun: 0.7, sunColor: 0xffdfb0,
    points: [[-3.5, 3.4, 14], [3.5, 3.4, 14], [-3.5, 3.4, 0], [3.5, 3.4, 0], [-3.5, 3.4, -14], [3.5, 3.4, -14]],
    pointColor: 0xffbf70, intensity: 16 });

  kit.finish();
  return {
    ...shop, colliders, occluders, ceiling: GALLERY - 0.1, pickables: tables.pickables, update: tables.update,
    setSigns(cabinets) { setLabels(cabinets); tables.arrange(cabinets); },
    bounds: { x0: -HALF_W + 0.35, x1: HALF_W - 0.35, z0: -HALF_L + 0.4, z1: HALF_L - 0.6 },
    spawn: { x: -3.56, z: 20.6, yaw: 0 },
  };
}
