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

// Les blocs du tableau. once : un seul montant réel par mois ; sinon le réel est le total des dépenses notées.
export const SECS = [
  { id: 'rev', name: 'Revenus', once: true }, { id: 'fix', name: 'Dépenses fixes', once: true }, { id: 'abo', name: 'Abonnements', once: true },
  { id: 'vie', name: 'Vie courante' }, { id: 'loi', name: 'Loisirs récurrents' }, { id: 'exc', name: 'Dépenses exceptionnelles' }, { id: 'epa', name: 'Mise de côté', once: true },
];
export const SEC = Object.fromEntries(SECS.map(s => [s.id, s]));
export const SPEND = ['fix', 'abo', 'vie', 'loi', 'exc'];
// Noms des types en base (table Supabase inchangée) :
// fixed = une ligne du tableau ; budget = ce qui change pour une ligne à partir d'un mois (prévu, jour) et son réel ce mois-là ;
// plan = solde de départ et taux d'épargne d'un mois ; expense = une dépense notée.
export const KINDS = { plan: 'plans', budget: 'budgets', fixed: 'fixed', expense: 'expenses' };
const LISTS = Object.values(KINDS);
export const EPARGNE = 'epargne';
export const emptyState = () => ({ app: 'depenses', v: 2, plans: [], budgets: [], fixed: [], expenses: [] });
export const live = list => list.filter(x => !x.deleted);
export const sum = list => list.reduce((t, x) => t + x.amount, 0);
export const hasData = s => LISTS.some(k => live(s[k]).length > 0);
export const cellId = (month, line) => `c-${month}-${line}`;

/* ---------- Un mois ---------- */
export const expensesOf = (s, month) => live(s.expenses).filter(e => e.date.startsWith(month));
export const cellOf = (s, month, line) => live(s.budgets).find(c => c.line === line && c.month === month) || null;
export const startOf = (s, month) => live(s.plans).find(p => p.month === month)?.start || 0;
// Taux d'épargne en millionièmes des revenus (50000 = 5 %) : le dernier choisi jusqu'à ce mois
export const rateOf = (s, month) => live(s.plans).filter(p => p.rate !== null && p.month <= month).sort((a, b) => a.month < b.month ? -1 : 1).pop()?.rate || 0;
const savingLine = s => s.fixed.find(l => l.id === EPARGNE) || { id: EPARGNE, sec: 'epa', name: 'Épargne', amount: 0, day: 0, note: '', order: 0, from: '2020-01', to: '' };

// Les lignes d'un mois avec leur prévu et leur réel (null si rien n'est encore noté)
export function rowsOf(s, month, today) {
  const spent = new Map(), plan = new Map(), own = new Map();
  for (const e of expensesOf(s, month)) spent.set(e.line, (spent.get(e.line) || 0) + e.amount);
  for (const c of live(s.budgets)) {
    if (c.month === month) own.set(c.line, c);
    if (c.prev !== null && c.month <= month && !(plan.get(c.line)?.month > c.month)) plan.set(c.line, c);
  }
  // Une ligne retirée reste visible dans les mois où elle contient des dépenses
  const lines = s.fixed.filter(l => l.id !== EPARGNE && (spent.has(l.id) || !l.deleted && l.from <= month && (!l.to || l.to >= month)));
  const known = new Set(lines.map(l => l.id)), lost = [...spent.keys()].filter(k => !known.has(k)).map(id => ({ id, sec: 'vie', name: 'À classer', amount: 0, day: 0, note: '', order: 1e6, from: month, to: month, lost: true }));
  const rows = [...lines, ...lost, savingLine(s)].map(l => {
    const p = plan.get(l.id), prev = p ? p.prev : l.amount, day = p ? p.day : l.day;
    return { ...l, prev, day, date: day ? `${month}-${pad(Math.min(day, daysIn(month)))}` : '' };
  });
  // plan : le prévu utilisé dans les totaux. Sans prévu, on prend le réel, pour ne pas compter zéro.
  const fill = r => {
    const typed = own.get(r.id)?.real ?? null;
    r.auto = !!(SEC[r.sec].once && typed === null && r.date && r.date <= today && r.prev);
    r.real = SEC[r.sec].once ? typed ?? (r.auto ? r.prev : null) : spent.get(r.id) ?? null;
    r.plan = r.prev || r.real || 0;
  };
  rows.filter(r => r.id !== EPARGNE).forEach(fill);
  const saving = rows.find(r => r.id === EPARGNE); saving.prev = Math.round(rows.filter(r => r.sec === 'rev').reduce((t, r) => t + r.plan, 0) * rateOf(s, month) / 1e6); fill(saving);
  return rows.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}
// Le « Résumé du mois ». Chaque montant est un couple [prévu, réel].
export function summary(s, month, today) {
  const rows = rowsOf(s, month, today), start = startOf(s, month), tot = {};
  for (const { id } of SECS) { const l = rows.filter(r => r.sec === id); tot[id] = [l.reduce((t, r) => t + r.plan, 0), l.reduce((t, r) => t + (r.real || 0), 0)]; }
  const add = (...ids) => [0, 1].map(i => ids.reduce((t, id) => t + tot[id][i], 0)), minus = (a, ...b) => a.map((v, i) => v - b.reduce((t, x) => t + x[i], 0));
  const current = add('fix', 'abo', 'vie', 'loi'), avail = tot.rev.map(v => v + start), before = minus(avail, current, tot.exc), after = minus(before, tot.epa);
  const todo = rows.filter(r => (r.sec === 'fix' || r.sec === 'abo') && r.real === null && r.prev).sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : (a.date || '9') > (b.date || '9') ? 1 : 0);
  return { rows, tot, start, current, avail, before, after, spend: add(...SPEND), todo, due: todo.reduce((t, r) => t + r.prev, 0), rate: tot.rev[0] ? tot.epa[0] / tot.rev[0] : 0 };
}
// Un écart est défavorable si on dépense plus que prévu, ou si on reçoit ou épargne moins que prévu
export const isBad = (sec, prev, real) => sec === 'rev' || sec === 'epa' ? real < prev : real > prev;

// Premier mois qui contient quelque chose ; null si rien
export const firstMonth = s => [...live(s.expenses).map(e => e.date.slice(0, 7)), ...live(s.budgets).filter(c => c.real !== null).map(c => c.month), ...live(s.fixed).filter(l => l.amount && l.day && SEC[l.sec].once).map(l => l.from)].sort()[0] || null;

/* ---------- Écritures ---------- */
// Modifier une ligne pour un mois. Renvoie les écritures : [liste, id, données]
export function editCell(s, row, month, { prev, day, real, once }) {
  const own = cellOf(s, month, row.id), out = [], next = addMonths(month, 1), moved = prev !== row.prev || day !== row.day;
  const cell = { line: row.id, month, prev: own?.prev ?? null, day: own?.day ?? 0, real };
  if (moved) Object.assign(cell, { prev, day });
  if (moved || real !== (own?.real ?? null)) out.push(['budgets', cellId(month, row.id), cell]);
  if (moved && once) { const n = cellOf(s, next, row.id); if (!n || n.prev === null) out.push(['budgets', cellId(next, row.id), { line: row.id, month: next, prev: row.prev, day: row.day, real: n?.real ?? null }]); }
  return out;
}
// Ce qu'on peut faire pour retirer une ligne à partir du mois affiché
export function removal(s, line, month) {
  const used = live(s.expenses).filter(e => e.line === line.id).map(e => e.date.slice(0, 7));
  const from = used.some(m => m >= month) ? null : line.from < month ? { to: addMonths(month, -1) } : { deleted: true };
  return { now: from, later: line.to !== month && line.sec !== 'exc' && !used.some(m => m > month) ? { to: month } : null, erase: !used.length && line.from < month ? { deleted: true } : null, count: used.filter(m => m >= month).length };
}

/* ---------- Reprise des données de la première version ---------- */
const OLD = { logement: ['vie', 'Logement'], courses: ['vie', 'Courses'], transport: ['vie', 'Transport'], sante: ['vie', 'Santé'], habits: ['vie', 'Habits'], divers: ['vie', 'Divers'], abos: ['vie', 'Autres abonnements'], restos: ['loi', 'Restaurants'], loisirs: ['loi', 'Loisirs'], cadeaux: ['loi', 'Cadeaux'] };
// Les identifiants et les dates sont calculés, jamais tirés au hasard : tous les appareils arrivent au même résultat,
// et une modification faite ensuite à la main reste la plus récente. Renvoie true si quelque chose a changé.
export function upgrade(s) {
  let changed = false; const lines = new Map(s.fixed.map(l => [l.id, l]));
  const put = l => { if (!lines.has(l.id)) { const r = { day: 0, note: '', to: '', deleted: false, ...l }; lines.set(l.id, r); s.fixed.push(r); } };
  const catLine = (c, amount, updated) => { const k = OLD[c] ? c : 'divers', i = Object.keys(OLD).indexOf(k); put({ id: 'cat-' + k, sec: OLD[k][0], name: OLD[k][1], amount, order: 100 + i, from: '2020-01', updated }); return 'cat-' + k; };
  const turn = (r, data) => { for (const k of ['cat', 'amount', 'income', 'saving']) if (!(k in data)) delete r[k]; Object.assign(r, data); r.updated++; changed = true; };
  for (const l of s.fixed) if (!l.sec) turn(l, { name: l.name, sec: l.cat === 'abos' ? 'abo' : 'fix', amount: l.amount, day: l.day, note: '', order: 50 + l.day, from: l.from, to: l.to });
  for (const b of s.budgets) if (b.cat) { if (!b.deleted) catLine(b.cat, b.amount, b.updated); turn(b, { line: 'cat-' + b.cat, month: '2020-01', prev: null, day: 0, real: null, deleted: true }); }
  const old = s.plans.filter(p => 'income' in p).sort((a, b) => a.month < b.month ? -1 : 1);
  for (const p of old) {
    const { income, saving } = p;
    if (!p.deleted && income) {
      if (!lines.has('revenus')) put({ id: 'revenus', sec: 'rev', name: 'Revenus', amount: income, day: 1, order: 0, from: p.month, updated: p.updated });
      else if (!s.budgets.some(c => c.id === cellId(p.month, 'revenus'))) s.budgets.push({ id: cellId(p.month, 'revenus'), line: 'revenus', month: p.month, prev: income, day: 1, real: null, updated: p.updated, deleted: false });
    }
    turn(p, { month: p.month, start: 0, rate: income ? Math.min(1e6, Math.round(saving / income * 1e6)) : 0 });
  }
  for (const e of s.expenses) if (!e.line) turn(e, { date: e.date, amount: e.amount, note: e.note, line: e.deleted ? 'cat-' + e.cat : catLine(e.cat, 0, e.updated) });
  return changed;
}

/* ---------- Vérifications ---------- */
const bad = m => { throw new Error(m); };
const int = v => Number.isSafeInteger(v) && v >= 0 && v <= 1e9 ? v : bad('Un montant est invalide.');
const maybe = v => v === null || v === undefined ? null : int(v);
const signed = v => Number.isSafeInteger(v) && Math.abs(v) <= 1e9 ? v : bad('Un montant est invalide.');
const str = (v, n) => { if (typeof v !== 'string') bad('Un texte est invalide.'); v = v.slice(0, n); if (looksSensitive(v)) bad('Un texte ressemble à un numéro de compte ou de carte.'); return v; };
const ident = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : bad('Un identifiant est invalide.');
const day = v => typeof v === 'string' && validDay(v) ? v : bad('Une date est invalide.');
const dayNo = v => Number.isInteger(v) && v >= 0 && v <= 31 ? v : bad('Un jour est invalide.');
const month = v => typeof v === 'string' && validMonth(v) ? v : bad('Un mois est invalide.');
const cat = v => Object.hasOwn(OLD, v) ? v : 'divers';
const meta = r => ({ id: ident(r.id), updated: Number.isSafeInteger(r.updated) && r.updated >= 0 ? r.updated : 0, deleted: !!r.deleted });
// Chaque type accepte aussi la forme de la première version, que upgrade() transforme ensuite
export const cleaners = {
  plans: r => 'income' in r ? { ...meta(r), month: month(r.month), income: int(r.income), saving: int(r.saving) }
    : { ...meta(r), month: month(r.month), start: signed(r.start ?? 0), rate: r.rate === null || r.rate === undefined ? null : r.rate <= 1e6 ? int(r.rate) : bad('Un taux est invalide.') },
  budgets: r => 'line' in r ? { ...meta(r), line: ident(r.line), month: month(r.month), prev: maybe(r.prev), day: dayNo(r.day ?? 0), real: maybe(r.real) } : { ...meta(r), cat: cat(r.cat), amount: int(r.amount) },
  fixed: r => 'sec' in r ? { ...meta(r), sec: Object.hasOwn(SEC, r.sec) ? r.sec : bad('Un bloc est invalide.'), name: str(r.name, 40), amount: int(r.amount), day: dayNo(r.day), note: str(r.note ?? '', 80), order: int(r.order ?? 0), from: month(r.from), to: r.to === '' ? '' : month(r.to) }
    : { ...meta(r), name: str(r.name, 40), cat: cat(r.cat), day: dayNo(r.day), amount: int(r.amount), from: month(r.from), to: r.to === '' ? '' : month(r.to) },
  expenses: r => ({ ...meta(r), date: day(r.date), amount: int(r.amount), note: str(r.note, 60), ...('line' in r ? { line: ident(r.line) } : { cat: cat(r.cat) }) }),
};
// Vérifie et nettoie des données lues dans un fichier ou dans le stockage
export function clean(raw) {
  if (!raw || raw.app !== 'depenses' || ![1, 2].includes(raw.v) || !LISTS.every(k => Array.isArray(raw[k]))) bad("Ce fichier n'est pas un export de cette appli.");
  const s = emptyState(), ids = new Set();
  for (const k of LISTS) for (const r of raw[k]) { const c = cleaners[k](r); if (ids.has(c.id)) bad('Le fichier contient des doublons.'); ids.add(c.id); s[k].push(c); }
  upgrade(s); return s;
}
// Liste de lignes à ajouter (fichier « modèle ») : ne garde que celles qui n'existent pas déjà
const key = l => l.sec + '|' + l.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function modelLines(s, list, now) {
  if (!Array.isArray(list) || list.length > 200) bad('Ce modèle est invalide.');
  const have = new Set(live(s.fixed).filter(l => !l.to || l.to >= now).map(key)); let order = nextOrder(s); const out = [];
  for (const x of list) {
    const l = { sec: Object.hasOwn(SEC, x.sec) ? x.sec : bad('Un bloc est invalide.'), name: str(x.name, 40), amount: int(x.amount ?? 0), day: SEC[x.sec].once ? dayNo(x.day ?? 0) : 0, note: str(x.note ?? '', 80), order: order++, from: now, to: x.sec === 'exc' ? now : '' };
    if (!l.name.trim() || have.has(key(l))) continue; have.add(key(l)); out.push(l);
  }
  return out;
}
export const nextOrder = s => Math.max(999, ...s.fixed.map(l => l.order || 0)) + 1;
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
