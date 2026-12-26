// A book in the reader's hands, drawn in its own scene so it never clips into furniture.
import * as THREE from 'three';
import { spineTexture, backTexture, placeholderCover } from './surfaces.js';

export class Inspector {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x6a4a30, 2));
    const key = new THREE.DirectionalLight(0xffe8c4, 1.3); key.position.set(1, 1, 2); this.scene.add(key);
    this.book = null;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  /** from: {position, quaternion} of the shelf book expressed in camera space. */
  open(detail, from) {
    this.close();
    const h = detail.h, t = detail.t, w = h * 0.66;
    const mat = map => new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
    const pages = () => new THREE.MeshStandardMaterial({ color: 0xeee2c0, roughness: 0.9 });
    // box faces: +x fore-edge, -x spine, +y, -y, +z front, -z back
    const front = mat(placeholderCover(detail));
    const mats = [pages(), mat(spineTexture(detail)), pages(), pages(), front, mat(backTexture(detail))];
    this.book = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), mats);
    this.book.position.copy(from.position);
    this.book.quaternion.copy(from.quaternion);
    this.scene.add(this.book);
    // on the shelf the spine faces the reader; in the hand the front cover does
    this.yaw = 0; this.pitch = 0; this.flips = 0;

    const loader = new THREE.TextureLoader();
    const load = (kind, material, fallbackUrl) => {
      const url = detail.assets?.includes(kind) ? `/api/asset/${detail.key.split('/').pop()}/${kind}` : fallbackUrl;
      if (!url) return;
      loader.load(url, tex => {
        if (!this.book || this.book.material[material] !== mats[material]) return tex.dispose();
        tex.colorSpace = THREE.SRGBColorSpace;
        mats[material].map?.dispose(); mats[material].map = tex; mats[material].needsUpdate = true;
      }, undefined, () => {});
    };
    load('front', 4, detail.cover ? `/api/cover/${detail.cover}` : detail.coverUrl);
    load('spine', 1, null);
    load('back', 5, null);
  }

  close() {
    if (!this.book) return;
    for (const m of this.book.material) { m.map?.dispose(); m.dispose(); }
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
