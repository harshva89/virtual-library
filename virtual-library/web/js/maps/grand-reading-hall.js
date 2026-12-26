// The Grand Reading Hall.
// Trinity College Long Room: barrel vault, gallery, projecting oak bays, busts.
// Boston Public Library Bates Hall / NYPL Rose Room: long tables, green lamps, arched windows.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { wood, herringbone, plaster, canvasTexture } from '../textures.js';

export const name = 'Grand Reading Hall';

const HALF_W = 8.1, HALF_L = 21, WALL_H = 6.6, GALLERY_Y = 3.25;
const CASE_X = 6.2, CASE_DEPTH = 0.72, CASE_H = 2.72;
const caseZ = i => 16.2 - i * 3.6;          // i = 0 is nearest the entrance
const SHELF_Y = [2.14, 1.70, 1.26, 0.82, 0.38];

export function build(scene, info) {
  const root = new THREE.Group();
  scene.add(root);
  const colliders = [], occluders = [];
  const W = info.shelfWidth;

  const std = (o) => new THREE.MeshStandardMaterial(o);
  const oak = std({ map: wood([92, 54, 27]), roughness: 0.55 });
  const darkOak = std({ map: wood([52, 30, 17], [1, 1], 19), roughness: 0.5 });
  const stone = std({ map: plaster([6, 2]), roughness: 0.95 });
  const brass = std({ color: 0xc59a4a, metalness: 0.85, roughness: 0.3 });
  const marble = std({ color: 0xe8e2d6, roughness: 0.35 });
  const leather = std({ color: 0x1f3b2a, roughness: 0.6 });

  function box(w, h, d, mat, x, y, z, { shadow = true, parent = root } = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shadow;
    parent.add(m);
    return m;
  }
  function mesh(geo, mat, x, y, z, shadow = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shadow;
    root.add(m);
    return m;
  }

  // ---- shell ----
  const floor = mesh(new THREE.PlaneGeometry(HALF_W * 2, HALF_L * 2),
    std({ map: herringbone([8, 20]), roughness: 0.32, metalness: 0.05 }), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
  box(3, 0.012, HALF_L * 2 - 2, std({ color: 0x5c1620, roughness: 1 }), 0, 0.006, 0);
  for (const x of [-1.42, 1.42]) box(0.07, 0.014, HALF_L * 2 - 2, brass, x, 0.008, 0);

  for (const s of [-1, 1]) box(0.3, WALL_H, HALF_L * 2, stone, s * (HALF_W + 0.15), WALL_H / 2, 0, { shadow: false });
  for (const s of [-1, 1]) {
    const shape = new THREE.Shape();
    shape.moveTo(-HALF_W, 0); shape.lineTo(HALF_W, 0); shape.lineTo(HALF_W, WALL_H);
    shape.absarc(0, WALL_H, HALF_W, 0, Math.PI, false); shape.lineTo(-HALF_W, 0);
    const end = mesh(new THREE.ShapeGeometry(shape, 48),
      std({ color: 0xb9a582, roughness: 0.95, side: THREE.DoubleSide }), 0, 0, s * HALF_L, false);
    end.material.map = plaster([0.2, 0.2]);
  }

  // barrel vault with oak ribs
  const vault = mesh(new THREE.CylinderGeometry(HALF_W, HALF_W, HALF_L * 2, 48, 1, true, -Math.PI / 2, Math.PI),
    std({ map: wood([120, 78, 42], [14, 3], 5), side: THREE.BackSide, roughness: 0.75 }), 0, WALL_H, 0, false);
  vault.rotation.x = -Math.PI / 2;
  for (let z = -HALF_L + 0.6; z <= HALF_L; z += 3.6) {
    mesh(new THREE.TorusGeometry(HALF_W - 0.08, 0.14, 8, 64, Math.PI), darkOak, 0, WALL_H, z, false);
  }
  for (let k = 1; k < 8; k++) {
    const a = (k / 8) * Math.PI;
    box(0.1, 0.1, HALF_L * 2, darkOak, Math.cos(a) * (HALF_W - 0.08), WALL_H + Math.sin(a) * (HALF_W - 0.08), 0, { shadow: false });
  }
  for (const s of [-1, 1]) box(0.35, 0.35, HALF_L * 2, darkOak, s * (HALF_W - 0.1), WALL_H, 0, { shadow: false });

  // ---- windows (emissive panes + mullions) ----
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
    g.add(new THREE.Mesh(geo, glass));
    for (let k = 0; k <= 3; k++) box(0.05, h - r, 0.06, darkOak, -r + (k * w) / 3, (h - r) / 2, 0.02, { parent: g, shadow: false });
    for (let v = 0; v <= h - r + 0.01; v += (h - r) / 3) box(w, 0.05, 0.06, darkOak, 0, v, 0.02, { parent: g, shadow: false });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.08, 8, 40, Math.PI), darkOak);
    rim.position.set(0, h - r, 0.02); g.add(rim);
    box(w + 0.3, 0.12, 0.2, marble, 0, -0.06, 0.06, { parent: g, shadow: false });
  }
  for (let i = 0; i < 9; i++) {
    const z = caseZ(i) - 1.8;
    for (const s of [-1, 1]) {
      archWindow(1.6, 2.2, s * (HALF_W - 0.02), 0.85, z, -s * Math.PI / 2);
      archWindow(1.5, 2.4, s * (HALF_W - 0.02), 3.75, z, -s * Math.PI / 2);
    }
  }
  archWindow(6, 9, 0, 2.2, -HALF_L + 0.05, 0);

  // entrance door and clock
  box(3.4, 3.8, 0.12, darkOak, 0, 1.9, HALF_L - 0.08);
  for (const x of [-0.82, 0.82]) for (const y of [1, 2.75]) box(1.2, 1.4, 0.06, oak, x, y, HALF_L - 0.17);
  for (const x of [-0.14, 0.14]) mesh(new THREE.SphereGeometry(0.07, 16, 12), brass, x, 1.8, HALF_L - 0.24);
  const clock = mesh(new THREE.CircleGeometry(0.8, 48), std({ map: canvasTexture(256, 256, (g) => {
    g.fillStyle = '#f2ead6'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = g.fillStyle = '#221a10'; g.font = '22px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'].forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2; g.fillText(n, 128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100);
    });
    g.lineWidth = 7; g.beginPath(); g.moveTo(80, 100); g.lineTo(128, 128); g.lineTo(168, 62); g.stroke();
  }) }), 0, 5.4, HALF_L - 0.06, false);
  clock.rotation.y = Math.PI;
  const bezel = mesh(new THREE.TorusGeometry(0.84, 0.09, 10, 48), brass, 0, 5.4, HALF_L - 0.08, false);
  bezel.rotation.y = Math.PI;

  // ---- bookcases ----
  const slots = new Array(info.cabinetsPerHall);
  const signs = [];
  const bust = (x, y, z, ry) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; root.add(g);
    const add = (geo, px, py, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, marble); m.position.set(px, py, 0); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m);
    };
    add(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 20), 0, 0.07);
    add(new THREE.SphereGeometry(0.2, 24, 16), 0, 0.24, 0.7, 0.7, 1.05);
    add(new THREE.CylinderGeometry(0.06, 0.075, 0.14, 16), 0, 0.39);
    add(new THREE.SphereGeometry(0.12, 24, 18), 0, 0.53, 0.95, 1.18, 1);
  };

  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const x = side * CASE_X, z = caseZ(i), outer = W + 0.16;
      occluders.push(box(W + 0.02, CASE_H, 0.05, darkOak, x, CASE_H / 2, z));
      for (const e of [-1, 1]) box(0.08, CASE_H, CASE_DEPTH, oak, x + e * (W / 2 + 0.04), CASE_H / 2, z);
      for (const y of SHELF_Y) box(W, 0.04, CASE_DEPTH - 0.02, oak, x, y - 0.02, z);
      box(W, 0.1, CASE_DEPTH - 0.04, darkOak, x, 0.29, z);                    // plinth
      box(W, 0.22, CASE_DEPTH - 0.02, oak, x, 0.13, z);
      box(W, 0.06, CASE_DEPTH, oak, x, 2.62, z);
      box(outer + 0.14, 0.1, CASE_DEPTH + 0.14, darkOak, x, CASE_H + 0.03, z); // cornice
      box(outer + 0.06, 0.06, CASE_DEPTH + 0.06, brass, x, CASE_H - 0.05, z);
      colliders.push({ x0: x - outer / 2, x1: x + outer / 2, z0: z - CASE_DEPTH / 2, z1: z + CASE_DEPTH / 2 });

      // brass sign on the end that faces the aisle
      const endX = side * (CASE_X - outer / 2 - 0.012);
      const sign = mesh(new THREE.PlaneGeometry(0.66, 0.5),
        std({ color: 0xffffff, roughness: 0.4, metalness: 0.35 }), endX, 1.85, z, false);
      sign.rotation.y = -side * Math.PI / 2;
      sign.visible = false;
      signs[(side < 0 ? 0 : 10) + i] = sign;
      bust(side * (CASE_X - outer / 2 + 0.22), CASE_H + 0.08, z, -side * Math.PI / 2);

      const base = (side < 0 ? 0 : info.cabinetsPerHall / 2) + i * 2;
      slots[base] = { position: new THREE.Vector3(x, 0, z + CASE_DEPTH / 2), rotationY: 0 };
      slots[base + 1] = { position: new THREE.Vector3(x, 0, z - CASE_DEPTH / 2), rotationY: Math.PI };

      // gallery-level pilaster and empty press (the upper floor is not open to visitors)
      for (const e of [-1, 1]) box(0.14, WALL_H - GALLERY_Y, 0.14, oak, side * (HALF_W - 0.1), (WALL_H + GALLERY_Y) / 2, z + e * 0.85, { shadow: false });
      for (let k = 0; k < 5; k++) box(0.3, 0.05, 1.6, darkOak, side * (HALF_W - 0.16), GALLERY_Y + 0.35 + k * 0.55, z, { shadow: false });
    }
  }

  // ---- gallery & balustrade ----
  const balusterCount = Math.floor((HALF_L * 2) / 0.28);
  const balusters = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.028, 0.045, 0.82, 8), oak, balusterCount * 2);
  const m4 = new THREE.Matrix4();
  let n = 0;
  for (const s of [-1, 1]) {
    box(1.3, 0.14, HALF_L * 2, darkOak, s * (HALF_W - 0.65), GALLERY_Y, 0, { shadow: false });
    box(0.14, 0.09, HALF_L * 2, darkOak, s * (HALF_W - 1.27), GALLERY_Y + 0.93, 0, { shadow: false });
    box(0.05, 0.05, HALF_L * 2, brass, s * (HALF_W - 1.3), GALLERY_Y - 0.08, 0, { shadow: false });
    for (let i = 0; i < balusterCount; i++) {
      m4.makeTranslation(s * (HALF_W - 1.27), GALLERY_Y + 0.48, -HALF_L + 0.14 + i * 0.28);
      balusters.setMatrixAt(n++, m4);
    }
  }
  root.add(balusters);

  // ---- reading tables, green lamps, chairs ----
  const shadeMat = std({ color: 0x155c3c, emissive: 0x0d3f27, roughness: 0.25, side: THREE.DoubleSide });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffdf9e, toneMapped: false });
  for (const z of [10.8, 3.6, -3.6, -10.8]) {
    mesh(new RoundedBoxGeometry(1.5, 0.08, 3.6, 3, 0.03), oak, 0, 0.76, z);
    box(1.0, 0.012, 3.0, leather, 0, 0.802, z);
    for (const x of [-0.6, 0.6]) for (const dz of [-1.6, 1.6]) mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.72, 10), darkOak, x, 0.36, z + dz);
    for (const dz of [-0.9, 0.9]) {
      mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.03, 20), brass, 0, 0.815, z + dz);
      mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.34, 10), brass, 0, 0.99, z + dz);
      const shade = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 24, 1, true, -Math.PI / 2, Math.PI), shadeMat, 0, 1.17, z + dz);
      shade.rotation.x = -Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 10), glow, 0, 1.18, z + dz, false).rotation.x = Math.PI / 2;
    }
    for (const sx of [-1, 1]) for (const dz of [-1.1, 0, 1.1]) {
      const cx = sx * 1.05;
      box(0.46, 0.07, 0.46, leather, cx, 0.47, z + dz);
      for (const a of [-0.19, 0.19]) for (const b of [-0.19, 0.19]) box(0.045, 0.45, 0.045, darkOak, cx + a, 0.22, z + dz + b);
      box(0.05, 0.55, 0.46, darkOak, cx + sx * 0.22, 0.78, z + dz);
    }
    colliders.push({ x0: -1.3, x1: 1.3, z0: z - 1.8, z1: z + 1.8 });
  }

  // globe
  mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.8, 24), darkOak, 0, 0.4, -16.5);
  mesh(new THREE.SphereGeometry(0.5, 40, 28), std({ map: canvasTexture(512, 256, (g) => {
    g.fillStyle = '#b9a472'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#6d6a3f';
    [[90,80,55,35],[150,170,28,50],[265,75,40,28],[280,140,38,48],[370,80,80,42],[420,180,32,20]]
      .forEach(e => { g.beginPath(); g.ellipse(...e, 0.3, 0, 7); g.fill(); });
  }), roughness: 0.4 }), 0, 1.33, -16.5);
  mesh(new THREE.TorusGeometry(0.55, 0.02, 8, 48), brass, 0, 1.33, -16.5);
  colliders.push({ x0: -0.55, x1: 0.55, z0: -17.05, z1: -15.95 });

  // ---- lighting ----
  root.add(new THREE.HemisphereLight(0xfff0d8, 0x4a2f1c, 1.15));
  const sun = new THREE.DirectionalLight(0xffe2b0, 1.7);
  sun.position.set(-9, 16, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 55 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  root.add(sun);

  // chandeliers
  for (const z of [14.4, 7.2, 0, -7.2, -14.4]) {
    mesh(new THREE.CylinderGeometry(0.015, 0.015, 8.6, 6), brass, 0, 10.3, z, false);
    mesh(new THREE.TorusGeometry(0.8, 0.045, 8, 40), brass, 0, 6, z, false).rotation.x = Math.PI / 2;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      mesh(new THREE.SphereGeometry(0.07, 12, 8), glow, Math.cos(a) * 0.8, 6.14, z + Math.sin(a) * 0.8, false);
    }
    const l = new THREE.PointLight(0xffc77a, 28, 18, 1.8); l.position.set(0, 5.8, z); root.add(l);
  }
  for (const x of [-4.4, 4.4]) for (const z of [12.6, 3.6, -5.4, -14.4]) {
    const l = new THREE.PointLight(0xffd096, 7, 8, 1.6); l.position.set(x, 2.9, z); root.add(l);
  }

  // soft window shafts
  const shaft = new THREE.MeshBasicMaterial({ color: 0xffdfa8, transparent: true, opacity: 0.028, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  for (let i = 1; i < 9; i += 2) {
    const p = mesh(new THREE.PlaneGeometry(1.4, 8), shaft, -5.3, 2.8, caseZ(i) - 1.8, false);
    p.rotation.z = 0.95; p.castShadow = p.receiveShadow = false;
  }

  function setSigns(cabinets) {
    const bySlot = new Map(cabinets.map(c => [c.slot, c]));
    signs.forEach((sign, idx) => {
      const side = idx < 10 ? 0 : 1, i = idx % 10, base = side * (info.cabinetsPerHall / 2) + i * 2;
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
            new THREE.Vector3(lane, 0, z), new THREE.Vector3(side * CASE_X, 0, z)];
  }

  return {
    slots, shelfY: i => SHELF_Y[i], colliders, occluders, setSigns, route,
    bounds: { x0: -HALF_W + 0.35, x1: HALF_W - 0.35, z0: -HALF_L + 0.4, z1: HALF_L - 0.5 },
    spawn: { x: 0, z: 19.6, yaw: 0 },
  };
}
