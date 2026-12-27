// Streams books into the 3D shelves with two levels of detail per bookcase face:
//   far   generated spine lettering (A), one low-resolution texture per shelf
//   near  the spine JPGs (B), composed into one texture per shelf and swapped in when complete
// Each shelf is a single draw call however many books it holds.
import * as THREE from 'three';
import { bookColor, drawSpine } from './surfaces.js';
import { fetchSpines } from './assets.js';

const DEPTH = 0.23, SETBACK = 0.03, LABEL_H = 0.38;
const FAR_PX = 400, NEAR_PX = 1024;              // texture pixels per metre
const FAR_IN = 11, FAR_OUT = 14;                 // metres; the gap stops flicker at the boundary
const NEAR_IN = 3.3, NEAR_OUT = 4.8, NEAR_MAX = 5;
const unit = new THREE.BoxGeometry(1, 1, 1);
const cloth = new THREE.MeshStandardMaterial({ roughness: 0.62 });
const paper = new THREE.MeshStandardMaterial({ color: 0xe9dcb8, roughness: 0.9 });

export class Shelves {
  constructor(scene, map, info) {
    Object.assign(this, { scene, map, info, loaded: new Map(), cabinets: [], jobs: [], fetching: 0, taken: null });
    this.plane = new THREE.PlaneGeometry(info.shelfWidth, LABEL_H);
  }

  setHall(cabinets) {
    for (const id of [...this.loaded.keys()]) this.unload(id);
    this.cabinets = cabinets;
    for (const c of cabinets) this.load(c);       // coloured boxes are cheap: whole hall at once
  }

  load(c) {
    const slot = this.map.slots[c.slot];
    const group = new THREE.Group();
    group.position.copy(slot.position);
    group.rotation.y = slot.rotationY;
    const entry = { id: c.id, group, slot, far: null, near: null };
    this.loaded.set(c.id, entry);
    fetch(`/api/cabinet/${c.id}`).then(r => r.json()).then(books => {
      if (this.loaded.get(c.id) !== entry) return;      // hall changed meanwhile
      const covers = new THREE.InstancedMesh(unit, cloth, books.length);
      const pages = new THREE.InstancedMesh(unit, paper, books.length);
      const m = new THREE.Matrix4(), color = new THREE.Color(), q = new THREE.Quaternion();
      const p = new THREE.Vector3(), s = new THREE.Vector3();
      books.forEach((b, i) => {
        const x = -this.info.shelfWidth / 2 + b.x + b.t / 2, y = this.map.shelfY(b.shelf);
        covers.setMatrixAt(i, m.compose(p.set(x, y + b.h / 2, -SETBACK - DEPTH / 2), q, s.set(b.t, b.h, DEPTH)));
        covers.setColorAt(i, color.set(b.color || bookColor(b.key)));
        pages.setMatrixAt(i, m.compose(p.set(x, y + b.h - 0.001, -SETBACK - DEPTH / 2 - 0.008), q,
          s.set(b.t * 0.72, 0.006, DEPTH - 0.028)));
      });
      covers.userData.books = books;
      group.add(covers, pages);
      group.updateMatrixWorld(true);
      this.scene.add(group);
      const rows = Array.from({ length: this.info.shelves }, (_, i) => books.filter(b => b.shelf === i));
      Object.assign(entry, { books, rows, covers, pages });
    }).catch(err => {
      console.error(err);
      setTimeout(() => { if (this.loaded.get(c.id) === entry) this.load(c); }, 2000);     // try again
    });
  }

  /** Distance from the reader to the front of a bookcase face; Infinity when standing behind it. */
  distance(entry, pos) {
    const { position, rotationY } = entry.slot;
    const dx = pos.x - position.x, dz = pos.z - position.z, sin = Math.sin(rotationY), cos = Math.cos(rotationY);
    const x = dx * cos - dz * sin, z = dx * sin + dz * cos;
    if (z < -0.1) return Infinity;
    return Math.hypot(Math.max(0, Math.abs(x) - this.info.shelfWidth / 2), z);
  }

  /** Decide which faces need which detail. Cheap; call a few times a second. */
  update(pos) {
    const ready = [...this.loaded.values()].filter(e => e.books);
    for (const e of ready) e.dist = this.distance(e, pos);
    ready.sort((a, b) => a.dist - b.dist);
    let near = 0;
    for (const e of ready) {
      const wantNear = near < NEAR_MAX && e.dist < (e.near ? NEAR_OUT : NEAR_IN);
      if (wantNear) near++;
      const wantFar = e.dist < (e.far ? FAR_OUT : FAR_IN);
      if (wantFar && !e.far) this.addFar(e);
      else if (!wantFar && e.far) this.drop(e, 'far');
      if (wantNear && !e.near) this.addNear(e);
      else if (!wantNear && e.near) this.drop(e, 'near');
    }
  }

  /** Do a small slice of texture work each frame, nearest shelf first, so walking stays smooth. */
  work() {
    if (!this.jobs.length) return;
    this.jobs.sort((a, b) => a.entry.dist - b.entry.dist);
    let budget = 2;
    for (let i = 0; i < this.jobs.length && budget; i++) {
      const job = this.jobs[i];
      if (job.entry[job.level] !== job.set) { this.jobs.splice(i--, 1); continue; }     // no longer wanted
      if (job.level === 'near') {
        if (this.fetching >= 2) continue;            // leave connections free for search
        this.loadNearRow(job);
      } else this.addRow(job, new Map());
      this.jobs.splice(i--, 1);
      budget--;
    }
  }

  addFar(entry) {
    entry.far = { rows: [], px: FAR_PX };
    entry.rows.forEach((books, shelf) => books.length && this.jobs.push({ entry, level: 'far', set: entry.far, shelf }));
  }

  addNear(entry) {
    entry.near = { rows: [], px: NEAR_PX, abort: new AbortController() };
    entry.rows.forEach((books, shelf) => books.length && this.jobs.push({ entry, level: 'near', set: entry.near, shelf }));
  }

  async loadNearRow(job) {
    const { entry, set, shelf } = job, books = entry.rows[shelf], images = new Map();
    this.fetching++;
    try {
      if (books.some(b => b.assets.includes('spine'))) {
        const blobs = await fetchSpines(entry.id, shelf, set.abort.signal);
        await Promise.all(books.map(async b => {
          const blob = blobs.get(b.key);
          if (!blob) return;
          try {
            images.set(b.key, await createImageBitmap(blob, {
              resizeWidth: Math.max(1, Math.round(b.t * NEAR_PX)), resizeHeight: Math.round(b.h * NEAR_PX),
              resizeQuality: 'medium',
            }));
          } catch { /* unreadable JPG: keep the generated spine */ }
        }));
      }
    } catch (err) {
      if (err.name !== 'AbortError') console.error(err);
    } finally { this.fetching--; }
    if (entry.near === set) this.addRow(job, images);
    else images.forEach(i => i.close());
  }

  addRow({ entry, level, set, shelf }, images) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(this.info.shelfWidth * set.px);
    canvas.height = Math.round(LABEL_H * set.px);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const mesh = new THREE.Mesh(this.plane, new THREE.MeshStandardMaterial({
      map: texture, transparent: true, depthWrite: false, roughness: 0.5 }));
    mesh.position.set(0, this.map.shelfY(shelf) + LABEL_H / 2, -SETBACK + (level === 'near' ? 0.002 : 0.0015));
    mesh.renderOrder = 1;
    const row = { mesh, canvas, images, books: entry.rows[shelf], px: set.px };
    this.paint(row);
    set.rows[shelf] = row;
    entry.group.add(mesh);
    mesh.updateMatrixWorld(true);
    this.showLevel(entry);
  }

  /** The JPG face replaces the generated one only once every shelf is ready: one clean swap. */
  showLevel(entry) {
    const near = entry.near && entry.rows.every((books, i) => !books.length || entry.near.rows[i]);
    for (const row of entry.near?.rows || []) if (row) row.mesh.visible = near;
    for (const row of entry.far?.rows || []) if (row) row.mesh.visible = !near;
  }

  paint(row) {
    const g = row.canvas.getContext('2d'), px = row.px, height = row.canvas.height;
    g.clearRect(0, 0, row.canvas.width, height);
    for (const b of row.books) {
      if (b.key === this.taken) continue;
      const x = b.x * px, y = height - b.h * px, w = b.t * px, h = b.h * px, image = row.images.get(b.key);
      if (image) g.drawImage(image, x, y, w, h);
      else drawSpine(g, x, y, w, h, b);
    }
    row.mesh.material.map.needsUpdate = true;
  }

  drop(entry, level) {
    const set = entry[level];
    set.abort?.abort();
    for (const row of set.rows) {
      if (!row) continue;
      entry.group.remove(row.mesh);
      row.mesh.material.map.dispose(); row.mesh.material.dispose();
      row.images.forEach(i => i.close());
    }
    entry[level] = null;
    this.showLevel(entry);
  }

  unload(id) {
    const e = this.loaded.get(id);
    if (e.far) this.drop(e, 'far');
    if (e.near) this.drop(e, 'near');
    e.covers?.dispose(); e.pages?.dispose();
    this.scene.remove(e.group);
    this.loaded.delete(id);
  }

  /** Book under the crosshair, or null. */
  pick(raycaster) {
    const meshes = [];
    for (const e of this.loaded.values()) if (e.covers && e.dist < raycaster.far) meshes.push(e.covers);
    const display = (this.map.pickables || []).filter(m => m.parent?.visible && m.visible);
    const hit = raycaster.intersectObjects([...meshes, ...display, ...this.map.occluders], false)[0];
    if (hit?.object.userData.display) {
      // the inspector expects "spine towards +z"; a displayed book has its cover there instead
      const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
      hit.object.matrixWorld.decompose(position, quaternion, new THREE.Vector3());
      quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
      const matrix = new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1));
      return { book: hit.object.userData.book, mesh: hit.object, display: true, matrix };
    }
    const books = hit?.object.userData.books;
    if (!books) return null;
    const matrix = new THREE.Matrix4();
    hit.object.getMatrixAt(hit.instanceId, matrix);
    matrix.premultiply(hit.object.matrixWorld);
    return { book: books[hit.instanceId], mesh: hit.object, index: hit.instanceId, matrix };
  }

  /** Hide / restore one book while it is in the reader's hands. */
  setTaken(picked, taken) {
    if (picked.display) {                  // a table copy: the shelved copy stays where it is
      picked.mesh.visible = !taken;
      picked.saved = true;
      return;
    }
    if (taken) {
      picked.mesh.getMatrixAt(picked.index, picked.saved = new THREE.Matrix4());
      picked.mesh.setMatrixAt(picked.index, new THREE.Matrix4().makeScale(0, 0, 0));
    } else picked.mesh.setMatrixAt(picked.index, picked.saved);
    picked.mesh.instanceMatrix.needsUpdate = true;
    this.taken = taken ? picked.book.key : null;
    const entry = [...this.loaded.values()].find(e => e.covers === picked.mesh);
    for (const set of [entry?.far, entry?.near]) {
      const row = set?.rows[picked.book.shelf];
      if (row) this.paint(row);                   // only that shelf, from images already in memory
    }
  }

  /** World position of a book, for highlighting. */
  bookTransform(slotIndex, b) {
    const slot = this.map.slots[slotIndex];
    const local = new THREE.Vector3(-this.info.shelfWidth / 2 + b.x + b.t / 2, this.map.shelfY(b.shelf) + b.h / 2, -SETBACK - DEPTH / 2);
    return { position: local.applyAxisAngle(new THREE.Vector3(0, 1, 0), slot.rotationY).add(slot.position),
             rotationY: slot.rotationY, size: [b.t, b.h, DEPTH] };
  }
}
