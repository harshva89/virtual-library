// Map registry. To add a map: create a module beside base.js and list it here.
// A map module exports { id, name, description, build(scene, info) } and build() returns:
//   slots     [{position: Vector3, rotationY}]  one per cabinet, info.cabinetsPerHall of them.
//             position = floor-level centre of the shelf FRONT; local +z points at the reader.
//   shelfY(i) height of the top surface of shelf i (0 = top shelf)
//   colliders [{x0,x1,z0,z1}], occluders [Object3D], bounds, spawn {x,z,yaw}
//   route(from, slotIndex) -> [Vector3]  walking guide
//   directions(location) -> string       location = {hall, slot, shelf, position}
//   setSigns(cabinets)
// Optional:
//   ceiling          height the search beacon should stop at
//   update(time, camera)   per-frame animation or lazy loading
//   pickables        [Mesh] display books outside the shelves; userData = { book, display: true }
// Reusable building blocks are in common.js (bookcases, windows, tables), shared.js (single shelf
// faces, signs, floors, lights) and storefloor.js (bookshop plan and genre tables).
import * as base from './base.js';
import * as ribbon from './ribbon.js';
import * as timber from './timber.js';
import * as oldtown from './oldtown.js';
import * as corner from './corner.js';

export const maps = [base, ribbon, timber, oldtown, corner];
