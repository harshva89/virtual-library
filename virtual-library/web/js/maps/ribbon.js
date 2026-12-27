// Ribbon Hall, after Vennesla Library (Norway): timber ribs that sweep from the roof down into the
// bookcases, light strips along every rib and shelf, and a small fountain in the middle of the aisle.
import * as THREE from 'three';
import { wood, canvasTexture, rng } from '../textures.js';
import { createKit } from './common.js';
import { std, flat, floor, planks, board, signSetter, pairSign, aisleRows, lights, atmosphere } from './shared.js';

export const id = 'ribbon';
export const name = 'Ribbon Hall';
export const description = 'Sweeping timber ribs, glowing shelves, blue reading nooks and a fountain.';

const HALF_W = 7.6, HALF_L = 19.5, INNER = 3.6;
const SHELF_Y = [1.96, 1.55, 1.14, 0.73, 0.32];       // lower bays, as in the original
const caseZ = i => 15.3 - i * 3.4;

/** A band of constant thickness following a polyline [[x,y]...] with rounded corners. */
function ribbon(points, thickness, depth, radius = 0.35) {
  const path = new THREE.CurvePath();
  const v = points.map(p => new THREE.Vector2(...p));
  let from = v[0];
  for (let i = 1; i < v.length; i++) {
    if (i === v.length - 1) { path.add(new THREE.LineCurve(from, v[i])); break; }
    const r = Math.min(radius, v[i].distanceTo(v[i - 1]) / 2, v[i].distanceTo(v[i + 1]) / 2);
    const a = v[i].clone().add(v[i - 1].clone().sub(v[i]).setLength(r));
    const b = v[i].clone().add(v[i + 1].clone().sub(v[i]).setLength(r));
    path.add(new THREE.LineCurve(from, a));
    path.add(new THREE.QuadraticBezierCurve(a, v[i], b));
    from = b;
  }
  const line = [];
  for (const c of path.curves) for (const p of c.getPoints(c.isLineCurve ? 1 : 8)) {
    if (!line.length || line[line.length - 1].distanceTo(p) > 1e-4) line.push(p);
  }
  const offset = sign => line.map((p, i) => {
    const t = line[Math.min(i + 1, line.length - 1)].clone().sub(line[Math.max(i - 1, 0)]).normalize();
    return new THREE.Vector2(p.x - t.y * sign * thickness / 2, p.y + t.x * sign * thickness / 2);
  });
  const shape = new THREE.Shape([...offset(1), ...offset(-1).reverse()]);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export function build(scene, info) {
  atmosphere(scene, 0xcdb592, 30, 85, 0.3);
  const kit = createKit(scene);
  const { root, box, mesh, colliders, occluders } = kit;

  const birch = std({ map: wood([203, 164, 112], [0.6, 0.6], 4), roughness: 0.55 });
  const pale = std({ map: wood([222, 190, 140], [1, 1], 12), roughness: 0.65 });
  const edge = std({ color: 0xf2e3c4, roughness: 0.45 });
  const inside = std({ color: 0xf7efdc, emissive: 0x6b5a3c, roughness: 0.9 });
  const led = flat(0xfff1cf);
  const blue = std({ color: 0x1f6fa8, roughness: 0.85 });
  const slats = std({ map: canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#8f6c46'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) { g.fillStyle = '#d3b082'; g.fillRect(x, 0, 11, h); }
  }, [3, 3]), roughness: 0.8, side: THREE.DoubleSide });

  floor(kit, HALF_W * 2, HALF_L * 2, std({ map: planks([186, 134, 76], [7, 16]), roughness: 0.35 }));

  // ---- shelves ----
  const rows = aisleRows(kit, info, {
    inner: INNER, caseZ, lane: 2,
    face: { shelfY: SHELF_Y, height: 2.4, frame: edge, board: edge, back: inside, strip: led },
  });

  // ---- one rib per bookcase ----
  const signs = [];
  for (const { side, i, z, slots } of rows.cases) {
    const mirror = list => list.map(([u, y]) => [u * side, y]);
    // seat at the aisle end, sloping up over the bookcase
    const bench = mirror([[2.65, 0], [2.65, 0.42], [3.02, 0.42], [3.14, 0.55], [3.52, 2.46], [HALF_W - 0.3, 2.46]]);
    mesh(ribbon(bench, 0.09, 0.86, 0.18), edge, 0, 0, z);
    const trim = ribbon(bench, 0.11, 0.025, 0.18);                        // plywood edge on both sides
    for (const e of [-1, 1]) mesh(trim.clone(), birch, 0, 0, z + e * 0.44, false);
    box(0.3, 0.07, 0.8, blue, side * 2.85, 0.49, z);
    // on up the wall and across the roof
    const up = [[HALF_W - 0.75, 2.5], [HALF_W - 0.25, 2.95], [HALF_W - 0.25, 4.15], [HALF_W - 1.2, 5.1], [0, 6.25]];
    mesh(ribbon(mirror(up), 0.34, 0.42, 0.8), birch, 0, 0, z, false);
    const under = up.map(([u, y]) => [u - (u ? 0.17 : 0), y - 0.19]);
    mesh(ribbon(mirror(under), 0.035, 0.1, 0.8), led, 0, 0, z, false);

    colliders.push({ x0: side < 0 ? -HALF_W : 2.63, x1: side < 0 ? -2.63 : HALF_W, z0: z - 0.43, z1: z + 0.43 });
    signs.push({ mesh: board(root, 0.66, 0.46, side * 3.7, 2.76, z, -side * Math.PI / 2), slots });
  }

  // ---- roof, walls and louvred windows ----
  const glass = std({ color: 0xdfeef5, emissive: 0x9fc3d8, emissiveIntensity: 0.7, roughness: 0.2 });
  const louvre = std({ color: 0xcdb83e, roughness: 0.6 });
  for (const s of [-1, 1]) {
    mesh(ribbon([[s * HALF_W, 4.3], [s * (HALF_W - 1.05), 5.35], [0, 6.55]], 0.08, HALF_L * 2, 0.6), slats, 0, 0, 0, false);
    box(0.2, 4.4, HALF_L * 2, pale, s * (HALF_W + 0.1), 2.2, 0, { shadow: false });
    for (let z = -HALF_L + 0.8; z < HALF_L - 1; z += 3.4) {
      const at = z + 1.4;
      box(0.04, 1.3, 1.5, glass, s * (HALF_W - 0.01), 3.25, at, { shadow: false });
      for (let k = -3; k <= 3; k++) box(0.08, 1.34, 0.05, louvre, s * (HALF_W - 0.05), 3.25, at + k * 0.23, { shadow: false });
    }
  }
  for (const z of [-HALF_L, HALF_L]) {
    const s = new THREE.Shape([[-HALF_W, 0], [HALF_W, 0], [HALF_W, 4.3], [HALF_W - 1.05, 5.35], [0, 6.55],
      [1.05 - HALF_W, 5.35], [-HALF_W, 4.3]].map(p => new THREE.Vector2(...p)));
    mesh(new THREE.ShapeGeometry(s), std({ map: pale.map, roughness: 0.8, side: THREE.DoubleSide }), 0, 0, z, false);
  }
  // the faceted gable window at the far end
  const pane = new THREE.Shape([[-4.6, 1.5], [4.2, 1.5], [4.9, 3.9], [1.4, 5.5], [-3.6, 4.2]].map(p => new THREE.Vector2(...p)));
  mesh(new THREE.ShapeGeometry(pane), glass, 0, 0, -HALF_L + 0.03, false);
  for (let x = -3.6; x <= 4; x += 0.95) box(0.07, 2.5 + (x > -1 && x < 2.6 ? 1 : 0), 0.06, birch, x, x > -1 && x < 2.6 ? 3.3 : 2.8, -HALF_L + 0.07, { shadow: false });
  box(9.2, 0.14, 0.1, birch, -0.2, 1.5, -HALF_L + 0.08);
  box(2.4, 3, 0.08, birch, 0, 1.5, HALF_L - 0.06);                       // entrance door
  box(1.9, 2.6, 0.04, glass, 0, 1.4, HALF_L - 0.12, { shadow: false });
  // long ceiling light beside the ridge
  box(0.3, 0.05, HALF_L * 2 - 3, led, 1.6, 6.05, 0, { shadow: false });

  const fountain = buildFountain(kit);

  lights(scene, root, { sky: 0xfff6e6, ground: 0x9a7650, ambient: 1.35, sun: 0.9, sunColor: 0xffefd2,
    points: [[0, 4.6, 13], [0, 4.6, 4.5], [0, 4.6, -4.5], [0, 4.6, -13]], pointColor: 0xffe2ae, intensity: 12 });

  kit.finish();
  return {
    slots: rows.slots, shelfY: i => SHELF_Y[i], route: rows.route, directions: rows.directions,
    setSigns: signSetter(signs, pairSign({ bg: '#f4e8cc', line: '#1f6fa8', ink: '#2a1c0c' })),
    colliders, occluders, update: fountain, ceiling: 6,
    bounds: { x0: -HALF_W + 0.35, x1: HALF_W - 0.35, z0: -HALF_L + 0.4, z1: HALF_L - 0.5 },
    spawn: { x: 0, z: 18.6, yaw: 0 },
  };
}

/** Round stone basin with arcing jets. Returns the per-frame animation. */
function buildFountain(kit) {
  const { mesh, root, colliders } = kit;
  const stone = std({ color: 0xd8cfbd, roughness: 0.55 });
  const water = std({ color: 0x3f9fc0, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.85 });
  const profile = [[0, 0], [1.05, 0], [1.1, 0.08], [1.05, 0.42], [1.15, 0.5], [0.98, 0.52], [0.94, 0.18], [0, 0.18]]
    .map(p => new THREE.Vector2(...p));
  mesh(new THREE.LatheGeometry(profile, 48), stone, 0, 0, 0);
  mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.75, 20), stone, 0, 0.55, 0);
  mesh(new THREE.CylinderGeometry(0.34, 0.14, 0.12, 32), stone, 0, 0.94, 0);
  // not merged into the static scene: these move
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.95, 48).rotateX(-Math.PI / 2), water);
  pool.position.y = 0.4; root.add(pool);
  const ripples = [0, 1, 2].map(() => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
    ring.position.y = 0.405; root.add(ring);
    return ring;
  });
  const COUNT = 700, r = rng(21), seeds = Array.from({ length: COUNT }, () => [r(), r(), r()]);
  const positions = new Float32Array(COUNT * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const drops = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xe6f7ff, size: 0.028, transparent: true, opacity: 0.85, depthWrite: false }));
  drops.frustumCulled = false; root.add(drops);
  colliders.push({ x0: -1.1, x1: 1.1, z0: -1.1, z1: 1.1 });

  return time => {
    seeds.forEach(([phase, angle, spread], i) => {
      const t = (phase + time * 0.85) % 1, centre = i % 4 === 0;
      const a = centre ? angle * Math.PI * 2 : (Math.floor(angle * 10) / 10) * Math.PI * 2 + spread * 0.05;
      // centre jet rises and falls; ten side jets arc from the top bowl into the pool
      const reach = centre ? spread * 0.2 * t : 0.3 + t * 0.48;
      const y = centre ? 1 + 2.6 * t * (1 - t) : 1.0 + 1.3 * t - 1.9 * t * t;
      positions.set([Math.cos(a) * reach, y, Math.sin(a) * reach], i * 3);
    });
    geo.attributes.position.needsUpdate = true;
    ripples.forEach((ring, k) => {
      const t = (time * 0.45 + k / 3) % 1;
      ring.scale.setScalar(0.3 + t * 0.62);
      ring.material.opacity = 0.35 * (1 - t);
    });
  };
}
