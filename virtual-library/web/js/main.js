import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { maps } from './maps/index.js';
import { Player } from './player.js';
import { Shelves } from './books.js';
import { Guide } from './guide.js';
import { Inspector } from './inspect.js';
import { setAssetVersion, prefetchBook } from './assets.js';

const $ = s => document.querySelector(s);
const api = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, props);

const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(pixelRatio);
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
setAssetVersion(info.version);
const guide = new Guide(scene);
const inspector = new Inspector();
const raycaster = new THREE.Raycaster();
raycaster.far = 4;

let map = null, player = null, shelves = null;     // created once a map is chosen
let hall = 0, target = null, held = null, hovered = null;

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

// ---------- search ----------
let searchTimer, searchController, hits = [];
$('#q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 120); });
$('#q').addEventListener('focus', () => { document.exitPointerLock(); if (hits.length && $('#q').value) $('#results').hidden = false; });
$('#search').addEventListener('submit', async e => {        // Enter: go to the best match
  e.preventDefault();
  clearTimeout(searchTimer);
  if (await runSearch() && hits.length) guideTo(hits[0]);
});

function closePanels() { $('#results').hidden = true; }

/** Resolves true when the list shows the results for the current text. */
async function runSearch() {
  const q = $('#q').value.trim(), box = $('#results');
  searchController?.abort();
  searchController = new AbortController();
  $('#directory').hidden = true;
  if (q.replace(/[^\p{L}\p{N}]/gu, '').length < 2) { hits = []; box.hidden = true; return false; }
  const slow = setTimeout(() => { box.replaceChildren(el('p', 'Searching…')); box.hidden = false; }, 200);
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: searchController.signal });
    if (!response.ok) throw new Error(`search: ${response.status}`);
    hits = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') return false;
    console.error(error);
    hits = [];
    box.replaceChildren(el('p', 'Search failed. Is the server still running?'));
    box.hidden = false;
    return false;
  } finally { clearTimeout(slow); }
  box.hidden = false;
  box.replaceChildren(...(hits.length ? hits.map(hit => {
    const b = el('button', hit.title, { className: 'row', type: 'button' });
    b.append(el('small', `${hit.author} · ${hit.genre} · ${hit.location ? `Hall ${hit.location.hall + 1}` : 'In the stacks'}`));
    b.onclick = () => guideTo(hit);
    return b;
  }) : [el('p', 'No books match that search.')]));
  return true;
}

async function guideTo(hit) {
  closePanels(); $('#q').blur();
  if (!hit.location) { putBack(); showBook(hit.key); return; }
  putBack();
  target = hit;
  if (hit.location.hall !== hall) goToHall(hit.location.hall);
  else highlight();
  $('#guide').hidden = false;
  $('#guide p').textContent = `“${hit.title}” — ${map.directions(hit.location)} Follow the golden trail.`;
  lock();
}

async function highlight() {
  const t = target, books = await api(`/api/cabinet/${t.location.cabinet}`);
  const b = books.find(o => o.key === t.key);
  if (b && target === t && hall === t.location.hall) guide.show(shelves.bookTransform(t.location.slot, b), map.ceiling);
}
$('#guide button').onclick = () => { target = null; guide.hide(); $('#guide').hidden = true; };

// ---------- taking a book ----------
/** Where a shelved book is, relative to the camera, so it can fly from there into the hand. */
function originOf(picked) {
  if (!picked) return { position: new THREE.Vector3(0, -0.4, -0.8), quaternion: new THREE.Quaternion() };
  camera.updateMatrixWorld();
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
  picked.matrix.decompose(position, quaternion, new THREE.Vector3());
  position.applyMatrix4(camera.matrixWorldInverse);
  quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
  quaternion.premultiply(camera.quaternion.clone().invert());
  return { position, quaternion };
}

async function showBook(key, picked) {
  if (held) return;
  const mine = held = picked || { key };
  document.exitPointerLock();
  const origin = originOf(picked);
  const details = api(`/api/book?key=${encodeURIComponent(key)}`);
  details.catch(() => {});                     // handled where it is awaited
  try {
    if (picked) {
      // The shelf record already knows the size and which JPGs exist: no need to wait for metadata.
      const b = picked.book;
      const preview = { key, title: b.title, authors: [b.author], genre: '', pages: null, t: b.t, h: b.h,
        subjects: [], description: 'Loading metadata…', edition: {}, rating: null, assets: b.assets, location: null };
      if (!await inspector.open(preview, origin) || held !== mine) return;
      shelves.setTaken(picked, true);          // leaves the shelf in the same frame it appears in hand
      showDetails(preview);
    }
    const d = await details;
    if (held !== mine) return;
    if (picked) inspector.refresh(d);
    else {
      if (!await inspector.open(d, origin) || held !== mine) return;
      inspector.refresh(d);
    }
    showDetails(d);
  } catch (error) {
    console.error(error);
    if (held === mine) putBack();
  }
}

const takeBook = picked => showBook(picked.book.key, picked);

function putBack() {
  if (!held) return;
  if (held.mesh && held.saved) shelves.setTaken(held, false);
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
    ['Shelved', d.location ? map.directions(d.location) : 'In the stacks']];
  for (const [k, v] of rows) if (v) dl.append(el('dt', k), el('dd', v));
  const link = el('a', 'Look up on Goodreads', { target: '_blank', rel: 'noopener',
    href: `https://www.goodreads.com/search?q=${encodeURIComponent(ed.isbn13 || ed.isbn10 || `${d.title} ${d.authors[0]}`)}` });
  box.replaceChildren(actions, el('h2', d.title), el('p', d.authors.join(', '), { className: 'by' }),
    el('p', d.description || 'No synopsis recorded.'), dl, el('p', d.subjects.join(' · ')), link);
  box.hidden = false;
  box.scrollTop = 0;
}

// ---------- map choice ----------
let chosen = maps.find(m => m.id === new URLSearchParams(location.search).get('map')) || maps[0];
$('#maps').append(...maps.map(m => {
  const input = el('input', '', { type: 'radio', name: 'map', value: m.id, checked: m === chosen });
  input.onchange = () => chosen = m;
  const label = el('label', '', { className: 'map' }), text = el('span', m.name);
  text.append(el('small', m.description));
  label.append(input, text);
  return label;
}));

function start() {
  map = chosen.build(scene, info);
  player = new Player(camera, map);
  shelves = new Shelves(scene, map, info);
  goToHall(0);
  $('#welcome').hidden = true;
  lock();
  renderer.setAnimationLoop(tick);
  Object.assign(window.library, { shelves, player, map });
}

// ---------- input ----------
function lock() { if ($('#welcome').hidden) canvas.requestPointerLock()?.catch?.(() => {}); }
$('#enter').onclick = start;

let dragging = false;
canvas.addEventListener('mousedown', e => {
  if (e.button || !map) return;
  closePanels(); $('#q').blur();
  if (held) { dragging = true; return; }
  if (document.pointerLockElement !== canvas) return lock();
  if (hovered) takeBook(hovered);
});
addEventListener('mouseup', () => dragging = false);
addEventListener('mousemove', e => {
  if (held) { if (dragging) inspector.drag(e.movementX, e.movementY); }
  else if (player && document.pointerLockElement === canvas) player.look(e.movementX, e.movementY);
});
addEventListener('keydown', e => {
  if (!map) return;
  if (e.code === 'Escape') {
    if (held && !e.repeat) relock = true;      // first Esc: put the book back and keep playing
    putBack(); closePanels(); $('#q').blur();
    return;
  }
  if (e.target.matches('input')) return;
  if (e.key === '/') { e.preventDefault(); putBack(); $('#q').value = ''; closePanels(); hits = []; $('#q').focus(); }
  else if (e.code === 'KeyF' && held) inspector.flip();
});

// Re-capture the mouse on key release: a still-held Esc would release it again at once.
// Chrome allows this without a click because the page (not the user) released it to show the book.
// While captured, the next Esc is handled by the browser and brings back the normal cursor.
let relock = false;
addEventListener('keyup', e => {
  if (e.code !== 'Escape' || !relock) return;
  relock = false;
  if (!held) lock();
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  inspector.resize(camera.aspect);
}
addEventListener('resize', resize);
resize();

$('#status').textContent = info.books
  ? `${info.books.toLocaleString()} books on the shelves in ${info.halls.length} hall(s).`
  : 'The catalog is empty, so the shelves are bare.';
$('#enter').disabled = false;

const clock = new THREE.Clock();
let frame = 0, slowFor = 0, prefetchTimer, prefetched = null;
renderer.autoClear = false;
function tick() {
  const elapsed = clock.getDelta(), dt = Math.min(elapsed, 0.05);
  // lower the resolution if the machine cannot keep up (below about 40 fps for 3 s)
  slowFor = elapsed > 0.025 && elapsed < 0.5 ? slowFor + elapsed : Math.max(0, slowFor - elapsed);
  if (slowFor > 3 && pixelRatio > 1) {
    renderer.setPixelRatio(pixelRatio = Math.max(1, pixelRatio - 0.25));
    resize();
    slowFor = 0;
  }
  if (!held) player.update(dt);
  if (frame++ % 10 === 0) shelves.update(camera.position);
  shelves.work();
  map.update?.(clock.elapsedTime, camera);

  if (held) hovered = null;
  else if (frame % 3 === 0) {
    raycaster.setFromCamera({ x: 0, y: 0 }, camera);
    hovered = shelves.pick(raycaster);
    const key = hovered?.book.key || null;
    if (key !== prefetched) {          // fetch the covers of the book being looked at, before the click
      prefetched = key;
      clearTimeout(prefetchTimer);
      if (key) { const book = hovered.book; prefetchTimer = setTimeout(() => prefetchBook(book), 80); }
    }
  }
  const tip = $('#hover');
  tip.style.display = hovered ? 'block' : 'none';
  if (hovered) tip.textContent = `${hovered.book.title} — ${hovered.book.author}`;

  if (target?.location?.hall === hall) guide.update(clock.elapsedTime, map.route(camera.position, target.location.slot));
  inspector.update(dt);
  renderer.clear();
  renderer.render(scene, camera);
  if (held) { renderer.clearDepth(); renderer.render(inspector.scene, inspector.camera); }
}
window.library = { camera, renderer, goToHall, guideTo, takeBook, raycaster };  // handy for debugging
