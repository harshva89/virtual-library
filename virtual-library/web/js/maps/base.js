// Base: the Grand Reading Hall.
// Trinity College Long Room: barrel vault, gallery, projecting oak bays, busts.
// Boston Public Library Bates Hall / NYPL Rose Room: long tables, green lamps, arched windows.
import * as THREE from 'three';
import { wood, herringbone, plaster } from '../textures.js';
import { createKit, windowMaker, clockFace, bust, readingTable, globe, chandelier, bookcaseRows } from './common.js';

export const id = 'base';
export const name = 'Base';
export const description = 'The Grand Reading Hall: oak bookcases, a barrel vault and long reading tables.';

const HALF_W = 8.1, HALF_L = 21, WALL_H = 6.6, GALLERY_Y = 3.25, CASE_X = 6.2;
const caseZ = i => 16.2 - i * 3.6;          // i = 0 is nearest the entrance

export function build(scene, info) {
  const kit = createKit(scene);
  const { root, box, mesh, colliders, occluders } = kit;
  const { oak, darkOak, stone, brass } = kit.materials;
  const std = o => new THREE.MeshStandardMaterial(o);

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

  // ---- windows, entrance door and clock ----
  const archWindow = windowMaker(kit);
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
  clockFace(kit, 0, 5.4, HALF_L - 0.06, Math.PI);

  // ---- bookcases, with busts and the closed upper gallery above them ----
  const shelving = bookcaseRows(kit, info, {
    caseX: CASE_X, caseZ,
    onCase({ side, z, outer, height }) {
      bust(kit, side * (CASE_X - outer / 2 + 0.22), height + 0.08, z, -side * Math.PI / 2);
      for (const e of [-1, 1]) box(0.14, WALL_H - GALLERY_Y, 0.14, oak, side * (HALF_W - 0.1), (WALL_H + GALLERY_Y) / 2, z + e * 0.85, { shadow: false });
      for (let k = 0; k < 5; k++) box(0.3, 0.05, 1.6, darkOak, side * (HALF_W - 0.16), GALLERY_Y + 0.35 + k * 0.55, z, { shadow: false });
    },
  });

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

  for (const z of [10.8, 3.6, -3.6, -10.8]) readingTable(kit, z);
  globe(kit, 0, -16.5);

  // ---- lighting (few lights: each one costs shading time on every pixel) ----
  root.add(new THREE.HemisphereLight(0xfff0d8, 0x4a2f1c, 1.4));
  const sun = new THREE.DirectionalLight(0xffe2b0, 1.7);
  sun.position.set(-9, 16, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 55 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  root.add(sun);

  for (const z of [14.4, 7.2, 0, -7.2, -14.4]) chandelier(kit, z);

  // soft window shafts
  const shaft = new THREE.MeshBasicMaterial({ color: 0xffdfa8, transparent: true, opacity: 0.028, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  for (let i = 1; i < 9; i += 2) {
    const p = mesh(new THREE.PlaneGeometry(1.4, 8), shaft, -5.3, 2.8, caseZ(i) - 1.8, false);
    p.rotation.z = 0.95; p.castShadow = p.receiveShadow = false;
  }

  kit.finish();
  return {
    ...shelving, colliders, occluders,
    bounds: { x0: -HALF_W + 0.35, x1: HALF_W - 0.35, z0: -HALF_L + 0.4, z1: HALF_L - 0.5 },
    spawn: { x: 0, z: 19.6, yaw: 0 },
  };
}
