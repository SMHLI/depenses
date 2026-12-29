// Calculs purs, sans affichage. Tous les montants sont en centimes (entiers).
// Un mois s'écrit "2026-12", un jour "2026-12-18".

// "1 200,50" -> 120050 ; null si illisible
export function parseEuro(text) {
  let t = String(text).replace(/[\s\u00a0\u202f€]/g, '');
  if (t.includes(',')) t = t.replace(/\.(?=\d{3})/g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
}
// Refuse ce qui ressemble à un numéro de carte, de compte ou un IBAN
export const looksSensitive = t => /\d(?:[ .-]?\d){9,}/.test(t) || /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,}/i.test(t);

const pad = n => String(n).padStart(2, '0');
export const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function validDay(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number), t = new Date(y, m - 1, d);
  return y >= 2000 && t.getMonth() === m - 1 && t.getDate() === d;
}
export const validMonth = m => /^20\d{2}-(0[1-9]|1[0-2])$/.test(m);
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number), i = y * 12 + m - 1 + n;
  return `${Math.floor(i / 12)}-${pad(i % 12 + 1)}`;
}
export function daysIn(month) { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); }

export const CATS = ['logement', 'courses', 'restos', 'transport', 'sante', 'abos', 'loisirs', 'habits', 'cadeaux', 'divers'];
export const KINDS = { plan: 'plans', budget: 'budgets', fixed: 'fixed', expense: 'expenses' };
const LISTS = Object.values(KINDS);
export const emptyState = () => ({ app: 'depenses', v: 1, plans: [], budgets: [], fixed: [], expenses: [] });
export const live = list => list.filter(x => !x.deleted);
export const sum = list => list.reduce((t, x) => t + x.amount, 0);
export const hasData = s => LISTS.some(k => live(s[k]).length > 0);

/* ---------- Un mois ---------- */
// Revenus et épargne : la dernière valeur connue à ce mois ; à défaut la première
export function planFor(s, month) {
  const l = live(s.plans).sort((a, b) => a.month < b.month ? -1 : 1);
  return l.filter(p => p.month <= month).pop() || l[0] || null;
}
export const budgetFor = (s, cat) => live(s.budgets).find(b => b.cat === cat)?.amount || 0;
export const expensesOf = (s, month) => live(s.expenses).filter(e => e.date.startsWith(month));
// Dépenses fixes du mois, datées. Le 31 devient le dernier jour des mois plus courts.
export const fixedOf = (s, month) => live(s.fixed).filter(f => f.from <= month && (!f.to || f.to >= month))
  .map(f => ({ ...f, isFixed: true, date: `${month}-${pad(Math.min(f.day, daysIn(month)))}` }))
  .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
export const paidFixed = (s, month, today) => fixedOf(s, month).filter(f => f.date <= today);
// Tout ce qui est réellement dépensé à ce jour
export const spentOf = (s, month, today) => [...expensesOf(s, month), ...paidFixed(s, month, today)];

export function summary(s, month, today) {
  const p = planFor(s, month), daily = sum(expensesOf(s, month)), fixed = sum(fixedOf(s, month)), fixedPaid = sum(paidFixed(s, month, today));
  const income = p ? p.income : 0, saving = p ? p.saving : 0, pool = income - saving - fixed, left = pool - daily;
  const current = today.startsWith(month), days = current ? daysIn(month) - Number(today.slice(8)) + 1 : 0;
  return { known: !!p && income > 0, income, saving, fixed, fixedPaid, fixedNext: fixed - fixedPaid, daily, pool, left, current, days, perDay: days && left > 0 ? Math.floor(left / days) : 0, ratio: pool > 0 ? daily / pool : daily > 0 || pool < 0 ? Infinity : 0 };
}
// Total du quotidien jour après jour, arrêté à aujourd'hui pour le mois en cours
export function cumulative(s, month, today) {
  const n = today.startsWith(month) ? Number(today.slice(8)) : daysIn(month), per = Array(n + 1).fill(0);
  for (const e of expensesOf(s, month)) { const d = Number(e.date.slice(8)); if (d <= n) per[d] += e.amount; }
  let t = 0; return per.slice(1).map(v => t += v);
}
export function byCategory(list) {
  const m = new Map(); for (const e of list) m.set(e.cat, (m.get(e.cat) || 0) + e.amount);
  return [...m].map(([cat, amount]) => ({ cat, amount })).sort((a, b) => b.amount - a.amount || CATS.indexOf(a.cat) - CATS.indexOf(b.cat));
}
// Premier mois qui contient quelque chose ; null si rien
export const firstMonth = s => [...live(s.expenses).map(e => e.date.slice(0, 7)), ...live(s.fixed).map(f => f.from)].sort()[0] || null;
// Mois terminés depuis le début du suivi
export function fullMonths(s, today) {
  const out = [], now = today.slice(0, 7); for (let m = firstMonth(s); m && m < now; m = addMonths(m, 1)) out.push(m); return out;
}
// Écart de chaque catégorie avec la moyenne des autres mois terminés ; diff null s'il n'y en a pas
export function compare(s, month, today) {
  const others = fullMonths(s, today).filter(m => m !== month).slice(-12), here = new Map(byCategory(spentOf(s, month, today)).map(x => [x.cat, x.amount]));
  const avg = new Map(byCategory(others.flatMap(m => spentOf(s, m, today))).map(x => [x.cat, x.amount / others.length]));
  return CATS.filter(c => here.has(c) || avg.has(c)).map(cat => ({ cat, amount: here.get(cat) || 0, diff: others.length ? Math.round((here.get(cat) || 0) - (avg.get(cat) || 0)) : null })).sort((a, b) => b.amount - a.amount);
}

/* ---------- Dépenses fixes : modifier sans réécrire le passé ---------- */
// Renvoie les écritures à faire : [id ou null si nouvelle, données]
export function reviseFixed(f, data, now) {
  if (f.from >= now) return [[f.id, data]];
  return [[f.id, { to: addMonths(now, -1) }], [null, { ...data, from: now, to: '' }]];
}
// Arrêt : une dépense déjà passée ce mois-ci reste comptée, elle s'arrête le mois suivant
export function stopFixed(f, today) {
  const now = today.slice(0, 7), date = `${now}-${pad(Math.min(f.day, daysIn(now)))}`, last = f.from <= now && date <= today ? now : addMonths(now, -1);
  return f.from > last ? { deleted: true } : { to: last };
}

/* ---------- Vérifications ---------- */
const bad = m => { throw new Error(m); };
const int = v => Number.isSafeInteger(v) && v >= 0 && v <= 1e9 ? v : bad('Un montant est invalide.');
const str = (v, n) => { if (typeof v !== 'string') bad('Un texte est invalide.'); v = v.slice(0, n); if (looksSensitive(v)) bad('Un texte ressemble à un numéro de compte ou de carte.'); return v; };
const ident = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : bad('Un identifiant est invalide.');
const day = v => typeof v === 'string' && validDay(v) ? v : bad('Une date est invalide.');
const month = v => typeof v === 'string' && validMonth(v) ? v : bad('Un mois est invalide.');
const cat = v => CATS.includes(v) ? v : 'divers';
const meta = r => ({ id: ident(r.id), updated: Number.isSafeInteger(r.updated) && r.updated >= 0 ? r.updated : 0, deleted: !!r.deleted });
export const cleaners = {
  plans: r => ({ ...meta(r), month: month(r.month), income: int(r.income), saving: int(r.saving) }),
  budgets: r => ({ ...meta(r), cat: CATS.includes(r.cat) ? r.cat : bad('Un budget est invalide.'), amount: int(r.amount) }),
  fixed: r => ({ ...meta(r), name: str(r.name, 40), cat: cat(r.cat), day: Number.isInteger(r.day) && r.day >= 1 && r.day <= 31 ? r.day : bad('Un jour est invalide.'), amount: int(r.amount), from: month(r.from), to: r.to === '' ? '' : month(r.to) }),
  expenses: r => ({ ...meta(r), date: day(r.date), amount: int(r.amount), cat: cat(r.cat), note: str(r.note, 60) }),
};
// Vérifie et nettoie des données lues dans un fichier ou dans le stockage
export function clean(raw) {
  if (!raw || raw.app !== 'depenses' || raw.v !== 1 || !LISTS.every(k => Array.isArray(raw[k]))) bad("Ce fichier n'est pas un export de cette appli.");
  const s = emptyState(), ids = new Set();
  for (const k of LISTS) for (const r of raw[k]) { const c = cleaners[k](r); if (ids.has(c.id)) bad('Le fichier contient des doublons.'); ids.add(c.id); s[k].push(c); }
  return s;
}
// Date de modification, toujours plus récente que la précédente
export const stamp = r => { r.updated = Math.max(Date.now(), (r.updated || 0) + 1); return r; };
// Remplace tout par `target` de façon que les autres appareils suivent : ce qui n'y est plus est marqué supprimé
export function replaceAll(current, target) {
  const next = structuredClone(target);
  for (const k of LISTS) {
    const old = new Map(current[k].map(r => [r.id, r])), ids = new Set(next[k].map(r => r.id));
    next[k].forEach(r => { r.updated = Math.max(r.updated || 0, old.get(r.id)?.updated || 0); stamp(r); });
    for (const r of current[k]) if (!ids.has(r.id)) next[k].push(stamp({ ...r, deleted: true }));
  }
  return next;
}
