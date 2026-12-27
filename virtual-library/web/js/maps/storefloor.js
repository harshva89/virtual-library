// The floor plan shared by both bookshops:
//   12 bays along each side wall, 8 + 8 back to back on a central partition, and one display
//   table per genre in the two aisles. Table books show their covers and can be picked up.
import * as THREE from 'three';
import { placeholderCover, bookColor } from '../surfaces.js';
import { assetUrl } from '../assets.js';
import { std, board, shelfFace, faceCollider, FACE_DEPTH, SHELF_Y } from './shared.js';

export const HALF_W = 6.75 + FACE_DEPTH, HALF_L = 23;
const WALL_X = 6.75, BAY = 3.32, AISLE_X = 3.56, CROSS_Z = 17.4;
const TABLE_GAP = 3.35, TABLE_Z = 15.2, PER_AISLE = 9;
const bayZ = (i, n) => ((n - 1) / 2 - i) * BAY;            // i = 0 nearest the entrance

/** Shelves, colliders, walking guide and directions. Slots run as one continuous loop. */
export function storeShelves(kit, info, face) {
  const slots = [];
  const add = (x, z, ry) => slots.push(shelfFace(kit, info, { ...face, x, z, ry }));
  for (let i = 0; i < 12; i++) add(-WALL_X, bayZ(i, 12), Math.PI / 2);          // left wall, going back
  for (let i = 0; i < 8; i++) add(-FACE_DEPTH, bayZ(7 - i, 8), -Math.PI / 2);   // partition, coming forward
  for (let i = 0; i < 8; i++) add(FACE_DEPTH, bayZ(i, 8), Math.PI / 2);         // other side, going back
  for (let i = 0; i < 12; i++) add(WALL_X, bayZ(11 - i, 12), -Math.PI / 2);     // right wall, coming forward
  for (const x of [-WALL_X, WALL_X]) faceCollider(kit, { x, z: 0, ry: x < 0 ? Math.PI / 2 : -Math.PI / 2 }, 6 * BAY);
  const half = 4 * BAY + 0.02;
  kit.colliders.push({ x0: -FACE_DEPTH, x1: FACE_DEPTH, z0: -half, z1: half });

  function route(from, index) {
    const s = slots[index].position, side = Math.sign(s.x);
    const lane = side * (Math.abs(s.x) > 1 ? AISLE_X + 2.1 : AISLE_X - 2.1);
    const points = [new THREE.Vector3(from.x, 0, from.z)];
    if (Math.sign(from.x) !== side && Math.abs(from.z) < CROSS_Z) {          // go round the partition
      const end = (from.z + s.z >= 0 ? 1 : -1) * CROSS_Z;
      points.push(new THREE.Vector3(from.x, 0, end), new THREE.Vector3(lane, 0, end));
    } else points.push(new THREE.Vector3(lane, 0, from.z));
    points.push(new THREE.Vector3(lane, 0, s.z), new THREE.Vector3(s.x - Math.sign(s.x - lane) * 0.3, 0, s.z));
    return points;
  }

  function directions({ hall, slot, shelf, position }) {
    let where;
    if (slot < 12) where = `left aisle, wall bay ${slot + 1} from the entrance`;
    else if (slot < 20) where = `left aisle, middle shelving, bay ${20 - slot} from the entrance`;
    else if (slot < 28) where = `right aisle, middle shelving, bay ${slot - 19} from the entrance`;
    else where = `right aisle, wall bay ${40 - slot} from the entrance`;
    return `Hall ${hall + 1}, ${where}. Shelf ${shelf + 1} from the top, book ${position} from the left.`;
  }

  return { slots, shelfY: i => SHELF_Y[i], route, directions };
}

/** Spread values (already sorted, high to low) so neighbours are at least TABLE_GAP apart. */
function spread(tables) {
  tables.sort((a, b) => b.z - a.z);
  tables.forEach((t, i) => t.z = Math.min(t.z, i ? tables[i - 1].z - TABLE_GAP : TABLE_Z));
  for (let i = tables.length - 1; i >= 0; i--) {
    tables[i].z = Math.max(tables[i].z, i === tables.length - 1 ? -TABLE_Z : tables[i + 1].z + TABLE_GAP);
  }
}

const unit = new THREE.BoxGeometry(1, 1, 1), plane = new THREE.PlaneGeometry(1, 1);
const pages = std({ color: 0xeee3c6, roughness: 0.9 });
const stackCloth = std({ roughness: 0.6 });

/** A box with two materials instead of six (two draw calls): 0 = cloth (spine, boards), 1 = paper edges. */
const bookBox = new THREE.BoxGeometry(1, 1, 1);
{
  const index = Array.from(bookBox.index.array), face = i => index.slice(i * 6, i * 6 + 6);
  bookBox.setIndex([1, 4, 5, 0, 2, 3].flatMap(face));
  bookBox.clearGroups(); bookBox.addGroup(0, 18, 0); bookBox.addGroup(18, 18, 1);
}

/** The copies under the displayed books: two instanced meshes (boards and paper) per table. */
function stacks(copies) {
  const boards = new THREE.InstancedMesh(unit, stackCloth, copies.length * 2);
  const paper = new THREE.InstancedMesh(unit, pages, copies.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), s = new THREE.Vector3(), color = new THREE.Color();
  copies.forEach((c, i) => {
    q.setFromAxisAngle(up, c.yaw);
    for (const [k, e] of [-1, 1].entries()) {
      boards.setMatrixAt(i * 2 + k, m.compose(p.set(c.x, c.y + e * c.t * 0.4, c.z), q, s.set(c.w, c.t * 0.14, c.h)));
      boards.setColorAt(i * 2 + k, color.set(c.color));
    }
    paper.setMatrixAt(i, m.compose(p.set(c.x, c.y, c.z), q, s.set(c.w * 0.94, c.t * 0.68, c.h * 0.95)));
  });
  return [boards, paper];
}
const loader = new THREE.TextureLoader();

/**
 * One table per genre.
 * style: { furniture(group), spots: [{x, z, y, upright, ry}], half: {x, z}, sign: {bg, ink, line}, signY }
 */
export function genreTables(kit, slots, style) {
  const tables = [], pickables = [];
  for (let i = 0; i < PER_AISLE * 2; i++) {
    const group = new THREE.Group(), books = new THREE.Group();
    group.visible = false; group.add(books); kit.root.add(group);
    style.furniture(group);
    const signs = [0, Math.PI].map(ry => board(group, 0.78, 0.22, 0, style.signY, ry ? -0.006 : 0.006, ry));
    const collider = { x0: 0, x1: 0, z0: 1e4, z1: 1e4 };
    kit.colliders.push(collider);
    tables.push({ group, books, signs, collider, job: 0, loaded: false, covers: [] });
  }

  function clear(t) {
    t.job++; t.loaded = false;
    for (const m of t.books.children) {
      const at = pickables.indexOf(m);
      if (at >= 0) pickables.splice(at, 1);
      m.userData.dispose?.();
      if (m.isInstancedMesh) m.dispose();
    }
    t.books.clear();
  }

  /** Called when the hall changes: give every genre in this hall its own table near its shelves. */
  function arrange(cabinets) {
    const genres = new Map();
    for (const c of cabinets) {
      if (!genres.has(c.genre)) genres.set(c.genre, []);
      genres.get(c.genre).push(c);
    }
    const aisles = [[], []];
    for (const [genre, list] of genres) {
      const side = slots[list[0].slot].position.x < 0 ? 0 : 1;
      const near = list.filter(c => (slots[c.slot].position.x < 0 ? 0 : 1) === side);
      const z = near.reduce((sum, c) => sum + slots[c.slot].position.z, 0) / near.length;
      const room = aisles[side].length < PER_AISLE ? side : 1 - side;
      aisles[room].push({ genre, z, cabinets: list });
    }
    let n = 0;
    aisles.forEach((list, side) => {
      spread(list);
      for (const item of list) {
        const t = tables[n++], x = side ? AISLE_X : -AISLE_X;
        clear(t);
        t.group.visible = true;
        t.group.position.set(x, 0, item.z);
        t.cabinets = item.cabinets;
        Object.assign(t.collider, { x0: x - style.half.x, x1: x + style.half.x, z0: item.z - style.half.z, z1: item.z + style.half.z });
        for (const sign of t.signs) sign.userData.paint((g, w, h) => {
          g.fillStyle = style.sign.bg; g.fillRect(0, 0, w, h);
          g.strokeStyle = style.sign.line; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12);
          g.fillStyle = style.sign.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.font = `bold ${h * 0.42}px Georgia`; g.fillText(item.genre.toUpperCase(), w / 2, h / 2, w - 30);
        });
      }
    });
    for (; n < tables.length; n++) {
      clear(tables[n]);
      tables[n].group.visible = false;
      Object.assign(tables[n].collider, { x0: 0, x1: 0, z0: 1e4, z1: 1e4 });
    }
  }

  /** One displayed book: a clickable block with its cover, on a short stack of copies. */
  function place(t, book, spot, index, copies) {
    const w = book.h * 0.66, thick = Math.max(0.025, book.t);
    const cloth = std({ color: book.color || bookColor(book.key), roughness: 0.6 });
    const copy = new THREE.Mesh(bookBox, [cloth, pages]);
    copy.scale.set(w, book.h, thick);
    const cover = std({ roughness: 0.5 });
    cover.map = placeholderCover({ key: book.key, title: book.title, authors: [book.author] });
    const front = new THREE.Mesh(plane, cover);
    front.position.z = 0.502;
    copy.add(front);
    const below = spot.upright ? 0 : 1 + index % 4;          // copies underneath
    if (spot.upright) {
      copy.position.set(spot.x, spot.y + book.h / 2, spot.z);
      copy.rotation.set(-0.12, spot.ry, 0, 'YXZ');
    } else {
      copy.position.set(spot.x, spot.y + below * thick + thick / 2, spot.z);
      copy.rotation.set(-Math.PI / 2, 0, spot.ry + ((index * 37) % 7 - 3) * 0.02, 'YXZ');
    }
    for (let k = 0; k < below; k++) {
      copies.push({ x: spot.x, y: spot.y + k * thick + thick / 2, z: spot.z, w, h: book.h, t: thick,
        yaw: copy.rotation.z + ((k * 53 + index) % 5 - 2) * 0.025, color: cloth.color });
    }
    copy.userData = { book, display: true, dispose: () => { cover.map.dispose(); cover.dispose(); cloth.dispose(); } };
    t.books.add(copy);
    pickables.push(copy);
    return cover;
  }

  /** Swap the lettered placeholder for the real front cover, if there is one. */
  async function showCover(t, job, book, material) {
    try {
      let url = book.assets.includes('front') ? assetUrl(book.key, 'front') : null;
      if (!url) {
        const d = await (await fetch(`/api/book?key=${encodeURIComponent(book.key)}`)).json();
        url = d.cover ? `/api/cover/${d.cover}` : d.coverUrl;
      }
      if (!url) return;
      const texture = await loader.loadAsync(url);
      if (t.job !== job) return texture.dispose();
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      material.map.dispose();
      material.map = texture;
      material.needsUpdate = true;
    } catch { /* no cover: the lettered one stays */ }
  }

  async function load(t) {
    const job = ++t.job;
    t.loaded = true;
    try {
      const books = await (await fetch(`/api/cabinet/${t.cabinets[0].id}`)).json();
      if (t.job !== job) return;
      const count = Math.min(style.spots.length, books.length);
      const chosen = Array.from({ length: count }, (_, i) => books[Math.floor(i * books.length / count)]);
      const copies = [];
      const covers = chosen.map((book, i) => [book, place(t, book, style.spots[i], i, copies)]);
      t.books.add(...stacks(copies));
      t.books.updateMatrixWorld(true);
      for (const [book, material] of covers) {
        if (t.job !== job) return;
        await showCover(t, job, book, material);          // one at a time: leave connections for search
      }
    } catch (error) {
      console.error(error);
      if (t.job === job) t.loaded = false;
    }
  }

  /** Books are only built and drawn for tables near the reader. */
  function update(time, camera) {
    for (const t of tables) {
      if (!t.group.visible) continue;
      const distance = Math.hypot(camera.position.x - t.group.position.x, camera.position.z - t.group.position.z);
      t.books.visible = distance < 15;
      if (distance < 12 && !t.loaded) load(t);
    }
  }

  return { arrange, update, pickables };
}

/** Books lying and standing on a rectangular top: cols x rows stacks, plus a few facing forward. */
export function tableSpots({ y, cols, rows, width, length, upright = 0, uprightY = y }) {
  const spots = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    spots.push({ x: (c - (cols - 1) / 2) * width / cols, z: ((rows - 1) / 2 - r) * length / rows, y, ry: 0 });
  }
  for (let i = 0; i < upright; i++) {
    const front = i % 2 === 0;
    spots.push({ x: (Math.floor(i / 2) - (Math.ceil(upright / 2) - 1) / 2) * 0.26, z: front ? 0.12 : -0.12,
                 y: uprightY, upright: true, ry: front ? 0 : Math.PI });
  }
  return spots;
}
