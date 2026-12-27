// A book in the reader's hands, drawn in its own scene so it never clips into furniture.
import * as THREE from 'three';
import { spineTexture, backTexture, placeholderCover } from './surfaces.js';
import { assetUrl, loadTexture } from './assets.js';

// box faces: +x fore-edge, -x spine, +y, -y, +z front, -z back
const FACES = { spine: [1, spineTexture], front: [4, placeholderCover], back: [5, backTexture] };

export class Inspector {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x6a4a30, 2));
    const key = new THREE.DirectionalLight(0xffe8c4, 1.3); key.position.set(1, 1, 2); this.scene.add(key);
    this.book = null;
    this.token = 0;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  /**
   * from: {position, quaternion} of the shelf book expressed in camera space.
   * The book appears only once its JPGs are ready, so generated art never flashes first.
   * Resolves false if it was closed or replaced while loading.
   */
  async open(detail, from) {
    this.close();
    const token = this.token;
    const kinds = Object.keys(FACES);
    const jpgs = await Promise.all(kinds.map(kind => detail.assets?.includes(kind)
      ? Promise.race([loadTexture(assetUrl(detail.key, kind)), new Promise(r => setTimeout(r, 3000, null))])
      : null));
    if (token !== this.token) return false;

    const mats = Array.from({ length: 6 }, () => new THREE.MeshStandardMaterial({ color: 0xeee2c0, roughness: 0.9 }));
    this.generated = new Set();
    kinds.forEach((kind, i) => {
      const [face, draw] = FACES[kind];
      if (!jpgs[i]) this.generated.add(kind);
      mats[face].color.set(0xffffff);
      mats[face].roughness = 0.55;
      mats[face].map = jpgs[i] || draw(detail);
    });
    this.book = new THREE.Mesh(new THREE.BoxGeometry(detail.h * 0.66, detail.h, detail.t), mats);
    this.book.position.copy(from.position);
    this.book.quaternion.copy(from.quaternion);
    this.scene.add(this.book);
    // on the shelf the spine faces the reader; in the hand the front cover does
    this.yaw = 0; this.pitch = 0;
    return true;
  }

  /** Full metadata has arrived: redraw only the faces that have no JPG. */
  refresh(detail) {
    if (!this.book) return;
    for (const kind of this.generated) {
      const [face, draw] = FACES[kind];
      this.setFace(face, draw(detail));
    }
    const url = detail.cover ? `/api/cover/${detail.cover}` : detail.coverUrl;
    if (this.generated.has('front') && url) {
      const token = this.token;
      loadTexture(url).then(t => { if (t && token === this.token) this.setFace(4, t); });
    }
  }

  setFace(face, texture) {
    const material = this.book.material[face];
    if (material.map?.isCanvasTexture) material.map.dispose();     // JPG textures belong to the cache
    material.map = texture;
    material.needsUpdate = true;
  }

  close() {
    this.token++;
    if (!this.book) return;
    for (const m of this.book.material) { if (m.map?.isCanvasTexture) m.map.dispose(); m.dispose(); }
    this.book.geometry.dispose();
    this.scene.remove(this.book);
    this.book = null;
  }

  flip() { this.yaw += Math.PI; }
  showSpine() { this.yaw = Math.PI / 2; this.pitch = 0; }
  drag(dx, dy) { this.yaw += dx * 0.01; this.pitch = Math.max(-1, Math.min(1, this.pitch + dy * 0.01)); }

  update(dt) {
    if (!this.book) return;
    const k = 1 - Math.exp(-dt * 7);
    // shift left so the details panel doesn't cover it
    this.book.position.lerp(new THREE.Vector3(this.camera.aspect > 1 ? -0.11 * this.camera.aspect : -0.06, 0, -0.62), k);
    this.book.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0)), k);
  }
}
