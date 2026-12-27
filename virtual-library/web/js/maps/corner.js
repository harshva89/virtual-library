// Corner Bookshop: a bright high-street shop. White walls with painted shapes, black shelving with
// pale boards, garlands and fairy lights, a court-marked wooden floor and a curved counter.
import * as THREE from 'three';
import { wood, canvasTexture, rng } from '../textures.js';
import { createKit } from './common.js';
import { std, flat, floor, planks, board, signSetter, decorBooks, lights, atmosphere } from './shared.js';
import { storeShelves, genreTables, tableSpots, HALF_W, HALF_L } from './storefloor.js';

export const id = 'corner';
export const name = 'Corner Bookshop';
export const description = 'A bright, cheerful shop: black shelves, garlands and a table for every genre.';

const CEIL = 4.3;

/** White wall with the tan arches and slopes of the reference. */
function mural(length, seed) {
  const px = 80, w = Math.round(length * px), h = Math.round(CEIL * px);
  return std({ roughness: 0.9, map: canvasTexture(Math.min(w, 4096), h, (g, cw) => {
    const r = rng(seed);
    g.scale(cw / w, 1);
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 260 + r() * 200) {
      g.fillStyle = ['#cfa46c', '#e3c49a', '#d8d6d0'][r() * 3 | 0];
      const wide = 140 + r() * 180, top = 10 + r() * 50;
      g.beginPath(); g.moveTo(x, h);
      if (r() < 0.5) { g.lineTo(x, top + wide / 2); g.arc(x + wide / 2, top + wide / 2, wide / 2, Math.PI, 0); g.lineTo(x + wide, h); }
      else { g.lineTo(x + wide * 0.6, top); g.lineTo(x + wide * 1.3, h); }
      g.fill();
    }
  }) });
}

export function build(scene, info) {
  atmosphere(scene, 0xe9e2d4, 32, 90, 0.35);
  const kit = createKit(scene);
  const { root, box, mesh, colliders, occluders } = kit;

  const black = std({ color: 0x1b1918, roughness: 0.55 });
  const pale = std({ map: wood([207, 162, 107], [1, 1], 14), roughness: 0.5 });
  const backing = std({ color: 0x2c2826, roughness: 0.85 });
  const white = std({ color: 0xf5f2ec, roughness: 0.95 });
  const warm = flat(0xffe9a8);
  const leaf = std({ color: 0x24502f, roughness: 0.9 });
  const tape = [std({ color: 0x161414, roughness: 0.4 }), std({ color: 0xf6f2e8, roughness: 0.4 })];

  floor(kit, HALF_W * 2, HALF_L * 2, std({ map: planks([212, 160, 96], [6, 19], 33), roughness: 0.28 }));
  floor(kit, HALF_W * 2, HALF_L * 2, white, 0, CEIL, 0).rotation.x = Math.PI / 2;
  // the old sports-court lines on the floor
  for (const x of [-5.3, -2.1, 2.1, 5.3]) box(0.07, 0.006, HALF_L * 2, tape[1], x, 0.004, 0, { shadow: false });
  for (let z = -HALF_L + 2; z < HALF_L; z += 2.9) {
    for (const x of [-3.7, 3.7]) box(0.55, 0.007, 0.09, tape[0], x + Math.sin(z) * 0.8, 0.005, z, { shadow: false });
    box(1.5, 0.006, 0.06, tape[1], Math.cos(z) * 4, 0.004, z + 1.1, { shadow: false });
  }

  const shop = storeShelves(kit, info, { height: 2.72, frame: black, board: pale, back: backing });

  // black header boards with orange lettering, a garland and fairy lights
  const r = rng(91), leafGeo = new THREE.IcosahedronGeometry(0.07, 0), dot = new THREE.SphereGeometry(0.016, 6, 5);
  const signs = shop.slots.map((slot, i) => {
    const { x, z } = slot.position, ry = slot.rotationY;
    const nx = Math.sin(ry), nz = Math.cos(ry), ax = Math.abs(nz), az = Math.abs(nx);   // along the bay
    box(ax * 3.34 + az * 0.34, 0.34, az * 3.34 + ax * 0.34, black, x - nx * 0.18, 2.89, z - nz * 0.18);
    for (let at = -1.6; at <= 1.6; at += 0.085) {
      const px = x + ax * at + nx * (r() * 0.06), pz = z + az * at + nz * (r() * 0.06);
      mesh(leafGeo, leaf, px, 3.1 + r() * 0.07, pz, false).rotation.set(r() * 3, r() * 3, r() * 3);
      if (r() < 0.3) mesh(dot, warm, px + nx * 0.07, 3.09 + r() * 0.08, pz + nz * 0.07, false);
    }
    return { mesh: board(root, 2.2, 0.26, x + nx * 0.006, 2.89, z + nz * 0.006, ry), slots: [i] };
  });
  const setHeaders = signSetter(signs, (g, w, h, [c]) => {
    g.fillStyle = '#1b1918'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e98a3a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${h * 0.6}px Georgia`; g.fillText(c.genre.toUpperCase(), w / 2, h * 0.4, w - 30);
    g.font = `${h * 0.24}px Georgia`; g.fillText(c.range, w / 2, h * 0.82, w - 30);
  });

  // ---- painted walls ----
  for (const s of [-1, 1]) {
    const side = mesh(new THREE.PlaneGeometry(HALF_L * 2, CEIL), mural(HALF_L * 2, 4 + s), s * (HALF_W + 0.01), CEIL / 2, 0, false);
    side.rotation.y = -s * Math.PI / 2;
    const end = mesh(new THREE.PlaneGeometry(HALF_W * 2, CEIL), mural(HALF_W * 2, 8 + s), 0, CEIL / 2, s * HALF_L, false);
    end.rotation.y = s > 0 ? Math.PI : 0;
  }

  // little face-out ledges on the back wall
  const ledge = [];
  for (const y of [1.45, 2.0]) {
    box(3.4, 0.05, 0.16, pale, -2.6, y, -HALF_L + 0.09);
    for (let k = 0; k < 10; k++) {
      box(0.2, 0.29, 0.03, std({ color: [0x8c2f2a, 0x1f4a6e, 0xc28a2c, 0x2d6045, 0x222226, 0xc0567a][(k + y * 3 | 0) % 6] }),
        -4.1 + k * 0.33, y + 0.17, -HALF_L + 0.06);
    }
  }

  // shop name on the end of the middle shelving, behind the counter
  board(root, 0.66, 0.5, 0, 2.2, 4 * 3.32 + 0.03).userData.paint((g, w, h) => {
    g.fillStyle = '#cfa46c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b1918'; g.textAlign = 'center'; g.font = `bold ${h * 0.2}px Georgia`;
    g.fillText('THE CORNER', w / 2, h * 0.42, w - 20); g.fillText('BOOKSHOP', w / 2, h * 0.68, w - 20);
  });

  // ---- curved counter facing the door, with books along its front ----
  const counter = new THREE.Group(); counter.position.set(0, 0, 14.1); counter.scale.set(0.7, 1, 0.7); root.add(counter);
  const arc = (radius, height, y, mat) => mesh(new THREE.CylinderGeometry(radius, radius, height, 40, 1, false, -Math.PI * 0.375, Math.PI * 0.75), mat, 0, y, 0, true, counter);
  arc(1.5, 1.0, 0.5, black);
  arc(1.62, 0.07, 1.04, std({ color: 0x8a4526, roughness: 0.4 }));
  for (const y of [0.32, 0.68]) arc(1.6, 0.035, y, pale);
  for (let k = 0; k < 9; k++) {
    const a = Math.PI * (-0.33 + k * 0.083);
    for (const y of [0.45, 0.81]) {
      const b = mesh(new THREE.BoxGeometry(0.17, 0.22, 0.03), std({ color: [0xb0203a, 0x252a44, 0xd9d2c0, 0x3a6a5a][(k + (y > 0.5 ? 1 : 0)) % 4] }),
        Math.sin(a) * 1.55, y, Math.cos(a) * 1.55, false, counter);
      b.rotation.y = a;
    }
    mesh(new THREE.IcosahedronGeometry(0.06, 0), k % 2 ? leaf : std({ color: 0xa03028 }), Math.sin(a) * 1.63, 0.99, Math.cos(a) * 1.63, false, counter);
  }
  colliders.push({ x0: -1.1, x1: 1.1, z0: 13.9, z1: 15.3 });

  // entrance, pendant lamps, wall lamp and plants
  box(2.2, 2.7, 0.06, flat(0xdcecf5), -3.6, 1.35, HALF_L - 0.04, { shadow: false });
  for (const x of [-4.72, -3.6, -2.48]) box(0.09, 2.8, 0.1, black, x, 1.4, HALF_L - 0.06);
  box(2.34, 0.1, 0.1, black, -3.6, 2.77, HALF_L - 0.06);
  const amber = std({ color: 0xf2b33c, emissive: 0x8a5a10, roughness: 0.3, side: THREE.DoubleSide });
  for (const x of [-3.56, 3.56]) for (let z = -16; z <= 16; z += 8) {
    mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.8, 6), black, x, CEIL - 0.4, z, false);
    mesh(new THREE.SphereGeometry(0.3, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), amber, x, CEIL - 1.02, z, false);
    mesh(new THREE.SphereGeometry(0.09, 12, 8), warm, x, CEIL - 1.0, z, false);
  }
  for (const [x, z] of [[-6, 21.8], [6, 21.8], [-1.6, -22], [3.5, -22]]) {
    mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.4, 16), std({ color: 0xb5663c, roughness: 0.8 }), x, 0.2, z);
    for (let k = 0; k < 22; k++) {
      const a = r() * Math.PI * 2, lean = 0.3 + r() * 0.6;
      const blade = mesh(new THREE.ConeGeometry(0.05, 0.8 + r() * 0.4, 4), leaf, x + Math.cos(a) * lean * 0.3, 0.8, z + Math.sin(a) * lean * 0.3);
      blade.rotation.set(Math.sin(a) * lean * 0.7, 0, -Math.cos(a) * lean * 0.7);
    }
    colliders.push({ x0: x - 0.25, x1: x + 0.25, z0: z - 0.25, z1: z + 0.25 });
  }

  // ---- wooden tables on black legs, one per genre ----
  const tables = genreTables(kit, shop.slots, {
    half: { x: 0.75, z: 1.2 }, signY: 1.4, sign: { bg: '#1b1918', ink: '#e98a3a', line: '#e98a3a' },
    spots: tableSpots({ y: 0.79, cols: 4, rows: 6, width: 1.34, length: 2.2, upright: 6 })
      .filter(p => p.upright || Math.abs(p.x) > 0.3 || Math.abs(p.z) > 0.5),
    furniture(group) {
      const add = (w, h, d, mat, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m);
      };
      add(1.42, 0.07, 2.32, pale, 0, 0.755, 0);
      for (const x of [-0.63, 0.63]) {
        for (const z of [-1.06, 1.06]) add(0.06, 0.73, 0.06, black, x, 0.365, z);
        add(0.04, 0.04, 2.12, black, x, 0.14, 0);
      }
      add(0.015, 0.55, 0.015, black, 0, 1.06, 0);
    },
  });

  lights(scene, root, { sky: 0xffffff, ground: 0xb89a74, ambient: 1.55, sun: 0.8, sunColor: 0xfff4de,
    points: [[-3.5, 3, 12], [3.5, 3, 12], [-3.5, 3, -4], [3.5, 3, -4], [0, 3.6, -19]], pointColor: 0xffdca0, intensity: 9 });

  kit.finish();
  return {
    ...shop, colliders, occluders, ceiling: CEIL, pickables: tables.pickables, update: tables.update,
    setSigns(cabinets) { setHeaders(cabinets); tables.arrange(cabinets); },
    bounds: { x0: -HALF_W + 0.35, x1: HALF_W - 0.35, z0: -HALF_L + 0.4, z1: HALF_L - 0.6 },
    spawn: { x: -2.6, z: 20.6, yaw: -0.2 },
  };
}
