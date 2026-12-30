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

const SEC = C.SEC, dot = sec => `<i class="dot s-${sec}"></i>`;
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const minus = t => t.replace('-', '−');
const money = c => minus(eur(c));
const pct = r => minus(new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(r * 100)) + ' %';

/* ---------- Données ---------- */
let state = C.emptyState(), startMessage = '';
let tab = 0, month = thisMonth(), query = '', only = '', everywhere = false, trend = '', span = 6, picked = null, upgraded = false;
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); if (raw) { const x = JSON.parse(raw); state = C.clean(x); if (x.v === 1) { if (!localStorage.getItem(KEY + '.v1')) localStorage.setItem(KEY + '.v1', raw); upgraded = true; } } }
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

/* ---------- Mois affiché ---------- */
const oldest = () => [C.addMonths(thisMonth(), -12), C.firstMonth(state) || '9999'].sort()[0];
const newest = () => C.addMonths(thisMonth(), 1);
const monthBar = () => `<div class="mois"><button data-step="-1" aria-label="Mois précédent" ${month > oldest() ? '' : 'disabled'}>${svg('M15 5l-7 7 7 7')}</button><h2>${monthName(month)}</h2><button data-step="1" aria-label="Mois suivant" ${month < newest() ? '' : 'disabled'}>${svg('M9 5l7 7-7 7')}</button></div>`;
const LEGEND = '<div class="legend"><span><i class="sq" style="--k:var(--acc)"></i>Réel</span><span><i class="tick"></i>Prévu</span></div>';
// Modèle proposé au premier lancement : des lignes courantes, sans montant
const STARTER = [['rev', 'Salaire'], ['rev', 'Aides'], ['fix', 'Loyer'], ['fix', 'Électricité'], ['fix', 'Eau'], ['fix', 'Téléphone'], ['abo', 'Banque'], ['abo', 'Musique'], ['abo', 'Vidéo'], ['vie', 'Courses'], ['vie', 'Transport'], ['vie', 'Santé'], ['loi', 'Restaurants'], ['loi', 'Sorties']].map(([sec, name]) => ({ sec, name }));
const welcome = () => `<div class="grid"><div class="glass card"><div class="empty"><h2>Bienvenue</h2><p>Commence avec des lignes toutes prêtes, puis indique tes montants. Tu pourras tout renommer, ajouter ou retirer. ${S.configured && !S.status.email ? "Déjà utilisée sur un autre appareil\u00a0? Connecte-toi d'abord, en haut à gauche." : S.configured ? '' : 'Tout reste sur cet appareil.'}</p><div class="btns"><button class="cta" data-act="starter">Créer mon tableau</button><button class="ghost" data-act="import">Importer un fichier</button></div></div></div></div>`;

/* ---------- Onglet 1 : Résumé ---------- */
function resume(main) {
  if (!C.hasData(state)) { main.innerHTML = welcome(); return; }
  const now = thisMonth(), s = C.summary(state, month, today()), live = month === now, past = month < now;
  const row = (t, v, k = '') => `<tr class="${k}"><th scope="row">${t}</th><td>${money(v[0])}</td><td>${money(v[1])}</td></tr>`;
  const max = Math.max(1, ...C.SPEND.flatMap(id => s.tot[id])), main1 = past ? s.after[1] : s.after[0], big = money(main1), empty = !s.tot.rev[0] && !s.start;
  const wait = [...s.rows.filter(r => r.sec === 'rev' && r.real === null && r.prev), ...s.todo, ...s.rows.filter(r => r.sec === 'epa' && r.real === null && r.prev)];
  main.innerHTML = monthBar() + `<div class="grid">
  <section class="glass card hero" style="--c:7"><div><h2>Reste à vivre après épargne</h2><p class="num${big.length > 9 ? ' long' : ''}${main1 < 0 ? ' bad' : ''}">${big}</p><p class="mut">${empty ? "Indique tes revenus dans l'onglet Budget pour que ce chiffre ait un sens." : past ? `Ce qu'il t'est réellement resté. Prévu : ${money(s.after[0])}.` : main1 < 0 ? 'Ton budget prévoit plus de dépenses que de revenus.' : 'Prévu à la fin du mois, si tu suis ton budget.'}</p></div>
  <div class="now"><div><p class="mut">${live ? "Il te reste aujourd'hui" : past ? 'Dépensé au total' : 'Dépenses prévues'}</p><p class="num${live && s.after[1] < 0 ? ' bad' : ''}">${money(live ? s.after[1] : s.spend[past ? 1 : 0])}</p></div><div><p class="mut">${past ? 'Fixe jamais confirmé' : 'Fixe et abonnements à payer'}</p><p class="num">${eur(s.due)}</p></div><div><p class="mut">Taux d'épargne ${past ? 'réel' : 'prévu'}</p><p class="num">${pct(past ? (s.tot.rev[1] ? s.tot.epa[1] / s.tot.rev[1] : 0) : s.rate)}</p></div></div></section>
  <section class="glass card" style="--c:5"><h2>Résumé du mois</h2><table class="sum"><thead><tr><td></td><th scope="col">Prévu</th><th scope="col">Réel</th></tr></thead><tbody>
  ${row('Revenus du mois', s.tot.rev)}${row('+ Solde de départ', [s.start, s.start])}${row('Disponible total', s.avail, 'b')}${row('− Dépenses courantes', s.current)}${row('− Dépenses exceptionnelles', s.tot.exc)}${row('Reste avant mise de côté', s.before, 'b')}${row('− Mise de côté', s.tot.epa)}${row('Reste après épargne', s.after, 'b hi')}</tbody></table></section>
  <section class="glass card" style="--c:7"><div class="top"><h2>Prévu et réel par bloc</h2>${LEGEND}</div>
  ${C.SPEND.map(id => { const [p, r] = s.tot[id]; return `<button class="cmp" data-block="${id}"><span>${dot(id)}${SEC[id].name}</span><b class="${r > p ? 'bad' : ''}">${eur(r)}<small> sur ${eur(p)}</small></b><span class="track"><i class="${r > p ? 'over' : ''}" style="width:${r / max * 100}%"></i><u style="left:${p / max * 100}%"></u></span></button>`; }).join('')}</section>
  <section class="glass card" style="--c:5"><h2 style="margin-bottom:6px">${past ? 'Pas confirmé ce mois-là' : 'En attente'}</h2>${wait.length ? wait.map(r => `<button class="row" data-line="${r.id}"><span>${esc(r.name)}<small>${r.sec === 'epa' ? 'à mettre de côté' : r.sec === 'rev' ? 'à recevoir' + (r.day ? ', le ' + nth(r.day) : '') : r.day ? 'le ' + nth(r.day) : 'sans date, à confirmer'}</small></span><b class="num">${eur(r.prev)}</b></button>`).join('') : '<p class="mut">Rien en attente.</p>'}</section></div>`;
}

/* ---------- Onglet 2 : Budget ---------- */
const gapText = r => {
  if (r.real === null) return SEC[r.sec].once && r.prev ? `<span class="mut">${r.day && month >= thisMonth() ? 'à venir' : 'à noter'}</span>` : '';
  if (!r.prev && r.real && !SEC[r.sec].once) return '<span class="mut">non prévu</span>';
  const d = r.real - r.plan; return !d ? '<span class="mut">=</span>' : `<span class="${C.isBad(r.sec, r.plan, r.real) ? 'bad' : ''}">${d > 0 ? '+' : ''}${Math.abs(d) < 100000 ? money(d) : minus(eur0(d))}</span>`;
};
function budget(main) {
  if (!C.hasData(state)) { main.innerHTML = welcome(); return; }
  const s = C.summary(state, month, today()), next = month > thisMonth();
  const line = r => { const once = SEC[r.sec].once, notes = [once && r.day ? `Le ${nth(r.day)} du mois.` : '', r.id === C.EPARGNE ? `${pct(C.rateOf(state, month) / 1e6)} des revenus prévus.` : '', r.note].filter(Boolean).join(' ');
    return `<button class="ln" data-line="${r.id}"><span>${esc(r.name)}</span><span>${r.prev ? eur(r.prev) : `<span class="mut">${r.plan ? eur(r.plan) : '–'}</span>`}</span><span>${r.real === null ? '<span class="mut">–</span>' : eur(r.real)}</span><span>${gapText(r)}</span>${notes ? `<small>${esc(notes)}</small>` : ''}</button>`; };
  main.innerHTML = monthBar() + (next ? `<p class="mut fresh">Tes lignes et montants prévus sont repris. Les dépenses exceptionnelles repartent à zéro.</p>` : '') + `<div class="cols2">${C.SECS.map(b => { const l = s.rows.filter(r => r.sec === b.id), [p, r] = s.tot[b.id];
    return `<section class="glass card sect s-${b.id}" id="b-${b.id}"><h2>${dot(b.id)}${b.name}</h2><div class="hd" aria-hidden="true"><span></span><span>Prévu</span><span>Réel</span><span>Écart</span></div>
    ${l.map(line).join('') || `<p class="mut none">Aucune ligne ${b.id === 'exc' ? 'pour ce mois' : "pour l'instant"}.</p>`}
    <div class="ln total"><span>Total</span><span>${eur(p)}</span><span>${eur(r)}</span><span></span></div>
    ${b.id === 'rev' ? `<button class="ln" data-act="start"><span>Solde de départ</span><span>${money(s.start)}</span><span>${money(s.start)}</span><span></span><small>Ce qu'il restait sur ton compte avant ce mois.</small></button>` : ''}
    <button class="plus" data-newline="${b.id}">+ Ajouter une ligne</button></section>`; }).join('')}</div>`;
}

/* ---------- Onglet 3 : Dépenses ---------- */
const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const blockOptions = ids => ids.map(id => `<option value="${id}">${SEC[id].name}</option>`).join('');
const DAILY = C.SECS.filter(b => !b.once).map(b => b.id);
function depenses(main) {
  main.innerHTML = (everywhere ? '<div class="mois"><h2 style="text-align:left">Tous les mois</h2></div>' : monthBar()) + `<div class="grid"><div class="glass card"><div class="tools"><label class="f">Rechercher<input id="q" type="search" autocomplete="off" placeholder="Courses, cadeau…"></label><label class="f">Bloc<select id="only"><option value="">Tous</option>${blockOptions(DAILY)}</select></label></div><div id="list"></div></div></div>`;
  $('q').value = query; $('only').value = only;
  $('q').oninput = e => { query = e.target.value; list(); }; $('only').onchange = e => { only = e.target.value; list(); }; list();
}
function list() {
  const t = today(), names = new Map(state.fixed.map(l => [l.id, l])), of = e => names.get(e.line) || { sec: 'vie', name: 'À classer' };
  const q = plain(query).split(/\s+/).filter(Boolean), all = (everywhere ? C.live(state.expenses) : C.expensesOf(state, month)).filter(e => { const l = of(e); return (!only || l.sec === only) && q.every(w => plain(`${e.note} ${l.name} ${SEC[l.sec].name}`).includes(w)); })
    .sort((a, b) => a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.updated - a.updated);
  const cut = all.slice(0, 300), groups = new Map(); for (const e of cut) groups.set(e.date, [...(groups.get(e.date) || []), e]);
  const row = e => { const l = of(e); return `<button class="row" data-expense="${e.id}">${dot(l.sec)}<span>${esc(l.name)}<small>${esc(e.note || SEC[l.sec].name)}</small></span><b class="num">${eur(e.amount)}</b></button>`; };
  const name = d => d === t ? "Aujourd'hui" : cap(toDate(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(everywhere ? { year: 'numeric' } : {}) }));
  const filtered = q.length || only;
  $('list').innerHTML = (all.length ? `<div class="month"><span>${plural(all.length, 'dépense')}</span><span>${eur(C.sum(all))}</span></div>` + [...groups].map(([d, l]) => `<div class="day"><span>${name(d)}</span><span>${eur(C.sum(l))}</span></div>${l.map(row).join('')}`).join('') + (all.length > cut.length ? `<p class="mut" style="margin-top:14px">Seules les 300 plus récentes sont affichées. Précise ta recherche.</p>` : '')
    : `<div class="empty"><p>${filtered ? 'Aucune dépense ne correspond à cette recherche.' : 'Aucune dépense notée ce mois-ci. Touche le bouton + pour ajouter la première.'}</p></div>`)
    + (everywhere ? `<div class="btns"><button class="ghost" data-act="narrow">Revenir à ${bareName(month)}</button></div>` : filtered ? '<div class="btns"><button class="ghost" data-act="widen">Chercher dans tous les mois</button></div>' : '<p class="mut" style="margin-top:16px">Le loyer, les factures et les abonnements se suivent dans l\'onglet Budget.</p>');
}

/* ---------- Onglet 4 : Évolution ---------- */
function evolution(main) {
  const t = today(), now = thisMonth(), first = C.firstMonth(state);
  if (!first || first > now) { main.innerHTML = '<div class="grid"><div class="glass card"><div class="empty"><h2>Rien à comparer pour l\'instant</h2><p>Note tes dépenses au fil des jours. Tes mois apparaîtront ici côte à côte.</p><button class="cta" data-act="expense">Noter une dépense</button></div></div></div>'; return; }
  const ids = trend ? [trend] : C.SPEND, data = Array.from({ length: span }, (_, i) => C.addMonths(now, i - span + 1)).map(m => { const s = C.summary(state, m, t); return { m, s, prev: ids.reduce((n, id) => n + s.tot[id][0], 0), real: ids.reduce((n, id) => n + s.tot[id][1], 0) }; });
  const known = data.filter(x => x.m >= first), sel = known.find(x => x.m === picked) || known.at(-1), done = known.filter(x => x.m < now), avg = done.length ? done.reduce((n, x) => n + x.real, 0) / done.length : null;
  const what = trend ? SEC[trend].name : 'Dépenses', saved = trend === 'epa' || trend === 'rev';
  const rows = sel.s.rows.filter(r => ids.includes(r.sec) && r.real).sort((a, b) => b.real - a.real), top = rows.slice(0, 10), rest = rows.slice(10);
  main.innerHTML = `<div class="grid"><section class="glass card"><div class="top"><div><h2>${what}, mois par mois</h2><p class="mut">${avg === null ? 'La moyenne apparaîtra après ton premier mois complet.' : `En moyenne ${eur0(avg)} par mois terminé. Touche un mois pour voir son détail.`}</p></div><div class="tools" style="margin:0;align-items:flex-end;flex-direction:row"><div class="seg"><button data-span="6" aria-pressed="${span === 6}">6 mois</button><button data-span="12" aria-pressed="${span === 12}">1 an</button></div><label class="f">Bloc<select id="trend" style="min-width:130px"><option value="">Tous</option>${blockOptions([...C.SPEND, 'rev', 'epa'])}</select></label></div></div>
  <div class="plot cols"><svg role="group" aria-label="${what} par mois"></svg><div class="tip"></div></div>
  <div class="top" style="margin:12px 0 0">${LEGEND}<p class="mut">En rose : ${saved ? 'moins' : 'plus'} que prévu.</p></div>
  <details><summary>Voir les chiffres en tableau</summary><table><tr><th>Mois</th><th>Prévu</th><th>Réel</th><th>Écart</th></tr>${known.map(x => `<tr><td>${monthName(x.m)}${x.m === now ? ' (en cours)' : ''}</td><td>${eur0(x.prev)}</td><td>${eur0(x.real)}</td><td>${x.real > x.prev ? '+' : ''}${minus(eur0(x.real - x.prev))}</td></tr>`).join('')}</table></details></section>
  <section class="glass card"><div class="top"><div><h2>${monthName(sel.m)}, ligne par ligne</h2><p class="mut">${sel.m === now ? 'Mois en cours, donc encore incomplet' : 'Du plus gros montant au plus petit'}</p></div><b class="num" style="font-size:27px">${eur0(sel.real)}</b></div>
  ${top.map(r => `<div class="row still">${dot(r.sec)}<span>${esc(r.name)}<small class="${C.isBad(r.sec, r.prev, r.real) ? 'bad' : ''}">${r.prev ? `sur ${eur(r.prev)} prévus` : 'pas prévu'}</small></span><b class="num">${eur(r.real)}</b></div>`).join('') || '<div class="empty"><p>Rien de noté ce mois-là.</p></div>'}${rest.length ? `<p class="mut" style="margin-top:12px">Et ${plural(rest.length, 'autre')} pour ${eur(rest.reduce((n, r) => n + r.real, 0))}</p>` : ''}</section></div>`;
  $('trend').value = trend; $('trend').onchange = e => { trend = e.target.value; render(true); };
  columns(main.querySelector('.plot'), data, sel.m, first, trend || 'fix');
}
function columns(box, data, sel, first, sec) {
  const el = box.querySelector('svg'), now = thisMonth(), seen = data.filter(x => x.m >= first), max = Math.max(...seen.flatMap(x => [x.prev, x.real]), 1000) * 1.12;
  watch(el, () => {
    const w = el.clientWidth, h = el.clientHeight; if (!w) return;
    const l = 66, r = w - 4, t = 14, b = h - 28, y = v => b - (b - t) * v / max, W = (r - l) / data.length, bw = Math.min(54, W * .6), tight = W < 38;
    const isBad = x => C.isBad(sec, x.prev, x.real) && !(x.m === now && (sec === 'rev' || sec === 'epa'));
    el.innerHTML = gridLines(max, y, l, r) + data.map((x, i) => {
      const X = l + W * i + (W - bw) / 2, on = x.m === sel, top = y(x.real), k = Math.min(4, b - top), label = tight ? shortName(x.m)[0] : shortName(x.m);
      return (x.m < first ? '' : `<g data-pick="${x.m}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${monthName(x.m)} : réel ${eur0(x.real)}, prévu ${eur0(x.prev)}"><rect class="hit" x="${l + W * i + 1}" y="${t}" width="${W - 2}" height="${b - t}" rx="8" fill="transparent" stroke="none"/>${b - top < .5 ? '' : `<path d="M${X} ${b}V${top + k}q0 ${-k} ${k} ${-k}H${X + bw - k}q${k} 0 ${k} ${k}V${b}Z" fill="${isBad(x) ? 'var(--bad)' : 'var(--acc)'}" stroke="none" opacity="${on ? 1 : .5}"/>`}${x.prev ? `<path d="M${X - 5} ${y(x.prev)}h${bw + 10}" stroke="var(--panel)" stroke-width="6"/><path d="M${X - 5} ${y(x.prev)}h${bw + 10}" stroke="var(--ink)" stroke-width="2.5"/>` : ''}</g>`) + `<text x="${X + bw / 2}" y="${h - 6}" text-anchor="middle" ${on ? 'style="fill:var(--ink);font-weight:600"' : ''}>${label}</text>`;
    }).join('');
    el.querySelectorAll('g').forEach(g => {
      const i = data.findIndex(x => x.m === g.dataset.pick), x = data[i], pick = () => { picked = x.m; render(true); };
      const show = () => tipAt(box, l + W * (i + .5), y(Math.max(x.real, x.prev)), `${monthName(x.m)}${x.m === now ? ', en cours' : ''}<br>Réel : <b>${eur0(x.real)}</b><br>Prévu : <b>${eur0(x.prev)}</b>`);
      g.onpointerenter = g.onfocus = show; g.onpointerleave = g.onblur = () => { box.querySelector('.tip').style.opacity = 0; };
      g.onclick = pick; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
    });
  });
}

/* ---------- Navigation ---------- */
const TABS = [['Résumé', 'M4 19V9M10 19V5M16 19v-7M21 19H3', resume], ['Budget', 'M4 5h16v14H4zM4 10h16M11 10v9', budget], ['Dépenses', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', depenses], ['Évolution', 'M4 17l5-6 4 3 7-8M15 6h5v5', evolution]];
$('nav').innerHTML = TABS.map(([t, d], i) => `<button data-tab="${i}">${svg(d)}${t}</button>`).join('');
function render(still = false) {
  const main = $('main'), a = document.activeElement, held = still && main.contains(a) ? a : null, attr = held && [...held.attributes].find(x => x.name.startsWith('data-'));
  const target = held && (held.id ? '#' + held.id : attr ? `[${attr.name}="${CSS.escape(attr.value)}"]` : ''), caret = held?.id === 'q' ? held.selectionStart : null, table = still && !!main.querySelector('details[open]');
  document.body.classList.toggle('still', still);
  [...$('nav').children].forEach((b, i) => i === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  observer.disconnect(); TABS[tab][2](main);
  if (table) { const d = main.querySelector('details'); if (d) d.open = true; }
  if (target) { const e = main.querySelector(target); e?.focus({ preventScroll: true }); if (caret !== null && e) e.setSelectionRange(caret, caret); }
}
function go(i) { tab = i; query = only = ''; everywhere = false; render(); scrollTo(0, 0); }

/* ---------- Fenêtres de saisie ---------- */
let editing = null;
const field = c => minus(c % 100 ? (c / 100).toFixed(2).replace('.', ',') : String(c / 100));
const form = d => $(d).querySelector('form').elements;
const label = el => el.closest('label');
function open(dlg, title, del) {
  const d = $(dlg); if (title) d.querySelector('h2').textContent = title;
  const e = d.querySelector('.err'), x = d.querySelector('[data-del]'); if (e) e.textContent = ''; if (x) x.hidden = !del;
  if (!d.open) d.showModal(); d.scrollTop = 0;
}
const rowOf = id => C.rowsOf(state, month, today()).find(r => r.id === id);

// Les lignes proposées dépendent du mois de la date choisie
function fillLines(f, keep) {
  const m = C.validDay(f.date.value) ? f.date.value.slice(0, 7) : thisMonth(), rows = C.rowsOf(state, m, today());
  f.line.innerHTML = '<option value="">Choisir…</option>' + DAILY.map(id => { const l = rows.filter(r => r.sec === id && !r.lost); return `<optgroup label="${SEC[id].name}">${l.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}${id === 'exc' ? '<option value="+">Nouvelle dépense exceptionnelle…</option>' : ''}</optgroup>`; }).join('');
  f.line.value = keep || ''; if (f.line.selectedIndex < 0) f.line.value = ''; newLine(f);
}
const newLine = f => { label(f.name2).hidden = f.line.value !== '+'; };
function openExpense(id) {
  const e = id && state.expenses.find(x => x.id === id), f = form('dExpense'); editing = id || null;
  f.amount.value = e ? field(e.amount) : ''; f.note.value = e ? e.note : ''; f.name2.value = ''; f.date.max = today();
  // Dans un mois passé, on propose le dernier jour de ce mois plutôt qu'aujourd'hui
  f.date.value = e ? e.date : tab < 3 && !everywhere && month < thisMonth() ? `${month}-${C.daysIn(month)}` : today();
  fillLines(f, e?.line); open('dExpense', e ? 'Modifier la dépense' : 'Noter une dépense', id); if (!e) f.amount.focus();
}
form('dExpense').date.onchange = () => { const f = form('dExpense'); fillLines(f, f.line.value); };
form('dExpense').line.onchange = () => { const f = form('dExpense'); newLine(f); if (f.line.value === '+') f.name2.focus(); };

function openLine(id, sec) {
  const r = id ? rowOf(id) : null, f = form('dLine'); if (id && !r) return; sec = r ? r.sec : sec; const once = SEC[sec].once, epa = id === C.EPARGNE;
  editing = { row: r, sec };
  f.name.value = r ? r.name : ''; f.prev.value = r && r.prev ? field(r.prev) : ''; f.rate.value = epa ? field(Math.round(C.rateOf(state, month) / 100)) : ''; f.rate.defaultValue = f.rate.value; f.day.value = r?.day || ''; f.note.value = r ? r.note : ''; f.once.checked = false;
  const typed = r ? C.cellOf(state, month, id)?.real ?? null : null; f.real.value = typed === null ? '' : field(typed); f.real.placeholder = r?.auto ? field(r.prev) + ' (compté)' : 'Pas encore';
  label(f.prev).hidden = epa; label(f.rate).hidden = !epa; label(f.real).hidden = !once; label(f.day).hidden = !once; label(f.once).hidden = !r || sec === 'exc' || month === '';
  $('lnSame').hidden = !once || !r || !r.prev || r.real !== null; $('lnSame').textContent = r ? `Réglé comme prévu : ${eur(r.prev)}` : '';
  $('lnHelp').textContent = once ? (epa ? 'Le pourcentage est calculé sur les revenus prévus. Indique le réel une fois le virement fait.' : 'Avec un jour, le montant prévu est compté tout seul à partir de cette date. Indique le réel seulement s\'il est différent. Si le prévu est vide, le réel sert de prévu.') : 'Le réel est le total des dépenses que tu notes sur cette ligne avec le bouton +.';
  $('lnWhen').textContent = sec === 'exc' ? `Seulement en ${monthName(month).toLowerCase()}.` : `Le prévu compte à partir de ${monthName(month).toLowerCase()}. Les mois d'avant ne bougent pas.`;
  open('dLine', r ? r.name : `Nouvelle ligne : ${SEC[sec].name.toLowerCase()}`, r && !epa && !r.lost);
}
$('lnSame').onclick = () => { const f = form('dLine'); f.real.value = field(editing.row.prev); $('dLine').querySelector('form').requestSubmit(); };
function openStart() {
  const f = form('dStart'), before = C.addMonths(month, -1), first = C.firstMonth(state), left = first && first <= before ? C.summary(state, before, today()).after[1] : null, v = C.startOf(state, month);
  f.start.value = v ? field(v) : ''; const b = $('stFill'); b.hidden = left === null; b.textContent = left === null ? '' : `Reprendre le reste de ${bareName(before)} : ${money(left)}`; b.onclick = () => { f.start.value = field(left); };
  open('dStart', `Solde de départ, ${monthName(month).toLowerCase()}`);
}
function openRemove() {
  const { row } = editing, x = C.removal(state, row, month), put = (id, data, text) => { const b = $(id); b.hidden = !data; b.textContent = text; b.onclick = () => { $('dRemove').close(); write([['fixed', row.id, data]], data?.deleted ? 'Ligne supprimée' : 'Ligne retirée'); }; };
  $('dLine').close(); $('tRemove').textContent = `Retirer « ${row.name} » ?`;
  const m = monthName(month).toLowerCase();
  put('rmLater', x.later, `Garder ${m}, retirer ensuite`); put('rmNow', x.now, x.now?.deleted ? 'Supprimer la ligne' : `Retirer dès ${m}`); put('rmErase', x.erase, "C'était une erreur : effacer de tous les mois");
  $('rmNote').textContent = x.count ? `Cette ligne contient ${plural(x.count, 'dépense')} à partir de ${m}. Pour la supprimer, change d'abord la ligne de ces dépenses dans l'onglet Dépenses.` : x.now && !x.now.deleted ? "Les mois d'avant gardent leur historique." : '';
  $('dRemove').showModal();
}
function openSettings() { syncView(); open('dSettings'); }
const NO_NUMBER = "Cela ressemble à un numéro de compte ou de carte. Ne l'enregistre pas ici.";
function onSubmit(dlg, fn) {
  $(dlg).querySelector('form').addEventListener('submit', e => {
    e.preventDefault(); const r = fn(e.target.elements);
    if (typeof r === 'string') { $(dlg).querySelector('.err').textContent = r; $(dlg).querySelector('.err').scrollIntoView({ block: 'nearest' }); return; }
    $(dlg).close(); r();
  });
}
// Champ facultatif : vide = null, illisible = undefined
const optional = i => i.value.trim() === '' ? null : C.parseEuro(i.value) ?? undefined;
onSubmit('dExpense', f => {
  const amount = C.parseEuro(f.amount.value), note = f.note.value.trim(), date = f.date.value, id = editing, name = f.name2.value.trim(); let line = f.line.value;
  if (!amount) return 'Indique un montant, par exemple 12 ou 8,50.';
  if (!line) return 'Choisis une ligne du budget.';
  if (line === '+' && !name) return 'Donne un nom à cette dépense exceptionnelle.';
  if (!C.validDay(date)) return 'Indique une date.';
  if (date > today()) return 'La date ne peut pas être dans le futur.';
  if (C.looksSensitive(note) || line === '+' && C.looksSensitive(name)) return NO_NUMBER;
  return () => {
    const m = date.slice(0, 7), list = []; if (tab < 3 && !everywhere) month = m;
    if (line === '+') { line = uid(); list.push(['fixed', line, { sec: 'exc', name, amount: 0, day: 0, note: '', order: C.nextOrder(state), from: m, to: m }]); }
    list.push(['expenses', id, { amount, note, line, date }]); write(list, id ? 'Dépense modifiée' : `${eur(amount)}, c'est noté`);
  };
});
onSubmit('dLine', f => {
  const { row, sec } = editing, once = SEC[sec].once, epa = row?.id === C.EPARGNE, name = f.name.value.trim(), note = f.note.value.trim(), d = f.day.value.trim(), day = !once || !d ? 0 : /^\d{1,2}$/.test(d) ? Number(d) : -1;
  const prev = epa ? row.prev : optional(f.prev) === null ? 0 : optional(f.prev), real = once ? optional(f.real) : null, typedRate = epa ? C.parseEuro(f.rate.value.trim().replace('%', '') || '0') : 0,
    rate = f.rate.value === f.rate.defaultValue ? C.rateOf(state, month) : typedRate * 100;
  if (!name) return 'Donne un nom à cette ligne.';
  if (C.looksSensitive(name) || C.looksSensitive(note)) return NO_NUMBER;
  if (prev === undefined) return 'Le montant prévu est illisible. Exemple : 45 ou 9,99.';
  if (real === undefined) return 'Le montant réel est illisible. Exemple : 45 ou 9,99.';
  if (day < 0 || day > 31 || d === '0') return 'Le jour va de 1 à 31.';
  if (typedRate === null || typedRate > 10000) return 'Indique un pourcentage de 0 à 100.';
  const m = month;
  return () => {
    const list = [];
    if (!row) {
      const id = uid(); list.push(['fixed', id, { sec, name, amount: prev, day, note, order: C.nextOrder(state), from: m, to: sec === 'exc' ? m : '' }]);
      if (real !== null) list.push(['budgets', C.cellId(m, id), { line: id, month: m, prev: null, day: 0, real }]);
    } else {
      const { id, order, from, to, amount } = row, base = state.fixed.find(l => l.id === id);
      if (name !== row.name || note !== row.note || row.lost) list.push(['fixed', id, { sec, name, amount, day: base ? base.day : 0, note, order: row.lost ? C.nextOrder(state) : order, from, to, ...(base?.deleted ? { deleted: true } : {}) }]);
      list.push(...C.editCell(state, epa ? { ...row, prev: 0 } : row, m, { prev: epa ? 0 : prev, day, real, once: f.once.checked }));
      if (epa && rate !== C.rateOf(state, m)) {
        const next = C.addMonths(m, 1), p = x => C.live(state.plans).find(y => y.month === x), old = C.rateOf(state, m);
        list.push(['plans', 'plan-' + m, { month: m, start: p(m)?.start || 0, rate }]);
        if (f.once.checked && (p(next)?.rate ?? null) === null) list.push(['plans', 'plan-' + next, { month: next, start: p(next)?.start || 0, rate: old }]);
      }
    }
    if (list.length) write(list, row ? 'Ligne modifiée' : 'Ligne ajoutée');
  };
});
onSubmit('dStart', f => {
  const t = f.start.value.trim().replace('−', '-'), neg = t.startsWith('-'), v = t ? C.parseEuro(neg ? t.slice(1) : t) : 0, m = month;
  if (v === null) return 'Ce montant est illisible. Exemple : 31,11 ou -20.';
  const p = C.live(state.plans).find(x => x.month === m);
  return () => write([['plans', 'plan-' + m, { month: m, start: neg ? -v : v, rate: p ? p.rate : null }]], 'Solde de départ enregistré');
});
$('dExpense').querySelector('[data-del]').onclick = () => { $('dExpense').close(); write([['expenses', editing, { deleted: true }]], 'Dépense supprimée'); };
$('dLine').querySelector('[data-del]').onclick = openRemove;
const addModel = (lines, message) => { const l = C.modelLines(state, lines, thisMonth()); if (!l.length) { toast('Toutes ces lignes sont déjà dans ton tableau.'); return; } month = thisMonth(); tab = 1; write(l.map(x => ['fixed', null, x]), message || `${plural(l.length, 'ligne')} ajoutée${l.length > 1 ? 's' : ''}`); scrollTo(0, 0); };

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
    // Un fichier « modèle » ajoute des lignes au tableau sans rien remplacer
    if (raw?.app === 'depenses-modele') { if ($('dSettings').open) $('dSettings').close(); addModel(raw.lines); return; }
    incoming = C.clean(raw);
    $('iText').textContent = `Le fichier contient ${plural(C.live(incoming.expenses).length, 'dépense')} et ${plural(C.live(incoming.fixed).length, 'ligne')} de budget. Il remplacera ce qui est sur cet appareil (${plural(C.live(state.expenses).length, 'dépense')})${S.status.email ? ' et sur tes autres appareils synchronisés' : ''}.`;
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
const ACTS = { expense: () => openExpense(), start: openStart, starter: () => addModel(STARTER, 'Tableau créé. Touche une ligne pour la remplir.'), settings: openSettings, login: openLogin, logout: () => { S.logout(); toast('Déconnecté. Tes données restent sur cet appareil.'); }, syncNow: S.now, export: exportData, import: () => $('file').click(), widen: () => { everywhere = true; render(true); }, narrow: () => { everywhere = false; render(true); } };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) go(+d.tab); else if (d.act) ACTS[d.act](); else if (d.expense) openExpense(d.expense); else if (d.line) openLine(d.line); else if (d.newline) openLine(null, d.newline);
  else if (d.block) { go(1); $('b-' + d.block).scrollIntoView(); } else if (d.step) { month = C.addMonths(month, +d.step); render(true); } else if (d.span) { span = +d.span; render(true); } else if ('close' in d) b.closest('dialog').close();
});

/* ---------- Lumière qui suit la souris ---------- */
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  document.body.classList.add('lit'); $('halo').style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
  const c = e.target.closest?.('.card'); if (c) { const r = c.getBoundingClientRect(); c.style.setProperty('--x', e.clientX - r.left + 'px'); c.style.setProperty('--y', e.clientY - r.top + 'px'); }
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => document.body.classList.remove('lit'));

/* ---------- Démarrage, autres fenêtres, mises à jour ---------- */
load(); if (upgraded) store(); render(); if (startMessage) toast(startMessage);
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
