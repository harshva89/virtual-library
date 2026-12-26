import * as THREE from 'https://unpkg.com/three@0.170.0/build/three.module.js';

const state = { books: [], keys: new Set(), yaw: 0, pitch: 0, hall: null };
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090a0b);
scene.fog = new THREE.Fog(0x090a0b, 30, 105);
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 180);
camera.position.set(0, 2.05, 27);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.appendChild(renderer.domElement);

const palette = [0x6f302d, 0x24483e, 0x8d6a39, 0x283a57, 0x6e4d28, 0x4e293e, 0x2c4f54, 0x7d432b];
const wood = new THREE.MeshStandardMaterial({ color: 0x4a2b1c, roughness: 0.72, metalness: 0.05 });
const darkWood = new THREE.MeshStandardMaterial({ color: 0x25140e, roughness: 0.86 });
const trim = new THREE.MeshStandardMaterial({ color: 0x9b642b, roughness: 0.53, metalness: 0.16 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0x3e2a20, roughness: 0.8 });
const wallMat = new THREE.MeshStandardMaterial({ color: 0x211a18, roughness: 0.92 });
const raycaster = new THREE.Raycaster();

function box(size, position, material, parent = state.hall || scene, options = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.castShadow = options.castShadow !== false;
  mesh.receiveShadow = options.receiveShadow !== false;
  parent.add(mesh);
  return mesh;
}

function cylinder(radius, height, position, material, parent = state.hall || scene) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function spineTexture(book, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 96; canvas.height = 420;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(255,224,153,.55)'; ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
  ctx.strokeStyle = 'rgba(38,17,8,.5)'; ctx.lineWidth = 2;
  ctx.strokeRect(16, 18, canvas.width - 32, canvas.height - 36);
  ctx.save(); ctx.translate(48, 210); ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#f4d98a'; ctx.textAlign = 'center'; ctx.font = '700 18px Georgia';
  const title = (book.title || 'Untitled volume').toUpperCase();
  ctx.fillText(title.split(/\s+/).slice(0, 6).join(' '), 0, -5, 310);
  ctx.font = '11px Georgia'; ctx.fillText((book.authors || 'Unknown').toUpperCase(), 0, 24, 300);
  ctx.restore();
  return new THREE.CanvasTexture(canvas);
}

function placeholderBook(index) {
  const names = ['The Glass Archive', 'A Map of Quiet Stars', 'The Lantern Keep', 'The Cartographer’s Dream', 'A Natural History of Dragons', 'The Last Observatory', 'The Sea Between Worlds', 'Letters from the North'];
  return { work_key: `placeholder-${index}`, title: names[index % names.length], authors: ['E. Vale', 'M. Rowan', 'S. Aster', 'J. Bell'][index % 4], description: 'A volume waiting to be catalogued.', page_count: 240 + (index % 9) * 24, subjects: 'Fantasy, Fiction' };
}

function displayBooks(books) {
  const result = books.slice();
  for (let i = result.length; i < 192; i++) result.push(placeholderBook(i));
  return result;
}

function addBookcase(x, z, rotation, books, label) {
  const group = new THREE.Group();
  group.position.set(x, 0, z); group.rotation.y = rotation; (state.hall || scene).add(group);
  const width = 13.2, height = 7.1, depth = 1.45;
  box([width, .22, depth], [0, .2, 0], darkWood, group);
  box([width, .26, depth + .12], [0, height, 0], trim, group);
  box([.28, height, depth], [-width / 2 + .2, height / 2, 0], wood, group);
  box([.28, height, depth], [width / 2 - .2, height / 2, 0], wood, group);
  box([width - .42, height - .35, .18], [0, height / 2 + .05, .54], darkWood, group);
  for (let row = 0; row < 5; row++) {
    const shelfY = .34 + row * 1.27;
    box([width - .42, .16, depth + .1], [0, shelfY, 0], wood, group);
    box([width - .7, .05, depth + .14], [0, shelfY + .12, 0], trim, group);
    const start = (label * 60 + row * 12) % Math.max(1, books.length);
    const rowBooks = books.slice(start, start + 15);
    let cursor = -width / 2 + .42;
    rowBooks.forEach((book, i) => {
      const bookWidth = .45 + ((i * 17 + row * 9 + label) % 7) * .055;
      const bookHeight = .82 + ((i * 11 + row * 5) % 6) * .075;
      if (cursor + bookWidth > width / 2 - .32) return;
      const color = palette[(i + row * 2 + label) % palette.length];
      const material = new THREE.MeshStandardMaterial({ color, roughness: .78 });
      const mesh = box([bookWidth, bookHeight, .78], [cursor + bookWidth / 2, shelfY + .16 + bookHeight / 2, -.07], material, group);
      mesh.userData.book = book;
      const labelMat = new THREE.MeshStandardMaterial({ map: spineTexture(book, color), roughness: .76 });
      const labelMesh = new THREE.Mesh(new THREE.PlaneGeometry(bookWidth * .72, bookHeight * .76), labelMat);
      labelMesh.position.set(0, 0, .405); mesh.add(labelMesh); labelMesh.userData.book = book;
      cursor += bookWidth + .025;
    });
  }
  box([width + .26, .22, depth + .28], [0, height + .18, 0], trim, group);
}

function addPendant(x, z, color = 0xffc56c) {
  cylinder(.035, 1.35, [x, 10.7, z], trim);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(.43, .38, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x8c4f25, roughness: .45, side: THREE.DoubleSide }));
  shade.position.set(x, 9.95, z); (state.hall || scene).add(shade);
  const bulb = new THREE.PointLight(color, 42, 15, 2); bulb.position.set(x, 9.7, z); bulb.castShadow = true; (state.hall || scene).add(bulb);
}

function addTable(x, z) {
  box([4.2, .16, 1.65], [x, 1.08, z], wood);
  for (const dx of [-1.65, 1.65]) for (const dz of [-.58, .58]) box([.18, 1.05, .18], [x + dx, .54, z + dz], darkWood);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(.16, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffc857, emissive: 0xff9e28, emissiveIntensity: 1.8 }));
  lamp.position.set(x, 1.45, z); (state.hall || scene).add(lamp);
  const light = new THREE.PointLight(0xffb34e, 3.5, 6); light.position.set(x, 1.55, z); (state.hall || scene).add(light);
}

function addArchitecture() {
  box([44, 12, .5], [0, 6, -35], wallMat);
  box([.5, 12, 70], [-22, 6, 0], wallMat);
  box([.5, 12, 70], [22, 6, 0], wallMat);
  box([44, .4, 70], [0, 11.5, 0], darkWood);
  for (const z of [-30, -15, 0, 15, 30]) {
    box([44, .23, .32], [0, 10.6, z], trim);
    for (const x of [-20, -10, 0, 10, 20]) box([.24, 10.5, .24], [x, 5.25, z], trim);
    addPendant(0, z + 5);
  }
  for (const x of [-20, 20]) for (const z of [-30, -15, 0, 15, 30]) cylinder(.38, 10.4, [x, 5.25, z], wood);
  for (const z of [-29, -14, 1, 16, 31]) {
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 11), new THREE.MeshStandardMaterial({ color: 0x4d2025, roughness: .96 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(0, .012, z); (state.hall || scene).add(rug);
  }
  addTable(-15, -5); addTable(15, 10);
}

function buildLibrary(books) {
  state.books = books;
  if (state.hall) state.hall.removeFromParent();
  state.hall = new THREE.Group(); scene.add(state.hall);
  addArchitecture();
  const stocked = displayBooks(books);
  [-23, -8, 7, 22].forEach((z, i) => {
    addBookcase(-8.2, z, 0, stocked, i);
    addBookcase(8.2, z, Math.PI, stocked, i + 4);
  });
  document.querySelector('#status').textContent = `${books.length} catalogued · Grand Reading Hall`;
}

function showBook(book) {
  document.querySelector('#book-panel').classList.remove('hidden');
  document.querySelector('#book-title').textContent = book.title || 'Untitled';
  document.querySelector('#book-author').textContent = book.authors || 'Author metadata pending';
  document.querySelector('#book-description').textContent = book.description || 'Synopsis unavailable.';
  const cover = document.querySelector('#book-cover');
  cover.src = book.front_cover_url || ''; cover.style.display = book.front_cover_url ? 'block' : 'none';
  document.querySelector('#book-meta').innerHTML = [book.page_count && `${book.page_count} pages`, book.first_publish_year, book.subjects].filter(Boolean).map(x => `<span>${x}</span>`).join('');
}

function renderResults(books) {
  document.querySelector('#results').innerHTML = books.slice(0, 80).map(book => `<div class="result" data-key="${book.work_key}"><strong>${book.title || 'Untitled'}</strong><small>${book.authors || 'Author pending'}</small></div>`).join('');
  document.querySelectorAll('.result').forEach(el => el.addEventListener('click', () => { const book = state.books.find(item => item.work_key === el.dataset.key); if (book) showBook(book); }));
}

async function loadBooks(query = '') {
  try {
    const response = await fetch(`/api/books?limit=250&q=${encodeURIComponent(query)}`);
    const data = await response.json(); buildLibrary(data.books); renderResults(data.books);
  } catch (error) {
    document.querySelector('#status').textContent = 'Library server unavailable';
    buildLibrary([]); renderResults([]);
  }
}

document.querySelector('#search').addEventListener('input', e => loadBooks(e.target.value));
document.querySelector('#close-book').addEventListener('click', () => document.querySelector('#book-panel').classList.add('hidden'));
document.addEventListener('keydown', e => state.keys.add(e.key.toLowerCase()));
document.addEventListener('keyup', e => state.keys.delete(e.key.toLowerCase()));
renderer.domElement.addEventListener('click', () => {
  if (document.pointerLockElement !== renderer.domElement) { renderer.domElement.requestPointerLock?.(); return; }
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = raycaster.intersectObjects(scene.children, true).find(item => item.object.userData.book);
  if (hit) showBook(hit.object.userData.book);
});
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement === renderer.domElement) {
    state.yaw -= e.movementX * .002; state.pitch = Math.max(-1.15, Math.min(1.15, state.pitch - e.movementY * .002));
    camera.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
  }
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  const move = new THREE.Vector3(Number(state.keys.has('d')) - Number(state.keys.has('a')), 0, Number(state.keys.has('s')) - Number(state.keys.has('w')));
  if (move.lengthSq()) move.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), state.yaw);
  camera.position.addScaledVector(move, dt * (state.keys.has('shift') ? 8 : 4.5));
  camera.position.y = 2.05; camera.position.x = Math.max(-19.4, Math.min(19.4, camera.position.x)); camera.position.z = Math.max(-32, Math.min(32, camera.position.z));
  renderer.render(scene, camera);
}

scene.add(new THREE.HemisphereLight(0xd8c8ae, 0x17100c, 1.45));
const moon = new THREE.DirectionalLight(0xffe3ad, 1.2); moon.position.set(-12, 18, 18); moon.castShadow = true; moon.shadow.mapSize.set(1024, 1024); scene.add(moon);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
loadBooks(); animate();
