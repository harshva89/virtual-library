// Building blocks shared by every map. Each function takes a `kit` and adds objects to it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wood, plaster, canvasTexture } from '../textures.js';

const std = o => new THREE.MeshStandardMaterial(o);

/** Scene builder. Static meshes are collected and merged per material by finish(). */
export function createKit(scene) {
  const root = new THREE.Group();
  scene.add(root);
  const parts = [], colliders = [], occluders = [];
  const materials = {
    oak: std({ map: wood([92, 54, 27]), roughness: 0.55 }),
    darkOak: std({ map: wood([52, 30, 17], [1, 1], 19), roughness: 0.5 }),
    stone: std({ map: plaster([6, 2]), roughness: 0.95 }),
    brass: std({ color: 0xc59a4a, metalness: 0.85, roughness: 0.3 }),
    marble: std({ color: 0xe8e2d6, roughness: 0.35 }),
    leather: std({ color: 0x1f3b2a, roughness: 0.6 }),
    lampShade: std({ color: 0x155c3c, emissive: 0x0d3f27, roughness: 0.25, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffdf9e, toneMapped: false }),
  };

  function mesh(geo, mat, x, y, z, shadow = true, parent = root) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shadow;
    parent.add(m);
    parts.push(m);
    return m;
  }
  const box = (w, h, d, mat, x, y, z, { shadow = true, parent = root } = {}) =>
    mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, shadow, parent);

  /** Merge the collected meshes: a few dozen draw calls instead of over a thousand. */
  function finish() {
    root.updateMatrixWorld(true);
    const groups = new Map();
    for (const m of parts) {
      const id = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}`;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(m);
    }
    for (const list of groups.values()) {
      const geometries = list.map(m => (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone())
        .applyMatrix4(m.matrixWorld));
      const merged = new THREE.Mesh(mergeGeometries(geometries), list[0].material);
      merged.castShadow = list[0].castShadow;
      merged.receiveShadow = list[0].receiveShadow;
      for (const m of list) m.removeFromParent();
      root.add(merged);
      geometries.forEach(g => g.dispose());
    }
  }

  return { root, materials, colliders, occluders, mesh, box, finish };
}

/** Returns archWindow(width, height, x, y, z, rotationY). */
export function windowMaker(kit) {
  const { root, box, mesh } = kit, { darkOak, marble } = kit.materials;
  const sky = canvasTexture(128, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#bcd6f2'); grd.addColorStop(0.65, '#fbe9c4'); grd.addColorStop(1, '#d9b879');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  });
  const glass = new THREE.MeshBasicMaterial({ map: sky, toneMapped: false });
  function archWindow(w, h, x, y, z, rotY) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY; root.add(g);
    const r = w / 2, s = new THREE.Shape();
    s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - r); s.absarc(0, h - r, r, 0, Math.PI, false); s.lineTo(-r, 0);
    const geo = new THREE.ShapeGeometry(s, 32), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + 0.5, uv.getY(i) / h);
    mesh(geo, glass, 0, 0, 0, false, g);
    for (let k = 0; k <= 3; k++) box(0.05, h - r, 0.06, darkOak, -r + (k * w) / 3, (h - r) / 2, 0.02, { parent: g, shadow: false });
    for (let v = 0; v <= h - r + 0.01; v += (h - r) / 3) box(w, 0.05, 0.06, darkOak, 0, v, 0.02, { parent: g, shadow: false });
    mesh(new THREE.TorusGeometry(r, 0.08, 8, 40, Math.PI), darkOak, 0, h - r, 0.02, false, g);
    box(w + 0.3, 0.12, 0.2, marble, 0, -0.06, 0.06, { parent: g, shadow: false });
  }
  return archWindow;
}

export function clockFace(kit, x, y, z, rotY) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY; kit.root.add(g);
  kit.mesh(new THREE.CircleGeometry(0.8, 48), std({ map: canvasTexture(256, 256, (g) => {
    g.fillStyle = '#f2ead6'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = g.fillStyle = '#221a10'; g.font = '22px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'].forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2; g.fillText(n, 128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100);
    });
    g.lineWidth = 7; g.beginPath(); g.moveTo(80, 100); g.lineTo(128, 128); g.lineTo(168, 62); g.stroke();
  }) }), 0, 0, 0, false, g);
  kit.mesh(new THREE.TorusGeometry(0.84, 0.09, 10, 48), kit.materials.brass, 0, 0, 0.02, false, g);
}

/** Marble bust on top of a bookcase. */
export function bust(kit, x, y, z, ry) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; kit.root.add(g);
  const add = (geo, px, py, sx = 1, sy = 1, sz = 1) =>
    kit.mesh(geo, kit.materials.marble, px, py, 0, true, g).scale.set(sx, sy, sz);
  add(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 20), 0, 0.07);
  add(new THREE.SphereGeometry(0.2, 24, 16), 0, 0.24, 0.7, 0.7, 1.05);
  add(new THREE.CylinderGeometry(0.06, 0.075, 0.14, 16), 0, 0.39);
  add(new THREE.SphereGeometry(0.12, 24, 18), 0, 0.53, 0.95, 1.18, 1);
}

/** Long reading table with two green lamps and six chairs, centred at (0, z). */
export function readingTable(kit, z) {
  const { box, mesh } = kit, { oak, darkOak, brass, leather, lampShade, glow } = kit.materials;
    mesh(new RoundedBoxGeometry(1.5, 0.08, 3.6, 3, 0.03), oak, 0, 0.76, z);
    box(1.0, 0.012, 3.0, leather, 0, 0.802, z);
    for (const x of [-0.6, 0.6]) for (const dz of [-1.6, 1.6]) mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.72, 10), darkOak, x, 0.36, z + dz);
    for (const dz of [-0.9, 0.9]) {
      mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.03, 20), brass, 0, 0.815, z + dz);
      mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.34, 10), brass, 0, 0.99, z + dz);
      const shade = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 24, 1, true, -Math.PI / 2, Math.PI), lampShade, 0, 1.17, z + dz);
      shade.rotation.x = -Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 10), glow, 0, 1.18, z + dz, false).rotation.x = Math.PI / 2;
    }
    for (const sx of [-1, 1]) for (const dz of [-1.1, 0, 1.1]) {
      const cx = sx * 1.05;
      box(0.46, 0.07, 0.46, leather, cx, 0.47, z + dz);
      for (const a of [-0.19, 0.19]) for (const b of [-0.19, 0.19]) box(0.045, 0.45, 0.045, darkOak, cx + a, 0.22, z + dz + b);
      box(0.05, 0.55, 0.46, darkOak, cx + sx * 0.22, 0.78, z + dz);
    }
    kit.colliders.push({ x0: -1.3, x1: 1.3, z0: z - 1.8, z1: z + 1.8 });
}

export function globe(kit, x, z) {
  const { mesh } = kit, { darkOak, brass } = kit.materials;
  mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.8, 24), darkOak, x, 0.4, z);
  mesh(new THREE.SphereGeometry(0.5, 40, 28), std({ map: canvasTexture(512, 256, (g) => {
    g.fillStyle = '#b9a472'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#6d6a3f';
    [[90,80,55,35],[150,170,28,50],[265,75,40,28],[280,140,38,48],[370,80,80,42],[420,180,32,20]]
      .forEach(e => { g.beginPath(); g.ellipse(...e, 0.3, 0, 7); g.fill(); });
  }), roughness: 0.4 }), x, 1.33, z);
  mesh(new THREE.TorusGeometry(0.55, 0.02, 8, 48), brass, x, 1.33, z);
  kit.colliders.push({ x0: x - 0.55, x1: x + 0.55, z0: z - 0.55, z1: z + 0.55 });
}

/** Brass ring of lamps with a warm light, hanging at (0, z). */
export function chandelier(kit, z) {
  const { mesh, root } = kit, { brass, glow } = kit.materials;
    mesh(new THREE.CylinderGeometry(0.015, 0.015, 8.6, 6), brass, 0, 10.3, z, false);
    mesh(new THREE.TorusGeometry(0.8, 0.045, 8, 40), brass, 0, 6, z, false).rotation.x = Math.PI / 2;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      mesh(new THREE.SphereGeometry(0.07, 12, 8), glow, Math.cos(a) * 0.8, 6.14, z + Math.sin(a) * 0.8, false);
    }
    const l = new THREE.PointLight(0xffc77a, 28, 18, 1.8); l.position.set(0, 5.8, z); root.add(l);
}

/**
 * Two rows of free-standing double-sided bookcases, one row each side of a central aisle.
 * Returns the shelf-related part of the map contract (slots, shelfY, signs, route, directions).
 */
export function bookcaseRows(kit, info, { caseX, caseZ, onCase }) {
  const { box, mesh, colliders, occluders } = kit, { oak, darkOak, brass } = kit.materials;
  const W = info.shelfWidth, DEPTH = 0.72, HEIGHT = 2.72, SHELF_Y = [2.14, 1.70, 1.26, 0.82, 0.38];
  const perSide = info.cabinetsPerHall / 4;
  const slots = new Array(info.cabinetsPerHall), signs = [];

  for (const side of [-1, 1]) {
    for (let i = 0; i < perSide; i++) {
      const x = side * caseX, z = caseZ(i), outer = W + 0.16;
      occluders.push(box(W + 0.02, HEIGHT, 0.05, darkOak, x, HEIGHT / 2, z));
      for (const e of [-1, 1]) box(0.08, HEIGHT, DEPTH, oak, x + e * (W / 2 + 0.04), HEIGHT / 2, z);
      for (const y of SHELF_Y) box(W, 0.04, DEPTH - 0.02, oak, x, y - 0.02, z);
      box(W, 0.1, DEPTH - 0.04, darkOak, x, 0.29, z);                    // plinth
      box(W, 0.22, DEPTH - 0.02, oak, x, 0.13, z);
      box(W, 0.06, DEPTH, oak, x, 2.62, z);
      box(outer + 0.14, 0.1, DEPTH + 0.14, darkOak, x, HEIGHT + 0.03, z); // cornice
      box(outer + 0.06, 0.06, DEPTH + 0.06, brass, x, HEIGHT - 0.05, z);
      colliders.push({ x0: x - outer / 2, x1: x + outer / 2, z0: z - DEPTH / 2, z1: z + DEPTH / 2 });

      // brass sign on the end that faces the aisle (not merged: its texture changes per hall)
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.5),
        std({ color: 0xffffff, roughness: 0.4, metalness: 0.35 }));
      sign.position.set(side * (caseX - outer / 2 - 0.012), 1.85, z);
      sign.rotation.y = -side * Math.PI / 2;
      sign.visible = false;
      kit.root.add(sign);
      signs[(side < 0 ? 0 : perSide) + i] = sign;
      onCase?.({ side, i, x, z, outer, height: HEIGHT });

      const base = (side < 0 ? 0 : info.cabinetsPerHall / 2) + i * 2;
      slots[base] = { position: new THREE.Vector3(x, 0, z + DEPTH / 2), rotationY: 0 };
      slots[base + 1] = { position: new THREE.Vector3(x, 0, z - DEPTH / 2), rotationY: Math.PI };
    }
  }

  function setSigns(cabinets) {
    const bySlot = new Map(cabinets.map(c => [c.slot, c]));
    signs.forEach((sign, idx) => {
      const side = idx < perSide ? 0 : 1, i = idx % perSide, base = side * (info.cabinetsPerHall / 2) + i * 2;
      const faces = [bySlot.get(base), bySlot.get(base + 1)];
      sign.material.map?.dispose();
      sign.visible = faces.some(Boolean);
      if (!sign.visible) return;
      sign.material.map = canvasTexture(528, 400, (g, w, h) => {
        g.fillStyle = '#c8a35a'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#3b260c'; g.lineWidth = 8; g.strokeRect(14, 14, w - 28, h - 28);
        g.fillStyle = '#24170a'; g.textAlign = 'center';
        faces.forEach((c, f) => {
          if (!c) return;
          const y = 80 + f * 180;
          g.font = 'bold 46px Georgia'; g.fillText(c.genre, w / 2, y, w - 60);
          g.font = '34px Georgia'; g.fillText(c.range, w / 2, y + 48, w - 60);
          g.font = 'italic 24px Georgia'; g.fillText(f === 0 ? 'this side of the entrance' : 'far side', w / 2, y + 84, w - 60);
        });
      });
      sign.material.needsUpdate = true;
    });
  }

  function route(from, slotIndex) {
    const s = slots[slotIndex], side = Math.sign(s.position.x);
    const lane = side * 3, z = s.position.z + (s.rotationY ? -0.9 : 0.9);
    return [new THREE.Vector3(from.x, 0, from.z), new THREE.Vector3(lane, 0, from.z),
            new THREE.Vector3(lane, 0, z), new THREE.Vector3(side * caseX, 0, z)];
  }

  function directions({ hall, slot, shelf, position }) {
    const half = info.cabinetsPerHall / 2, side = slot < half ? 'left' : 'right';
    const bookcase = Math.floor((slot % half) / 2) + 1;
    const face = slot % 2 === 0 ? 'the face you see as you walk in' : 'the far face (walk past it, then turn around)';
    return `Hall ${hall + 1}, ${side} side, bookcase ${bookcase} from the entrance, ${face}. ` +
      `Shelf ${shelf + 1} from the top, book ${position} from the left.`;
  }

  return { slots, shelfY: i => SHELF_Y[i], setSigns, route, directions };
}
