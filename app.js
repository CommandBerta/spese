(() => {
'use strict';

const KEY = 'spese-app-v1';
// ---- Database Supabase (chiave pubblica: può stare nel codice, i dati sono protetti dal login) ----
const SUPABASE_URL = 'https://csuigcgtdfscljronkgn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_48SDeor1HkaYMeMi67wOvQ_5a7JV2YL';
const DEFAULT_CATEGORIES = [
  { name: 'Spesa alimentare', color: '#16a34a' },
  { name: 'Casa e bollette', color: '#2563eb' },
  { name: 'Trasporti e auto', color: '#f59e0b' },
  { name: 'Ristoranti e bar', color: '#ef4444' },
  { name: 'Salute', color: '#06b6d4' },
  { name: 'Svago', color: '#a855f7' },
  { name: 'Abbigliamento', color: '#ec4899' },
  { name: 'Abbonamenti', color: '#64748b' },
  { name: 'Altro', color: '#78716c' }
];
const DEFAULT_INCOME_CATEGORIES = [
  { name: 'Stipendio', color: '#16a34a' },
  { name: 'Rimborsi', color: '#0ea5e9' },
  { name: 'Regali', color: '#a855f7' },
  { name: 'Altre entrate', color: '#78716c' }
];
const FALLBACK = { out: 'Altro', in: 'Altre entrate' };
const METHODS = ['Apple Pay', 'Carta', 'Bancomat', 'Contanti', 'Bonifico', 'PayPal', 'Altro'];
const MONTHS = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
const MAX_CENTS = 99999999; // 999.999,99 €

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const pad = n => String(n).padStart(2, '0');
const fmt = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const money = c => fmt.format((c || 0) / 100);
const signed = (c, type) => type === 'in' ? '+' + money(c) : money(c);
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch]));
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00'));
const isMonth = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isColor = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isTouch = matchMedia('(pointer: coarse)').matches;
// "6437 Famila San Vendem" -> "famila san vendem": ignora i codici negozio numerici
const merchantKey = s => String(s || '').toLowerCase().replace(/^[\d\s#*.-]+/, '').replace(/\s+/g, ' ').trim();

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function monthKey(y, m) { return `${y}-${pad(m + 1)}`; }
function monthName(mk) { const [y, m] = mk.split('-').map(Number); return `${MONTHS[m - 1].toLowerCase()} ${y}`; }

function parseAmount(str) {
  let s = String(str || '').trim().replace(/[\s€]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100);
}
function centsToInput(c) { return c ? (c / 100).toFixed(2).replace('.', ',') : ''; }

/* ---------- Dati ---------- */
function defaults() {
  return {
    version: 2,
    categories: DEFAULT_CATEGORIES.map(c => ({ ...c })),
    incomeCategories: DEFAULT_INCOME_CATEGORIES.map(c => ({ ...c })),
    expenses: [], recurring: [], generatedKeys: [],
    budget: 0, lastBackup: null, merchantMap: {}, importedKeys: []
  };
}
function normCats(arr, defs) {
  const seen = new Set();
  const cats = (Array.isArray(arr) ? arr : [])
    .filter(c => c && typeof c.name === 'string' && c.name.trim())
    .map(c => ({ name: c.name.trim().slice(0, 40), color: isColor(c.color) ? c.color : '#78716c' }))
    .filter(c => { const k = c.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  return cats.length ? cats : defs.map(c => ({ ...c }));
}
function normalize(d) {
  const out = defaults();
  if (!d || typeof d !== 'object') return out;
  out.categories = normCats(d.categories, DEFAULT_CATEGORIES);
  out.incomeCategories = normCats(d.incomeCategories, DEFAULT_INCOME_CATEGORIES);
  out.expenses = Array.isArray(d.expenses) ? d.expenses
    .filter(e => e && Number.isInteger(e.amount) && e.amount > 0 && e.amount <= MAX_CENTS && isDate(e.date))
    .map(e => {
      const type = e.type === 'in' ? 'in' : 'out';
      return {
        id: String(e.id || uid()),
        type,
        amount: e.amount,
        date: e.date,
        category: String(e.category || FALLBACK[type]).slice(0, 40),
        method: String(e.method || 'Altro').slice(0, 30),
        note: String(e.note || '').slice(0, 200),
        merchant: String(e.merchant || '').slice(0, 100),
        card: String(e.card || '').slice(0, 60),
        recurringId: typeof e.recurringId === 'string' ? e.recurringId : ''
      };
    }) : [];
  out.recurring = Array.isArray(d.recurring) ? d.recurring
    .filter(r => r && Number.isInteger(r.amount) && r.amount > 0 && r.amount <= MAX_CENTS && isMonth(r.start) && Number.isInteger(r.day) && r.day >= 1 && r.day <= 31)
    .map(r => {
      const type = r.type === 'in' ? 'in' : 'out';
      return {
        id: String(r.id || uid()), type, amount: r.amount,
        category: String(r.category || FALLBACK[type]).slice(0, 40),
        method: String(r.method || 'Altro').slice(0, 30),
        note: String(r.note || '').slice(0, 200),
        day: r.day, start: r.start, end: isMonth(r.end) ? r.end : '', paused: !!r.paused
      };
    }) : [];
  for (const e of out.expenses) ensureCategory(out, e.type, e.category);
  for (const r of out.recurring) ensureCategory(out, r.type, r.category);
  out.generatedKeys = Array.isArray(d.generatedKeys) ? d.generatedKeys.filter(k => typeof k === 'string') : [];
  out.budget = Number.isInteger(d.budget) && d.budget > 0 && d.budget <= MAX_CENTS ? d.budget : 0;
  out.lastBackup = typeof d.lastBackup === 'string' ? d.lastBackup : null;
  if (d.merchantMap && typeof d.merchantMap === 'object') {
    for (const [k, v] of Object.entries(d.merchantMap)) if (typeof v === 'string' && v) out.merchantMap[merchantKey(k)] = v;
  }
  out.importedKeys = Array.isArray(d.importedKeys) ? d.importedKeys.filter(k => typeof k === 'string') : [];
  return out;
}
function catsOfState(st, type) { return type === 'in' ? st.incomeCategories : st.categories; }
function ensureCategory(st, type, name, color = '#78716c') {
  const list = catsOfState(st, type);
  if (!list.some(c => c.name === name)) list.push({ name, color });
}
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return normalize(JSON.parse(raw)); } catch (e) { /* dati corrotti: riparte */ }
  return defaults();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('Impossibile salvare: memoria del browser piena o bloccata.'); }
  if (typeof scheduleSync === 'function') scheduleSync();
}

let state = load();
const now0 = new Date();
let cur = { y: now0.getFullYear(), m: now0.getMonth() };
let mode = { kind: 'new' };   // new | entry | template
let dlgType = 'out';
const lastCat = { out: state.categories[0].name, in: state.incomeCategories[0].name };
let lastMethod = METHODS[0];
let importMode = 'merge';

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- Ricorrenze ---------- */
function occurrenceDate(r, y, m) {
  const dim = new Date(y, m + 1, 0).getDate();
  return `${monthKey(y, m)}-${pad(Math.min(r.day, dim))}`;
}
function generateRecurring() {
  const today = todayISO();
  const keys = new Set(state.generatedKeys);
  let n = 0;
  for (const r of state.recurring) {
    if (r.paused) continue;
    let [y, m] = r.start.split('-').map(Number); m -= 1;
    for (let guard = 0; guard < 1200; guard++) {
      const mk = monthKey(y, m);
      if (r.end && mk > r.end) break;
      const date = occurrenceDate(r, y, m);
      if (date > today) break;
      const key = `r-${r.id}-${mk}`;
      if (!keys.has(key)) {
        keys.add(key);
        ensureCategory(state, r.type, r.category);
        state.expenses.push({ id: key, type: r.type, amount: r.amount, date, category: r.category, method: r.method,
          note: r.note, merchant: '', card: '', recurringId: r.id });
        n++;
      }
      m++; if (m > 11) { m = 0; y++; }
    }
  }
  state.generatedKeys = Array.from(keys);
  return n;
}
function recurringForMonth(y, m) {
  const mk = monthKey(y, m), today = todayISO(), keys = new Set(state.generatedKeys);
  return state.recurring
    .filter(r => r.start <= mk && (!r.end || mk <= r.end))
    .map(r => {
      const date = occurrenceDate(r, y, m), key = `r-${r.id}-${mk}`;
      const inst = state.expenses.find(e => e.id === key);
      let status;
      if (inst) status = 'done';
      else if (keys.has(key)) status = 'deleted';
      else if (r.paused) status = 'paused';
      else status = date > today ? 'next' : 'done';
      return { r, date, inst, status };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------- Utilità ---------- */
const sum = list => list.reduce((a, e) => a + e.amount, 0);
const outs = list => list.filter(e => e.type !== 'in');
const ins = list => list.filter(e => e.type === 'in');
const catColor = (name, type = 'out') => (catsOfState(state, type).find(c => c.name === name) || {}).color || '#78716c';
const monthEntries = (y = cur.y, m = cur.m) => { const k = monthKey(y, m); return state.expenses.filter(e => e.date.startsWith(k)); };
const sortDesc = list => list.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function expenseRow(e) {
  const initial = esc((e.category || '?').charAt(0).toUpperCase());
  const title = e.note ? esc(e.note) : esc(e.category);
  const pay = e.card ? `${esc(e.method)} · ${esc(e.card)}` : esc(e.method);
  const rec = e.recurringId ? '↻ ' : '';
  const sub = rec + (e.note ? `${esc(e.category)} · ${pay}` : pay);
  return `<button type="button" class="exp" data-edit="${esc(e.id)}" aria-label="Modifica ${e.type === 'in' ? 'entrata' : 'spesa'} ${title} di ${money(e.amount)}">
    <span class="ico" style="background:${catColor(e.category, e.type)}">${initial}</span>
    <span class="info"><span class="title">${title}</span><span class="sub">${sub}</span></span>
    <span class="amt ${e.type === 'in' ? 'pos' : ''}">${signed(e.amount, e.type)}</span></button>`;
}
function dayLabel(iso) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}
function shortDate(iso) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

/* ---------- Render ---------- */
function renderHeader() { $('#monthLabel').textContent = `${MONTHS[cur.m]} ${cur.y}`; }

function renderDashboard() {
  const list = monthEntries();
  const lo = outs(list), li = ins(list);
  const totOut = sum(lo), totIn = sum(li), bal = totIn - totOut;
  const pd = new Date(cur.y, cur.m - 1, 1);
  const prevOut = sum(outs(monthEntries(pd.getFullYear(), pd.getMonth())));

  let outHint = `${lo.length} ${lo.length === 1 ? 'spesa' : 'spese'}`;
  if (prevOut > 0) {
    const diff = (totOut - prevOut) / prevOut * 100;
    outHint += ` · <span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : ''}${diff.toFixed(0)}%</span> vs ${MONTHS[pd.getMonth()].slice(0, 3).toLowerCase()}`;
  }

  let budgetCard, budgetStat = '—', budgetHint = 'non impostato';
  if (state.budget > 0) {
    const pct = totOut / state.budget;
    const cls = pct > 1 ? 'over' : pct >= 0.8 ? 'warn' : '';
    const rest = state.budget - totOut;
    budgetStat = rest >= 0 ? money(rest) : `<span class="up">−${money(-rest)}</span>`;
    budgetHint = rest >= 0 ? `su ${money(state.budget)}` : 'budget superato';
    budgetCard = `<div class="progress ${cls}" role="progressbar" aria-label="Budget utilizzato" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(pct, 1) * 100)}"><div style="width:${(Math.min(pct, 1) * 100).toFixed(1)}%"></div></div>
      <p class="muted">Speso ${money(totOut)} su ${money(state.budget)} (${Math.round(pct * 100)}%).
      ${rest >= 0 ? `Restano <strong>${money(rest)}</strong>.` : `Superato di <strong class="up">${money(-rest)}</strong>.`}</p>`;
  } else {
    budgetCard = `<p class="muted">Nessun budget mensile impostato.</p><button type="button" class="btn" data-goto="settings">Imposta budget</button>`;
  }

  const byCat = {};
  for (const e of lo) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const catsHtml = cats.length ? cats.map(([name, amt]) => {
    const p = totOut ? amt / totOut * 100 : 0;
    return `<div class="cat-row"><span class="cat-name"><span class="dot" style="background:${catColor(name)}"></span><span>${esc(name)}</span></span>
      <strong>${money(amt)} <span class="muted">${p.toFixed(0)}%</span></strong>
      <div class="cat-bar"><div style="width:${p.toFixed(1)}%;background:${catColor(name)}"></div></div></div>`;
  }).join('') : '<p class="empty">Nessuna spesa in questo mese.</p>';

  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(cur.y, cur.m - i, 1), l = monthEntries(d.getFullYear(), d.getMonth());
    months.push({ y: d.getFullYear(), m: d.getMonth(), out: sum(outs(l)), in: sum(ins(l)) });
  }
  const max = Math.max(...months.map(x => Math.max(x.out, x.in)), 1);
  const monthsHtml = months.map((x, i) => `<div class="mcol${i === 5 ? ' current' : ''}" title="${MONTHS[x.m]} ${x.y}: uscite ${money(x.out)}, entrate ${money(x.in)}">
      <span class="mval">${x.out ? Math.round(x.out / 100) + ' €' : ''}</span>
      <div class="pair"><div class="mbar out" style="height:${(x.out / max * 100).toFixed(1)}%"></div><div class="mbar in" style="height:${(x.in / max * 100).toFixed(1)}%"></div></div>
      <span>${MONTHS[x.m].slice(0, 3)}</span></div>`).join('');

  const rec = recurringForMonth(cur.y, cur.m);
  const labels = { done: ['registrata', 'ok'], next: ['prevista', 'next'], deleted: ['eliminata', ''], paused: ['in pausa', ''] };
  let recHtml;
  if (rec.length) {
    const pendOut = sum(rec.filter(x => x.status === 'next' && x.r.type === 'out').map(x => x.r));
    const pendIn = sum(rec.filter(x => x.status === 'next' && x.r.type === 'in').map(x => x.r));
    recHtml = rec.map(({ r, date, inst, status }) => {
      const amt = inst ? inst.amount : r.amount;
      return `<div class="rec-row${r.paused ? ' paused' : ''}">
        <div class="info"><div class="title">${esc(r.note || r.category)}</div>
        <div class="sub">${shortDate(date)} · <span class="chip ${labels[status][1]}">${labels[status][0]}</span></div></div>
        <span class="amt ${r.type === 'in' ? 'pos' : ''}">${signed(amt, r.type)}</span></div>`;
    }).join('');
    if (pendOut || pendIn) recHtml += `<p class="muted section-gap">Ancora previste nel mese: ${pendOut ? `<strong>${money(pendOut)}</strong> di uscite` : ''}${pendOut && pendIn ? ' e ' : ''}${pendIn ? `<strong class="pos">${money(pendIn)}</strong> di entrate` : ''}.</p>`;
  } else {
    recHtml = `<p class="muted">Nessuna ricorrenza in questo mese.</p><button type="button" class="btn" data-new-recurring="out">+ Aggiungi ricorrenza</button>`;
  }

  const recent = sortDesc(list).slice(0, 6);
  const recentHtml = recent.length ? recent.map(expenseRow).join('') +
      (list.length > 6 ? `<button type="button" class="btn small section-gap" data-goto="list">Vedi tutti (${list.length})</button>` : '')
    : '<p class="empty">Tocca <strong>+</strong> per aggiungere il primo movimento.</p>';

  $('#dashContent').innerHTML = `
    <div class="row ap-row">${syncPillHtml()}<button type="button" class="btn small" data-applepay>Importa pagamenti Apple Pay</button></div>
    <div class="grid stats">
      <div class="card stat"><div class="label">Uscite</div><div class="value">${money(totOut)}</div><div class="hint">${outHint}</div></div>
      <div class="card stat"><div class="label">Entrate</div><div class="value pos">${money(totIn)}</div><div class="hint">${li.length} ${li.length === 1 ? 'entrata' : 'entrate'}</div></div>
      <div class="card stat"><div class="label">Saldo del mese</div><div class="value ${bal < 0 ? 'neg' : bal > 0 ? 'pos' : ''}">${bal > 0 ? '+' : bal < 0 ? '−' : ''}${money(Math.abs(bal))}</div><div class="hint">entrate − uscite</div></div>
      <div class="card stat"><div class="label">Budget residuo</div><div class="value">${budgetStat}</div><div class="hint">${budgetHint}</div></div>
    </div>
    <div class="grid dash-grid">
      <div class="card"><h2>Budget</h2>${budgetCard}</div>
      <div class="card"><h2>Ultimi 6 mesi</h2><div class="months">${monthsHtml}</div>
        <div class="legend"><span><i class="dot" style="background:var(--danger)"></i>Uscite</span><span><i class="dot" style="background:var(--ok)"></i>Entrate</span></div></div>
      <div class="card"><h2>Uscite per categoria</h2>${catsHtml}</div>
      <div class="card"><h2>Ricorrenti del mese</h2>${recHtml}</div>
      <div class="card span-2"><h2>Ultimi movimenti</h2>${recentHtml}</div>
    </div>`;
}

function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const type = $('#filterType').value;
  const cat = $('#filterCat').value;
  const pay = $('#filterPay').value;
  let list = monthEntries();
  if (type) list = list.filter(e => e.type === type);
  if (cat) list = list.filter(e => `${e.type}:${e.category}` === cat);
  if (pay) list = list.filter(e => (e.card || e.method) === pay);
  if (q) list = list.filter(e => (e.note + ' ' + e.category + ' ' + e.method + ' ' + e.card).toLowerCase().includes(q));
  list = sortDesc(list);
  const o = sum(outs(list)), i = sum(ins(list));
  $('#listSummary').textContent = `${list.length} ${list.length === 1 ? 'movimento' : 'movimenti'} · uscite ${money(o)}` + (i ? ` · entrate +${money(i)}` : '');
  if (!list.length) { $('#listContent').innerHTML = '<p class="empty">Nessun movimento trovato.</p>'; return; }
  const groups = new Map();
  for (const e of list) { if (!groups.has(e.date)) groups.set(e.date, []); groups.get(e.date).push(e); }
  let html = '';
  for (const [date, items] of groups) {
    const go = sum(outs(items)), gi = sum(ins(items));
    const tot = [go ? money(go) : '', gi ? `<span class="pos">+${money(gi)}</span>` : ''].filter(Boolean).join(' · ');
    html += `<div class="day-head"><span>${esc(dayLabel(date))}</span><span>${tot}</span></div>` + items.map(expenseRow).join('');
  }
  $('#listContent').innerHTML = html;
}

function fillCategorySelect(sel, type, selected) {
  sel.innerHTML = catsOfState(state, type).map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  if (selected !== undefined && [...sel.options].some(o => o.value === selected)) sel.value = selected;
}
function fillFilterSelects() {
  const sc = $('#filterCat'), prevC = sc.value;
  const grp = (label, type) => `<optgroup label="${label}">` + catsOfState(state, type).map(c => `<option value="${type}:${esc(c.name)}">${esc(c.name)}</option>`).join('') + '</optgroup>';
  sc.innerHTML = '<option value="">Tutte</option>' + grp('Uscite', 'out') + grp('Entrate', 'in');
  if ([...sc.options].some(o => o.value === prevC)) sc.value = prevC;
  const sp = $('#filterPay'), prevP = sp.value;
  const opts = Array.from(new Set(state.expenses.map(e => e.card || e.method))).sort((a, b) => a.localeCompare(b, 'it'));
  sp.innerHTML = '<option value="">Tutti</option>' + opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
  if (opts.includes(prevP)) sp.value = prevP;
}

function renderSettings() {
  $('#budgetInput').value = centsToInput(state.budget);
  const counts = {};
  for (const e of state.expenses) counts[`${e.type}:${e.category}`] = (counts[`${e.type}:${e.category}`] || 0) + 1;
  const sec = (label, type) => `<div class="cat-group">${label}</div>` + catsOfState(state, type).map((c, i) => `<div class="set-cat">
      <input type="color" value="${c.color}" data-cat-color="${type}:${i}" aria-label="Colore di ${esc(c.name)}">
      <span class="name">${esc(c.name)}</span><span class="count">${counts[`${type}:${c.name}`] || 0} voci</span>
      <button type="button" class="btn small danger" data-cat-del="${type}:${i}" aria-label="Elimina categoria ${esc(c.name)}">Elimina</button></div>`).join('');
  $('#catList').innerHTML = sec('Uscite', 'out') + sec('Entrate', 'in');

  const recs = state.recurring.slice().sort((a, b) => (a.type === b.type ? a.day - b.day : a.type === 'in' ? 1 : -1));
  $('#recurList').innerHTML = recs.length ? recs.map(r => `<div class="rec-row${r.paused ? ' paused' : ''}">
      <div class="info"><div class="title">${esc(r.note || r.category)}</div>
      <div class="sub">${r.type === 'in' ? 'Entrata' : 'Uscita'} · giorno ${r.day} · da ${monthName(r.start)}${r.end ? ` a ${monthName(r.end)}` : ''}${r.paused ? ' · <span class="chip">in pausa</span>' : ''}</div></div>
      <span class="amt ${r.type === 'in' ? 'pos' : ''}">${signed(r.amount, r.type)}</span>
      <button type="button" class="btn small" data-edit-tpl="${esc(r.id)}">Modifica</button></div>`).join('')
    : '<p class="muted">Nessuna ricorrenza impostata.</p>';

  $('#lastBackup').textContent = state.lastBackup
    ? `Ultimo backup esportato: ${new Date(state.lastBackup).toLocaleString('it-IT')}`
    : 'Nessun backup esportato finora.';
}

function renderAll() {
  renderHeader();
  fillFilterSelects();
  renderDashboard();
  renderList();
  renderSettings();
}

/* ---------- Navigazione ---------- */
function setView(v) {
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  $$('.nav-btn').forEach(b => { const on = b.dataset.view === v; b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
  $('.topbar').style.display = v === 'settings' ? 'none' : '';
  window.scrollTo(0, 0);
  movePill(true);
}
function shiftMonth(delta) {
  const d = new Date(cur.y, cur.m + delta, 1);
  cur = { y: d.getFullYear(), m: d.getMonth() };
  renderAll();
}

/* ---------- Dialog movimento / ricorrenza ---------- */
const dlg = $('#dlg');
$('#fMethod').innerHTML = METHODS.map(m => `<option>${m}</option>`).join('');

function updateDialogUI() {
  const k = mode.kind, t = dlgType;
  $('#dlgTitle').textContent = k === 'template' ? (t === 'in' ? 'Entrata ricorrente' : 'Spesa ricorrente')
    : k === 'entry' ? (t === 'in' ? 'Modifica entrata' : 'Modifica spesa')
    : (t === 'in' ? 'Nuova entrata' : 'Nuova spesa');
  const repeating = k === 'template' || (k === 'new' && $('#fRepeat').checked);
  $('#repeatBox').hidden = k === 'entry';
  $('#repeatCheck').hidden = k !== 'new';
  $('#repeatBox').classList.toggle('on', repeating);
  $('#dateLabelText').textContent = repeating ? 'Prima data' : 'Data';
  const d = $('#fDate').value;
  if (repeating && isDate(d)) {
    const day = Number(d.slice(8));
    $('#repeatInfo').textContent = `Verrà registrata ogni mese il giorno ${day}, a partire da ${monthName(d.slice(0, 7))}.` +
      (day > 28 ? ' Nei mesi più corti userà l\'ultimo giorno del mese.' : '') +
      (k === 'template' ? ' Le modifiche valgono per i mesi non ancora registrati.' : '');
  } else $('#repeatInfo').textContent = '';
  const e = k === 'entry' ? state.expenses.find(x => x.id === mode.id) : null;
  $('#recurInfo').classList.toggle('on', !!(e && e.recurringId && state.recurring.some(r => r.id === e.recurringId)));
  $('#btnDelete').hidden = k === 'new';
  $('#btnPause').hidden = k !== 'template';
  if (k === 'template') {
    const r = state.recurring.find(x => x.id === mode.id);
    $('#btnPause').textContent = r && r.paused ? 'Riprendi' : 'Metti in pausa';
  }
}
function setDlgType(t, selected) {
  dlgType = t;
  dlg.dataset.type = t;
  $$('.seg-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.type === t)));
  fillCategorySelect($('#fCategory'), t, selected ?? lastCat[t]);
  updateDialogUI();
}
function setMethod(method) {
  if (![...$('#fMethod').options].some(o => o.value === method)) $('#fMethod').insertAdjacentHTML('beforeend', `<option>${esc(method)}</option>`);
  $('#fMethod').value = method;
}

function openDialog({ kind = 'new', id = null, type = 'out', repeat = false } = {}) {
  mode = { kind, id };
  $('#formError').textContent = '';
  $('#fRepeat').checked = repeat;
  $('#fEnd').value = '';
  const now = new Date();
  const isCur = cur.y === now.getFullYear() && cur.m === now.getMonth();
  const defDate = isCur ? todayISO() : `${monthKey(cur.y, cur.m)}-01`;
  if (kind === 'entry') {
    const e = state.expenses.find(x => x.id === id);
    if (!e) return;
    $('#fAmount').value = centsToInput(e.amount);
    $('#fDate').value = e.date;
    setMethod(e.method);
    $('#fNote').value = e.note;
    setDlgType(e.type, e.category);
  } else if (kind === 'template') {
    const r = state.recurring.find(x => x.id === id);
    if (!r) return;
    const [y, m] = r.start.split('-').map(Number);
    $('#fAmount').value = centsToInput(r.amount);
    $('#fDate').value = occurrenceDate(r, y, m - 1);
    setMethod(r.method);
    $('#fNote').value = r.note;
    $('#fEnd').value = r.end;
    setDlgType(r.type, r.category);
  } else {
    $('#fAmount').value = '';
    $('#fDate').value = defDate;
    setMethod(type === 'in' ? 'Bonifico' : lastMethod);
    $('#fNote').value = '';
    setDlgType(type);
  }
  if (!dlg.open) dlg.showModal();
  if (!isTouch) setTimeout(() => $('#fAmount').focus(), 30);
}

$$('.seg-btn').forEach(b => b.addEventListener('click', () => {
  if (dlgType === b.dataset.type) return;
  if (b.dataset.type === 'in' && $('#fMethod').value === lastMethod && mode.kind === 'new') setMethod('Bonifico');
  setDlgType(b.dataset.type);
}));
$('#fRepeat').addEventListener('change', updateDialogUI);
$('#fDate').addEventListener('change', updateDialogUI);

$('#expForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const amount = parseAmount($('#fAmount').value);
  const date = $('#fDate').value;
  const end = $('#fEnd').value;
  const err = m => { $('#formError').textContent = m; };
  if (!Number.isInteger(amount) || amount <= 0) return err('Inserisci un importo valido maggiore di zero (es. 12,50).');
  if (amount > MAX_CENTS) return err('Importo troppo alto (massimo 999.999,99 €).');
  if (!isDate(date)) return err('Inserisci una data valida.');
  const type = dlgType;
  const category = $('#fCategory').value || FALLBACK[type];
  const method = $('#fMethod').value || 'Altro';
  const note = $('#fNote').value.trim().slice(0, 200);
  const repeating = mode.kind === 'template' || (mode.kind === 'new' && $('#fRepeat').checked);
  if (repeating) {
    if (end && !isMonth(end)) return err('Mese di fine non valido.');
    if (end && end < date.slice(0, 7)) return err('Il mese di fine deve essere uguale o successivo alla prima data.');
  }
  ensureCategory(state, type, category);
  const tplFields = { type, amount, category, method, note, day: Number(date.slice(8)), start: date.slice(0, 7), end: end || '' };

  if (mode.kind === 'template') {
    const r = state.recurring.find(x => x.id === mode.id);
    if (r) Object.assign(r, tplFields);
    const n = generateRecurring();
    toast(n ? `Ricorrenza aggiornata (${n} voci registrate)` : 'Ricorrenza aggiornata');
  } else if (mode.kind === 'entry') {
    const e = state.expenses.find(x => x.id === mode.id);
    if (e) {
      Object.assign(e, { type, amount, date, category, method, note });
      if (e.merchant && type === 'out') {
        const key = merchantKey(e.merchant);
        state.merchantMap[key] = category;
        const brand = key.split(' ')[0];
        const sameShop = m => { const k = merchantKey(m); return k === key || (brand.length >= 4 && k.split(' ')[0] === brand); };
        // applica la categoria anche alle altre spese dello stesso esercente/catena ancora in "Altro"
        state.expenses.forEach(x => { if (x.merchant && x.type === 'out' && x.category === 'Altro' && sameShop(x.merchant)) x.category = category; });
      }
    }
    toast(type === 'in' ? 'Entrata aggiornata' : 'Spesa aggiornata');
  } else if (repeating) {
    state.recurring.push({ id: uid(), paused: false, ...tplFields });
    const n = generateRecurring();
    toast(n ? `Ricorrenza creata: ${n} ${n === 1 ? 'voce registrata' : 'voci registrate'}` : `Ricorrenza creata: prima voce il ${shortDate(date)}`);
  } else {
    state.expenses.push({ id: uid(), type, amount, date, category, method, note, merchant: '', card: '', recurringId: '' });
    toast(`${type === 'in' ? 'Entrata' : 'Spesa'} aggiunta: ${money(amount)}`);
  }
  lastCat[type] = category;
  if (type === 'out') lastMethod = method;
  save();
  dlg.close();
  const [y, m] = date.split('-').map(Number);
  cur = { y, m: m - 1 };
  renderAll();
});

function deleteTemplate(id) {
  const r = state.recurring.find(x => x.id === id);
  if (!r) return false;
  if (!confirm(`Eliminare la ricorrenza "${r.note || r.category}"? Non verrà più registrata nei prossimi mesi.`)) return false;
  const past = state.expenses.filter(e => e.recurringId === id);
  if (past.length && confirm(`Vuoi eliminare anche le ${past.length} voci già registrate?\n\nOK = elimina anche quelle\nAnnulla = tienile nello storico`)) {
    state.expenses = state.expenses.filter(e => e.recurringId !== id);
  } else {
    past.forEach(e => { e.recurringId = ''; });
  }
  state.recurring = state.recurring.filter(x => x.id !== id);
  save(); renderAll(); toast('Ricorrenza eliminata');
  return true;
}

$('#btnCancel').addEventListener('click', () => dlg.close());
$('#btnDelete').addEventListener('click', () => {
  if (mode.kind === 'template') { if (deleteTemplate(mode.id)) dlg.close(); return; }
  if (mode.kind !== 'entry' || !confirm('Eliminare questo movimento?')) return;
  state.expenses = state.expenses.filter(x => x.id !== mode.id);
  save(); dlg.close(); renderAll(); toast('Movimento eliminato');
});
$('#btnPause').addEventListener('click', () => {
  const r = state.recurring.find(x => x.id === mode.id);
  if (!r) return;
  if (r.paused) {
    // riprende da questo mese: i mesi di pausa non vengono recuperati
    const nowMk = monthKey(new Date().getFullYear(), new Date().getMonth());
    r.paused = false;
    if (r.start < nowMk) {
      const [y, m] = r.start.split('-').map(Number);
      const keys = new Set(state.generatedKeys);
      let yy = y, mm = m - 1;
      while (monthKey(yy, mm) < nowMk) { keys.add(`r-${r.id}-${monthKey(yy, mm)}`); mm++; if (mm > 11) { mm = 0; yy++; } }
      state.generatedKeys = Array.from(keys);
    }
    const n = generateRecurring();
    toast(n ? 'Ricorrenza ripresa e registrata per questo mese' : 'Ricorrenza ripresa');
  } else {
    r.paused = true;
    toast('Ricorrenza in pausa');
  }
  save(); dlg.close(); renderAll();
});
$('#btnEditTpl').addEventListener('click', () => {
  const e = state.expenses.find(x => x.id === mode.id);
  if (e && e.recurringId) openDialog({ kind: 'template', id: e.recurringId });
});
dlg.addEventListener('click', ev => { if (ev.target === dlg) dlg.close(); });

/* ---------- Eventi generali ---------- */
document.addEventListener('click', ev => {
  const t = ev.target;
  const edit = t.closest('[data-edit]');
  if (edit) return openDialog({ kind: 'entry', id: edit.dataset.edit });
  const tpl = t.closest('[data-edit-tpl]');
  if (tpl) return openDialog({ kind: 'template', id: tpl.dataset.editTpl });
  const nr = t.closest('[data-new-recurring]');
  if (nr) return openDialog({ kind: 'new', type: nr.dataset.newRecurring, repeat: true });
  const go = t.closest('[data-goto]');
  if (go) return setView(go.dataset.goto);
  const nav = t.closest('[data-view]');
  if (nav) return setView(nav.dataset.view);
  const del = t.closest('[data-cat-del]');
  if (del) { const [type, i] = del.dataset.catDel.split(':'); return deleteCategory(type, Number(i)); }
  if (t.closest('[data-applepay]')) return $('#applePayFile').click();
});
$('#prevMonth').addEventListener('click', () => shiftMonth(-1));
$('#nextMonth').addEventListener('click', () => shiftMonth(1));
$('#fab').addEventListener('click', () => openDialog());
$('#addTop').addEventListener('click', () => openDialog());
$('#addIncomeTop').addEventListener('click', () => openDialog({ type: 'in' }));
$('#newRecurOut').addEventListener('click', () => openDialog({ type: 'out', repeat: true }));
$('#newRecurIn').addEventListener('click', () => openDialog({ type: 'in', repeat: true }));
$('#search').addEventListener('input', renderList);
['#filterType', '#filterCat', '#filterPay'].forEach(s => $(s).addEventListener('change', renderList));

document.addEventListener('keydown', ev => {
  if (dlg.open || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const tag = (ev.target.tagName || '').toLowerCase();
  if (['input', 'select', 'textarea'].includes(tag)) return;
  if (ev.key === 'n' || ev.key === 'N') { ev.preventDefault(); openDialog(); }
  else if (ev.key === 'e' || ev.key === 'E') { ev.preventDefault(); openDialog({ type: 'in' }); }
  else if (ev.key === 'ArrowLeft') shiftMonth(-1);
  else if (ev.key === 'ArrowRight') shiftMonth(1);
});

// Swipe orizzontale per cambiare mese su iPhone
let touchX = null, touchY = null;
$('main').addEventListener('touchstart', ev => { touchX = ev.touches[0].clientX; touchY = ev.touches[0].clientY; }, { passive: true });
$('main').addEventListener('touchend', ev => {
  if (touchX === null || $('#view-settings').classList.contains('active')) return;
  const dx = ev.changedTouches[0].clientX - touchX, dy = ev.changedTouches[0].clientY - touchY;
  if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) shiftMonth(dx < 0 ? 1 : -1);
  touchX = null;
}, { passive: true });

/* ---------- Impostazioni ---------- */
$('#budgetForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const raw = $('#budgetInput').value.trim();
  const v = raw === '' ? 0 : parseAmount(raw);
  if (!Number.isInteger(v) || v < 0 || v > MAX_CENTS) { toast('Budget non valido'); return; }
  state.budget = v; save(); renderAll();
  toast(v ? `Budget impostato: ${money(v)}` : 'Budget rimosso');
});

$('#catForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const name = $('#catName').value.trim().slice(0, 40);
  const type = $('#catType').value === 'in' ? 'in' : 'out';
  if (!name) { toast('Inserisci un nome'); return; }
  if (catsOfState(state, type).some(c => c.name.toLowerCase() === name.toLowerCase())) { toast('Categoria già esistente'); return; }
  catsOfState(state, type).push({ name, color: isColor($('#catColor').value) ? $('#catColor').value : '#78716c' });
  $('#catName').value = '';
  save(); renderAll(); toast('Categoria aggiunta');
});

$('#catList').addEventListener('change', ev => {
  const ref = ev.target.dataset.catColor;
  if (!ref) return;
  const [type, i] = ref.split(':');
  const c = catsOfState(state, type)[Number(i)];
  if (!c || !isColor(ev.target.value)) return;
  c.color = ev.target.value;
  save(); renderAll();
});

function deleteCategory(type, i) {
  const list = catsOfState(state, type), c = list[i], fb = FALLBACK[type];
  if (!c) return;
  if (list.length <= 1) { toast('Serve almeno una categoria'); return; }
  const used = state.expenses.filter(e => e.type === type && e.category === c.name).length
    + state.recurring.filter(r => r.type === type && r.category === c.name).length;
  if (used) {
    if (c.name === fb) { alert(`La categoria "${fb}" è in uso e non può essere eliminata.`); return; }
    if (!confirm(`La categoria "${c.name}" è usata da ${used} voci: verranno spostate in "${fb}". Continuare?`)) return;
    ensureCategory(state, type, fb);
    state.expenses.forEach(e => { if (e.type === type && e.category === c.name) e.category = fb; });
    state.recurring.forEach(r => { if (r.type === type && r.category === c.name) r.category = fb; });
  } else if (!confirm(`Eliminare la categoria "${c.name}"?`)) return;
  if (type === 'out') for (const [k, v] of Object.entries(state.merchantMap)) if (v === c.name) delete state.merchantMap[k];
  const idx = list.indexOf(c);
  list.splice(idx, 1);
  if (lastCat[type] === c.name) lastCat[type] = list[0].name;
  save(); renderAll(); toast('Categoria eliminata');
}

/* ---------- Backup ---------- */
async function download(name, content, type) {
  const blob = new Blob([content], { type });
  if (isIOS && navigator.canShare) {
    try {
      const file = new File([blob], name, { type });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
    } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

$('#exportJson').addEventListener('click', async () => {
  const data = JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
  if (await download(`spese-backup-${todayISO()}.json`, data, 'application/json')) {
    state.lastBackup = new Date().toISOString(); save(); renderSettings(); toast('Backup esportato');
  }
});

$('#exportCsv').addEventListener('click', () => {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Data', 'Tipo', 'Categoria', 'Pagamento', 'Carta', 'Nota', 'Ricorrente', 'Importo'].map(q).join(';')];
  for (const e of sortDesc(state.expenses).reverse()) {
    const [y, m, d] = e.date.split('-');
    rows.push([`${d}/${m}/${y}`, e.type === 'in' ? 'Entrata' : 'Uscita', e.category, e.method, e.card, e.note, e.recurringId ? 'Sì' : 'No'].map(q).join(';')
      + ';' + ((e.type === 'in' ? 1 : -1) * e.amount / 100).toFixed(2).replace('.', ','));
  }
  download(`spese-${todayISO()}.csv`, '\ufeff' + rows.join('\r\n'), 'text/csv;charset=utf-8');
});

$('#importMerge').addEventListener('click', () => { importMode = 'merge'; $('#importFile').click(); });
$('#importReplace').addEventListener('click', () => { importMode = 'replace'; $('#importFile').click(); });
$('#importFile').addEventListener('change', async ev => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  let incoming;
  try { incoming = normalize(JSON.parse(await file.text())); }
  catch (e) { alert('File non valido: serve un backup .json esportato da questa app.'); return; }
  if (importMode === 'replace') {
    if (!confirm(`Sostituire i dati attuali (${state.expenses.length} movimenti) con il backup (${incoming.expenses.length} movimenti)?`)) return;
    incoming.lastBackup = state.lastBackup;
    state = incoming;
    toast(`Importati ${incoming.expenses.length} movimenti`);
  } else {
    const ids = new Set(state.expenses.map(e => e.id));
    const added = incoming.expenses.filter(e => !ids.has(e.id));
    for (const c of incoming.categories) ensureCategory(state, 'out', c.name, c.color);
    for (const c of incoming.incomeCategories) ensureCategory(state, 'in', c.name, c.color);
    state.expenses.push(...added);
    const rids = new Set(state.recurring.map(r => r.id));
    state.recurring.push(...incoming.recurring.filter(r => !rids.has(r.id)));
    state.generatedKeys = Array.from(new Set([...state.generatedKeys, ...incoming.generatedKeys]));
    if (!state.budget && incoming.budget) state.budget = incoming.budget;
    state.merchantMap = { ...incoming.merchantMap, ...state.merchantMap };
    state.importedKeys = Array.from(new Set([...state.importedKeys, ...incoming.importedKeys]));
    toast(added.length ? `Aggiunti ${added.length} nuovi movimenti` : 'Nessun nuovo movimento da aggiungere');
  }
  generateRecurring();
  save(); renderAll();
});

$('#wipe').addEventListener('click', () => {
  if (!confirm(auth ? 'Eliminare TUTTI i movimenti, le ricorrenze e le impostazioni? Verranno cancellati anche dal database e dagli altri dispositivi.' : 'Eliminare TUTTI i movimenti, le ricorrenze e le impostazioni da questo dispositivo?')) return;
  if (!confirm('Sei sicuro? L\'operazione non è reversibile se non hai un backup.')) return;
  state = defaults(); save(); renderAll(); toast('Dati eliminati');
});

/* ---------- Importazione Apple Pay (file creato da Comandi Rapidi) ---------- */
function hashKey(s) {
  let h1 = 5381, h2 = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = (h1 * 33) ^ c; h2 = (h2 * 33) ^ c; }
  return 'ap' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
function parseWalletAmount(raw) {
  let s = String(raw || '').replace(/[^\d.,-]/g, '');
  const neg = s.includes('-');
  s = s.replace(/-/g, '');
  if (!s) return NaN;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  let dec = -1;
  if (lc >= 0 && ld >= 0) dec = Math.max(lc, ld);
  else if (lc >= 0) dec = s.length - lc - 1 <= 2 ? lc : -1;
  else if (ld >= 0) dec = s.length - ld - 1 <= 2 ? ld : -1;
  const intPart = (dec >= 0 ? s.slice(0, dec) : s).replace(/[.,]/g, '') || '0';
  const frac = dec >= 0 ? s.slice(dec + 1) : '';
  if (!/^\d+$/.test(intPart) || !/^\d{0,2}$/.test(frac)) return NaN;
  const cents = Number(intPart) * 100 + Number((frac + '00').slice(0, 2));
  return neg ? -cents : cents;
}
function parseWalletDate(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return null;
}
// cerca prima l'esercente esatto, poi la stessa catena (prima parola, es. "famila")
function categoryForMerchant(merchant) {
  const key = merchantKey(merchant);
  if (state.merchantMap[key]) return state.merchantMap[key];
  const brand = key.split(' ')[0];
  if (brand && brand.length >= 4) {
    for (const [k, v] of Object.entries(state.merchantMap)) if (k.split(' ')[0] === brand) return v;
  }
  return 'Altro';
}
function importApplePayText(text) {
  const known = new Set(state.importedKeys);
  let added = 0, dup = 0, skipped = 0, refunds = 0, lastDate = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split('|').map(p => p.trim());
    const date = parseWalletDate(parts[0]);
    // tessere fedeltà/palestra (es. FitUp): nessun importo -> ignorate in silenzio
    if (isDate(date) && parts.slice(1).every(p => p === '')) continue;
    const amount = parseWalletAmount(parts[1]);
    if (parts.length < 2 || !isDate(date) || !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_CENTS) { skipped++; continue; }
    const key = hashKey(line);
    if (known.has(key)) { dup++; continue; }
    known.add(key);
    if (amount < 0) { refunds++; continue; } // rimborsi: non sono spese
    const merchant = (parts[2] || 'Apple Pay').slice(0, 100);
    const card = (parts[3] || '').slice(0, 60);
    const category = categoryForMerchant(merchant);
    ensureCategory(state, 'out', category);
    state.expenses.push({ id: key, type: 'out', amount, date, category, method: 'Apple Pay', note: merchant, merchant, card, recurringId: '' });
    added++;
    if (!lastDate || date > lastDate) lastDate = date;
  }
  state.importedKeys = Array.from(known);
  return { added, dup, skipped, refunds, lastDate };
}
$('#applePayFile').addEventListener('change', async ev => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  let r;
  try { r = importApplePayText(await file.text()); }
  catch (e) { alert('Impossibile leggere il file.'); return; }
  save();
  if (r.lastDate) { const [y, m] = r.lastDate.split('-').map(Number); cur = { y, m: m - 1 }; }
  renderAll();
  const extra = [];
  if (r.dup) extra.push(`${r.dup} già importate`);
  if (r.refunds) extra.push(`${r.refunds} rimborsi ignorati`);
  if (r.skipped) extra.push(`${r.skipped} righe non riconosciute`);
  alert(`Apple Pay: ${r.added} nuove spese importate.` + (extra.length ? `\n(${extra.join(', ')})` : '') +
    (r.added ? '\n\nLe spese di esercenti nuovi finiscono in "Altro": cambia la categoria una volta e l\'app la ricorderà per quell\'esercente.' : ''));
  if (r.added) setView('list');
});

/* ---------- Barra in basso: bolla trascinabile (stile Liquid Glass) ---------- */
const mqMobile = matchMedia('(max-width: 899px)');
const navEl = $('.nav'), pill = $('.nav-pill'), pillGlass = $('.nav-pill-glass');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let pillX = 0, dragging = false, suppressClick = false, dragStart = null, lastX = 0, lastT = 0, relaxTimer = null, jellyTimer = null;
const navBtns = () => $$('.nav-btn');
function setPill(x, w) { pillX = x; pill.style.width = w + 'px'; pill.style.transform = `translateX(${x}px)`; }
function setGlass(sx, sy) { pillGlass.style.transform = `scale(${sx.toFixed(3)},${sy.toFixed(3)})`; }
function movePill(animate) {
  if (!mqMobile.matches) return;
  const btn = $('.nav-btn.active');
  if (!btn) return;
  const x = btn.offsetLeft, w = btn.offsetWidth;
  if (!animate) {
    pill.classList.add('no-anim'); setPill(x, w); void pill.offsetWidth; pill.classList.remove('no-anim');
    return;
  }
  const dist = Math.abs(x - pillX);
  setPill(x, w);
  if (dist > 2 && !reduceMotion) {   // effetto gelatina: si allunga mentre scorre e poi rimbalza
    setGlass(1.25, 0.86);
    clearTimeout(jellyTimer);
    jellyTimer = setTimeout(() => { if (!dragging) setGlass(1, 1); }, 220);
  }
}
function nearestBtn(center) {
  let best = null, bd = Infinity;
  for (const b of navBtns()) { const d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - center); if (d < bd) { bd = d; best = b; } }
  return best;
}
navEl.addEventListener('pointerdown', ev => {
  if (!mqMobile.matches || ev.button > 0) return;
  dragStart = { x: ev.clientX, id: ev.pointerId };
  lastX = ev.clientX; lastT = ev.timeStamp;
  const b = ev.target.closest('.nav-btn');
  if (b) { b.classList.add('lens'); if (b.classList.contains('active')) setGlass(1.14, 1.14); }
});
navEl.addEventListener('pointermove', ev => {
  if (!dragStart || ev.pointerId !== dragStart.id) return;
  if (!dragging) {
    if (Math.abs(ev.clientX - dragStart.x) < 8) return;
    dragging = true;
    try { navEl.setPointerCapture(ev.pointerId); } catch (e) {}
    pill.classList.add('dragging'); navEl.classList.add('dragging');
  }
  const r = navEl.getBoundingClientRect(), w = pill.offsetWidth, pad = 5;
  const x = Math.max(pad, Math.min(r.width - pad - w, ev.clientX - r.left - w / 2));
  setPill(x, w);
  // la bolla si deforma in base alla velocità del dito (gelatina)
  const dt = Math.max(1, ev.timeStamp - lastT), v = (ev.clientX - lastX) / dt;
  lastX = ev.clientX; lastT = ev.timeStamp;
  const stretch = Math.min(Math.abs(v) * 0.16, 0.3);
  setGlass(1.18 + stretch, 1.18 - stretch * 0.8);
  clearTimeout(relaxTimer);
  relaxTimer = setTimeout(() => { if (dragging) setGlass(1.18, 1.18); }, 90);
  const best = nearestBtn(x + w / 2);
  navBtns().forEach(b => b.classList.toggle('lens', b === best));
});
function endNavPointer() {
  if (!dragStart) return;
  const wasDragging = dragging;
  dragStart = null;
  clearTimeout(relaxTimer);
  if (!wasDragging) {
    navBtns().forEach(b => b.classList.remove('lens'));
    setGlass(1, 1);
    return;
  }
  dragging = false;
  suppressClick = true; setTimeout(() => { suppressClick = false; }, 60);
  pill.classList.remove('dragging'); navEl.classList.remove('dragging');
  const target = $('.nav-btn.lens') || $('.nav-btn.active');
  navBtns().forEach(b => b.classList.remove('lens'));
  setGlass(1, 1);
  setView(target.dataset.view);
  movePill(true);
}
navEl.addEventListener('pointerup', endNavPointer);
navEl.addEventListener('pointercancel', endNavPointer);
navEl.addEventListener('click', ev => { if (suppressClick) { ev.stopPropagation(); ev.preventDefault(); } }, true);
window.addEventListener('resize', () => movePill(false));
if (mqMobile.addEventListener) mqMobile.addEventListener('change', () => movePill(false));

/* ---------- Pulsanti che si "gonfiano" quando li premi ---------- */
const PRESS_SEL = '.btn, .icon-btn, .fab, .seg-btn, .exp, .set-cat input[type=color]';
document.addEventListener('pointerdown', ev => {
  const el = ev.target.closest && ev.target.closest(PRESS_SEL);
  if (!el || !mqMobile.matches) return;
  el.classList.add('pressing');
  const t0 = performance.now();
  const release = () => {
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('pointercancel', release, true);
    setTimeout(() => el.classList.remove('pressing'), Math.max(0, 160 - (performance.now() - t0)));
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
}, { passive: true });

/* =====================================================================
   DATABASE SUPABASE: login + sincronizzazione (senza librerie esterne)
   ===================================================================== */
const AUTH_KEY = 'spese-auth-v1', SYNC_KEY = 'spese-sync-v1';
let auth = null, syncMeta = null, syncing = false, syncAgain = false, syncTimer = null;
let syncInfo = { status: 'off', at: null, msg: '' };
try { auth = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (e) { auth = null; }
function emptySync(userId) { return { userId, lastPull: { mov: '', rec: '' }, settingsAt: '', snapMov: {}, snapRec: {}, snapSettings: '' }; }
try { syncMeta = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null'); } catch (e) { syncMeta = null; }
if (auth && (!syncMeta || syncMeta.userId !== auth.user.id)) syncMeta = emptySync(auth.user.id);
const saveAuth = () => { if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); else localStorage.removeItem(AUTH_KEY); };
const saveSyncMeta = () => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(syncMeta)); } catch (e) {} };

class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
async function apiFetch(path, opts = {}, useAuth = true) {
  const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (useAuth) {
    await ensureFreshToken();
    if (!auth) throw new ApiError('Sessione scaduta', 401);
    headers.Authorization = 'Bearer ' + auth.access_token;
  }
  let res;
  try { res = await fetch(SUPABASE_URL + path, { ...opts, headers }); }
  catch (e) { throw new ApiError('offline', 0); }
  const text = await res.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
  if (!res.ok) {
    const msg = (body && (body.msg || body.message || body.error_description || body.error)) || ('Errore ' + res.status);
    throw new ApiError(String(msg), res.status);
  }
  return body;
}
function storeSession(s) {
  auth = { access_token: s.access_token, refresh_token: s.refresh_token,
    expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
    user: { id: s.user.id, email: s.user.email } };
  saveAuth();
}
async function ensureFreshToken() {
  if (!auth || auth.expires_at - 60 > Date.now() / 1000) return;
  try {
    const s = await apiFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: auth.refresh_token }) }, false);
    storeSession(s);
  } catch (e) {
    if (e.status === 0) return;           // offline: riproverà più tardi
    auth = null; saveAuth(); renderAccount();
    throw new ApiError('Sessione scaduta: accedi di nuovo', 401);
  }
}
function authMessage(e) {
  const m = String(e.message || '').toLowerCase();
  if (e.status === 0) return 'Nessuna connessione a internet.';
  if (m.includes('invalid login')) return 'Email o password errate.';
  if (m.includes('not confirmed')) return 'Devi prima confermare l\'email (controlla la posta).';
  if (m.includes('already registered') || m.includes('already exists')) return 'Esiste già un account con questa email: usa "Accedi".';
  if (m.includes('signups not allowed') || m.includes('signup is disabled')) return 'La registrazione di nuovi account è disattivata.';
  if (m.includes('password')) return 'Password non valida (almeno 6 caratteri).';
  if (m.includes('email')) return 'Email non valida.';
  return e.message;
}
function afterLogin() {
  if (!syncMeta || syncMeta.userId !== auth.user.id) syncMeta = emptySync(auth.user.id);
  saveSyncMeta(); renderAccount(); renderDashboard();
  toast('Accesso effettuato: sincronizzo i dati…');
  syncNow();
}
$('#loginForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const email = $('#authEmail').value.trim(), password = $('#authPass').value;
  $('#authError').textContent = '';
  if (!email || password.length < 6) { $('#authError').textContent = 'Inserisci email e una password di almeno 6 caratteri.'; return; }
  $('#loginBtn').disabled = true;
  try {
    storeSession(await apiFetch('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, false));
    $('#authPass').value = '';
    afterLogin();
  } catch (e) { $('#authError').textContent = authMessage(e); }
  finally { $('#loginBtn').disabled = false; }
});
$('#signupBtn').addEventListener('click', async () => {
  const email = $('#authEmail').value.trim(), password = $('#authPass').value;
  $('#authError').textContent = '';
  if (!email || password.length < 6) { $('#authError').textContent = 'Inserisci email e una password di almeno 6 caratteri.'; return; }
  $('#signupBtn').disabled = true;
  try {
    const r = await apiFetch('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password }) }, false);
    if (r && r.access_token) { storeSession(r); $('#authPass').value = ''; afterLogin(); }
    else $('#authError').textContent = 'Account creato. Conferma l\'email dal link che ti è arrivato, poi premi "Accedi".';
  } catch (e) { $('#authError').textContent = authMessage(e); }
  finally { $('#signupBtn').disabled = false; }
});
$('#logoutBtn').addEventListener('click', async () => {
  if (!confirm('Uscire dall\'account? I dati restano su questo dispositivo e nel database.')) return;
  try { await syncNow(); } catch (e) {}
  try { await apiFetch('/auth/v1/logout', { method: 'POST' }); } catch (e) {}
  auth = null; saveAuth(); syncInfo = { status: 'off', at: null, msg: '' };
  renderAccount(); renderDashboard(); toast('Disconnesso');
});
$('#syncNow').addEventListener('click', () => syncNow(true));

function syncPillHtml() {
  if (!auth) return '<button type="button" class="sync-pill off" data-goto="settings"><span class="sdot"></span>Accedi per salvare nel database</button>';
  const t = syncInfo.at ? new Date(syncInfo.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';
  const map = { ok: ['ok', `Salvato ${t}`], busy: ['busy', 'Sincronizzo…'], err: ['err', syncInfo.msg || 'Errore di sincronizzazione'],
    offline: ['err', 'Offline: salvo appena torna la rete'], off: ['', 'In attesa di sincronizzare'] };
  const [cls, label] = map[syncInfo.status] || map.off;
  return `<button type="button" class="sync-pill ${cls}" data-goto="settings"><span class="sdot"></span>${esc(label)}</button>`;
}
function renderAccount() {
  $('#accountOut').hidden = !!auth;
  $('#accountIn').hidden = !auth;
  if (auth) {
    $('#accountEmail').textContent = auth.user.email;
    const t = syncInfo.at ? new Date(syncInfo.at).toLocaleString('it-IT') : '—';
    $('#syncStatus').textContent = syncInfo.status === 'busy' ? 'Sincronizzazione in corso…'
      : syncInfo.status === 'err' ? `Errore: ${syncInfo.msg}`
      : syncInfo.status === 'offline' ? 'Sei offline: le modifiche verranno salvate appena torna la connessione.'
      : `Ultima sincronizzazione: ${t}`;
  }
}
function setSyncStatus(status, msg = '') {
  syncInfo.status = status; syncInfo.msg = msg;
  if (status === 'ok') syncInfo.at = new Date().toISOString();
  const pill = document.querySelector('.sync-pill');
  if (pill) pill.outerHTML = syncPillHtml();
  renderAccount();
}

// --- conversione tra dati dell'app e righe del database ---
const movSer = e => JSON.stringify([e.type, e.amount, e.date, e.category, e.method, e.note, e.merchant, e.card, e.recurringId]);
const recSer = r => JSON.stringify([r.type, r.amount, r.category, r.method, r.note, r.day, r.start, r.end, r.paused]);
const movFromSer = (id, s) => { const a = JSON.parse(s); return { id, type: a[0], amount: a[1], date: a[2], category: a[3], method: a[4], note: a[5], merchant: a[6], card: a[7], recurringId: a[8] }; };
const recFromSer = (id, s) => { const a = JSON.parse(s); return { id, type: a[0], amount: a[1], category: a[2], method: a[3], note: a[4], day: a[5], start: a[6], end: a[7], paused: a[8] }; };
const movToRow = (e, deleted = false) => ({ user_id: auth.user.id, id: e.id, type: e.type, amount: e.amount, date: e.date, category: e.category,
  method: e.method, note: e.note, merchant: e.merchant || '', card: e.card || '', recurring_id: e.recurringId || '', deleted });
const recToRow = (r, deleted = false) => ({ user_id: auth.user.id, id: r.id, type: r.type, amount: r.amount, category: r.category, method: r.method,
  note: r.note, day: r.day, start_month: r.start, end_month: r.end || '', paused: !!r.paused, deleted });
const rowToMov = r => ({ id: r.id, type: r.type === 'in' ? 'in' : 'out', amount: r.amount, date: String(r.date).slice(0, 10), category: r.category,
  method: r.method, note: r.note, merchant: r.merchant || '', card: r.card || '', recurringId: r.recurring_id || '' });
const rowToRec = r => ({ id: r.id, type: r.type === 'in' ? 'in' : 'out', amount: r.amount, category: r.category, method: r.method, note: r.note,
  day: r.day, start: r.start_month, end: r.end_month || '', paused: !!r.paused });
const settingsOf = st => ({ categories: st.categories, incomeCategories: st.incomeCategories, budget: st.budget,
  merchantMap: st.merchantMap, generatedKeys: st.generatedKeys, importedKeys: st.importedKeys });
const settingsSer = st => JSON.stringify(settingsOf(st));
const cleanTs = ts => String(ts || '').replace(/(\.\d{3})\d+/, '$1');
function sinceParam(ts) {
  if (!ts) return '';
  const t = new Date(cleanTs(ts)).getTime();
  return isNaN(t) ? '' : '&updated_at=gte.' + encodeURIComponent(new Date(t - 10000).toISOString());
}
async function pullTable(table, since) {
  const rows = [];
  for (let offset = 0; offset < 200000; offset += 1000) {
    const page = await apiFetch(`/rest/v1/${table}?select=*${sinceParam(since)}&order=updated_at.asc,id.asc&limit=1000&offset=${offset}`);
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}
async function pushRows(table, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    await apiFetch(`/rest/v1/${table}?on_conflict=user_id,id`, {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.slice(i, i + 500)) });
  }
}
function mergeSettings(local, remote) {
  const out = { ...local };
  for (const [k, def] of [['categories', DEFAULT_CATEGORIES], ['incomeCategories', DEFAULT_INCOME_CATEGORIES]]) {
    const list = local[k].map(c => ({ ...c }));
    for (const c of (remote[k] || [])) if (c && c.name && !list.some(x => x.name === c.name)) list.push({ name: c.name, color: isColor(c.color) ? c.color : '#78716c' });
    out[k] = list.length ? list : def.map(c => ({ ...c }));
  }
  out.budget = local.budget || (Number.isInteger(remote.budget) ? remote.budget : 0);
  out.merchantMap = { ...(remote.merchantMap || {}), ...local.merchantMap };
  out.generatedKeys = Array.from(new Set([...local.generatedKeys, ...(remote.generatedKeys || [])]));
  out.importedKeys = Array.from(new Set([...local.importedKeys, ...(remote.importedKeys || [])]));
  return out;
}

async function syncNow(manual = false) {
  if (!auth) return;
  if (syncing) { syncAgain = true; return; }
  if (!navigator.onLine) { setSyncStatus('offline'); return; }
  syncing = true; setSyncStatus('busy');
  try {
    // 1) modifiche locali rispetto all'ultima sincronizzazione
    const curMov = new Map(state.expenses.map(e => [e.id, movSer(e)]));
    const curRec = new Map(state.recurring.map(r => [r.id, recSer(r)]));
    const chMov = [...curMov].filter(([id, s]) => syncMeta.snapMov[id] !== s).map(([id]) => id);
    const delMov = Object.keys(syncMeta.snapMov).filter(id => !curMov.has(id));
    const chRec = [...curRec].filter(([id, s]) => syncMeta.snapRec[id] !== s).map(([id]) => id);
    const delRec = Object.keys(syncMeta.snapRec).filter(id => !curRec.has(id));
    const localMov = new Set([...chMov, ...delMov]), localRec = new Set([...chRec, ...delRec]);
    let settingsChanged = settingsSer(state) !== syncMeta.snapSettings;

    // 2) scarica le novità dal database (le modifiche locali hanno la precedenza)
    let changedUI = false;
    const [rMov, rRec, rSet] = await Promise.all([
      pullTable('movimenti', syncMeta.lastPull.mov),
      pullTable('ricorrenze', syncMeta.lastPull.rec),
      apiFetch('/rest/v1/impostazioni?select=*')
    ]);
    const idxMov = new Map(state.expenses.map((e, i) => [e.id, i]));
    let removeMov = new Set();
    for (const row of rMov) {
      syncMeta.lastPull.mov = row.updated_at;
      if (localMov.has(row.id)) continue;
      if (row.deleted) {
        if (idxMov.has(row.id)) { removeMov.add(row.id); changedUI = true; }
        delete syncMeta.snapMov[row.id];
        continue;
      }
      const e = rowToMov(row);
      ensureCategory(state, e.type, e.category);
      if (idxMov.has(row.id)) { if (movSer(state.expenses[idxMov.get(row.id)]) !== movSer(e)) { state.expenses[idxMov.get(row.id)] = e; changedUI = true; } }
      else { idxMov.set(e.id, state.expenses.length); state.expenses.push(e); changedUI = true; }
      syncMeta.snapMov[e.id] = movSer(e);
    }
    if (removeMov.size) state.expenses = state.expenses.filter(e => !removeMov.has(e.id));
    for (const row of rRec) {
      syncMeta.lastPull.rec = row.updated_at;
      if (localRec.has(row.id)) continue;
      const i = state.recurring.findIndex(r => r.id === row.id);
      if (row.deleted) {
        if (i >= 0) { state.recurring.splice(i, 1); changedUI = true; }
        delete syncMeta.snapRec[row.id];
        continue;
      }
      const r = rowToRec(row);
      ensureCategory(state, r.type, r.category);
      if (i >= 0) { if (recSer(state.recurring[i]) !== recSer(r)) { state.recurring[i] = r; changedUI = true; } }
      else { state.recurring.push(r); changedUI = true; }
      syncMeta.snapRec[r.id] = recSer(r);
    }
    const remoteSet = rSet && rSet[0];
    if (remoteSet && remoteSet.updated_at !== syncMeta.settingsAt) {
      const rs = remoteSet.data || {};
      if (settingsChanged) {
        Object.assign(state, mergeSettings(settingsOf(state), rs));   // modificate su entrambi: unisci
      } else {
        const n = normalize({ ...rs, expenses: [], recurring: [] });   // modificate solo altrove: prendi quelle remote
        Object.assign(state, settingsOf(n));
        syncMeta.snapSettings = settingsSer(state);
      }
      for (const e of state.expenses) ensureCategory(state, e.type, e.category);
      for (const r of state.recurring) ensureCategory(state, r.type, r.category);
      syncMeta.settingsAt = remoteSet.updated_at;
      settingsChanged = settingsSer(state) !== syncMeta.snapSettings;
      changedUI = true;
    } else if (!remoteSet) settingsChanged = true;
    // le voci ricorrenti già viste (anche se eliminate) non vanno ricreate
    const gk = new Set(state.generatedKeys); let gkAdded = false;
    for (const row of rMov) if (row.id.startsWith('r-') && !gk.has(row.id)) { gk.add(row.id); gkAdded = true; }
    if (gkAdded) { state.generatedKeys = Array.from(gk); settingsChanged = true; }

    // ricorrenze arrivate da un altro dispositivo: genera eventuali voci mancanti
    if (generateRecurring()) { changedUI = true; settingsChanged = true; }

    // 3) invia le modifiche locali
    const movRows = [], recRows = [];
    for (const e of state.expenses) if (syncMeta.snapMov[e.id] !== movSer(e)) movRows.push(movToRow(e));
    for (const id of delMov) if (syncMeta.snapMov[id]) movRows.push(movToRow(movFromSer(id, syncMeta.snapMov[id]), true));
    for (const r of state.recurring) if (syncMeta.snapRec[r.id] !== recSer(r)) recRows.push(recToRow(r));
    for (const id of delRec) if (syncMeta.snapRec[id]) recRows.push(recToRow(recFromSer(id, syncMeta.snapRec[id]), true));
    await pushRows('movimenti', movRows);
    await pushRows('ricorrenze', recRows);
    for (const row of movRows) { if (row.deleted) delete syncMeta.snapMov[row.id]; else syncMeta.snapMov[row.id] = movSer(rowToMov(row)); }
    for (const row of recRows) { if (row.deleted) delete syncMeta.snapRec[row.id]; else syncMeta.snapRec[row.id] = recSer(rowToRec(row)); }
    if (settingsChanged) {
      const res = await apiFetch('/rest/v1/impostazioni?on_conflict=user_id', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify([{ user_id: auth.user.id, data: settingsOf(state) }]) });
      if (res && res[0]) syncMeta.settingsAt = res[0].updated_at;
      syncMeta.snapSettings = settingsSer(state);
    }
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    saveSyncMeta();
    setSyncStatus('ok');
    if (changedUI) renderAll();
    if (manual) toast('Dati sincronizzati con il database');
  } catch (e) {
    if (e.status === 0) setSyncStatus('offline');
    else if (e.status === 401 && !auth) { setSyncStatus('off'); renderAccount(); toast('Sessione scaduta: accedi di nuovo'); }
    else setSyncStatus('err', e.status === 404 ? 'tabelle non trovate: esegui lo script SQL' : e.message);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(300); }
  }
}
function scheduleSync(delay = 1200) {
  if (!auth) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(), delay);
}
window.addEventListener('online', () => scheduleSync(200));
window.addEventListener('offline', () => { if (auth) setSyncStatus('offline'); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(300); });
setInterval(() => { if (auth && !document.hidden) syncNow(); }, 60000);

/* ---------- Avvio ---------- */
const startN = generateRecurring();
if (startN) save();
renderAll();
renderAccount();
if (auth) scheduleSync(400);
movePill(false);
requestAnimationFrame(() => movePill(false));
window.addEventListener('load', () => movePill(false));
if (startN) toast(`Registrate ${startN} ${startN === 1 ? 'voce ricorrente' : 'voci ricorrenti'}`);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const n = generateRecurring();
  if (n) { save(); renderAll(); toast(`Registrate ${n} ${n === 1 ? 'voce ricorrente' : 'voci ricorrenti'}`); }
});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
