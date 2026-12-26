// Streams the books of nearby cabinets into the 3D shelves.
import * as THREE from 'three';
import { canvasTexture } from './textures.js';
import { bookColor, drawSpine } from './surfaces.js';

const DEPTH = 0.23, SETBACK = 0.03, LABEL_H = 0.38, PX = 640;   // label pixels per metre
const unit = new THREE.BoxGeometry(1, 1, 1);
const cloth = new THREE.MeshStandardMaterial({ roughness: 0.62 });
const paper = new THREE.MeshStandardMaterial({ color: 0xe9dcb8, roughness: 0.9 });

export class Shelves {
  constructor(scene, map, info) {
    Object.assign(this, { scene, map, info, loaded: new Map(), cabinets: [] });
  }

  setHall(cabinets) {
    for (const id of [...this.loaded.keys()]) this.unload(id);
    this.cabinets = cabinets;
  }

  update(pos) {
    for (const c of this.cabinets) {
      const d = this.map.slots[c.slot].position.distanceTo(new THREE.Vector3(pos.x, 0, pos.z));
      const entry = this.loaded.get(c.id);
      if (!entry) { this.load(c); continue; }          // spines (cheap) for the whole hall
      if (!entry.books) continue;
      if (d < 7 && !entry.labels) this.addLabels(entry);
      else if (d > 10 && entry.labels) this.removeLabels(entry);
    }
  }

  load(c) {
    const slot = this.map.slots[c.slot];
    const group = new THREE.Group();
    group.position.copy(slot.position);
    group.rotation.y = slot.rotationY;
    const entry = { group };
    this.loaded.set(c.id, entry);
    entry.ready = fetch(`/api/cabinet/${c.id}`).then(r => r.json()).then(books => {
      if (this.loaded.get(c.id) !== entry) return;      // hall changed meanwhile
      const covers = new THREE.InstancedMesh(unit, cloth, books.length);
      const pages = new THREE.InstancedMesh(unit, paper, books.length);
      const m = new THREE.Matrix4(), color = new THREE.Color(), q = new THREE.Quaternion();
      books.forEach((b, i) => {
        const x = -this.info.shelfWidth / 2 + b.x + b.t / 2, y = this.map.shelfY(b.shelf);
        m.compose(new THREE.Vector3(x, y + b.h / 2, -SETBACK - DEPTH / 2), q, new THREE.Vector3(b.t, b.h, DEPTH));
        covers.setMatrixAt(i, m);
        covers.setColorAt(i, color.set(b.color || bookColor(b.key)));
        m.compose(new THREE.Vector3(x, y + b.h - 0.001, -SETBACK - DEPTH / 2 - 0.008), q, new THREE.Vector3(b.t * 0.72, 0.006, DEPTH - 0.028));
        pages.setMatrixAt(i, m);
      });
      covers.userData.books = books;
      group.add(covers, pages);
      this.scene.add(group);
      Object.assign(entry, { books, covers });
    }).catch(err => { console.error(err); this.loaded.delete(c.id); });
  }

  addLabels(entry) {
    const W = this.info.shelfWidth;
    entry.labels = [];
    for (let s = 0; s < this.info.shelves; s++) {
      const row = entry.books.filter(b => b.shelf === s);
      if (!row.length) continue;
      const tex = canvasTexture(W * PX, Math.round(LABEL_H * PX), (g, w, h) => {
        for (const b of row) drawSpine(g, b.x * PX, h - b.h * PX, b.t * PX, b.h * PX, b);
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, LABEL_H),
        new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, depthWrite: false,
          depthTest: true }));
      plane.renderOrder = 1;
      plane.position.set(0, this.map.shelfY(s) + LABEL_H / 2, -SETBACK + 0.0015);
      entry.group.add(plane);
      entry.labels.push(plane);
      entry.generatedSpines = [];
      const loader = new THREE.TextureLoader();
      for (const b of row) {
        if (!b.assets?.includes('spine')) continue;
        loader.load(`/api/asset/${b.key.split('/').pop()}/spine`, texture => {
          if (!entry.labels?.includes(plane)) return texture.dispose();
          texture.colorSpace = THREE.SRGBColorSpace;
          const spine = new THREE.Mesh(new THREE.PlaneGeometry(b.t, b.h),
            new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide,
              depthTest: true, depthWrite: false }));
          spine.position.set(-W / 2 + b.x + b.t / 2, this.map.shelfY(s) + b.h / 2, -SETBACK + 0.002);
          spine.renderOrder = 2;
          entry.group.add(spine);
          entry.generatedSpines.push(spine);
        }, undefined, () => {});
      }
    }
  }

  removeLabels(entry) {
    for (const spine of entry.generatedSpines || []) {
      entry.group.remove(spine);
      spine.material.map?.dispose(); spine.material.dispose(); spine.geometry.dispose();
    }
    entry.generatedSpines = [];
    for (const p of entry.labels) {
      entry.group.remove(p);
      p.material.map.dispose(); p.material.dispose(); p.geometry.dispose();
    }
    entry.labels = null;
  }

  unload(id) {
    const e = this.loaded.get(id);
    if (e.labels) this.removeLabels(e);
    e.covers?.dispose();
    this.scene.remove(e.group);
    this.loaded.delete(id);
  }

  /** Book under the crosshair, or null. */
  pick(raycaster) {
    const meshes = [...this.loaded.values()].map(e => e.covers).filter(Boolean);
    const hit = raycaster.intersectObjects([...meshes, ...this.map.occluders], false)[0];
    const books = hit?.object.userData.books;
    if (!books) return null;
    const matrix = new THREE.Matrix4();
    hit.object.getMatrixAt(hit.instanceId, matrix);
    matrix.premultiply(hit.object.matrixWorld);
    return { book: books[hit.instanceId], mesh: hit.object, index: hit.instanceId, matrix };
  }

  /** Hide / restore one book while it is in the reader's hands. */
  setTaken(picked, taken) {
    const m = new THREE.Matrix4();
    if (taken) { picked.mesh.getMatrixAt(picked.index, picked.saved = m); picked.mesh.setMatrixAt(picked.index, new THREE.Matrix4().makeScale(0, 0, 0)); }
    else picked.mesh.setMatrixAt(picked.index, picked.saved);
    picked.mesh.instanceMatrix.needsUpdate = true;
    const entry = [...this.loaded.values()].find(e => e.covers === picked.mesh);
    if (entry?.labels) { // redraw so the spine lettering leaves with the book
      const b = picked.book, all = entry.books;
      entry.books = taken ? all.filter(o => o !== b) : all;
      this.removeLabels(entry); this.addLabels(entry);
      entry.books = all;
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
