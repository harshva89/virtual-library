// Search guidance: glowing book, beacon over the bookcase and a trail on the floor.
import * as THREE from 'three';

export class Guide {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group); this.group.visible = false;
    const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.halo = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glow(0xffd25a, 0.7));
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 4, 20, 1, true), glow(0xffc24a, 0.45));
    this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.09, 16).rotateX(-Math.PI / 2), glow(0xffd25a, 0.85), 200);
    this.dots.frustumCulled = false;
    this.group.add(this.halo, this.beacon, this.dots);
  }

  show(transform, ceiling = 7) {
    this.halo.position.copy(transform.position);
    this.halo.rotation.y = transform.rotationY;
    this.halo.scale.set(transform.size[0] + 0.02, transform.size[1] + 0.02, transform.size[2] + 0.04);
    this.beacon.position.set(transform.position.x, ceiling / 2 + 0.01, transform.position.z);
    this.beacon.scale.y = ceiling / 4;                 // the cylinder is 4 m tall
    this.group.visible = true;
  }

  hide() { this.group.visible = false; }

  update(time, route) {
    if (!this.group.visible) return;
    this.halo.material.opacity = 0.45 + 0.3 * Math.sin(time * 4);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    let n = 0, carry = (time * 0.8) % 0.45;
    for (let i = 1; i < route.length; i++) {
      const length = route[i].distanceTo(route[i - 1]);
      for (; carry < length && n < 200; carry += 0.45) {
        p.lerpVectors(route[i - 1], route[i], carry / length);
        this.dots.setMatrixAt(n++, m.makeTranslation(p.x, 0.03, p.z));
      }
      carry -= length;
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }
}
