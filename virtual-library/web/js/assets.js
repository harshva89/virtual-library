// Loading and caching of cover / spine / back JPGs.
import * as THREE from 'three';

let version = 0;
export function setAssetVersion(v) { version = v; }
export const assetUrl = (key, kind) => `/api/asset/${key.split('/').pop()}/${kind}?v=${version}`;

// Small LRU of ready-to-use textures for the book in the reader's hands.
const textures = new Map(), LIMIT = 30;

export function loadTexture(url) {
  let entry = textures.get(url);
  if (entry) textures.delete(url);
  else {
    entry = new THREE.TextureLoader().loadAsync(url).then(t => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    }).catch(() => { textures.delete(url); return null; });
  }
  textures.set(url, entry);                       // newest last
  while (textures.size > LIMIT) {
    const [oldest, promise] = textures.entries().next().value;
    textures.delete(oldest);
    promise.then(t => t?.dispose());
  }
  return entry;
}

/** Start loading a book's JPGs before it is clicked. */
export function prefetchBook(book) {
  for (const kind of book.assets || []) loadTexture(assetUrl(book.key, kind));
}

/** Every spine JPG of one shelf, fetched in one request: Map(work key -> Blob). */
export async function fetchSpines(cabinet, shelf, signal) {
  const res = await fetch(`/api/spines/${cabinet}/${shelf}?v=${version}`, { signal });
  if (!res.ok) throw new Error(`spines: ${res.status}`);
  const data = await res.arrayBuffer();
  const length = new DataView(data).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
  const spines = new Map();
  let offset = 4 + length;
  for (const [key, size] of index) {
    spines.set(key, new Blob([new Uint8Array(data, offset, size)], { type: 'image/jpeg' }));
    offset += size;
  }
  return spines;
}
