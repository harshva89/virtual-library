import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { maps } from './maps/index.js';
import { Player } from './player.js';
import { Shelves } from './books.js';
import { Guide } from './guide.js';
import { Inspector } from './inspect.js';

const $ = s => document.querySelector(s);
const api = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, props);

const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;           // the room is static: bake once
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x140d08);
scene.fog = new THREE.Fog(0x2a1c10, 22, 70);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.25;
const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 90);

const info = await api('/api/layout').catch(err => { $('#status').textContent = 'Could not reach the server: ' + err.message; throw err; });
const mapId = new URLSearchParams(location.search).get('map');
const map = (maps[mapId] || maps['grand-reading-hall']).build(scene, info);
const player = new Player(camera, map);
const shelves = new Shelves(scene, map, info);
const guide = new Guide(scene);
const inspector = new Inspector();
const raycaster = new THREE.Raycaster();
raycaster.far = 4;

let hall = 0, target = null, held = null, hovered = null, lastHover = null, busy = false;

function goToHall(n, respawn = true) {
  hall = n;
  const h = info.halls[n];
  shelves.setHall(h.cabinets);
  map.setSigns(h.cabinets);
  guide.hide();
  if (respawn) player.respawn();
  $('#where').textContent = `Hall ${n + 1} of ${info.halls.length}`;
  renderer.shadowMap.needsUpdate = true;
  if (target?.location?.hall === n) highlight();
}

// ---------- panels ----------
function closePanels() { $('#results').hidden = $('#directory').hidden = true; }

function toggleDirectory() {
  const box = $('#directory');
  const open = box.hidden;
  closePanels();
  if (!open) return;
  document.exitPointerLock();
  box.hidden = false;
  box.replaceChildren(el('h3', `Directory · ${info.books.toLocaleString()} books`), ...info.halls.map(h => {
    const b = el('button', `Hall ${h.hall + 1}`, { className: 'row', type: 'button' });
    b.append(el('small', h.genres.join(' · ') || 'Empty shelves'));
    b.onclick = () => { closePanels(); goToHall(h.hall); };
    return b;
  }));
}
$('#dirBtn').onclick = toggleDirectory;

let searchTimer, searchSeq = 0, searchController;
$('#q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 250); });
$('#q').addEventListener('focus', () => document.exitPointerLock());
$('#search').addEventListener('submit', e => { e.preventDefault(); clearTimeout(searchTimer); runSearch(); });

async function runSearch() {
  const q = $('#q').value.trim(), seq = ++searchSeq, box = $('#results');
  $('#directory').hidden = true;
  if (q.replace(/\W/g, '').length < 2) { box.hidden = true; return; }
  searchController?.abort(); searchController = new AbortController();
  let hits;
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: searchController.signal });
    if (!response.ok) throw new Error(`search: ${response.status}`);
    hits = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') return;
    throw error;
  }
  if (seq !== searchSeq) return;
  box.hidden = false;
  box.replaceChildren(...(hits.length ? hits.map(hit => {
    const b = el('button', hit.title, { className: 'row', type: 'button' });
    b.append(el('small', `${hit.author} · ${hit.genre} · ${hit.location ? `Hall ${hit.location.hall + 1}` : 'In the stacks'}`));
    b.onclick = () => guideTo(hit);
    return b;
  }) : [el('p', 'No books match that search.')]));
}

async function guideTo(hit) {
  closePanels(); $('#q').blur();
  target = hit;
  if (!hit.location) { showBook(hit.key, null, null); return; }
  if (hit.location.hall !== hall) goToHall(hit.location.hall);
  else highlight();
  $('#guide').hidden = false;
  $('#guide p').textContent = `“${hit.title}” — ${hit.location.directions} Follow the golden trail.`;
  lock();
}

async function highlight() {
  const t = target, books = await api(`/api/cabinet/${t.location.cabinet}`);
  const b = books.find(o => o.key === t.key);
  if (b && target === t && hall === t.location.hall) guide.show(shelves.bookTransform(t.location.slot, b));
}
$('#guide button').onclick = () => { target = null; guide.hide(); $('#guide').hidden = true; };

// ---------- taking a book ----------
async function showBook(key, from, picked) {
  if (busy || held) return;
  busy = true;
  try {
    const d = await api(`/api/book?key=${encodeURIComponent(key)}`);
    held = picked || { key };
    document.exitPointerLock();
    const origin = from || (picked ? (() => {
      camera.updateMatrixWorld();
      const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
      picked.matrix.decompose(pos, quat, new THREE.Vector3());
      pos.applyMatrix4(camera.matrixWorldInverse);
      quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
      quat.premultiply(camera.quaternion.clone().invert());
      return { position: pos, quaternion: quat };
    })() : { position: new THREE.Vector3(0, -0.4, -0.8), quaternion: new THREE.Quaternion() });
    inspector.camera.fov = 40;
    inspector.open(d, origin);
    if (picked) shelves.setTaken(picked, true);
    showDetails(d);
  } finally { busy = false; }
}

async function takeBook(picked) { return showBook(picked.book.key, null, picked); }

function putBack() {
  if (!held) return;
  if (held.mesh) shelves.setTaken(held, false);
  held = null;
  inspector.close();
  $('#details').hidden = true;
  target = null;
  guide.hide();
  $('#guide').hidden = true;
}

function showDetails(d) {
  const box = $('#details'), ed = d.edition;
  const actions = el('div', '', { className: 'actions' });
  for (const [label, fn] of [['Flip (F)', () => inspector.flip()], ['Spine', () => inspector.showSpine()], ['Put back', () => { putBack(); lock(); }]]) {
    actions.append(el('button', label, { type: 'button', onclick: fn }));
  }
  const dl = el('dl');
  const rows = [['Genre', d.genre], ['First published', d.year], ['Publisher', ed.publisher], ['Edition date', ed.publish_date],
    ['Format', ed.physical_format], ['Pages', d.pages], ['ISBN', ed.isbn13 || ed.isbn10],
    ['Rating', d.rating?.average_rating && `${d.rating.average_rating.toFixed(2)} (${d.rating.ratings_count ?? 0})`],
    ['Shelved', d.location ? d.location.directions : 'In the stacks']];
  for (const [k, v] of rows) if (v) dl.append(el('dt', k), el('dd', v));
  const link = el('a', 'Look up on Goodreads', { target: '_blank', rel: 'noopener',
    href: `https://www.goodreads.com/search?q=${encodeURIComponent(ed.isbn13 || ed.isbn10 || `${d.title} ${d.authors[0]}`)}` });
  box.replaceChildren(actions, el('h2', d.title), el('p', d.authors.join(', '), { className: 'by' }),
    el('p', d.description || 'No synopsis recorded.'), dl, el('p', d.subjects.join(' · ')), link);
  box.hidden = false;
  box.scrollTop = 0;
}

// ---------- input ----------
function lock() { if ($('#welcome').hidden) canvas.requestPointerLock()?.catch?.(() => {}); }
$('#enter').onclick = () => { $('#welcome').hidden = true; lock(); };

let dragging = false;
canvas.addEventListener('mousedown', e => {
  if (e.button) return;
  closePanels(); $('#q').blur();
  if (held) { dragging = true; return; }
  if (document.pointerLockElement !== canvas) return lock();
  if (hovered) takeBook(hovered);
});
addEventListener('mouseup', () => dragging = false);
addEventListener('mousemove', e => {
  if (held) { if (dragging) inspector.drag(e.movementX, e.movementY); }
  else if (document.pointerLockElement === canvas) player.look(e.movementX, e.movementY);
});
addEventListener('keydown', e => {
  if (e.code === 'Escape') { putBack(); closePanels(); $('#q').blur(); return; }
  if (e.target.matches('input')) return;
  if (e.key === '/') { e.preventDefault(); putBack(); $('#q').value = ''; $('#q').focus(); }
  else if (e.code === 'KeyM') { putBack(); toggleDirectory(); }
  else if (e.code === 'KeyF' && held) inspector.flip();
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  inspector.resize(camera.aspect);
}
addEventListener('resize', resize);
resize();

goToHall(0);
$('#status').textContent = info.books
  ? `${info.books.toLocaleString()} books on the shelves in ${info.halls.length} hall(s).`
  : 'The catalog is empty, so the shelves are bare.';
$('#enter').disabled = false;

const clock = new THREE.Clock();
let frame = 0;
renderer.autoClear = false;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!held && $('#welcome').hidden) player.update(dt);
  if (frame++ % 15 === 0) shelves.update(camera.position);

  hovered = null;
  if (!held) {
    raycaster.setFromCamera({ x: 0, y: 0 }, camera);
    if (frame % 3 !== 0) hovered = lastHover; else hovered = lastHover = shelves.pick(raycaster);
  }
  const tip = $('#hover');
  tip.style.display = hovered ? 'block' : 'none';
  if (hovered) tip.textContent = `${hovered.book.title} — ${hovered.book.author}`;

  if (target?.location?.hall === hall) guide.update(clock.elapsedTime, map.route(camera.position, target.location.slot));
  inspector.update(dt);
  renderer.clear();
  renderer.render(scene, camera);
  if (held) { renderer.clearDepth(); renderer.render(inspector.scene, inspector.camera); }
});
window.library = { camera, goToHall, guideTo, takeBook, shelves, raycaster };  // handy for debugging
