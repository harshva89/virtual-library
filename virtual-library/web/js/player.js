// First-person walking with simple box collisions.
import * as THREE from 'three';

const EYE = 1.68, CROUCH_EYE = 1.08, RADIUS = 0.28;

export class Player {
  constructor(camera, map) {
    this.camera = camera; this.map = map; this.keys = new Set(); this.eye = EYE; this.crouching = false;
    camera.rotation.order = 'YXZ';
    addEventListener('keydown', e => {
      if (e.target.matches('input')) return;
      if ((e.code === 'ControlLeft' || e.code === 'ControlRight') && !e.repeat) {
        this.crouching = !this.crouching;
        e.preventDefault();
        return;
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.respawn();
  }

  respawn() {
    const s = this.map.spawn;
    this.camera.position.set(s.x, EYE, s.z);
    this.eye = EYE; this.crouching = false;
    this.camera.rotation.set(0, s.yaw, 0);
    this.bob = 0;
  }

  look(dx, dy) {
    const r = this.camera.rotation;
    r.y -= dx * 0.0022;
    r.x = Math.max(-1.35, Math.min(1.35, r.x - dy * 0.0022));
  }

  blocked(x, z) {
    const b = this.map.bounds;
    return x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 ||
      this.map.colliders.some(c => x > c.x0 - RADIUS && x < c.x1 + RADIUS && z > c.z0 - RADIUS && z < c.z1 + RADIUS);
  }

  update(dt) {
    const k = c => this.keys.has(c) ? 1 : 0;
    this.eye += ((this.crouching ? CROUCH_EYE : EYE) - this.eye) * Math.min(1, dt * 12);
    this.look((k('ArrowRight') - k('ArrowLeft')) * dt * 900, (k('ArrowDown') - k('ArrowUp')) * dt * 500);
    const fwd = k('KeyW') - k('KeyS'), side = k('KeyD') - k('KeyA');
    const p = this.camera.position;
    if (fwd || side) {
      const speed = (k('ShiftLeft') || k('ShiftRight') ? 5.5 : 2.8) * dt / Math.hypot(fwd, side);
      const yaw = this.camera.rotation.y;
      const dx = (-Math.sin(yaw) * fwd + Math.cos(yaw) * side) * speed;
      const dz = (-Math.cos(yaw) * fwd - Math.sin(yaw) * side) * speed;
      if (!this.blocked(p.x + dx, p.z)) p.x += dx;
      if (!this.blocked(p.x, p.z + dz)) p.z += dz;
      this.bob += speed * 4.5;
    }
    p.y = this.eye + (fwd || side ? Math.sin(this.bob) * 0.018 : 0);
  }
}
