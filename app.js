import * as C from './calc.js';
import * as S from './sync.js';

const KEY = 'depenses.donnees';
const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = d => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d });
const F0 = fmt(0), F2 = fmt(2);
const eur = c => (c % 100 ? F2 : F0).format(c / 100);
const eur0 = c => F0.format(Math.round(c / 100) || 0);
const cap = s => s[0].toUpperCase() + s.slice(1);
const today = () => C.isoDay(new Date());
const thisMonth = () => today().slice(0, 7);
const toDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const monthName = m => cap(toDate(m).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
const shortName = m => cap(toDate(m).toLocaleDateString('fr-FR', { month: 'short' }));
const bareName = m => toDate(m).toLocaleDateString('fr-FR', { month: 'long' });
const nth = d => d === 1 ? '1er' : String(d);
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

const CAT = {
  logement: ['Logement', 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6'], courses: ['Courses', 'M4 9h16l-2 11H6zM8 9l4-6 4 6'],
  restos: ['Restos', 'M6 3v5a2.5 2.5 0 0 0 5 0V3M8.5 10.5V21M17 21v-7h-3V8c0-3 1.5-5 3-5z'], transport: ['Transport', 'M5 4h14v13H5zM5 11h14M8 17v3M16 17v3'],
  sante: ['Santé', 'M9 4h6v5h5v6h-5v5H9v-5H4V9h5z'], abos: ['Abos', 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5'],
  loisirs: ['Loisirs', 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 7v10'], habits: ['Habits', 'M8 4L3 7l2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z'],
  cadeaux: ['Cadeaux', 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C7 7 7 3 9 3s3 4 3 4c5 0 5-4 3-4s-3 4-3 4'], divers: ['Divers', 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z'],
};
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ico = k => `<i class="ico">${svg(CAT[k][1])}</i>`;

/* ---------- Données ---------- */
let state = C.emptyState(), startMessage = '';
let tab = 0, month = thisMonth(), query = '', only = '', everywhere = false, trend = '', span = 6, picked = null;
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); if (raw) state = C.clean(JSON.parse(raw)); }
  catch { try { localStorage.setItem(KEY + '.illisible', raw); } catch {} startMessage = 'Tes données étaient illisibles. Une copie est gardée, importe ta dernière sauvegarde.'; }
}
function store() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch { toast("Impossible d'enregistrer sur cet appareil. Exporte tes données."); return false; }
}
function save() { const ok = store(); render(true); if (ok) S.soon(); return ok; }
// Écrit une ou plusieurs lignes d'un coup, avec retour en arrière possible
function write(changes, message) {
  const log = [];
  for (const [list, id, data] of changes) {
    let r = id && state[list].find(x => x.id === id);
    log.push([list, r ? { ...r } : null, r || (r = { id: id || uid(), updated: 0 })]);
    if (!state[list].includes(r)) state[list].push(r);
    C.stamp(Object.assign(r, { deleted: false }, data));
  }
  const undo = () => {
    for (const [list, old, { id }] of log.reverse()) { const r = state[list].find(x => x.id === id); if (r) C.stamp(Object.assign(r, old ? { ...old, updated: r.updated } : { deleted: true })); }
    save();
  };
  if (save() && message) toast(message, undo);
}

/* ---------- Message court ---------- */
let toastTimer;
function toast(text, undo) {
  if ($('dSettings').open) $('dSettings').close(); // sinon le message resterait caché derrière
  const t = $('toast'), b = t.lastElementChild;
  t.firstElementChild.textContent = text; b.hidden = !undo;
  b.onclick = () => { t.classList.remove('on'); undo(); };
  t.classList.add('on'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 8000 : 4500);
}

/* ---------- Outils pour les graphiques ---------- */
let observer = new ResizeObserver(() => {});
const watch = (el, draw) => { observer.disconnect(); observer = new ResizeObserver(draw); observer.observe(el); draw(); };
function gridStep(max) { const s = Math.pow(10, Math.floor(Math.log10(max / 3))); return s * [1, 2, 5, 10].find(k => max / (s * k) <= 4.5); }
const gridLines = (max, y, l, r) => { let o = ''; for (let v = 0, st = Math.max(100, gridStep(max)); v <= max; v += st) o += `<path d="M${l} ${y(v)}H${r}" stroke="var(--grid)" stroke-width="1"/><text x="${l - 10}" y="${y(v) + 4}" text-anchor="end">${eur0(v)}</text>`; return o; };
function tipAt(box, x, y, html) {
  const t = box.querySelector('.tip'); t.innerHTML = html; t.style.opacity = 1;
  t.style.left = Math.max(0, Math.min(box.clientWidth - t.offsetWidth, x - t.offsetWidth / 2)) + 'px'; t.style.top = Math.max(0, y - t.offsetHeight - 12) + 'px';
}

/* ---------- Onglet 1 : Ce mois-ci ---------- */
const oldest = () => [C.addMonths(thisMonth(), -12), C.firstMonth(state) || '9999'].sort()[0];
const monthBar = () => `<div class="mois"><button data-step="-1" aria-label="Mois précédent" ${month > oldest() ? '' : 'disabled'}>${svg('M15 5l-7 7 7 7')}</button><h2>${monthName(month)}</h2><button data-step="1" aria-label="Mois suivant" ${month < thisMonth() ? '' : 'disabled'}>${svg('M9 5l7 7-7 7')}</button></div>`;

function mois(main) {
  const t = today(), s = C.summary(state, month, t), before = C.addMonths(month, -1), day = Number(t.slice(8));
  if (!C.hasData(state)) {
    main.innerHTML = `<div class="grid"><div class="glass card"><div class="empty"><h2>Bienvenue</h2><p>Indique d'abord ce que tu gagnes par mois et ce que tu veux mettre de côté. L'appli te dira ensuite combien il te reste à dépenser. ${S.configured && !S.status.email ? "Déjà utilisée sur un autre appareil ? Connecte-toi d'abord, en haut à gauche." : S.configured ? '' : 'Tout reste sur cet appareil.'}</p><div class="btns"><button class="cta" data-act="plan">Indiquer mes revenus</button><button class="ghost" data-act="expense">Noter une dépense</button></div></div></div></div>`;
    return;
  }
  const spent = s.daily + s.fixedPaid, over = s.known && s.left < 0, big = eur0(s.known ? Math.abs(s.left) : spent);
  const pc = s.ratio === Infinity ? null : s.ratio > 1 ? Math.ceil(s.ratio * 100) : Math.floor(s.ratio * 100), L = Math.PI * 120, fill = Math.min(1, s.ratio);
  const hasBefore = C.expensesOf(state, before).length > 0, prevDaily = C.sum(C.expensesOf(state, before).filter(e => !s.current || Number(e.date.slice(8)) <= day)), diff = s.daily - prevDaily;
  const cats = C.byCategory(C.spentOf(state, month, t));
  const title = !s.known ? 'Tu as dépensé' : over ? 'Tu as dépassé de' : s.current ? 'Il te reste à dépenser' : "Il t'est resté";
  const note = !s.known ? 'Indique tes revenus pour savoir ce qu\'il te reste.' : !s.current ? (over ? 'à la fin du mois' : 'à la fin du mois, en plus de ton épargne') : over ? 'Ton épargne prévue est entamée.' : s.days === 1 ? "pour aujourd'hui, dernier jour du mois" : `soit ${eur0(Math.floor(s.perDay / 100) * 100)} par jour jusqu'au ${C.daysIn(month)}`;
  main.innerHTML = monthBar() + `<div class="grid">
  <div class="glass card hero" style="--c:7"><div><p>${title}</p><p class="num${big.length > 9 ? ' long' : ''}${over ? ' bad' : ''}">${big}</p><p class="mut">${note}</p></div>
  ${s.known ? `<div class="calc"><button data-act="plan" aria-label="Modifier mes revenus et mon épargne"><div><span class="edit">Revenus</span><b>${eur(s.income)}</b></div><div><span class="edit">Mis de côté</span><b>− ${eur(s.saving)}</b></div></button><div><span>Dépenses fixes du mois</span><b>− ${eur(s.fixed)}</b></div><div><span>Dépenses du quotidien</span><b>− ${eur(s.daily)}</b></div></div>` : '<button class="cta" data-act="plan">Indiquer mes revenus</button>'}</div>
  <div class="glass card gauge" style="--c:5">${s.known ? `<svg viewBox="0 0 300 220" role="img" aria-label="${pc === null ? 'Rien de disponible pour le quotidien' : pc + ' % du budget du quotidien utilisé'}"><path d="M30 160a120 120 0 0 1 240 0" stroke="var(--grid)" stroke-width="16"/>${fill > 0 ? `<path class="arc" d="M30 160a120 120 0 0 1 240 0" stroke="${over ? 'var(--bad)' : 'var(--acc)'}" stroke-width="16" stroke-dasharray="${L} ${L * 2}" stroke-dashoffset="${L}"/>` : ''}<text x="150" y="146" text-anchor="middle" style="font:500 ${pc > 999 ? 42 : 58}px var(--num);fill:var(--ink)">${pc === null ? '—' : pc + ' %'}</text><text x="150" y="204" text-anchor="middle" style="font-size:16px">${pc === null ? 'rien de prévu pour le quotidien' : 'du budget du quotidien utilisé'}</text></svg>` : `<div class="empty"><h2>Ton budget du mois</h2><p>La jauge apparaîtra ici dès que tes revenus seront indiqués.</p></div>`}</div>
  <div class="glass card kpi" style="--c:4"><p>${s.current ? "Dépensé jusqu'ici" : 'Dépensé au total'}</p><p class="num">${eur0(spent)}</p><p class="mut">fixes et quotidien compris</p></div>
  <div class="glass card kpi half" style="--c:4"><p>${s.current ? 'Fixes à venir' : 'Dépenses fixes'}</p><p class="num">${eur0(s.current ? s.fixedNext : s.fixed)}</p><p class="mut">${s.current ? 'déjà déduites du reste' : 'sur le mois'}</p></div>
  <div class="glass card kpi half" style="--c:4"><p>${hasBefore ? 'Face à ' + bareName(before) : 'Mois précédent'}</p><p class="num">${hasBefore ? (diff > 0 ? '+' : diff < 0 ? '−' : '') + eur0(Math.abs(diff)) : 'Vide'}</p><p class="mut">${hasBefore ? (s.current ? 'quotidien, au même jour' : 'au quotidien') : 'rien à comparer'}</p></div>
  <div class="glass card" style="--c:7"><div class="top"><div><h2>Dépenses du quotidien, cumulées</h2><p class="mut">Sans les dépenses fixes</p></div><div class="legend"><span><i style="--k:var(--acc)"></i>${cap(bareName(month))}</span>${hasBefore ? `<span><i style="--k:var(--s5)"></i>${cap(bareName(before))}</span>` : ''}</div></div><div class="plot haut"><svg role="img" tabindex="0" aria-label="Dépenses cumulées jour par jour. Flèches gauche et droite pour lire les valeurs."></svg><div class="tip"></div></div></div>
  <div class="glass card bars" style="--c:5"><h2 style="margin-bottom:8px">Où part ton argent</h2>${cats.length ? cats.slice(0, 6).map(x => `<button class="row" data-cat="${x.cat}">${ico(x.cat)}<span>${CAT[x.cat][0]}<div class="bar"><i style="width:${x.amount / cats[0].amount * 100}%"></i></div></span><b class="num">${eur0(x.amount)}</b></button>`).join('') + (cats.length > 6 ? `<p class="mut" style="margin-top:12px">Et ${plural(cats.length - 6, 'autre')} pour ${eur0(C.sum(cats.slice(6)))}</p>` : '') : '<div class="empty"><p>Aucune dépense ce mois-ci pour l\'instant.</p></div>'}</div></div>`;
  const arc = main.querySelector('.arc'); if (arc) { arc.getBoundingClientRect(); arc.style.strokeDashoffset = L * (1 - fill); }
  cumulChart(main.querySelector('.plot'), C.cumulative(state, month, t), hasBefore ? C.cumulative(state, before, t) : null, month, before);
}
function cumulChart(box, A, B, mA, mB) {
  const el = box.querySelector('svg'), days = Math.max(C.daysIn(mA), B ? C.daysIn(mB) : 0), max = Math.max(...A, ...(B || []), 1000) * 1.08; let g = null, cur = null;
  const path = (a, x, y) => a.map((v, i) => `${x(i + 1).toFixed(1)} ${y(v).toFixed(1)}`).join('L');
  watch(el, () => {
    const w = el.clientWidth, h = el.clientHeight; if (!w) return;
    const l = 62, r = w - 10, t = 12, b = h - 28, x = d => l + (r - l) * (d - 1) / (days - 1), y = v => b - (b - t) * v / max; g = { x, y, l, r };
    el.innerHTML = gridLines(max, y, l, r) + (B ? `<path d="M${path(B, x, y)}" stroke="var(--s5)" stroke-width="2"/>` : '')
      + `<path d="M${path(A, x, y)}L${x(A.length)} ${b}L${l} ${b}Z" fill="var(--acc)" stroke="none" opacity=".13"/><path d="M${path(A, x, y)}" stroke="var(--acc)" stroke-width="2.5"/><circle cx="${x(A.length)}" cy="${y(A.at(-1))}" r="5" fill="var(--acc)" stroke="var(--panel)" stroke-width="2"/>`
      + [1, 10, 20, days].map(d => `<text x="${x(d)}" y="${h - 6}" text-anchor="${d === 1 ? 'start' : d === days ? 'end' : 'middle'}">${nth(d)}</text>`).join('') + `<path class="cur" d="M0 ${t}V${b}" stroke="var(--ink)" stroke-width="1" opacity="0"/>`;
  });
  const show = d => {
    if (!g) return; cur = d = Math.max(1, Math.min(Math.max(A.length, B ? B.length : 0), d));
    const c = el.querySelector('.cur'), a = A[d - 1], p = B?.[d - 1]; c.setAttribute('opacity', .45); c.setAttribute('transform', `translate(${g.x(d)})`);
    tipAt(box, g.x(d), g.y(Math.max(a || 0, p || 0)), `Le ${nth(d)}${a === undefined ? '' : `<br>${cap(bareName(mA))} : <b>${eur0(a)}</b>`}${p === undefined ? '' : `<br>${cap(bareName(mB))} : <b>${eur0(p)}</b>`}`);
  };
  el.onpointermove = el.onpointerdown = e => { if (g) show(Math.round((e.clientX - el.getBoundingClientRect().left - g.l) / (g.r - g.l) * (days - 1)) + 1); };
  el.onpointerleave = el.onblur = () => { cur = null; box.querySelector('.tip').style.opacity = 0; el.querySelector('.cur')?.setAttribute('opacity', 0); };
  el.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(cur ? cur + d : 1); } };
}

/* ---------- Onglet 2 : Dépenses ---------- */
const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const editableFixed = f => !f.to && (f.from >= thisMonth() || month === thisMonth());
const catOptions = `<option value="">Toutes</option>${Object.entries(CAT).map(([k, c]) => `<option value="${k}">${c[0]}</option>`).join('')}`;
function depenses(main) {
  main.innerHTML = (everywhere ? '<div class="mois"><h2 style="text-align:left">Tous les mois</h2></div>' : monthBar()) + `<div class="grid"><div class="glass card"><div class="tools"><label class="f">Rechercher<input id="q" type="search" autocomplete="off" placeholder="Supermarché, cadeau…"></label><label class="f">Catégorie<select id="only">${catOptions}</select></label></div><div id="list"></div></div></div>`;
  $('q').value = query; $('only').value = only;
  $('q').oninput = e => { query = e.target.value; list(); }; $('only').onchange = e => { only = e.target.value; list(); }; list();
}
function list() {
  const t = today(), months = [month];
  if (everywhere) { months.length = 0; for (let m = C.firstMonth(state); m && m <= thisMonth(); m = C.addMonths(m, 1)) months.push(m); }
  const q = plain(query).split(/\s+/).filter(Boolean), all = months.flatMap(m => C.spentOf(state, m, t)).filter(e => (!only || e.cat === only) && q.every(w => plain(`${e.isFixed ? e.name : e.note} ${CAT[e.cat][0]}`).includes(w)))
    .sort((a, b) => a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.updated - a.updated);
  const cut = all.slice(0, 300), groups = new Map(); for (const e of cut) groups.set(e.date, [...(groups.get(e.date) || []), e]);
  const row = e => {
    const label = e.isFixed ? e.name : e.note || CAT[e.cat][0], open = e.isFixed ? !everywhere && editableFixed(e) && `data-fixed="${e.id}"` : `data-expense="${e.id}"`;
    return `<${open ? `button class="row" ${open}` : 'div class="row still"'}>${ico(e.cat)}<span>${esc(label)}<small>${CAT[e.cat][0]}${e.isFixed ? ' · chaque mois' : ''}</small></span><b class="num">${eur(e.amount)}</b></${open ? 'button' : 'div'}>`;
  };
  const name = d => d === t ? "Aujourd'hui" : cap(toDate(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(everywhere ? { year: 'numeric' } : {}) }));
  const filtered = q.length || only;
  $('list').innerHTML = (all.length ? `<div class="month"><span>${plural(all.length, 'dépense')}</span><span>${eur(C.sum(all))}</span></div>` + [...groups].map(([d, l]) => `<div class="day"><span>${name(d)}</span><span>${eur(C.sum(l))}</span></div>${l.map(row).join('')}`).join('') + (all.length > cut.length ? `<p class="mut" style="margin-top:14px">Seules les 300 plus récentes sont affichées. Précise ta recherche.</p>` : '')
    : `<div class="empty"><p>${filtered ? 'Aucune dépense ne correspond à cette recherche.' : 'Aucune dépense notée ce mois-ci. Touche le bouton + pour ajouter la première.'}</p></div>`)
    + (everywhere ? `<div class="btns"><button class="ghost" data-act="narrow">Revenir à ${bareName(month)}</button></div>` : filtered ? '<div class="btns"><button class="ghost" data-act="widen">Chercher dans tous les mois</button></div>' : '');
}

/* ---------- Onglet 3 : Budgets ---------- */
function budgets(main) {
  const t = today(), s = C.summary(state, month, t), daily = C.expensesOf(state, month), spent = new Map(C.byCategory(daily).map(x => [x.cat, x.amount]));
  const set = C.CATS.filter(c => C.budgetFor(state, c)), rest = C.CATS.filter(c => !C.budgetFor(state, c)), total = set.reduce((n, c) => n + C.budgetFor(state, c), 0), used = set.reduce((n, c) => n + (spent.get(c) || 0), 0);
  const fixed = C.fixedOf(state, month), later = month === thisMonth() ? C.live(state.fixed).filter(f => f.from > month && !f.to) : [];
  const line = c => { const v = spent.get(c) || 0, b = C.budgetFor(state, c), o = v > b; return `<button class="row" data-budget="${c}">${ico(c)}<span>${CAT[c][0]}<small class="${o ? 'bad' : ''}">${o ? `Dépassé de ${eur(v - b)}` : v === b ? 'Limite atteinte' : `Reste ${eur(b - v)}`}</small><div class="bar"><i class="${o ? 'over' : ''}" style="width:${Math.min(100, v / b * 100)}%"></i></div></span><span class="side"><b class="num">${eur(v)}</b><small>sur ${eur(b)}</small></span></button>`; };
  const advice = !s.known || !total ? '' : s.pool <= 0 ? 'Attention : tes revenus sont déjà entièrement pris par tes dépenses fixes et ton épargne.' : total > s.pool ? `Attention : tes budgets dépassent de ${eur0(total - s.pool)} ce que tu as vraiment pour le quotidien (${eur0(s.pool)}).` : `Tes budgets tiennent dans les ${eur0(s.pool)} que tu as pour le quotidien.`;
  main.innerHTML = monthBar() + `<div class="grid"><div class="glass card" style="--c:7"><div class="top"><div><h2>Budgets du quotidien</h2><p class="mut">${month === thisMonth() ? 'Touche une ligne pour changer sa limite' : "Comparé à tes limites d'aujourd'hui"}</p></div>${total ? `<p><b>${eur0(used)}</b> <span class="mut">sur ${eur0(total)}</span></p>` : ''}</div>
  ${set.map(line).join('')}${advice ? `<p class="mut" style="margin-top:14px">${advice}</p>` : ''}
  ${rest.length ? `<div class="day"><span>${set.length ? 'Sans limite' : 'Choisis une limite pour les catégories que tu veux surveiller'}</span></div>${rest.map(c => `<button class="row" data-budget="${c}">${ico(c)}<span>${CAT[c][0]}<small>Ajouter une limite</small></span>${spent.get(c) ? `<b class="num">${eur0(spent.get(c))}</b>` : ''}</button>`).join('')}` : ''}</div>
  <div class="glass card" style="--c:5"><div class="top"><div><h2>Dépenses fixes</h2><p class="mut">Ajoutées toutes seules chaque mois</p></div><b>${eur(s.fixed)}</b></div>
  ${fixed.length || later.length ? '' : '<div class="empty"><p>Loyer, abonnements, assurances… Note-les une fois, elles reviendront chaque mois.</p></div>'}
  ${fixed.map(f => { const d = Number(f.date.slice(8)), open = editableFixed(f); return `<${open ? `button class="row" data-fixed="${f.id}"` : 'div class="row still"'}>${ico(f.cat)}<span>${esc(f.name)}<small>${f.date <= t ? 'Passée' : 'À venir'}, le ${nth(d)}${f.to === month ? ' · dernière fois' : ''}</small></span><b class="num">${eur(f.amount)}</b></${open ? 'button' : 'div'}>`; }).join('')}
  ${later.map(f => `<button class="row" data-fixed="${f.id}">${ico(f.cat)}<span>${esc(f.name)}<small>Commence en ${bareName(f.from)}</small></span><b class="num">${eur(f.amount)}</b></button>`).join('')}
  <div class="btns"><button class="ghost" data-act="fixed">Ajouter une dépense fixe</button></div></div></div>`;
}

/* ---------- Onglet 4 : Évolution ---------- */
function evolution(main) {
  const t = today(), now = thisMonth(), first = C.firstMonth(state), full = C.fullMonths(state, t);
  if (!first || first > now) { main.innerHTML = '<div class="grid"><div class="glass card"><div class="empty"><h2>Rien à comparer pour l\'instant</h2><p>Note tes dépenses au fil des jours. Tes mois apparaîtront ici côte à côte.</p><button class="cta" data-act="expense">Noter une dépense</button></div></div></div>'; return; }
  const months = Array.from({ length: span }, (_, i) => C.addMonths(now, i - span + 1)), sel = months.includes(picked) && picked >= first ? picked : full.at(-1) || now;
  const keep = x => !trend || x.cat === trend, data = months.map(m => ({ m, fixed: C.sum(C.paidFixed(state, m, t).filter(keep)), daily: C.sum(C.expensesOf(state, m).filter(keep)) }));
  const done = data.filter(x => full.includes(x.m)), avg = done.length ? done.reduce((n, x) => n + x.fixed + x.daily, 0) / done.length : null;
  const cmp = C.compare(state, sel, t), known = data.filter(x => x.m >= first);
  main.innerHTML = `<div class="grid"><div class="glass card"><div class="top"><div><h2>Mois après mois</h2><p class="mut">${avg === null ? 'La moyenne apparaîtra après ton premier mois complet.' : `En moyenne ${eur0(avg)} par mois. Touche un mois pour voir son détail.`}</p></div><div class="tools" style="margin:0;align-items:flex-end;flex-direction:row"><div class="seg"><button data-span="6" aria-pressed="${span === 6}">6 mois</button><button data-span="12" aria-pressed="${span === 12}">1 an</button></div><label class="f">Catégorie<select id="trend" style="min-width:140px">${catOptions}</select></label></div></div>
  <div class="plot cols"><svg role="group" aria-label="Dépenses par mois"></svg><div class="tip"></div></div>
  <div class="legend" style="margin-top:12px"><span><i class="sq" style="--k:var(--acc)"></i>Quotidien</span><span><i class="sq" style="--k:var(--s2)"></i>Fixes</span>${avg === null ? '' : '<span><i class="d" style="--k:var(--ink)"></i>Moyenne</span>'}</div>
  <details><summary>Voir les chiffres en tableau</summary><table><tr><th>Mois</th><th>Quotidien</th><th>Fixes</th><th>Total</th></tr>${known.map(x => `<tr><td>${monthName(x.m)}${x.m === now ? ' (en cours)' : ''}</td><td>${eur0(x.daily)}</td><td>${eur0(x.fixed)}</td><td>${eur0(x.daily + x.fixed)}</td></tr>`).join('')}</table></details></div>
  <div class="glass card"><div class="top"><div><h2>${monthName(sel)}, par catégorie</h2><p class="mut">${sel === now ? 'Mois en cours, donc encore incomplet' : cmp.some(x => x.diff !== null) ? 'Comparé à la moyenne de tes autres mois terminés' : 'Rien à comparer pour l\'instant'}</p></div><b class="num" style="font-size:27px">${eur0(C.sum(cmp))}</b></div>
  ${cmp.filter(x => x.amount || (sel !== now && x.diff)).map(x => `<div class="row still">${ico(x.cat)}<span>${CAT[x.cat][0]}<small>${sel === now || x.diff === null ? '' : Math.abs(x.diff) < 100 ? "Comme d'habitude" : `${eur0(Math.abs(x.diff))} de ${x.diff > 0 ? 'plus' : 'moins'} que d'habitude`}</small></span><b class="num">${eur0(x.amount)}</b></div>`).join('') || '<div class="empty"><p>Aucune dépense ce mois-là.</p></div>'}</div></div>`;
  $('trend').value = trend; $('trend').onchange = e => { trend = e.target.value; render(true); };
  columns(main.querySelector('.plot'), data, avg, sel, first);
}
function columns(box, data, avg, sel, first) {
  const el = box.querySelector('svg'), max = Math.max(...data.map(x => x.fixed + x.daily), avg || 0, 1000) * 1.12, now = thisMonth();
  watch(el, () => {
    const w = el.clientWidth, h = el.clientHeight; if (!w) return;
    const l = 66, r = w - 4, t = 14, b = h - 28, y = v => b - (b - t) * v / max, W = (r - l) / data.length, bw = Math.min(54, W * .6), tight = W < 38;
    const top = (x, y0, y1, fill) => { const k = Math.min(4, y1 - y0); return y1 - y0 < .5 ? '' : `<path d="M${x} ${y1}V${y0 + k}q0 ${-k} ${k} ${-k}H${x + bw - k}q${k} 0 ${k} ${k}V${y1}Z" fill="${fill}" stroke="none"/>`; };
    el.innerHTML = gridLines(max, y, l, r) + data.map((x, i) => {
      const X = l + W * i + (W - bw) / 2, base = y(x.fixed), head = y(x.fixed + x.daily), gap = x.fixed && x.daily ? 2 : 0, on = x.m === sel, label = tight ? shortName(x.m)[0] : shortName(x.m);
      const bars = (x.daily ? `<rect x="${X}" y="${base}" width="${bw}" height="${b - base}" fill="var(--s2)" stroke="none"/>` : top(X, base, b, 'var(--s2)')) + top(X, head, base - gap, 'var(--acc)');
      return (x.m < first ? '' : `<g data-pick="${x.m}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${monthName(x.m)} : ${eur0(x.fixed + x.daily)}" opacity="${on ? 1 : .5}"><rect class="hit" x="${l + W * i + 1}" y="${t}" width="${W - 2}" height="${b - t}" rx="8" fill="transparent" stroke="none"/>${bars}</g>`) + `<text x="${X + bw / 2}" y="${h - 6}" text-anchor="middle" ${on ? 'style="fill:var(--ink);font-weight:600"' : ''}>${label}</text>`;
    }).join('') + (avg === null ? '' : `<path d="M${l} ${y(avg)}H${r}" stroke="var(--ink)" stroke-width="1.2" stroke-dasharray="4 5" opacity=".7" pointer-events="none"/>`);
    el.querySelectorAll('g').forEach(g => {
      const i = data.findIndex(x => x.m === g.dataset.pick), x = data[i], pick = () => { picked = x.m; render(true); };
      const show = () => tipAt(box, l + W * (i + .5), y(x.fixed + x.daily), `${monthName(x.m)}${x.m === now ? ', en cours' : ''}<br>Total : <b>${eur0(x.fixed + x.daily)}</b><br>Quotidien : <b>${eur0(x.daily)}</b><br>Fixes : <b>${eur0(x.fixed)}</b>`);
      g.onpointerenter = g.onfocus = show; g.onpointerleave = g.onblur = () => { box.querySelector('.tip').style.opacity = 0; };
      g.onclick = pick; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
    });
  });
}

/* ---------- Navigation ---------- */
const TABS = [['Ce mois-ci', 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5', mois], ['Dépenses', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', depenses], ['Budgets', 'M12 3a9 9 0 1 0 9 9h-9zM16 3.5A9 9 0 0 1 20.500 8H16z', budgets], ['Évolution', 'M5 20v-7M12 20V5M19 20v-11', evolution]];
$('nav').innerHTML = TABS.map(([t, d], i) => `<button data-tab="${i}">${svg(d)}${t}</button>`).join('');
document.querySelectorAll('[data-cats]').forEach(e => { e.innerHTML = Object.entries(CAT).map(([k, c]) => `<label><input type="radio" name="cat" value="${k}"><span>${svg(c[1])}${c[0]}</span></label>`).join(''); });
function render(still = false) {
  const main = $('main'), a = document.activeElement, held = still && main.contains(a) ? a : null, attr = held && [...held.attributes].find(x => x.name.startsWith('data-'));
  const target = held && (held.id ? '#' + held.id : attr ? `[${attr.name}="${CSS.escape(attr.value)}"]` : ''), caret = held?.id === 'q' ? held.selectionStart : null, table = still && !!main.querySelector('details[open]');
  document.body.classList.toggle('still', still);
  [...$('nav').children].forEach((b, i) => i === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  observer.disconnect(); TABS[tab][2](main);
  if (table) { const d = main.querySelector('details'); if (d) d.open = true; }
  if (target) { const e = main.querySelector(target); e?.focus({ preventScroll: true }); if (caret !== null && e) e.setSelectionRange(caret, caret); }
}
function go(i, cat = '') { tab = i; query = ''; only = cat; everywhere = false; render(); scrollTo(0, 0); }

/* ---------- Fenêtres de saisie ---------- */
let editing = null;
const field = c => (c % 100 ? (c / 100).toFixed(2).replace('.', ',') : String(c / 100));
const form = d => $(d).querySelector('form').elements;
function open(dlg, title, id) {
  editing = id || null; const d = $(dlg); if (title) d.querySelector('h2').textContent = title;
  const e = d.querySelector('.err'), x = d.querySelector('[data-del]'); if (e) e.textContent = ''; if (x) x.hidden = !id;
  if (!d.open) d.showModal(); d.scrollTop = 0;
}
const setCat = (f, cat) => { for (const r of f.cat) r.checked = r.value === cat; };
const getCat = f => [...f.cat].find(r => r.checked)?.value;
function openExpense(id) {
  const e = id && state.expenses.find(x => x.id === id), f = form('dExpense');
  f.amount.value = e ? field(e.amount) : ''; f.note.value = e ? e.note : ''; f.date.max = today(); setCat(f, e?.cat);
  // Dans un mois passé, on propose le dernier jour de ce mois plutôt qu'aujourd'hui
  f.date.value = e ? e.date : tab < 2 && !everywhere && month < thisMonth() ? `${month}-${C.daysIn(month)}` : today();
  open('dExpense', e ? 'Modifier la dépense' : 'Nouvelle dépense', id); if (!e) f.amount.focus();
}
function openFixed(id) {
  const x = id && state.fixed.find(y => y.id === id), f = form('dFixed'), now = thisMonth();
  f.name.value = x ? x.name : ''; f.amount.value = x ? field(x.amount) : ''; f.day.value = x ? x.day : ''; setCat(f, x?.cat);
  $('fFrom').hidden = !!x; f.from.innerHTML = Array.from({ length: 14 }, (_, i) => C.addMonths(now, 1 - i)).map(m => `<option value="${m}">${monthName(m)}</option>`).join(''); f.from.value = now;
  $('fNote').textContent = x && x.from < now ? `Les changements comptent à partir de ${bareName(now)}. Les mois d'avant ne bougent pas.` : '';
  open('dFixed', x ? 'Modifier la dépense fixe' : 'Nouvelle dépense fixe', id);
}
function openStop() {
  const x = state.fixed.find(y => y.id === editing), end = C.stopFixed(x, today()); $('dFixed').close(); editing = x.id;
  $('tStop').textContent = `Arrêter « ${x.name} » ?`; $('stopKeep').hidden = !!end.deleted;
  $('stopErase').textContent = end.deleted ? 'Supprimer' : `C'était une erreur : effacer depuis ${monthName(x.from).toLowerCase()}`;
  $('stopNote').textContent = end.deleted ? "Elle n'a encore compté dans aucun mois." : end.to === thisMonth() ? 'Elle est déjà passée ce mois-ci, donc elle compte encore ce mois-ci puis disparaît.' : `Son dernier mois sera ${monthName(end.to).toLowerCase()}.`;
  $('dStop').showModal();
}
$('stopKeep').onclick = () => { const x = state.fixed.find(y => y.id === editing); $('dStop').close(); write([['fixed', x.id, C.stopFixed(x, today())]], 'Dépense fixe arrêtée'); };
$('stopErase').onclick = () => { $('dStop').close(); write([['fixed', editing, { deleted: true }]], 'Dépense fixe effacée'); };
function openBudget(cat) {
  const b = C.budgetFor(state, cat), now = thisMonth(), past = C.fullMonths(state, today()).slice(-6), f = form('dBudget');
  const avg = past.length ? past.reduce((n, m) => n + C.sum(C.expensesOf(state, m).filter(e => e.cat === cat)), 0) / past.length : 0;
  f.amount.value = b ? field(b) : ''; $('bNote').textContent = (avg ? `Tu y dépenses en moyenne ${eur0(avg)} par mois. ` : '') + 'Les dépenses fixes ne comptent pas dans cette limite.';
  open('dBudget', CAT[cat][0], cat); $('dBudget').querySelector('[data-del]').hidden = !b;
}
function openPlan() {
  const m = $('dSettings').open ? thisMonth() : month, p = C.planFor(state, m), f = form('dPlan'); if ($('dSettings').open) $('dSettings').close();
  f.income.value = p?.income ? field(p.income) : ''; f.saving.value = p?.saving ? field(p.saving) : ''; f.once.checked = false; f.once.closest('label').hidden = !p;
  $('pNote').textContent = p ? `À partir de ${monthName(m).toLowerCase()}. Les mois d'avant ne bougent pas.` : 'Le montant net qui arrive sur ton compte.'; open('dPlan');
  editing = m;
}
function openSettings() {
  const p = C.planFor(state, thisMonth()); $('setPlan').textContent = p ? `${eur(p.income)} par mois, dont ${eur(p.saving)} mis de côté` : 'Pas encore indiqués';
  syncView(); open('dSettings');
}
const NO_NUMBER = "Cela ressemble à un numéro de compte ou de carte. Ne l'enregistre pas ici.";
function onSubmit(dlg, fn) {
  $(dlg).querySelector('form').addEventListener('submit', e => {
    e.preventDefault(); const r = fn(e.target.elements);
    if (typeof r === 'string') { $(dlg).querySelector('.err').textContent = r; return; }
    $(dlg).close(); r();
  });
}
onSubmit('dExpense', f => {
  const amount = C.parseEuro(f.amount.value), note = f.note.value.trim(), cat = getCat(f), date = f.date.value, id = editing;
  if (!amount) return 'Indique un montant, par exemple 12 ou 8,50.';
  if (!cat) return 'Choisis une catégorie.';
  if (!C.validDay(date)) return 'Indique une date.';
  if (date > today()) return 'La date ne peut pas être dans le futur.';
  if (C.looksSensitive(note)) return NO_NUMBER;
  return () => { if (tab < 2 && !everywhere) month = date.slice(0, 7); write([['expenses', id, { amount, note, cat, date }]], id ? 'Dépense modifiée' : `${eur(amount)} en ${CAT[cat][0]}, c'est noté`); };
});
onSubmit('dFixed', f => {
  const name = f.name.value.trim(), amount = C.parseEuro(f.amount.value), day = /^\d{1,2}$/.test(f.day.value.trim()) ? Number(f.day.value) : 0, cat = getCat(f), old = editing && state.fixed.find(x => x.id === editing);
  if (!name) return 'Donne un nom, par exemple Loyer.';
  if (C.looksSensitive(name)) return NO_NUMBER;
  if (!amount) return 'Indique un montant, par exemple 620 ou 9,99.';
  if (day < 1 || day > 31) return 'Indique le jour où elle passe, entre 1 et 31.';
  if (!cat) return 'Choisis une catégorie.';
  const data = { name, amount, day, cat }, from = f.from.value;
  return () => write(old ? C.reviseFixed(old, data, thisMonth()).map(([id, d]) => ['fixed', id, d]) : [['fixed', null, { ...data, from, to: '' }]], old ? 'Dépense fixe modifiée' : `${name} reviendra chaque mois`);
});
onSubmit('dBudget', f => {
  const amount = C.parseEuro(f.amount.value), cat = editing;
  if (!amount) return 'Indique une limite, par exemple 150.';
  return () => write([['budgets', 'budget-' + cat, { cat, amount }]], `Limite de ${eur(amount)} pour ${CAT[cat][0]}`);
});
onSubmit('dPlan', f => {
  const income = C.parseEuro(f.income.value), saving = f.saving.value.trim() ? C.parseEuro(f.saving.value) : 0, m = editing, old = C.planFor(state, m), next = C.addMonths(m, 1);
  if (!income) return 'Indique ce que tu gagnes, par exemple 1 850.';
  if (saving === null) return "Le montant à mettre de côté est illisible. Exemple : 200.";
  if (saving > income) return 'Tu ne peux pas mettre de côté plus que ce que tu gagnes.';
  const put = (month, x) => ['plans', 'plan-' + month, { month, income: x.income, saving: x.saving }], list = [put(m, { income, saving })];
  if (f.once.checked && old && !C.live(state.plans).some(p => p.month === next)) list.push(put(next, old));
  return () => write(list, 'Revenus et épargne enregistrés');
});
$('dExpense').querySelector('[data-del]').onclick = () => { $('dExpense').close(); write([['expenses', editing, { deleted: true }]], 'Dépense supprimée'); };
$('dBudget').querySelector('[data-del]').onclick = () => { $('dBudget').close(); write([['budgets', 'budget-' + editing, { deleted: true }]], 'Limite enlevée'); };
$('dFixed').querySelector('[data-del]').onclick = openStop;

/* ---------- Export et import ---------- */
async function exportData() {
  const name = `depenses-${today()}.json`, file = new File([JSON.stringify(state, null, 1)], name, { type: 'application/json' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('Export créé : ' + name);
}
let incoming = null;
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    if (f.size > 5e6) throw new Error('Ce fichier est trop gros.');
    let raw; try { raw = JSON.parse(await f.text()); } catch { throw new Error("Ce fichier n'est pas un export de cette appli."); }
    incoming = C.clean(raw);
    $('iText').textContent = `Le fichier contient ${plural(C.live(incoming.expenses).length, 'dépense')} et ${plural(C.live(incoming.fixed).length, 'ligne')} de dépenses fixes. Il remplacera ce qui est sur cet appareil (${plural(C.live(state.expenses).length, 'dépense')})${S.status.email ? ' et sur tes autres appareils synchronisés' : ''}.`;
    if ($('dSettings').open) $('dSettings').close();
    open('dImport');
  } catch (err) { toast(err.message); }
};
$('dImport').querySelector('form').addEventListener('submit', e => {
  e.preventDefault(); $('dImport').close(); const old = structuredClone(state); state = C.replaceAll(state, incoming);
  if (save()) toast('Données importées', () => { state = C.replaceAll(state, old); save(); }); else state = old;
});

/* ---------- Synchronisation ---------- */
function syncView() {
  const { kind, text, email, at } = S.status, b = $('sync'), c = $('syncCard');
  const time = at ? new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  b.hidden = kind === 'off'; b.dataset.kind = kind;
  b.lastElementChild.textContent = { out: 'Se connecter', expired: 'Se reconnecter', busy: 'Synchronisation…', ok: 'Synchronisé', offline: 'Non synchronisé', error: 'Problème de synchro' }[kind] || '';
  if (!c) return;
  const note = { off: "Pas encore activée : tes données restent sur cet appareil.", out: "Connecte-toi pour retrouver les mêmes données sur ton Mac et ton téléphone.", busy: 'Synchronisation en cours…', ok: `Tout est à jour, dernier échange à ${time}.` }[kind] || text;
  const inside = email && !['out', 'expired'].includes(kind);
  c.innerHTML = `<p class="mut">${esc(note)}</p>${inside ? `<p class="mut">Compte : ${esc(email)}</p>` : ''}${S.configured ? `<div class="btns">${inside ? '<button class="ghost" data-act="syncNow">Synchroniser</button><button class="ghost" data-act="logout">Se déconnecter</button>' : '<button class="cta" data-act="login">Se connecter</button>'}</div>` : ''}`;
}
const openLogin = () => { if ($('dSettings').open) $('dSettings').close(); $('lPass').value = ''; open('dLogin'); };
$('sync').onclick = () => ['out', 'expired'].includes(S.status.kind) ? openLogin() : S.status.kind === 'error' ? toast(S.status.text) : S.now();
$('dLogin').addEventListener('close', () => { $('lPass').value = ''; });
$('dLogin').querySelector('form').addEventListener('submit', async e => {
  e.preventDefault(); const d = $('dLogin'), er = d.querySelector('.err'), b = d.querySelector('.cta'), mail = $('lMail').value.trim(), pass = $('lPass').value;
  if (!mail || !pass) { er.textContent = 'Indique ton e-mail et ton mot de passe.'; return; }
  b.disabled = true; er.textContent = '';
  const err = await S.login(mail, pass); b.disabled = false;
  if (err) er.textContent = err; else d.close();
});
// Première connexion alors que cet appareil et le compte ont chacun des données
const ask = () => new Promise(done => {
  const d = $('dChoice'); let choice = null;
  document.querySelectorAll('dialog[open]').forEach(x => x.close());
  d.querySelectorAll('[data-choice]').forEach(b => { b.onclick = () => { choice = b.dataset.choice; d.close(); }; });
  d.addEventListener('close', () => done(choice), { once: true }); d.showModal();
});

/* ---------- Clics ---------- */
const ACTS = { expense: () => openExpense(), fixed: () => openFixed(), plan: openPlan, settings: openSettings, login: openLogin, logout: () => { S.logout(); toast('Déconnecté. Tes données restent sur cet appareil.'); }, syncNow: S.now, export: exportData, import: () => $('file').click(), widen: () => { everywhere = true; render(true); }, narrow: () => { everywhere = false; render(true); } };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) go(+d.tab); else if (d.act) ACTS[d.act](); else if (d.expense) openExpense(d.expense); else if (d.fixed) openFixed(d.fixed); else if (d.budget) openBudget(d.budget);
  else if (d.cat) go(1, d.cat); else if (d.step) { month = C.addMonths(month, +d.step); render(true); } else if (d.span) { span = +d.span; render(true); } else if ('close' in d) b.closest('dialog').close();
});

/* ---------- Lumière qui suit la souris ---------- */
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  document.body.classList.add('lit'); $('halo').style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
  const c = e.target.closest?.('.card'); if (c) { const r = c.getBoundingClientRect(); c.style.setProperty('--x', e.clientX - r.left + 'px'); c.style.setProperty('--y', e.clientY - r.top + 'px'); }
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => document.body.classList.remove('lit'));

/* ---------- Démarrage, autres fenêtres, mises à jour ---------- */
load(); render(); if (startMessage) toast(startMessage);
S.start({
  get: () => state, ask, status: syncView,
  changed: () => { if (store()) render(true); },
  reset: () => { try { localStorage.setItem(KEY + '.avant-synchro', JSON.stringify(state)); } catch {} state = C.emptyState(); },
});
let lastDay = today();
addEventListener('storage', e => { if (e.key === KEY && e.newValue) { load(); render(true); } });
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller; let pending = false;
  const busy = () => document.querySelector('dialog[open]');
  const reload = () => { if (busy()) pending = true; else location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) reload(); });
  document.querySelectorAll('dialog').forEach(d => d.addEventListener('close', () => { if (pending) setTimeout(reload, 300); }));
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && today() !== lastDay && !document.querySelector('dialog[open]')) { if (month === lastDay.slice(0, 7)) month = thisMonth(); lastDay = today(); render(true); } });
