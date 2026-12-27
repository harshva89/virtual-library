// Timber Library: a normal-height library in warm wood. Boxed timber columns line a plank walkway,
// grey carpet runs between the bookcases, and recessed downlights sit in a plain white ceiling.
import * as THREE from 'three';
import { wood, canvasTexture, rng } from '../textures.js';
import { createKit, readingTable } from './common.js';
import { std, flat, floor, planks, board, signSetter, pairSign, aisleRows, decorBooks, lights, atmosphere, SHELF_Y } from './shared.js';

export const id = 'timber';
export const name = 'Timber Library';
export const description = 'Warm wood, a low white ceiling and soft downlights. Quiet and close.';

const HALF_W = 7.7, HALF_L = 21, CEIL = 3.3, INNER = 3.15;
const caseZ = i => 15.3 - i * 3.4;

export function build(scene, info) {
  atmosphere(scene, 0x8a6a4c, 30, 75, 0.25);
  const kit = createKit(scene);
  const { root, box, mesh, colliders, occluders } = kit;

  const walnut = std({ map: wood([157, 89, 45], [1, 1], 31), roughness: 0.45 });
  const shelfWood = std({ map: wood([171, 104, 56], [1, 1], 8), roughness: 0.5 });
  const seam = std({ color: 0x3a1f0f, roughness: 0.8 });
  const white = std({ color: 0xece5d8, roughness: 0.95 });
  const lamp = flat(0xfff3d9);
  const carpet = std({ map: canvasTexture(256, 256, (g, w, h) => {
    const r = rng(17);
    g.fillStyle = '#8d877d'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) { g.fillStyle = r() > 0.5 ? '#ffffff22' : '#00000020'; g.fillRect(r() * w, r() * h, 1 + r() * 7, 1.5); }
  }, [3, 14]), roughness: 1 });

  floor(kit, HALF_W * 2, HALF_L * 2, carpet);
  floor(kit, INNER * 2 - 0.6, HALF_L * 2, std({ map: planks([214, 160, 98], [3, 17]), roughness: 0.32 }), 0, 0.004, 0);
  floor(kit, HALF_W * 2, HALF_L * 2, white, 0, CEIL, 0).rotation.x = Math.PI / 2;

  const rows = aisleRows(kit, info, {
    inner: INNER, caseZ,
    face: { height: 2.72, frame: walnut, board: shelfWood, back: shelfWood },
  });

  const signs = [];
  for (const { side, i, x, z, slots } of rows.cases) {
    box(info.shelfWidth + 0.16, CEIL - 2.72, 0.72, walnut, x, (CEIL + 2.72) / 2, z);       // fill to the ceiling
    // boxed column at the walkway end, with the shadow-gap joint seen in the reference
    const cx = side * (INNER - 0.32);
    box(0.48, CEIL, 0.94, walnut, cx, CEIL / 2, z);
    box(0.485, 0.012, 0.945, seam, cx, 2.12, z, { shadow: false });
    box(0.012, 1.0, 0.025, kit.materials.brass, side * (INNER - 0.57), 1.15, z - 0.3, { shadow: false });
    colliders.push({ x0: side < 0 ? -(INNER + info.shelfWidth + 0.08) : INNER - 0.56,
                     x1: side < 0 ? -(INNER - 0.56) : INNER + info.shelfWidth + 0.08, z0: z - 0.47, z1: z + 0.47 });
    signs.push({ mesh: board(root, 0.62, 0.46, side * (INNER - 0.565), 1.75, z + 0.04, -side * Math.PI / 2), slots });
    if (i % 2 === 0 && i < 9) box(0.4, 0.34, 2.46, walnut, cx, CEIL - 0.17, z - 1.7);      // header beam: a portal
  }

  // ---- walls ----
  for (const s of [-1, 1]) {
    box(0.2, CEIL, HALF_L * 2, white, s * (HALF_W + 0.1), CEIL / 2, 0, { shadow: false });
    for (let z = -HALF_L + 1.7; z < HALF_L - 1; z += 3.4) box(0.06, CEIL, 1.1, walnut, s * (HALF_W - 0.02), CEIL / 2, z, { shadow: false });
  }
  for (const s of [-1, 1]) box(HALF_W * 2, CEIL, 0.2, walnut, 0, CEIL / 2, s * (HALF_L + 0.1), { shadow: false });
  // far wall: a display bookcase closing the view down the walkway
  const decor = [];
  for (let col = -2; col <= 2; col++) {
    const x = col * 0.98;
    for (let level = 0; level < 5; level++) {
      const y = 0.5 + level * 0.44;
      box(0.98, 0.04, 0.34, shelfWood, x, y - 0.02, -HALF_L + 0.17);
      decor.push({ x, y, z: -HALF_L + 0.34, ry: 0, width: 0.9 });
    }
  }
  for (let col = 0; col <= 5; col++) box(0.05, 2.3, 0.36, shelfWood, -2.45 + col * 0.98, 1.55, -HALF_L + 0.18);
  box(4.95, 0.45, 0.4, walnut, 0, 0.23, -HALF_L + 0.2);
  box(4.95, 0.06, 0.4, walnut, 0, 2.72, -HALF_L + 0.2);
  decorBooks(root, decor, 41);
  // entrance
  for (const x of [-0.62, 0.62]) {
    box(1.2, 2.6, 0.08, shelfWood, x, 1.3, HALF_L - 0.05);
    box(0.03, 0.9, 0.05, kit.materials.brass, x * 0.2, 1.15, HALF_L - 0.12);
  }

  // ---- ceiling fittings ----
  for (let z = -HALF_L + 1.9; z < HALF_L - 1; z += 3.4) {
    for (const x of [0, -5, 5]) {
      mesh(new THREE.CircleGeometry(0.11, 24), lamp, x, CEIL - 0.006, z, false).rotation.x = Math.PI / 2;
      mesh(new THREE.TorusGeometry(0.14, 0.022, 8, 28), seam, x, CEIL - 0.012, z, false).rotation.x = Math.PI / 2;
    }
    box(0.6, 0.02, 0.6, std({ color: 0xbdb7ac, roughness: 0.6 }), 1.3, CEIL - 0.012, z + 1.5, { shadow: false });
  }
  readingTable(kit, -18.3);

  lights(scene, root, { sky: 0xfff4e2, ground: 0x8a6440, ambient: 1.35, sun: 0.8, sunColor: 0xffe9c8,
    points: [[0, 2.9, 13.6], [0, 2.9, 6.8], [0, 2.9, 0], [0, 2.9, -6.8], [0, 2.9, -13.6]], pointColor: 0xffd9a0, intensity: 9, distance: 11 });

  kit.finish();
  return {
    slots: rows.slots, shelfY: i => SHELF_Y[i], route: rows.route, directions: rows.directions,
    setSigns: signSetter(signs, pairSign({ bg: '#efe6d2', line: '#7a4522', ink: '#2a1608' })),
    colliders, occluders, ceiling: CEIL,
    bounds: { x0: -HALF_W + 0.35, x1: HALF_W - 0.35, z0: -HALF_L + 0.5, z1: HALF_L - 0.5 },
    spawn: { x: 0, z: 19.4, yaw: 0 },
  };
}
