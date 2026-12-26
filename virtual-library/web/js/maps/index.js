// Map registry. A map module exports { name, build(scene, info) } and returns:
//   slots     [{position: Vector3, rotationY}]  one per cabinet, info.cabinetsPerHall of them.
//             position = floor-level centre of the shelf FRONT; local +z points at the reader.
//   shelfY(i) height of the top surface of shelf i (0 = top shelf)
//   colliders [{x0,x1,z0,z1}], occluders [Object3D], bounds, spawn {x,z,yaw}
//   route(from, slotIndex) -> [Vector3]  walking guide
//   setSigns(cabinets)
import * as grandReadingHall from './grand-reading-hall.js';

export const maps = { 'grand-reading-hall': grandReadingHall };
