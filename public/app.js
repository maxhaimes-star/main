import { initializeApp } from './vendor/firebase-app.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, query, where, onSnapshot, setDoc, serverTimestamp,
} from './vendor/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

// ---------- constants ----------
const WALK_GOAL = 30;
const DEFAULT_STAND_GOAL = 5;
const ITEMS = ['walk', 'stand', 'jenna', 'arms'];
const HISTORY_DAYS = 14;
const LOAD_DAYS = 30;

// ---------- date helpers (phone's local date) ----------
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };

// ---------- state ----------
let today = dateKey(new Date());
const logs = new Map();          // "YYYY-MM-DD_item" -> data
let standGoal = DEFAULT_STAND_GOAL;
let hasPending = false;
let fromCache = true;

const $ = (id) => document.getElementById(id);

// ---------- Firebase ----------
const configured = firebaseConfig && firebaseConfig.projectId && !String(firebaseConfig.projectId).startsWith('REPLACE');
let db = null;

if (configured) {
  const app = initializeApp(firebaseConfig);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });

  const cutoff = dateKey(daysAgo(LOAD_DAYS));
  const q = query(collection(db, 'log'), where('date', '>=', cutoff));
  onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    logs.clear();
    snap.forEach((d) => logs.set(d.id, d.data()));
    hasPending = snap.metadata.hasPendingWrites;
    fromCache = snap.metadata.fromCache;
    render();
  }, (err) => { console.error(err); setSync('Couldn’t load — check connection'); });

  onSnapshot(doc(db, 'plan', 'main'), (snap) => {
    const g = snap.exists() ? snap.data().standGoal : null;
    standGoal = Number.isFinite(g) && g > 0 ? g : DEFAULT_STAND_GOAL;
    render();
  }, (err) => console.error(err));
} else {
  $('setup').hidden = false;
}

// ---------- reading ----------
function entry(date, item) { return logs.get(`${date}_${item}`); }
function value(date, item) { return entry(date, item)?.value ?? 0; }
function goalFor(date, item) {
  const e = entry(date, item);
  if (e && Number.isFinite(e.goal) && e.goal > 0) return e.goal;
  if (item === 'walk') return WALK_GOAL;
  if (item === 'stand') return standGoal;
  return 1;
}
function status(date, item) {
  const v = value(date, item);
  if (v <= 0) return 'none';
  return v >= goalFor(date, item) ? 'done' : 'started';
}

// ---------- writing ----------
function save(item, newValue, goal) {
  if (!db) return;
  const v = Math.max(0, Math.min(1440, Math.round(newValue)));
  // Optimistic: the local cache updates instantly and the snapshot re-renders.
  setDoc(doc(db, 'log', `${today}_${item}`), {
    date: today, item, value: v, goal, at: serverTimestamp(),
  }).catch((err) => { console.error(err); setSync('Couldn’t save — try again'); });
}

function addWalk(n) { save('walk', value(today, 'walk') + n, WALK_GOAL); }
function addStand(n) { save('stand', value(today, 'stand') + n, standGoal); }
function toggle(item) { save(item, value(today, item) > 0 ? 0 : 1, 1); }

function changeGoal(delta) {
  if (!db) return;
  const g = Math.max(1, Math.min(120, standGoal + delta));
  if (g === standGoal) return;
  standGoal = g;
  setDoc(doc(db, 'plan', 'main'), { standGoal: g }).catch((err) => console.error(err));
  // Today's entry follows the new goal; past days keep the goal they had.
  if (entry(today, 'stand')) save('stand', value(today, 'stand'), g);
  render();
}

// ---------- rendering ----------
function setSync(text) { $('sync').textContent = text; }

function setBar(el, v, goal) {
  const pct = Math.min(100, (v / goal) * 100);
  el.querySelector('.fill').style.width = `${pct}%`;
  el.setAttribute('aria-valuenow', String(v));
  el.setAttribute('aria-valuemax', String(goal));
}

function render() {
  const now = new Date();
  $('today-date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const statuses = ITEMS.map((i) => status(today, i));
  const done = statuses.filter((s) => s === 'done').length;
  $('count').textContent = done === 4 ? 'All done 🎉' : `${done} of 4`;
  $('segments').querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i < done));

  // Walk
  const w = value(today, 'walk');
  $('walk-value').textContent = w;
  setBar($('walk-bar'), w, WALK_GOAL);
  $('card-walk').classList.toggle('is-done', w >= WALK_GOAL);

  // Standing (today's goal = current shared goal)
  const s = value(today, 'stand');
  document.querySelectorAll('.stand-goal').forEach((el) => { el.textContent = standGoal; });
  $('stand-value').textContent = s;
  setBar($('stand-bar'), s, standGoal);
  $('card-stand').classList.toggle('is-done', s >= standGoal);
  $('goal-down').disabled = standGoal <= 1;

  // Checks
  for (const item of ['jenna', 'arms']) {
    const on = value(today, item) > 0;
    const card = $(`card-${item}`);
    card.classList.toggle('is-done', on);
    card.setAttribute('aria-pressed', String(on));
    $(`${item}-sub`).textContent = on ? 'Done ✓  (tap to undo)' : 'Tap when done';
  }

  renderHistory();

  if (!db) return;
  if (!navigator.onLine) setSync('Offline — changes will sync when back online');
  else if (hasPending) setSync('Saving…');
  else if (fromCache) setSync('Connecting…');
  else setSync('✓ Up to date');
}

function renderHistory() {
  const labels = { walk: 'Walk', stand: 'Standing', jenna: "Jenna's", arms: 'Arms' };
  const words = { done: 'done', started: 'started', none: 'nothing' };
  const rows = [];
  for (let i = 0; i < HISTORY_DAYS; i++) {
    const d = daysAgo(i);
    const key = dateKey(d);
    const label = i === 0 ? 'Today' : `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.getDate()}`;
    const cells = ITEMS.map((item) => {
      const st = status(key, item);
      return `<td class="c ${st}" aria-label="${labels[item]}: ${words[st]}"></td>`;
    }).join('');
    rows.push(`<tr><td class="day">${label}</td>${cells}</tr>`);
  }
  $('history-body').innerHTML = rows.join('');
}

// ---------- events ----------
document.querySelectorAll('[data-walk]').forEach((b) => b.addEventListener('click', () => addWalk(Number(b.dataset.walk))));
document.querySelectorAll('[data-stand]').forEach((b) => b.addEventListener('click', () => addStand(Number(b.dataset.stand))));
$('stand-did').addEventListener('click', () => addStand(standGoal));
$('goal-down').addEventListener('click', () => changeGoal(-1));
$('goal-up').addEventListener('click', () => changeGoal(1));
$('card-jenna').addEventListener('click', () => toggle('jenna'));
$('card-arms').addEventListener('click', () => toggle('arms'));

// New day? (phone left open overnight, or app resumed from background)
function checkDay() {
  const k = dateKey(new Date());
  if (k !== today) { today = k; }
  render();
}
setInterval(checkDay, 30 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
window.addEventListener('online', render);
window.addEventListener('offline', render);

render();

// ---------- offline app shell ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.error(err));
}
