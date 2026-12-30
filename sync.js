// Synchronisation : chaque appareil garde ses données et les fusionne avec Supabase.
// Pour chaque élément (ligne, montant, dépense), la modification la plus récente gagne.
import * as C from './calc.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const SESSION = 'depenses.session', LINK = 'depenses.lie', PAGE = 1000;

/* ---------- Fusion (sans réseau) ---------- */
export const toRows = s => Object.entries(C.KINDS).flatMap(([kind, list]) => s[list].map(({ id, updated, deleted, ...data }) => ({ id, kind, data, updated, deleted: !!deleted })));
function fromRow(r) {
  try { return C.cleaners[C.KINDS[r.kind]]({ ...r.data, id: r.id, updated: r.updated, deleted: r.deleted }); } catch { return null; }
}
// Met `s` à jour avec les lignes reçues ; renvoie ce qui a changé et ce qu'il faut envoyer
export function merge(s, rows) {
  const remote = new Map(rows.map(r => [r.id, r])), mine = new Map(Object.values(C.KINDS).flatMap(k => s[k].map(x => [x.id, x]))); let changed = false;
  for (const r of rows) {
    const rec = fromRow(r); if (!rec) continue; const old = mine.get(rec.id);
    if (!old) { s[C.KINDS[r.kind]].push(rec); changed = true; } else if (rec.updated > old.updated) { for (const k of Object.keys(old)) delete old[k]; Object.assign(old, rec); changed = true; }
  }
  if (C.upgrade(s)) changed = true; // un autre appareil a pu envoyer l'ancienne forme
  return { changed, push: toRows(s).filter(r => !remote.has(r.id) || remote.get(r.id).updated < r.updated) };
}

/* ---------- Réseau ---------- */
const base = SUPABASE_URL.trim().replace(/\/+(rest\/v1\/?)?$/, '');
function secretKey(k) {
  if (k.startsWith('sb_secret_')) return true;
  try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}
const unsafe = secretKey(SUPABASE_KEY);
export const configured = !!(base && SUPABASE_KEY) && !unsafe;

class Failure extends Error { constructor(kind, text) { super(text); this.kind = kind; } }
async function call(path, { method = 'GET', body, token, prefer } = {}) {
  const headers = { apikey: SUPABASE_KEY };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  let r;
  try { r = await fetch(base + path, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000), cache: 'no-store' }); }
  catch { throw new Failure('offline', navigator.onLine ? 'Supabase est injoignable. Ton projet est peut-être en pause.' : 'Hors ligne'); }
  let data = null; try { data = await r.json(); } catch {}
  if (r.ok) return data;
  const code = data?.error_code || data?.code || '';
  if (r.status === 429) throw new Failure('error', 'Trop de tentatives. Réessaie dans quelques minutes.');
  if (code === 'email_not_confirmed') throw new Failure('error', "L'e-mail de ce compte n'est pas confirmé dans Supabase.");
  if (code === '42501' || r.status === 404) throw new Failure('error', "La table n'est pas prête. Relance le script SQL dans Supabase.");
  if (r.status >= 500) throw new Failure('offline', 'Supabase ne répond pas. Nouvel essai plus tard.');
  throw new Failure(r.status === 401 ? 'token' : r.status < 500 && path.startsWith('/auth') ? 'auth' : 'error', `Supabase a refusé la demande (${code || r.status}).`);
}
const session = () => { try { return JSON.parse(localStorage.getItem(SESSION)); } catch { return null; } };
function keep(d) { const s = { access: d.access_token, refresh: d.refresh_token, until: Date.now() + d.expires_in * 1000, uid: d.user.id, email: d.user.email }; localStorage.setItem(SESSION, JSON.stringify(s)); return s; }
async function fresh(force) {
  const s = session(); if (!s) throw new Failure('out', '');
  if (!force && s.until - Date.now() > 60000) return s;
  try { return keep(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } })); }
  catch (e) { if (e.kind === 'auth' || e.kind === 'token') { localStorage.removeItem(SESSION); throw new Failure('expired', 'Ta session a expiré. Reconnecte-toi.'); } throw e; }
}
async function rest(path, opt = {}) {
  try { return await call(path, { ...opt, token: (await fresh()).access }); }
  catch (e) { if (e.kind !== 'token') throw e; return call(path, { ...opt, token: (await fresh(true)).access }); }
}
async function pull() {
  const rows = [];
  for (;;) {
    const page = await rest(`/rest/v1/depenses?select=id,kind,data,updated,deleted&order=id&limit=${PAGE}&offset=${rows.length}`);
    rows.push(...page); if (page.length < PAGE) return rows;
  }
}

/* ---------- Pilotage ---------- */
let app, timer, running = false, again = false;
export const status = { kind: unsafe ? 'error' : configured ? 'out' : 'off', text: unsafe ? 'La clé dans config.js est une clé secrète. Retire-la et remplace-la dans Supabase.' : '', email: '', at: 0 };
const say = (kind, text = '') => { Object.assign(status, { kind, text, email: session()?.email || '' }); app.status(); };
const lock = fn => navigator.locks ? navigator.locks.request('depenses-sync', fn) : fn();

async function once() {
  const { uid } = await fresh(), rows = await pull();
  if (localStorage.getItem(LINK) !== uid) {
    const known = new Set(rows.map(r => r.id)), online = rows.some(r => !r.deleted);
    if (online && C.hasData(app.get()) && ![...app.get().expenses, ...app.get().fixed].some(x => !/^(cat-|revenus$|epargne$)/.test(x.id) && known.has(x.id))) {
      const choice = await app.ask();
      if (!choice) { localStorage.removeItem(SESSION); throw new Failure('out', ''); }
      if (choice === 'online') app.reset();
    }
    localStorage.setItem(LINK, uid);
  }
  const { changed, push } = merge(app.get(), rows);
  if (changed) app.changed();
  for (let i = 0; i < push.length; i += 500) await rest('/rest/v1/depenses?on_conflict=user_id,id', { method: 'POST', body: push.slice(i, i + 500), prefer: 'resolution=merge-duplicates,return=minimal' });
}
export async function now() {
  if (!configured) return;
  if (!session()) { if (status.kind !== 'expired') say('out'); return; }
  if (running) { again = true; return; }
  running = true; clearTimeout(timer); say('busy');
  try {
    do { again = false; await lock(once); } while (again);
    if (session()) { status.at = Date.now(); say('ok'); } else say('out');
  } catch (e) { again = false; say(e.kind === 'token' ? 'error' : e.kind || 'error', e.message); if (!e.kind) console.error(e); }
  finally { running = false; }
}
export function soon() { if (!configured || !session()) return; if (running) { again = true; return; } clearTimeout(timer); timer = setTimeout(now, 1200); }
export async function login(email, password) {
  try { keep(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } })); }
  catch (e) { return e.kind === 'auth' ? 'E-mail ou mot de passe incorrect.' : e.message; }
  now(); return '';
}
export function logout() {
  const s = session(); localStorage.removeItem(SESSION); say('out');
  if (s) call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access }).catch(() => {});
}
export function start(hooks) {
  app = hooks; if (!configured) { app.status(); return; }
  now();
  addEventListener('online', now);
  addEventListener('storage', e => { if (e.key === SESSION && !running) session() ? now() : say('out'); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) now(); });
  setInterval(() => { if (!document.hidden) now(); }, 120000);
}
