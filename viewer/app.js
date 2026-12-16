/* Sprachspiel - offline viewer for dialogue corpora. No network, no CDN; data
   shards are .js files that register themselves so the page works from file://. Game text is
   only ever inserted with textContent / text nodes. */
(function () {
'use strict';

// ------------------------------------------------------------------ data layer
const PD = window.SprachspielData = {
  store: {},
  register(name, payload) { this.store[name] = payload; },
};
const pending = {};
function loadShard(file, name) {
  if (PD.store[name]) return Promise.resolve(PD.store[name]);
  if (pending[name]) return pending[name];
  pending[name] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'data/' + file;
    s.onload = () => PD.store[name] ? resolve(PD.store[name]) : reject(new Error('Shard did not register: ' + name));
    s.onerror = () => { delete pending[name]; reject(new Error('Failed to load data/' + file)); };
    document.head.appendChild(s);
  });
  return pending[name];
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const $ = (sel, root) => (root || document).querySelector(sel);
const fmt = (n) => Number(n).toLocaleString('en-US');

// ------------------------------------------------------------------ constants
const ACT_LABEL = { act1: 'Act 1', act2: 'Act 2', act3: 'Act 3', test: 'Test/Unclassified' };
const TYPE_LABEL = { T: 'Talk', P: 'Player choice', S: 'Script', B: 'Bank' };
const STATUS_TEXT = {
  no_table: 'Text unavailable: no string table ships for this conversation.',
  no_id: 'Text unavailable: this entry is missing from the conversation\'s string table.',
};

// ------------------------------------------------------------------ state
const S = {
  m: null, locale: 'enus', acts: new Set(['act1', 'act2', 'act3']),
  scene: -1, q: '', speaker: -1, listener: -1, any: -1, nodeId: '', convQ: '',
  types: new Set(['T', 'P', 'S', 'B']), textStatus: 'any', shape: 'any',
  hasVO: false, hasCond: false, hasScript: false, entryOnly: false,
  mode: 'nodes', limit: 300, sort: 'name', tab: 'results',
  conv: null, sel: null, view: 'read', hl: null, onlyHl: false,
};
const structs = {};        // act -> conversations[]
const convIndex = new Map(); // key -> conversation
let pickers = {};

// ------------------------------------------------------------------ extra state / helpers
Object.assign(S, { side: true, detailOpen: true, pop: null, group: 'conv', role: 'either', alsoShow: [], selLine: null, quest: null, qobj: null, statusMsg: '', scroll: {}, charFind: '', sceneFind: '', qFilter: null, dqShowAll: false });
const PAGES = ['results', 'conv', 'quests', 'corpus', 'about'];
const LANG = { enus: 'en', dede: 'de', eses: 'es', frfr: 'fr', itit: 'it', jajp: 'ja', kokr: 'ko', plpl: 'pl', ptbr: 'pt-BR', ruru: 'ru', zhch: 'zh-Hans' };
const langOf = (loc) => LANG[loc] || 'und';
const locCode = (loc) => loc.slice(0, 2).toUpperCase();
const VERSION = (window.SPRACHSPIEL_CONFIG && window.SPRACHSPIEL_CONFIG.version) || '0.0.0';
const narrow = (w) => window.matchMedia('(max-width: ' + (w || 1100) + 'px)').matches;
const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
const enc = encodeURIComponent;
function svgFrom(markup) { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstChild; }
const IC = {
  chev: '<path d="m6 9 6 6 6-6"/>', left: '<path d="m15 18-6-6 6-6"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.75" r="1.1" fill="currentColor" stroke="none"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  panelL: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/>', panelR: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
};
function ico(name, size) { return svgFrom(`<svg width="${size || 14}" height="${size || 14}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[name]}</svg>`); }
const LOGO = '<svg class="logo" width="24" height="24" viewBox="0 0 32 32" aria-hidden="true"><rect class="tile" width="32" height="32" rx="7"/><path class="stroke" d="M21 7.5H14.5a4.25 4.25 0 0 0 0 8.5h3a4.25 4.25 0 0 1 0 8.5H10" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle class="d1" cx="17.5" cy="20.25" r="2.1"/><circle class="d2" cx="14.2" cy="11.75" r="1.8"/><circle class="d3" cx="21" cy="7.5" r="1"/></svg>';
function setStatus(msg) { S.statusMsg = msg; const el = $('#status'); if (el) el.textContent = msg; const hs = $('#status-line'); if (hs) hs.textContent = msg; }
const gl = (loc) => ({ lang: langOf(loc || S.locale) });   // attrs for game text elements

// ------------------------------------------------------------------ names / text
function guidOf(idx) { return S.m.guids[idx]; }
function nameOf(idx) {
  if (idx === undefined || idx < 0) return '';
  const g = guidOf(idx);
  const n = (PD.store['names:' + S.locale] || {})[g] || (PD.store['names:enus'] || {})[g];
  if (n) return g === S.m.playerGuid ? n + ' (player)' : n;
  return 'Unknown ' + g.slice(0, 8) + '…';
}
function textFor(conv, node) {
  if (!node.tx) return { s: 'none' };
  const pick = (loc) => {
    const shard = PD.store['text:' + conv.a + ':' + loc];
    const table = shard && shard[conv.k];
    return table ? table[node.i] : undefined;
  };
  let t = pick(S.locale);
  if (t !== undefined) return { s: 'ok', t };
  if (S.locale !== 'enus') { t = pick('enus'); if (t !== undefined) return { s: 'fallback', t }; }
  return { s: node.ts || 'no_id' };
}
async function ensureTexts(acts) {
  const have = new Set(S.m.textShards);
  const jobs = [];
  for (const act of acts) for (const loc of new Set([S.locale, 'enus'])) {
    if (have.has(act + ':' + loc)) jobs.push(loadShard(`text_${act}_${loc}.js`, `text:${act}:${loc}`));
  }
  await Promise.all(jobs);
}
async function ensureNames() {
  await Promise.all([...new Set([S.locale, 'enus'])].map((l) => loadShard(`names_${l}.js`, 'names:' + l)));
}
async function ensureAct(act) {
  if (structs[act]) return;
  const convs = await loadShard(`struct_${act}.js`, 'struct:' + act);
  structs[act] = convs;
  for (const c of convs) convIndex.set(c.k, c);
}
async function ensureActs(acts) {
  await Promise.all([...acts].map(ensureAct));
  await ensureTexts(acts);
}

// ------------------------------------------------------------------ graph model
function graph(conv) {
  if (conv._g) return conv._g;
  const byId = new Map(), out = new Map(), inn = new Map(), edges = [];
  for (const n of conv.nodes) { byId.set(n.i, n); out.set(n.i, []); inn.set(n.i, []); }
  const add = (e) => { edges.push(e); out.get(e.f).push(e); inn.get(e.t).push(e); };
  for (const n of conv.nodes) {
    for (const l of n.k || []) add({ f: n.i, t: l[1], kind: 'link', ghost: !!l[2], cond: l[3] || [], q: l[4] });
    for (const c of n.ch || []) add({ f: n.i, t: c, kind: 'bank', ghost: false, cond: [] });
  }
  return (conv._g = { byId, out, inn, edges });
}
function reach(g, start, dir) {
  const seen = new Set(), stack = [start], adj = dir === 'down' ? g.out : g.inn;
  while (stack.length) {
    const id = stack.pop();
    for (const e of adj.get(id) || []) {
      const nxt = dir === 'down' ? e.t : e.f;
      if (!seen.has(nxt)) { seen.add(nxt); stack.push(nxt); }
    }
  }
  return seen;
}
function pathFromEntry(g, target) {
  const entry = g.byId.has(0) ? 0 : null;
  if (entry === null) return null;
  const prev = new Map([[entry, null]]), q = [entry];
  while (q.length) {
    const id = q.shift();
    if (id === target) break;
    for (const e of g.out.get(id) || []) if (!prev.has(e.t)) { prev.set(e.t, id); q.push(e.t); }
  }
  if (!prev.has(target)) return null;
  const path = []; for (let c = target; c !== null; c = prev.get(c)) path.unshift(c);
  return path;
}
function computeHl(conv, mode, id) {
  const g = graph(conv);
  if (mode === 'anc') return { mode, id, set: reach(g, id, 'up') };
  if (mode === 'desc') return { mode, id, set: reach(g, id, 'down') };
  if (mode === 'both') {
    const a = reach(g, id, 'up'), d = reach(g, id, 'down');
    return { mode, id, anc: a, desc: d, set: new Set([...a, ...d]) };
  }
  if (mode === 'path') {
    const p = pathFromEntry(g, id);
    return { mode, id, path: p, set: new Set(p || []), missing: !p };
  }
  return null;
}
function hlClass(id) {
  const hl = S.hl; if (!hl) return '';
  if (id === hl.id) return 'hl-self';
  if (hl.mode === 'anc' && hl.set.has(id)) return 'hl-anc';
  if (hl.mode === 'desc' && hl.set.has(id)) return 'hl-desc';
  if (hl.mode === 'both') return hl.anc.has(id) ? 'hl-anc' : hl.desc.has(id) ? 'hl-desc' : '';
  if (hl.mode === 'path' && hl.set.has(id)) return 'hl-path';
  return '';
}

// ------------------------------------------------------------------ reachability simulation
// Three-valued (1 true, 0 false, -1 unknown). Only IsGlobalValue and AlwaysFalse are evaluable;
// every other condition function (day/hour, background, checks, "has been played") is unknown.
// Components are folded left to right using each component's stored joiner (Operator 1 = OR).
const parsedCache = new WeakMap();
function parsedOf(entry) { let p = parsedCache.get(entry); if (!p) { p = JSON.parse(entry[1]); parsedCache.set(entry, p); } return p; }
function cmp(a, op, b) {
  switch (op) { case 'EqualTo': return a === b; case 'NotEqualTo': return a !== b; case 'GreaterThan': return a > b;
    case 'GreaterThanOrEqualTo': return a >= b; case 'LessThan': return a < b; case 'LessThanOrEqualTo': return a <= b; default: return null; }
}
function evalComp(c, sim) {
  let v;
  if (c.Components) { v = foldComps(c.Components, sim); if (c.Not && v !== -1) v = 1 - v; }
  else {
    const d = c.Data, name = (/\s(\w+)\(/.exec(d.FullName) || [])[1];
    if (name === 'AlwaysFalse') v = 0;
    else if (name === 'IsGlobalValue') {
      const cur = sim.vars.has(d.Parameters[0]) ? sim.vars.get(d.Parameters[0]) : (sim.unset === 'zero' ? 0 : null);
      const r = cur === null ? null : cmp(cur, d.Parameters[1], Number(d.Parameters[2]));
      v = r === null ? -1 : r ? 1 : 0;
    } else v = -1;
    if (c.Not && v !== -1) v = 1 - v;
  }
  return v;
}
function foldComps(list, sim) {
  if (!list.length) return 1;
  let acc = evalComp(list[0], sim);
  for (let i = 1; i < list.length; i++) {
    const v = evalComp(list[i], sim);
    acc = list[i].Operator === 1 ? (acc === 1 || v === 1 ? 1 : acc === -1 || v === -1 ? -1 : 0) : (acc === 0 || v === 0 ? 0 : acc === -1 || v === -1 ? -1 : 1);
  }
  return acc;
}
function evalList(entries, sim) { return entries && entries.length ? foldComps(entries.map(parsedOf), sim) : 1; }
function simVars(conv) {
  if (conv._vars) return conv._vars;
  const found = new Map();
  const walk = (cs, where) => { for (const c of cs) {
    if (c.Components) walk(c.Components, where);
    else if (/\sIsGlobalValue\(/.test(c.Data.FullName)) { const id = c.Data.Parameters[0], ops = found.get(id) || new Set(); ops.add(`${OPSYM[c.Data.Parameters[1]] || c.Data.Parameters[1]} ${c.Data.Parameters[2]}`); found.set(id, ops); } } };
  for (const n of conv.nodes) { walk((n.c || []).map(parsedOf), 'n'); for (const l of n.k || []) walk((l[3] || []).map(parsedOf), 'l'); }
  return (conv._vars = found);
}
const OPSYM = { EqualTo: '==', NotEqualTo: '!=', GreaterThan: '>', GreaterThanOrEqualTo: '>=', LessThan: '<', LessThanOrEqualTo: '<=' };
function simulate(conv, sim) {
  const g = graph(conv), best = new Map([[0, 2]]), q = [0], struct = reach(g, 0, 'down'); struct.add(0);
  while (q.length) {
    const id = q.shift(), bv = best.get(id);
    for (const e of g.out.get(id) || []) {
      const lv = evalList(e.cond, sim), nv = evalList(g.byId.get(e.t).c, sim);
      if (lv === 0 || nv === 0) continue;
      const val = Math.min(bv, lv === 1 && nv === 1 ? 2 : 1);
      if ((best.get(e.t) || 0) < val) { best.set(e.t, val); q.push(e.t); }
    }
  }
  const status = new Map(); let y = 0, m = 0, n = 0;
  for (const node of conv.nodes) {
    const b = best.get(node.i) || 0;
    if (b === 2) { status.set(node.i, 'y'); y++; } else if (b === 1) { status.set(node.i, 'm'); m++; }
    else if (struct.has(node.i)) { status.set(node.i, 'n'); n++; }
  }
  return { status, y, m, n };
}
function simClass(id) { const s = S.sim && S.sim.res && S.sim.res.status.get(id); return s ? ' sim-' + s : ''; }

// ------------------------------------------------------------------ search
function nodeMatches(conv, node, f) {
  if (!f.types.has(node.t)) return false;
  if (f.entryOnly && node.i !== 0) return false;
  if (f.nodeId !== null && node.i !== f.nodeId) return false;
  if (f.speaker >= 0 && node.s !== f.speaker) return false;
  if (f.listener >= 0 && node.l !== f.listener) return false;
  if (f.any >= 0 && node.s !== f.any && node.l !== f.any) return false;
  if (f.hasVO && !node.vo) return false;
  if (f.hasScript && !(node.se || node.sx || node.su)) return false;
  if (f.hasCond) {
    if (!(node.c && node.c.length) && !(node.k || []).some((l) => l[3] && l[3].length)) return false;
  }
  if (f.shape !== 'any') {
    const g = graph(conv), outs = g.out.get(node.i).length, ins = g.inn.get(node.i).length;
    if (f.shape === 'choice' && !(outs > 1)) return false;
    if (f.shape === 'condlink' && !g.out.get(node.i).some((e) => e.cond.length)) return false;
    if (f.shape === 'leaf' && outs !== 0) return false;
    if (f.shape === 'merge' && !(ins > 1)) return false;
    if (f.shape === 'ghost' && !g.out.get(node.i).some((e) => e.ghost)) return false;
  }
  if (f.textStatus !== 'any' || f.q) {
    const tf = textFor(conv, node);
    if (f.textStatus === 'has' && !(tf.s === 'ok' || tf.s === 'fallback')) return false;
    if (f.textStatus === 'unavailable' && !(tf.s === 'no_table' || tf.s === 'no_id')) return false;
    if (f.textStatus === 'none' && tf.s !== 'none') return false;
    if (f.textStatus === 'fallback' && tf.s !== 'fallback') return false;
    if (f.q && !(tf.t && stripTags(tf.t).toLowerCase().includes(f.q))) return false;
  }
  return true;
}
const ACT_ORDER = { act1: 0, act2: 1, act3: 2, test: 3 };
// 'name': act number, then file name A-Z. 'id': conversation GUID ascending (act + name as tiebreak).
function sortedConvs(act) {
  const key = act + ':' + S.sort;
  if (!sortedConvs.cache[key]) {
    const byName = (a, b) => a.f < b.f ? -1 : a.f > b.f ? 1 : 0;
    sortedConvs.cache[key] = [...structs[act]].sort(S.sort === 'id' ? (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : byName(a, b)) : byName);
  }
  return sortedConvs.cache[key];
}
sortedConvs.cache = {};
function convOrder(a, b) {
  if (a.a !== b.a) return ACT_ORDER[a.a] - ACT_ORDER[b.a];
  if (S.sort === 'id') return a.id < b.id ? -1 : a.id > b.id ? 1 : (a.f < b.f ? -1 : 1);
  return a.f < b.f ? -1 : a.f > b.f ? 1 : 0;
}
function runSearch() {
  const raw = S.nodeId.trim();
  const f = {
    types: S.types, entryOnly: S.entryOnly, speaker: S.speaker, listener: S.listener, any: S.any,
    hasVO: S.hasVO, hasCond: S.hasCond, hasScript: S.hasScript, shape: S.shape, textStatus: S.textStatus,
    q: S.q.trim().toLowerCase(), nodeId: raw === '' ? null : (/^-?\d+$/.test(raw) ? Number(raw) : NaN),
  };
  const cq = S.convQ.trim().toLowerCase();
  const results = [], convHits = new Map();
  let scanned = 0;
  for (const act of S.m.acts.map((a) => a.id)) {
    if (!S.acts.has(act) || !structs[act]) continue;
    for (const conv of sortedConvs(act)) {
      if (S.scene >= 0 && conv.k !== S.m.convs[S.scene].k) continue;
      if (cq && !(conv.f.includes(cq) || conv.k.includes(cq) || conv.id.includes(cq) || conv.sub.includes(cq) || conv.src.toLowerCase().includes(cq))) continue;
      if (f.speaker >= 0 && !conv.sp.includes(f.speaker)) continue;
      if (f.listener >= 0 && !conv.li.includes(f.listener)) continue;
      if (f.any >= 0 && !conv.sp.includes(f.any) && !conv.li.includes(f.any)) continue;
      if (Number.isNaN(f.nodeId)) continue;
      scanned++;
      for (const node of conv.nodes) {
        if (nodeMatches(conv, node, f)) {
          results.push({ conv, node });
          convHits.set(conv, (convHits.get(conv) || 0) + 1);
        }
      }
    }
  }
  return { results, convHits, scanned, f };
}

// ------------------------------------------------------------------ popovers (one open at a time)
const POPB = {};
function closePop() {
  S.pop = null;
  for (const el of $$('.pop')) el.remove();
  for (const b of $$('[data-pop][aria-expanded="true"]')) b.setAttribute('aria-expanded', 'false');
}
function togglePop(name, anchor, btn) {
  const was = S.pop === name;
  closePop();
  if (was) return;
  S.pop = name; anchor.append(POPB[name]()); btn.setAttribute('aria-expanded', 'true');
  const inp = $('.pop input[type=search], .pop input[type=text]', anchor); if (inp && name !== 'more') inp.focus();
}
function rebuildPop() { const el = $('.pop'); if (el && S.pop) el.replaceWith(POPB[S.pop]()); }
document.addEventListener('click', (e) => { if (S.pop && e.target.isConnected && !e.target.closest('.rel, .pop')) closePop(); });
function popBtn(name, attrs, ...kids) {
  const btn = h('button', Object.assign({ type: 'button', 'data-pop': name, 'aria-haspopup': 'true', 'aria-expanded': 'false' }, attrs), ...kids);
  const wrap = h('div', { class: 'rel' }, btn);
  btn.addEventListener('click', (e) => { e.stopPropagation(); togglePop(name, wrap, btn); });
  return { wrap, btn };
}

// ------------------------------------------------------------------ routing / pages
function currentHash() {
  if (S.tab === 'conv' && S.conv) return '#/c/' + enc(S.conv.k) + (S.sel !== null ? '/n/' + S.sel : '') + (S.view === 'graph' ? '/graph' : '');
  if (S.tab === 'quests') return '#/quests' + (S.quest ? '/' + enc(S.quest) : '');
  if (S.tab === 'corpus') return '#/corpus';
  if (S.tab === 'about') return '#/about';
  return '#/';
}
let quietUntil = 0;
function syncHash(push) {
  const hsh = currentHash();
  if (location.hash === hsh) return;
  try { (push ? history.pushState : history.replaceState).call(history, null, '', hsh); } catch (e) {
    console.warn('History API unavailable; falling back to location.hash', e);
    quietUntil = Date.now() + 400; if (push) location.hash = hsh; else location.replace(hsh);
  }
}
function setTab(tab, push) {
  const main = $('#main');
  S.scroll[S.tab] = main.scrollTop;
  S.tab = tab; closePop(); closeDrawer();
  for (const t of PAGES) $('#view-' + t).hidden = t !== tab;
  $('#fbar').hidden = tab !== 'results';
  renderNavTabs(); renderSide(); renderDetail();
  if (tab === 'quests') refreshQuests();
  if (tab === 'corpus') renderCorpus();
  if (tab === 'conv' && S.conv && S.view === 'graph' && gstate) requestAnimationFrame(() => gstate.fit());
  if (push !== false) syncHash(true);
  main.scrollTop = S.scroll[tab] || 0;
  document.title = ({ results: 'Search', conv: S.conv ? S.conv.f : 'Conversation', quests: 'Quests', corpus: 'Corpus', about: 'About' }[tab]) + ' · Sprachspiel';
}
async function route() {
  if (Date.now() < quietUntil) return;
  const hsh = location.hash;
  let m;
  if ((m = hsh.match(/^#\/c\/([^/]+)(?:\/n\/(-?\d+))?(\/graph)?/))) {
    S.view = m[3] ? 'graph' : 'read';
    await openConv(decodeURIComponent(m[1]), m[2] !== undefined ? Number(m[2]) : undefined, false);
  } else if (/^#\/quests/.test(hsh)) {
    const q = hsh.match(/^#\/quests\/(.+)/); if (q) S.quest = decodeURIComponent(q[1]);
    setTab('quests', false);
  } else if (/^#\/corpus/.test(hsh)) setTab('corpus', false);
  else if (/^#\/about/.test(hsh)) setTab('about', false);
  else setTab('results', false);
}

// ------------------------------------------------------------------ nav bar
function actShort(a) {
  const m = /^(.*?)\s*(\d+)$/.exec(a.label);
  return m ? m[2] : a.label.split('/')[0];
}
function sectionLabel() {
  for (const a of S.m.acts) { const m = /^(.*?)\s*\d+$/.exec(a.label); if (m && m[1]) return m[1]; }
  return 'Section';
}
function fillActSeg(el) {
  el.replaceChildren(...S.m.acts.map((a) => {
    const on = S.acts.has(a.id);
    return h('button', { type: 'button', 'aria-pressed': String(on), title: `${a.label} · ${fmt(a.count)} conversations`, text: actShort(a),
      onclick: async () => {
        if (on) S.acts.delete(a.id); else S.acts.add(a.id);
        syncActSegs(); refreshChips();
        if (!on) { setStatus('Loading ' + a.label + '…'); await ensureActs([a.id]); await updateStatus(); }
        changed(true); renderSide();
      } });
  }));
}
function syncActSegs() { $$('[data-actseg]').forEach(fillActSeg); }
function actSeg(cls) { const el = h('div', { class: cls, role: 'group', 'aria-label': sectionLabel(), 'data-actseg': '1' }); fillActSeg(el); return el; }

function buildNav() {
  const m = S.m;
  // corpus menu
  POPB.corpus = () => h('div', { class: 'pop', role: 'menu', 'aria-label': 'Corpus', style: 'left:0;top:40px;width:280px' },
    h('span', { class: 'cap', text: 'Corpora' }),
    h('div', { style: 'display:flex;align-items:center;gap:4px;padding-right:4px;border-radius:8px;background:var(--wash)' },
      h('a', { class: 'item', role: 'menuitemradio', 'aria-checked': 'true', href: '#/', style: 'min-height:44px;flex:1', onclick: (e) => { e.preventDefault(); closePop(); setTab('results'); } },
        h('span', { class: 'dot' }), h('span', { style: 'display:flex;flex-direction:column' }, h('span', { style: 'font-weight:500', text: m.corpus.name + ' ✓' }), h('span', { style: 'font-size:11px;color:var(--muted)', text: `${fmt(m.totals.nodes)} nodes · ${m.locales.length} languages` }))),
      h('a', { href: '#/corpus', 'aria-label': 'About this corpus and its data quality', title: 'Corpus info', class: 'ibtn', style: 'color:var(--ink2)', onclick: (e) => { e.preventDefault(); closePop(); setTab('corpus'); } }, ico('info', 18))),
    h('span', { class: 'item', style: 'color:var(--muted);pointer-events:none' }, '+ Add extracted game', h('span', { style: 'margin-left:auto;font-size:11px', text: 'soon' })));
  // language listbox
  POPB.lang = () => h('div', { class: 'pop', role: 'listbox', 'aria-label': 'Corpus language', style: 'left:0;top:40px;width:260px' },
    ...m.locales.map((l) => h('button', { type: 'button', role: 'option', class: 'item' + (l.code === S.locale ? ' sel' : ''), 'aria-selected': String(l.code === S.locale), lang: langOf(l.code), onclick: () => setLocale(l.code) },
      h('span', { style: 'flex:1', text: l.label }), h('span', { class: 'n', text: l.code }))),
    h('span', { class: 'note', text: 'Applies everywhere: lines, character names, quests and search. Missing text falls back to English, labelled.' }));
  // settings
  POPB.settings = () => {
    const pref = document.documentElement.getAttribute('data-theme-pref'), acc = document.documentElement.getAttribute('data-accent');
    const ACC = [['rotstift', 'Rotstift', '#B8401F', '#F08A6A'], ['koenigsblau', 'Königsblau', '#2B3FA8', '#95A4F0'], ['wienergruen', 'Wiener Grün', '#2F6B4F', '#7FC3A0']];
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    return h('div', { class: 'pop settings', role: 'dialog', 'aria-label': 'Settings' },
      h('span', { class: 'cap', style: 'padding:0', text: 'Theme' }),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Theme' }, ...['auto', 'light', 'dark'].map((k) => h('button', { type: 'button', 'aria-pressed': String(k === pref), text: k[0].toUpperCase() + k.slice(1), onclick: () => { applyTheme(k, null); rebuildPop(); } }))),
      h('span', { class: 'cap', style: 'padding:0', text: 'Accent' }),
      h('div', { role: 'group', 'aria-label': 'Accent colour', style: 'display:flex;flex-direction:column;gap:2px' }, ...ACC.map(([k, name, l, d]) =>
        h('button', { type: 'button', class: 'accopt', 'aria-pressed': String(k === acc), onclick: () => { applyTheme(null, k); rebuildPop(); } },
          h('span', { class: 'sw', style: 'background:' + (dark ? d : l) }), h('span', { class: 'nm', text: name }), h('span', { text: k === acc ? '✓' : '', style: 'color:var(--muted)' })))),
      h('a', { class: 'about', href: '#/about', onclick: (e) => { e.preventDefault(); closePop(); setTab('about'); } }, 'About Sprachspiel', h('span', { class: 'mono', style: 'font-size:11px;color:var(--muted)', text: 'v' + VERSION })));
  };

  const corpus = popBtn('corpus', { class: 'btn36', 'aria-label': 'Corpus' }, h('span', { class: 'dot' }), h('span', { class: 'corpus-name', text: S.m.corpus.name }), ico('chev', 12));
  const loc = () => (m.locales.find((l) => l.code === S.locale) || m.locales[0]).label;
  const lang = popBtn('lang', { class: 'btn36', id: 'lang-btn' }, ico('globe', 14), h('span', { class: 'lang-name', id: 'lang-name', text: loc() }), h('span', { text: '▾', style: 'font-size:11px' }));
  lang.btn.setAttribute('aria-label', 'Corpus language: ' + loc());
  const gear = popBtn('settings', { class: 'btn36 gear', 'aria-label': 'Settings', title: 'Settings' }, ico('gear', 15));
  const input = h('input', { id: 'qbox', type: 'search', 'aria-label': 'Search the corpus', placeholder: 'Search lines, speakers and more', autocomplete: 'off', spellcheck: 'false' });
  input.addEventListener('input', () => { applyQuery(input.value); if (S.tab !== 'results' && S.tab !== 'quests') setTab('results'); changed(); renderSide(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { if (S.tab !== 'results' && S.tab !== 'quests') setTab('results'); changed(true); input.blur(); const r = $('.rrow'); if (r && S.tab === 'results') r.focus(); } });
  const tabs = h('nav', { class: 'tabs', 'aria-label': 'Views', id: 'navtabs' });
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  const nav = h('header', { class: 'nav' },
    h('div', { class: 'l' },
      h('button', { type: 'button', class: 'btn36 menu-btn', id: 'menu-btn', 'aria-label': 'Open side panel', onclick: () => openDrawer() }, ico('menu', 16)),
      h('a', { class: 'brand', href: '#/', 'aria-label': 'Sprachspiel, search', onclick: (e) => { e.preventDefault(); setTab('results'); } }, svgFrom(LOGO), h('span', { text: 'Sprachspiel' })),
      corpus.wrap, lang.wrap),
    h('label', { class: 'field sb' }, ico('search', 16), h('span', { class: 'sr', text: 'Search the corpus' }), input, h('kbd', { text: mod })),
    h('div', { class: 'r' }, tabs, gear.wrap));
  return nav;
}
function applyQuery(raw) {
  // Syntax: free text, #<node id>, conv:<name|path|guid>
  let nodeId = '', convQ = '';
  const rest = raw.replace(/(^|\s)#(-?\d+)(?=\s|$)/g, (a, p, n) => { nodeId = n; return p; }).replace(/(^|\s)conv:(\S+)/gi, (a, p, c) => { convQ = c; return p; });
  S.q = rest.trim(); S.nodeId = nodeId; S.convQ = convQ;
}
function renderNavTabs() {
  const tabs = $('#navtabs'); if (!tabs) return;
  const defs = [['results', 'Search', '#/'], ['conv', 'Conversation', S.conv ? '#/c/' + enc(S.conv.k) : '#/'], ['quests', 'Quests', '#/quests']];
  tabs.replaceChildren(...defs.map(([k, label, href]) => h('a', { href, 'aria-current': S.tab === k ? 'page' : null, 'aria-disabled': k === 'conv' && !S.conv ? 'true' : null, text: label,
    onclick: (e) => { e.preventDefault(); if (k === 'conv') { if (S.conv) setTab('conv'); } else setTab(k); } })));
  $('#menu-btn').hidden = !hasSide();
}
function applyTheme(pref, accent) {
  const r = document.documentElement;
  if (pref) { r.setAttribute('data-theme-pref', pref); try { localStorage.setItem('ss-theme', pref); } catch (e) { /* storage unavailable */ } }
  if (accent) { r.setAttribute('data-accent', accent); try { localStorage.setItem('ss-accent', accent); } catch (e) { /* storage unavailable */ } }
  const p = r.getAttribute('data-theme-pref');
  const dark = p === 'dark' || (p === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  r.setAttribute('data-theme', dark ? 'dark' : 'light');
}
async function setLocale(code) {
  S.locale = code; closePop(); setStatus('Loading language…');
  await ensureNames(); await ensureTexts([...new Set([...S.acts, ...(S.conv ? [S.conv.a] : [])])]);
  const loc = S.m.locales.find((l) => l.code === code);
  $('#lang-name').textContent = loc.label; $('#lang-btn').setAttribute('aria-label', 'Corpus language: ' + loc.label);
  await updateStatus(); changed(true); refreshChips(); renderSide(); renderDetail();
  if (S.conv) renderConv(true);
  if (S.tab === 'quests' || QS) refreshQuests();
}

// ------------------------------------------------------------------ side nav
function hasSide() { return S.tab === 'conv' || S.tab === 'quests' || S.tab === 'corpus'; }
function openDrawer() { $('#side').classList.add('drawer'); $('#scrim').hidden = false; }
function closeDrawer() { const s_ = $('#side'); if (s_) s_.classList.remove('drawer'); const sc = $('#scrim'); if (sc) sc.hidden = true; }
function toggleSide() { if (!hasSide()) return; if (narrow(900)) { $('#side').classList.contains('drawer') ? closeDrawer() : openDrawer(); return; } S.side = !S.side; renderSide(); }
function sideItem(o) {
  return h('a', { class: 'sitem ' + (o.cls || ''), href: o.href, 'aria-current': o.cur ? 'page' : null, onclick: (e) => { e.preventDefault(); closeDrawer(); o.go && o.go(); } },
    h('span', { class: 't' }, h('span', Object.assign({}, o.tattrs), o.title), o.badge ? h('span', { class: 'b', style: o.badgeStyle, text: o.badge }) : null), o.sub ? h('span', { class: 's', text: o.sub }) : null);
}
function sideCollapseBtn(label) {
  return h('button', { type: 'button', class: 'ibtn', style: 'width:28px;height:28px', 'aria-label': 'Collapse side panel', title: 'Collapse ( [ )', onclick: () => { if (narrow(900)) closeDrawer(); else { S.side = false; renderSide(); } } }, ico('left'));
}
function renderSide() {
  const side = $('#side'); if (!side) return;
  renderNavTabs();
  if (!hasSide()) { side.hidden = true; return; }
  side.hidden = false;
  const collapsed = !S.side && !narrow(900);
  side.classList.toggle('closed', collapsed);
  if (collapsed) { side.replaceChildren(h('div', { class: 'rail' }, h('button', { type: 'button', class: 'ibtn', 'aria-label': 'Open side panel', title: 'Side panel ( [ )', onclick: () => { S.side = true; renderSide(); } }, ico('panelL', 16)))); return; }
  const scrollTop = side.scrollTop;
  let title, count = '', groups = [], showActs = true;
  if (S.tab === 'conv') {
    title = 'Conversations';
    const byAct = new Map();
    for (const c of S.m.convs) if (S.acts.has(c.a)) { if (!byAct.has(c.a)) byAct.set(c.a, []); byAct.get(c.a).push(c); }
    let total = 0;
    for (const a of S.m.acts) {
      const list = byAct.get(a.id); if (!list) continue;
      list.sort(S.sort === 'id' ? (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0) : (x, y) => (x.f < y.f ? -1 : x.f > y.f ? 1 : 0));
      total += list.length;
      groups.push([`${a.label} · ${list.length}`, list.map((c) => sideItem({ title: c.f, cls: 'mono-t', href: '#/c/' + enc(c.k), cur: S.conv && S.conv.k === c.k, go: () => openConv(c.k), badge: c.st !== 'ok' ? '○' : '', badgeStyle: 'color:var(--warn)' }))]);
    }
    count = fmt(total);
  } else if (S.tab === 'quests') {
    title = 'Quests & journal';
    if (QS) {
      const needle = S.q.trim().toLowerCase(); let total = 0;
      for (const a of S.m.acts) {
        const list = QS.filter((q) => q.a === a.id && S.acts.has(a.id) && (!needle || questMatches(q, needle))); if (!list.length) continue;
        total += list.length;
        groups.push([`${a.label} · ${list.length}`, list.map((q) => { const t = qText(q, 0), n = q.nodes.filter((x) => x.t === 'O').length;
          return sideItem({ title: t.t ? stripTags(t.t) : q.f, cls: 'ser-t', tattrs: gl(), href: '#/quests/' + enc(q.k), cur: S.quest === q.k, go: () => selectQuest(q.k), sub: `${n} objective${n === 1 ? '' : 's'} · ${q.f}` }); })]);
      }
      count = fmt(total);
    } else groups.push(['', [h('span', { class: 'hint', style: 'padding:0 10px', text: 'Loading quests…' })]]);
  } else {
    title = 'Corpus · ' + S.m.corpus.name; showActs = false;
    const unresolved = dispositionRows().length;
    groups.push(['Sections', [['overview', 'Overview'], ['interpretation', 'How data is read'], ['quality', 'Data quality', String(m_issueCount())]].map(([id, t, b]) =>
      sideItem({ title: t, href: '#' + id, cur: S.corpusSection === id, badge: b, badgeStyle: 'color:var(--warn)', go: () => { S.corpusSection = id; const el = document.getElementById('cp-' + id); if (el) el.scrollIntoView({ block: 'start' }); renderSide(); } }))]);
    groups.push(['Switch corpus', [sideItem({ title: '+ Add extracted game…', href: '#', cls: 'disabled', sub: 'soon' })]]);
  }
  const head = h('div', { class: 'side-head' }, h('span', { class: 'cap', text: title }), count ? h('span', { class: 'count', text: count }) : null, sideCollapseBtn());
  if (!groups.length && (S.tab === 'conv' || QS)) groups.push(['', [h('span', { class: 'hint', style: 'padding:0 10px', text: S.tab === 'quests' ? 'No quests match' : 'No conversations match' })]]);
  side.replaceChildren(h('nav', { 'aria-label': title }, head, showActs ? actSeg('acts') : null,
    ...groups.map(([label, items]) => h('div', { class: 'sgroup' }, label ? h('span', { class: 'cap', text: label }) : null, ...items))));
  side.scrollTop = scrollTop;
  const cur = $('[aria-current="page"]', side); if (cur && !scrollTop) cur.scrollIntoView({ block: 'center' });
}
function m_issueCount() { return S.m.dispositions.length; }

// ------------------------------------------------------------------ filter bar (Search)
const DQ_OPTS = [['any', 'Any'], ['has', 'Has text'], ['unavailable', 'Text unavailable'], ['fallback', 'Language fallback'], ['none', 'No text expected']];
const SHAPE_OPTS = [['any', 'Any'], ['choice', 'Branch point (2+ outgoing)'], ['condlink', 'Has conditional outgoing link'], ['merge', 'Merge (2+ incoming)'], ['leaf', 'Leaf (no outgoing)'], ['ghost', 'Has ghost link']];
function charIdx() { return S.speaker >= 0 ? S.speaker : S.listener >= 0 ? S.listener : S.any; }
function roleIdx(role) { return role === 'speaker' ? S.speaker : role === 'listener' ? S.listener : S.any; }
function setChar(role, idx) {
  // Speaker and Listener are independent constraints (speaker AND listener); Either replaces both.
  S.role = role;
  if (role === 'either') { S.any = idx; S.speaker = S.listener = -1; } else { S[role] = idx; S.any = -1; }
  changed(true); refreshChips();
}
function chipInfo(name) {
  const m = S.m;
  if (name === 'char') {
    if (S.speaker >= 0 && S.listener >= 0) return { text: `${nameOf(S.speaker)} → ${nameOf(S.listener)}`, on: true };
    if (S.speaker >= 0) return { text: nameOf(S.speaker), sub: ' as speaker', on: true };
    if (S.listener >= 0) return { text: nameOf(S.listener), sub: ' as listener', on: true };
    return S.any >= 0 ? { text: nameOf(S.any), on: true } : { text: 'Character' };
  }
  if (name === 'scene') return S.scene >= 0 ? { text: m.convs[S.scene].f, on: true } : { text: 'Scene' };
  if (name === 'type') { const all = S.types.size === 4 && !S.entryOnly; return all ? { text: 'Node type' } : { text: 'Node type', sub: S.entryOnly ? ' · entry only' : ` · ${S.types.size} of 4`, on: true }; }
  if (name === 'dq') return S.textStatus === 'any' ? { text: 'Data quality' } : { text: (DQ_OPTS.find((o) => o[0] === S.textStatus) || [])[1], on: true };
  const on = !!(S.convQ || S.nodeId || S.sort !== 'name' || S.shape !== 'any' || S.hasVO || S.hasCond || S.hasScript);
  return { text: '+ More', on };
}
function refreshChips() {
  for (const b of $$('#fbar [data-chip]')) {
    const info = chipInfo(b.dataset.chip);
    b.classList.toggle('on', !!info.on); b.classList.toggle('dashed', b.dataset.chip === 'more' && !info.on);
    b.replaceChildren(...[info.text, info.sub ? h('span', { class: 'dim', text: info.sub }) : null, b.dataset.chip === 'more' ? null : ' ▾'].filter(Boolean));
  }
}
function scenesInActs() {
  const opts = [];
  S.m.convs.forEach((c, i) => { if (S.acts.has(c.a)) opts.push([i, c]); });
  const byName = (a, b) => (a[1].f < b[1].f ? -1 : a[1].f > b[1].f ? 1 : 0);
  opts.sort((a, b) => ACT_ORDER[a[1].a] - ACT_ORDER[b[1].a] || (S.sort === 'id' ? (a[1].id < b[1].id ? -1 : 1) : byName(a, b)));
  return opts;
}
function buildFilterBar() {
  const m = S.m, bar = $('#fbar');
  const chipDefs = ['char', 'scene', 'type', 'dq', 'more'];
  POPB.char = () => {
    const list = h('div', { class: 'scroll' });
    const draw = () => {
      const needle = S.charFind.trim().toLowerCase(), cur = roleIdx(S.role), items = [];
      m.guids.forEach((g, i) => {
        const sc = m.speakerCounts[g] || 0, lc = m.listenerCounts[g] || 0;
        if (S.role === 'speaker' && !sc) return; if (S.role === 'listener' && !lc) return; if (S.role === 'either' && !sc && !lc) return;
        const name = nameOf(i); if (needle && !name.toLowerCase().includes(needle)) return;
        items.push([i, name, S.role === 'speaker' ? fmt(sc) : S.role === 'listener' ? fmt(lc) : `${fmt(sc)}/${fmt(lc)}`]);
      });
      items.sort((a, b) => a[1].localeCompare(b[1]));
      list.replaceChildren(h('button', { type: 'button', class: 'item' + (cur < 0 ? ' sel' : ''), onclick: () => { setChar(S.role, -1); rebuildPop(); } }, S.role === 'either' ? 'Any character' : 'Any ' + S.role),
        ...items.map(([i, name, n]) => h('button', { type: 'button', class: 'item' + (i === cur ? ' sel' : ''), onclick: () => { setChar(S.role, i); rebuildPop(); } }, h('span', { style: 'flex:1', text: name }), h('span', { class: 'n', text: n }))));
    };
    const find = h('input', { type: 'search', placeholder: `Find among ${m.guids.length} characters…`, 'aria-label': 'Find character', value: S.charFind });
    find.addEventListener('input', () => { S.charFind = find.value; draw(); });
    draw();
    return h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Character filter', style: 'left:0;top:40px;width:300px;gap:10px;padding:12px' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Role', style: 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr))' },
        ...[['either', 'Either'], ['speaker', 'Speaker'], ['listener', 'Listener']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(S.role === k), text: l, onclick: () => { S.role = k; rebuildPop(); } }))),
      h('label', { class: 'field', style: 'height:36px' }, find), list,
      h('span', { class: 'note', style: 'padding:0', text: 'Speaker and Listener combine (speaker AND listener); Either matches both roles. Counts are corpus totals. Player-choice nodes have no speaker.' }));
  };
  POPB.scene = () => {
    const list = h('div', { class: 'scroll' });
    const draw = () => {
      const needle = S.sceneFind.trim().toLowerCase();
      list.replaceChildren(h('button', { type: 'button', class: 'item' + (S.scene < 0 ? ' sel' : ''), onclick: () => { S.scene = -1; changed(true); refreshChips(); rebuildPop(); } }, 'Any scene'),
        ...scenesInActs().filter(([, c]) => !needle || c.f.includes(needle)).map(([i, c]) => h('button', { type: 'button', class: 'item' + (S.scene === i ? ' sel' : ''), onclick: () => { S.scene = i; changed(true); refreshChips(); closePop(); } }, h('span', { class: 'mono', style: 'flex:1', text: c.f }), h('span', { class: 'n', text: fmt(c.n) }))));
    };
    const find = h('input', { type: 'search', placeholder: 'Find a scene…', 'aria-label': 'Find scene', value: S.sceneFind });
    find.addEventListener('input', () => { S.sceneFind = find.value; draw(); });
    draw();
    return h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Scene filter', style: 'left:0;top:40px;width:300px;gap:10px;padding:12px' },
      h('label', { class: 'field' }, find), list, h('span', { class: 'note', style: 'padding:0', text: 'A scene is one conversation file; the list follows the checked acts. Node counts on the right.' }));
  };
  POPB.type = () => h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Node type filter', style: 'left:0;top:40px;width:260px' },
    h('span', { class: 'cap', text: 'Node type' }),
    ...['T', 'P', 'S', 'B'].map((t) => h('label', { class: 'item' }, h('input', { type: 'checkbox', checked: S.types.has(t), onchange: (e) => { if (e.target.checked) S.types.add(t); else S.types.delete(t); changed(true); refreshChips(); } }), TYPE_LABEL[t])),
    h('label', { class: 'item' }, h('input', { type: 'checkbox', checked: S.entryOnly, onchange: (e) => { S.entryOnly = e.target.checked; changed(true); refreshChips(); } }), 'Entry nodes only (ID 0)'));
  POPB.dq = () => h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Data quality filter', style: 'left:0;top:40px;width:260px' },
    h('span', { class: 'cap', text: 'Text status' }),
    ...DQ_OPTS.map(([k, l]) => h('button', { type: 'button', class: 'item' + (S.textStatus === k ? ' sel' : ''), onclick: () => { S.textStatus = k; changed(true); refreshChips(); rebuildPop(); } }, h('span', { style: 'flex:1', text: l }), S.textStatus === k ? '✓' : '')),
    h('span', { class: 'note', text: 'Fallback and unavailable text are always labelled in the results; this filter only narrows them.' }));
  POPB.more = () => {
    const txt = (label, key, ph, mono) => h('label', { style: 'display:flex;flex-direction:column;gap:4px;padding:0 6px' }, h('span', { class: 'cap', style: 'padding:0', text: label }),
      h('span', { class: 'field' }, h('input', { type: 'text', value: S[key], placeholder: ph, 'aria-label': label, style: mono ? 'font-family:var(--f-mono)' : '', oninput: (e) => { S[key] = e.target.value; changed(); refreshChips(); syncQbox(); } })));
    const sel = (label, key, opts) => h('label', { style: 'display:flex;flex-direction:column;gap:4px;padding:0 6px' }, h('span', { class: 'cap', style: 'padding:0', text: label }),
      h('span', { class: 'field' }, h('select', { 'aria-label': label, onchange: (e) => { S[key] = e.target.value; if (key === 'sort') { sortedConvs.cache = {}; renderSide(); } changed(true); refreshChips(); } }, ...opts.map(([v, t]) => h('option', { value: v, text: t, selected: S[key] === v })))));
    return h('div', { class: 'pop', role: 'dialog', 'aria-label': 'More filters', style: 'left:0;top:40px;width:300px;gap:12px;padding:12px' },
      txt('Conversation / source file', 'convQ', 'Name, path or GUID…'), txt('Node ID', 'nodeId', 'e.g. 12 (0 = entry)', true),
      sel('Conversation order', 'sort', [['name', 'Act, then A–Z'], ['id', 'Conversation ID (GUID)']]),
      sel('Branch shape', 'shape', SHAPE_OPTS),
      h('div', { style: 'display:flex;flex-direction:column' }, h('span', { class: 'cap', text: 'Properties' }),
        ...[['hasVO', 'Has voice-over'], ['hasCond', 'Has conditions'], ['hasScript', 'Has scripts']].map(([k, l]) => h('label', { class: 'item' }, h('input', { type: 'checkbox', checked: S[k], onchange: (e) => { S[k] = e.target.checked; changed(true); refreshChips(); } }), l))),
      h('span', { class: 'note', style: 'padding:0', text: 'Ancestors, descendants and paths are explored per conversation (Conversation tab). Within a conversation, nodes stay in source order.' }));
  };
  const chips = chipDefs.map((name) => { const { wrap, btn } = popBtn(name, { class: 'chip', 'data-chip': name }); return wrap; });
  bar.replaceChildren(h('span', { class: 'lbl', title: 'Label and values come from the corpus manifest', text: sectionLabel() }), actSeg('seg'), ...chips,
    h('button', { type: 'button', class: 'link-btn', text: 'Clear', onclick: resetFilters }));
  refreshChips();
}
function syncQbox() { const q = $('#qbox'); if (!q) return; if (document.activeElement === q) return; q.value = [S.q, S.nodeId ? '#' + S.nodeId : '', S.convQ ? 'conv:' + S.convQ : ''].filter(Boolean).join(' '); }
function resetFilters() {
  Object.assign(S, { scene: -1, q: '', speaker: -1, listener: -1, any: -1, nodeId: '', convQ: '', types: new Set(['T', 'P', 'S', 'B']), textStatus: 'any', shape: 'any', hasVO: false, hasCond: false, hasScript: false, entryOnly: false, sort: 'name', role: 'either', charFind: '', sceneFind: '' });
  S.acts = new Set(S.m.acts.filter((a) => /\d/.test(a.label)).map((a) => a.id));
  sortedConvs.cache = {}; closePop(); const q = $('#qbox'); if (q) q.value = '';
  (async () => { await ensureActs(S.acts); await updateStatus(); syncActSegs(); refreshChips(); changed(true); renderSide(); })();
}
let debounce;
function changed(immediate) {
  clearTimeout(debounce);
  const go = () => { S.limit = 300; renderResults(); if (S.tab === 'quests') { renderQuests(); renderSide(); } };
  if (immediate) go(); else debounce = setTimeout(go, 160);
}

// ------------------------------------------------------------------ game markup
// Pentiment text carries inline tags: <red|blue|green|xg|i|whisper|shake|frantic>...</...>,
// <link=target>...</link>, and a bare <dt>/<dr> that separates source-language text from its
// translation. Localized builds also use <必死> (= frantic) and <シェイク> (= shake). Everything is
// built from text nodes and spans: no HTML parsing, so game text can never inject markup.
const TAG_ALIAS = { '必死': 'frantic', 'シェイク': 'shake' };
const TAG_CLASS = new Set(['red', 'blue', 'green', 'xg', 'i', 'whisper', 'shake', 'frantic', 'link']);
const TAG_RE = /<(\/?)([^<>]*)>/g;
function stripTags(text) {
  // Mirror renderMarkup: only known tags vanish; unknown ones stay visible and searchable.
  return text.replace(TAG_RE, (all, close, body) => {
    const eq = body.indexOf('='), raw = (eq >= 0 ? body.slice(0, eq) : body).trim(), name = TAG_ALIAS[raw] || raw;
    return TAG_CLASS.has(name) || name === 'dt' || name === 'dr' ? '' : all;
  });
}
function cutRaw(text, max) {
  if (text.length <= max) return text;
  let t = text.slice(0, max);
  if (t.lastIndexOf('<') > t.lastIndexOf('>')) t = t.slice(0, t.lastIndexOf('<'));
  return t + '…';
}
function renderMarkup(text, q) {
  const root = document.createDocumentFragment();
  const stack = [{ name: null, el: root }];
  const top = () => stack[stack.length - 1].el;
  const emit = (str) => { if (str) top().append(q ? highlighted(str, q) : document.createTextNode(str)); };
  let last = 0, m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(text))) {
    emit(text.slice(last, m.index)); last = TAG_RE.lastIndex;
    const closing = m[1] === '/', body = m[2].trim();
    const eq = body.indexOf('=');
    const raw = (eq >= 0 ? body.slice(0, eq) : body).trim(), name = TAG_ALIAS[raw] || raw, arg = eq >= 0 ? body.slice(eq + 1) : null;
    if (closing) {
      if (!TAG_CLASS.has(name) && name !== 'dt' && name !== 'dr') { emit(m[0]); continue; } // unknown tag: keep literal
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === name) { stack.length = i; break; }
    } else if (name === 'dt' || name === 'dr') {
      top().append(document.createElement('br'));
      const el = h('span', { class: 'mk-dt', title: 'Translation of the line above' });
      top().append(el); stack.push({ name, el });
    } else if (TAG_CLASS.has(name)) {
      const el = h('span', { class: 'mk-' + name, title: name === 'link' && arg ? 'Glossary: ' + arg : null });
      top().append(el); stack.push({ name, el });
    } else {
      emit(m[0]); // not a known tag: show it literally rather than hide game text
    }
  }
  emit(text.slice(last));
  return root;
}

// ------------------------------------------------------------------ results view
function highlighted(text, q) {
  if (!q) return document.createTextNode(text);
  const frag = document.createDocumentFragment(), lower = text.toLowerCase();
  let i = 0;
  for (;;) {
    const j = lower.indexOf(q, i);
    if (j < 0) break;
    frag.append(text.slice(i, j), h('mark', { text: text.slice(j, j + q.length) }));
    i = j + q.length;
  }
  frag.append(text.slice(i));
  return frag;
}

// ------------------------------------------------------------------ results view
function statusFlag(tf) {
  if (tf.s === 'fallback') return 'Fallback: English';
  if (tf.s === 'no_table' || tf.s === 'no_id') return 'Text unavailable';
  return '';
}
function whoOf(conv, node) { return node.s !== undefined ? nameOf(node.s) + (node.l !== undefined ? ' → ' + nameOf(node.l) : '') : (node.t === 'P' ? 'Player choice' : TYPE_LABEL[node.t]); }
// ------------------------------------------------------------------ empty search results (board 11)
function withState(ov, fn) {
  const keys = Object.keys(ov), saved = {};
  for (const k of keys) saved[k] = S[k];
  Object.assign(S, ov);
  try { return fn(); } finally { Object.assign(S, saved); }
}
const countFor = (ov) => withState(ov, () => runSearch().results.length);
const defaultActs = () => new Set(S.m.acts.filter((a) => /\d/.test(a.label)).map((a) => a.id));
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
function activeFilters() {
  const out = [], def = defaultActs();
  if (S.acts.size !== def.size || [...def].some((a) => !S.acts.has(a))) out.push({ key: 'acts', place: true, label: [...S.acts].map((a) => ACT_LABEL[a] || a).join(', ') || 'No act', patch: { acts: def } });
  if (S.scene >= 0) out.push({ key: 'scene', place: true, label: S.m.convs[S.scene].f, patch: { scene: -1 } });
  if (S.speaker >= 0 || S.listener >= 0 || S.any >= 0) {
    let label, phrase;
    if (S.speaker >= 0 && S.listener >= 0) { label = `${nameOf(S.speaker)} → ${nameOf(S.listener)}`; phrase = `have ${nameOf(S.speaker)} as speaker and ${nameOf(S.listener)} as listener`; }
    else if (S.speaker >= 0) { label = `${nameOf(S.speaker)} as speaker`; phrase = `have ${label}`; }
    else if (S.listener >= 0) { label = `${nameOf(S.listener)} as listener`; phrase = `have ${label}`; }
    else { label = nameOf(S.any); phrase = `involve ${label}`; }
    out.push({ key: 'char', phrase, label, patch: { speaker: -1, listener: -1, any: -1 } });
  }
  if (S.convQ.trim()) out.push({ key: 'conv', label: 'conv:' + S.convQ.trim(), patch: { convQ: '' } });
  if (S.nodeId.trim()) out.push({ key: 'node', label: '#' + S.nodeId.trim(), patch: { nodeId: '' } });
  if (!(S.types.size === 4 && !S.entryOnly)) out.push({ key: 'type', label: S.entryOnly ? 'Entry node only' : [...S.types].map((t) => TYPE_LABEL[t]).join(' / ') || 'No node type', patch: { types: new Set(['T', 'P', 'S', 'B']), entryOnly: false } });
  if (S.textStatus !== 'any') out.push({ key: 'dq', label: (DQ_OPTS.find((o) => o[0] === S.textStatus) || [])[1], patch: { textStatus: 'any' } });
  if (S.shape !== 'any') out.push({ key: 'shape', label: (SHAPE_OPTS.find((o) => o[0] === S.shape) || [])[1], patch: { shape: 'any' } });
  if (S.hasVO) out.push({ key: 'vo', label: 'Has voice-over', patch: { hasVO: false } });
  if (S.hasCond) out.push({ key: 'cond', label: 'Has conditions', patch: { hasCond: false } });
  if (S.hasScript) out.push({ key: 'script', label: 'Has scripts', patch: { hasScript: false } });
  return out;
}
// A patch is only counted when every act it would bring back is loaded; otherwise the count would be a guess.
const patchLoaded = (p) => !p.acts || [...p.acts].every((a) => structs[a]);
function applyPatch(patch) {
  Object.assign(S, patch);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  sortedConvs.cache = {}; syncActSegs(); refreshChips(); syncQbox(); changed(true); renderSide();
}
// Optimal-string-alignment distance (adjacent swaps count as one edit).
function editDist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = null, p1 = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let lo = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p1[j] + 1, cur[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (p2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      cur[j] = v; if (v < lo) lo = v;
    }
    if (lo > max) return max + 1;
    p2 = p1; p1 = cur;
  }
  return p1[b.length];
}
const tokCache = { key: '', map: null };
function corpusTokens() {
  const acts = Object.keys(structs).sort(), key = S.locale + '|' + acts.join();
  if (tokCache.key === key) return tokCache.map;
  const map = new Map(), re = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
  for (const act of acts) for (const conv of structs[act]) for (const node of conv.nodes) {
    const tf = textFor(conv, node); if (tf.s !== 'ok') continue;
    for (const w of stripTags(tf.t).toLowerCase().match(re) || []) map.set(w, (map.get(w) || 0) + 1);
  }
  tokCache.key = key; tokCache.map = map; return map;
}
function closestSpelling(q) {
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(q)) return null;   // no word boundaries to compare
  const map = corpusTokens(), words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let changed_ = false;
  const fixed = words.map((w) => {
    const max = w.length <= 2 ? 0 : w.length <= 5 ? 1 : 2;
    if (!max) return w;
    for (const t of map.keys()) if (t.includes(w)) return w;      // search is substring-based: the word already matches something
    let best = null, bd = max + 1, bf = 0;
    for (const [t, n] of map) {
      const d = editDist(w, t, max);
      if (d < bd || (d === bd && d <= max && n > bf)) { best = t; bd = d; bf = n; }
    }
    if (best && bd <= max) { changed_ = true; return best; }
    return w;
  });
  return changed_ ? fixed.join(' ') : null;
}
let emptyTok = 0;
function emptyState(loaded) {
  const tok = ++emptyTok;
  if (!loaded) return h('div', { class: 'empty2' }, h('p', { class: 'eh', text: 'No act is selected.' }), h('p', { class: 'es', text: 'Choose an act above to search its lines.' }));
  const q = S.q.trim(), filters = activeFilters(), loc = S.m.locales.find((l) => l.code === S.locale) || S.m.locales[0];
  const all = Object.assign({}, ...filters.map((f) => f.patch));
  // Headline
  let head;
  if (q && filters.length) head = `No lines match “${q}” with these filters.`;
  else if (q) head = `No ${loc.label} lines contain “${q}”.`;
  else {
    const place = filters.filter((f) => f.place).map((f) => 'in ' + f.label), rest = filters.filter((f) => !f.place).map((f) => f.phrase || `match “${f.label}”`);
    head = 'No lines' + (place.length ? ' ' + place.join(' and ') : '') + (rest.length ? ' ' + rest.join(' and ') : '') + '.';
    if (!place.length && !rest.length) head = 'No lines match.';
  }
  // Candidate actions, in the board's order: strongest removal, spelling, other language, then the remaining removals.
  const removals = [];
  for (const f of filters) {
    if (!patchLoaded(f.patch)) continue;
    const n = countFor(f.patch); if (n > 0) removals.push({ n, label: `Remove ${f.label}`, patch: f.patch, filter: true });
  }
  if (S.speaker >= 0 !== S.listener >= 0 && S.any < 0) {
    const idx = S.speaker >= 0 ? S.speaker : S.listener, patch = { speaker: -1, listener: -1, any: idx }, n = countFor(patch);
    if (n > 0) removals.push({ n, label: `${nameOf(idx)} as either`, patch, filter: true });
  }
  removals.sort((a, b) => b.n - a.n);
  if (!removals.length && filters.length > 1 && patchLoaded(all)) { const n = countFor(all); if (n > 0) removals.push({ n, label: `Clear ${filters.length} filters`, patch: all, filter: true }); }
  const fix = q ? closestSpelling(q) : null;
  let spell = null;
  if (fix) { const n = countFor({ q: fix }); if (n > 0) spell = { n, label: `Search “${fix}” instead`, spell: true, run: () => { S.q = fix; applyPatch({}); } }; }
  let lang = null, langDone = !q, noOther = false;
  let clearAllN = null;
  if (q && filters.length && patchLoaded(all)) clearAllN = countFor(all);
  const sub = h('p', { class: 'es' }), row = h('div', { class: 'eacts' });
  const draw = () => {
    const first = removals.slice(0, 1), rest = removals.slice(1);
    const acts = [...first, ...(spell ? [spell] : []), ...(lang ? [lang] : []), ...rest].slice(0, 2);
    row.replaceChildren(...acts.map((a, i) => h('button', { type: 'button', class: 'btn' + (a.filter && i === 0 ? ' on' : ''),
      text: a.lang ? a.label : `${a.label} · ${plural(a.n, 'line', 'lines')}`, onclick: a.run || (() => applyPatch(a.patch)) })));
    row.hidden = !acts.length;
    let t;
    if (q && filters.length) t = clearAllN === null ? '' : clearAllN > 0 ? `Without the filters there ${clearAllN === 1 ? 'is 1 match' : 'are ' + fmt(clearAllN) + ' matches'}.` : `“${q}” has no match even without the filters.`;
    else if (q) t = `Search looks in the corpus language you chose (${loc.label}).`;
    else t = acts.length ? (acts.length > 1 ? 'These filters exclude every line. Each suggestion below shows how many lines it would bring back.' : 'These filters exclude every line. The suggestion below shows how many lines it would bring back.') : 'These filters exclude every line.';
    if (spell) t += ` “${spell.label.slice(8, -9)}” is the closest word in this corpus.`;
    if (q && lang) t += ' The word does appear in another language.';
    else if (q && langDone && noOther && !filters.length && !spell) t += ' It does not appear in the other languages either.';
    sub.textContent = t.trim(); sub.hidden = !t.trim();
  };
  draw();
  if (q) (async () => {
    const others = S.m.locales.filter((l) => l.code !== S.locale), have = new Set(S.m.textShards), acts = Object.keys(structs);
    try { await Promise.all(others.flatMap((l) => acts.filter((a) => have.has(a + ':' + l.code)).map((a) => loadShard(`text_${a}_${l.code}.js`, `text:${a}:${l.code}`)))); } catch (e) { console.warn('Other-language search unavailable', e); }
    if (tok !== emptyTok) return;
    let best = null;
    for (const l of others) {
      const n = withState({ locale: l.code }, () => runSearch().results.filter((r) => textFor(r.conv, r.node).s === 'ok').length);
      if (n > 0 && (!best || n > best.n)) best = { n, l };
    }
    langDone = true; noOther = !best;
    if (best) lang = { n: best.n, lang: true, label: `Show ${plural(best.n, 'match', 'matches')} in ${best.l.label}`, run: () => setLocale(best.l.code) };
    draw();
  })();
  return h('div', { class: 'empty2' }, h('p', { class: 'eh', text: head }), sub, row);
}
function renderResults() {
  const view = $('#view-results');
  const { results, convHits, scanned, f } = runSearch();
  const loaded = [...S.acts].filter((a) => structs[a]).length;
  const modeSeg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Show' }, ...[['nodes', 'Lines'], ['convs', 'Conversations']].map(([k, l]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(S.mode === k), text: l, onclick: () => { S.mode = k; renderResults(); } })));
  const grpSeg = S.mode === 'nodes' ? h('div', { class: 'grp' }, h('span', { id: 'grp-l', text: 'Group by' }), h('div', { class: 'seg', role: 'radiogroup', 'aria-labelledby': 'grp-l' },
    ...[['conv', 'Conversation'], ['speaker', 'Speaker'], ['none', 'None']].map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(S.group === k), text: l, onclick: () => { S.group = k; renderResults(); } })))) : null;
  const count = S.mode === 'nodes' ? results.length : convHits.size;
  const head = h('div', { class: 'rhead' },
    h('h1', null, `${fmt(results.length)} nodes `, h('span', { text: `in ${fmt(convHits.size)} of ${fmt(scanned)} conversations scanned` + (loaded === 0 ? ' (choose an act)' : '') })),
    h('span', { class: 'hint', id: 'status-line', text: S.statusMsg }), h('div', { class: 'sp' }), modeSeg, grpSeg);
  const list = h('ol', { class: 'results', 'aria-label': 'Results' });
  if (S.mode === 'nodes') {
    const shown = results.slice(0, S.limit);
    if (S.group === 'none') for (const { conv, node } of shown) list.append(h('li', null, resultRow(conv, node, f.q, true)));
    else {
      const groups = new Map();
      for (const r of shown) { const key = S.group === 'conv' ? r.conv.k : (r.node.s !== undefined ? nameOf(r.node.s) : (r.node.t === 'P' ? 'Player choice' : '(no speaker)')); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
      for (const [key, items] of groups) {
        const conv0 = items[0].conv;
        const total = S.group === 'conv' ? convHits.get(conv0) : items.length;
        list.append(h('li', { class: 'rgroup' }, S.group === 'conv' ? h('a', { class: 'mono', href: '#/c/' + enc(conv0.k), onclick: (e) => { e.preventDefault(); openConv(conv0.k); }, text: conv0.f }) : h('span', { style: 'font-weight:500', text: key }),
          h('span', { class: 'c', text: `${fmt(total)} ${total === 1 ? 'line' : 'lines'}` + (S.group === 'speaker' && count > S.limit ? ' shown' : '') }),
          S.group === 'conv' && conv0.st !== 'ok' ? h('span', { class: 'badge warn', text: conv0.st === 'no_table' ? 'no string table' : 'no text nodes' }) : null));
        for (const { conv, node } of items) list.append(h('li', null, resultRow(conv, node, f.q, S.group !== 'conv')));
      }
    }
  } else {
    const rows = [...convHits.entries()].sort((a, b) => convOrder(a[0], b[0])).slice(0, S.limit);
    for (const [conv, c] of rows) {
      list.append(h('li', null, h('button', { type: 'button', class: 'crow', onclick: () => openConv(conv.k) },
        h('span', { class: 'badge', text: ACT_LABEL[conv.a] }), h('span', { class: 'name', text: conv.f }),
        h('span', { class: 'sub', text: `${fmt(c)} matching of ${fmt(conv.n)} nodes${conv.sub ? ' · ' + conv.sub : ''}` }),
        conv.st !== 'ok' ? h('span', { class: 'badge warn', text: conv.st === 'no_table' ? 'no string table' : 'no text nodes' }) : null,
        conv.rel ? h('span', { class: 'badge warn', title: 'Shares its conversation ID with ' + conv.rel.dup.map((d) => d.f).join(', '), text: 'shared ID' }) : null,
        conv.disp && DISP_LABEL[conv.disp] ? h('span', { class: 'badge', text: DISP_LABEL[conv.disp] }) : null)));
    }
  }
  const more = count > S.limit ? h('div', { class: 'pager' }, h('button', { type: 'button', class: 'btn', text: `Show ${Math.min(300, count - S.limit)} more (${fmt(count - S.limit)} remaining)`, onclick: () => { S.limit += 300; renderResults(); } })) : null;
  const scroll = $('#main').scrollTop;
  view.replaceChildren(...[head, results.length ? list : emptyState(loaded), more].filter(Boolean));
  if (S.tab === 'results') $('#main').scrollTop = scroll;
  paintLine();
}
function resultRow(conv, node, q, showConv) {
  const tf = textFor(conv, node);
  const tx = tf.t ? h('span', Object.assign({ class: 'tx' }, gl()), renderMarkup(cutRaw(tf.t, 360), q))
    : h('span', { class: 'tx none', text: STATUS_TEXT[tf.s] || (node.i === 0 ? 'Entry node (no text)' : node.t === 'S' ? 'Script node' : node.t === 'B' ? 'Bank node' : '(no text)') });
  const flag = statusFlag(tf);
  return h('button', { type: 'button', class: 'rrow', 'data-k': conv.k, 'data-i': node.i, onclick: () => selectLine(conv.k, node.i), ondblclick: () => openConv(conv.k, node.i),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); openConv(conv.k, node.i); } } },
    tx, h('span', { class: 'meta' }, h('span', { text: whoOf(conv, node) }), showConv ? h('span', { class: 'id', text: conv.f }) : null,
      h('span', { class: 'id', title: conv.src, text: `#${node.i}${node.i === 0 ? ' entry' : ''}` }), node.t !== 'T' ? h('span', { text: TYPE_LABEL[node.t] }) : null,
      flag ? h('span', { class: 'flag', text: flag }) : null));
}
function selectLine(k, i, focus) {
  S.selLine = { k, i }; if (narrow()) S.detailOpen = true;
  paintLine(); renderDetail();
  if (focus) { const r = $(`.rrow[data-k="${CSS.escape(k)}"][data-i="${i}"]`); if (r) { r.focus({ preventScroll: true }); r.scrollIntoView({ block: 'nearest' }); } }
}
function paintLine() {
  for (const r of $$('.rrow')) r.classList.toggle('sel', !!S.selLine && r.dataset.k === S.selLine.k && Number(r.dataset.i) === S.selLine.i);
}

// ------------------------------------------------------------------ conversation view
function isDeepBranch(depth) { return depth > (window.matchMedia('(max-width: 900px)').matches ? 4 : 10); }
function typeBadge(node) { return h('span', { class: 'badge t-' + node.t, text: TYPE_LABEL[node.t] || node.ty || '?' }); }
function whoText(node) {
  if (node.s !== undefined) return nameOf(node.s) + (node.l !== undefined ? ' → ' + nameOf(node.l) : '');
  return node.t === 'P' ? 'Player' : '';
}

// ------------------------------------------------------------------ conversation: reader
function makeCard(conv, node) {
  const tf = textFor(conv, node), id = node.i;
  const head = h('div', { class: 'head' });
  if (id === 0) head.append(h('span', { class: 'who', text: 'Entry' }), h('b', { text: '#0' }));
  else {
    head.append(h('span', { class: 'who', text: whoText(node) || TYPE_LABEL[node.t] }), h('b', { text: '#' + id + (node.t === 'P' ? ' · player choice' : '') }));
    if (node.t === 'S' || node.t === 'B') head.append(typeBadge(node));
  }
  if (node.vo) head.append(h('span', { class: 'badge', text: 'VO' }));
  if (tf.s === 'fallback') head.append(h('span', { class: 'badge warn', title: 'Selected language unavailable for this entry', text: '◐ Fallback: English' }));
  const body = tf.t ? h('p', Object.assign({ class: 'body gt' }, gl()), renderMarkup(tf.t)) : (STATUS_TEXT[tf.s] ? h('p', { class: 'body none', text: '○ ' + STATUS_TEXT[tf.s] }) : null);
  const kids = [head, body];
  for (const loc of S.alsoShow) {
    if (loc === S.locale) continue;
    const t = pickLoc(conv, node, loc);
    if (!node.tx) continue;
    kids.push(h('p', Object.assign({ class: 'tr' }, gl(loc)), h('span', { class: 'code', text: locCode(loc) }), t !== undefined ? renderMarkup(t) : h('em', { style: 'font-style:normal;color:var(--warn)', text: '○ Text unavailable in this language' })));
  }
  const xs = h('div', { class: 'xs' });
  if (node.c && node.c.length) xs.append(h('span', { class: 'badge', title: node.c.map((c) => c[0]).join('\n'), text: `◆ ${node.c.length} node condition${node.c.length > 1 ? 's' : ''}` }));
  const sc = (node.se || []).length + (node.sx || []).length + (node.su || []).length;
  if (sc) xs.append(h('span', { class: 'badge', title: [...(node.se || []), ...(node.sx || []), ...(node.su || [])].map((x) => x[0]).join('\n'), text: `⚙ ${sc} script${sc > 1 ? 's' : ''}` }));
  if (xs.children.length) kids.push(xs);
  return h('div', { class: 'card ' + node.t + (id === 0 ? ' entry' : ''), 'data-t': node.t, 'data-id': id, 'data-entry': id === 0 ? '1' : null, tabindex: 0, onclick: () => selectNode(id), onkeydown: (e) => { if (e.key === 'Enter') selectNode(id); } }, ...kids);
}
function pickLoc(conv, node, loc) { const shard = PD.store['text:' + conv.a + ':' + loc]; const table = shard && shard[conv.k]; return table ? table[node.i] : undefined; }
function edgeEl(e) {
  const chips = [];
  if (e.kind === 'bank') chips.push(h('span', { class: 'cond', text: 'bank child' }));
  if (e.ghost) chips.push(h('span', { class: 'cond', title: 'PointsToGhost link', text: '↩ ghost link' }));
  for (const c of e.cond) chips.push(h('span', { class: 'cond', title: c[0], text: 'if ' + c[0] }));
  if (e.q !== undefined) chips.push(h('span', { class: 'cond', text: 'question display ' + e.q }));
  return chips.length ? h('div', { class: 'edge' }, '↳', chips) : null;
}
function setCollapsed(kids, tgl, n, collapsed) { kids.hidden = collapsed; tgl.textContent = collapsed ? '▸ ' + n : '▾'; tgl.setAttribute('aria-expanded', String(!collapsed)); tgl.setAttribute('aria-label', (collapsed ? 'Expand ' : 'Collapse ') + n + (n === 1 ? ' branch' : ' branches')); }
function renderRead(conv, box, els) {
  const g = graph(conv), seen = new Set();
  const flat = S.onlyHl && S.hl;
  if (flat) {
    for (const n of conv.nodes) if (S.hl.set.has(n.i) || n.i === S.hl.id) {
      const c = makeCard(conv, n); els.set(n.i, c); box.append(h('div', { class: 'node' }, c));
    }
    if (!box.children.length) box.append(h('div', { class: 'empty', text: 'No nodes in the highlighted set.' }));
    return;
  }
  const build = (id, via, depth) => {
    const wrap = h('div', { class: 'node' });
    const eEl = via ? edgeEl(via) : null; if (eEl) wrap.append(eEl);
    const node = g.byId.get(id);
    if (seen.has(id)) {
      wrap.append(h('a', { class: 'ref', href: '#', tabindex: 0, text: `↪ node #${id} (shown above)`, onclick: (e) => { e.preventDefault(); selectNode(id); } }));
      return wrap;
    }
    seen.add(id);
    const card = makeCard(conv, node); els.set(id, card); wrap.append(card);
    const outs = g.out.get(id);
    if (outs.length) {
      // A single continuation is a linear chain: keep it flush. Only real branch points indent.
      const chain = outs.length === 1;
      const kids = h('div', { class: chain ? 'chain' : 'kids' + (isDeepBranch(depth) ? ' deep' : '') });
      if (!chain) {
        const tgl = h('button', { type: 'button', class: 'tgl', title: 'Collapse / expand branches', onclick: (ev) => { ev.stopPropagation(); setCollapsed(kids, tgl, outs.length, !kids.hidden); } });
        setCollapsed(kids, tgl, outs.length, false); card.firstChild.append(tgl);
        kids.__tgl = tgl; kids.__n = outs.length;
      }
      for (const e of outs) kids.append(build(e.t, e, chain ? depth : depth + 1));
      wrap.append(kids);
    }
    return wrap;
  };
  if (g.byId.has(0)) box.append(build(0, null, 0));
  const rest = conv.nodes.filter((n) => !seen.has(n.i));
  if (rest.length) {
    const sec = h('details', { class: 'unreach' }, h('summary', { text: `Not reachable from the entry node (${rest.length})` }));
    for (const n of rest) { if (seen.has(n.i)) continue; sec.append(build(n.i, null, 0)); }
    if (rest.some((n) => S.sel === n.i)) sec.open = true;
    box.append(sec);
  }
}

// ---- layered graph
function layoutGraph(conv) {
  if (conv._layout) return conv._layout;
  const g = graph(conv);
  const color = new Map(), back = new Set(), disc = [];
  const dfs = (start) => {
    const st = [[start, 0]]; color.set(start, 1); disc.push(start);
    while (st.length) {
      const top = st[st.length - 1], outs = g.out.get(top[0]);
      if (top[1] < outs.length) {
        const e = outs[top[1]++], c = color.get(e.t) || 0;
        if (c === 1) back.add(e); else if (c === 0) { color.set(e.t, 1); disc.push(e.t); st.push([e.t, 0]); }
      } else { color.set(top[0], 2); st.pop(); }
    }
  };
  if (g.byId.has(0)) dfs(0);
  for (const n of conv.nodes) if (!color.has(n.i)) dfs(n.i);
  const discIdx = new Map(disc.map((id, i) => [id, i]));
  const indeg = new Map(conv.nodes.map((n) => [n.i, 0]));
  for (const e of g.edges) if (!back.has(e)) indeg.set(e.t, indeg.get(e.t) + 1);
  const layer = new Map(), queue = disc.filter((id) => indeg.get(id) === 0);
  for (const id of queue) layer.set(id, 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const id = queue[qi];
    for (const e of g.out.get(id)) {
      if (back.has(e)) continue;
      layer.set(e.t, Math.max(layer.get(e.t) || 0, layer.get(id) + 1));
      indeg.set(e.t, indeg.get(e.t) - 1);
      if (indeg.get(e.t) === 0) queue.push(e.t);
    }
  }
  for (const n of conv.nodes) if (!layer.has(n.i)) layer.set(n.i, 0);
  const maxL = Math.max(...layer.values());
  const cols = Array.from({ length: maxL + 1 }, () => []);
  for (const id of disc) cols[layer.get(id)].push(id);
  const pos = new Map();
  const index = () => cols.forEach((c) => c.forEach((id, i) => pos.set(id, i)));
  index();
  const bary = (id, adj, sel) => {
    const es = adj.get(id).filter((e) => !back.has(e)); if (!es.length) return pos.get(id);
    return es.reduce((s, e) => s + pos.get(sel(e)), 0) / es.length;
  };
  for (let it = 0; it < 4; it++) {
    for (let l = 1; l <= maxL; l++) { const k = new Map(cols[l].map((id) => [id, bary(id, g.inn, (e) => e.f)])); cols[l].sort((a, b) => k.get(a) - k.get(b)); index(); }
    for (let l = maxL - 1; l >= 0; l--) { const k = new Map(cols[l].map((id) => [id, bary(id, g.out, (e) => e.t)])); cols[l].sort((a, b) => k.get(a) - k.get(b)); index(); }
  }
  const NW = 178, NH = 46, GX = 74, GY = 14, xy = new Map();
  cols.forEach((c, l) => c.forEach((id, i) => xy.set(id, { x: l * (NW + GX), y: i * (NH + GY) })));
  const width = (maxL + 1) * (NW + GX), height = Math.max(...cols.map((c) => c.length)) * (NH + GY);
  return (conv._layout = { xy, back, NW, NH, width, height, discIdx });
}
const SVGNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs, text) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function hue(guid) { let x = 0; for (let i = 0; i < guid.length; i++) x = (x * 31 + guid.charCodeAt(i)) >>> 0; return x % 360; }
let gstate = null;
function renderGraph(conv, box, els) {
  const g = graph(conv), L = layoutGraph(conv);
  const wrap = h('div', { class: 'graphwrap' });
  const svg = s('svg', { role: 'img', 'aria-label': 'Conversation graph' });
  const root = s('g');
  const edgeEls = [];
  const eg = s('g'), ng = s('g');
  for (const e of g.edges) {
    const a = L.xy.get(e.f), b = L.xy.get(e.t);
    const x1 = a.x + L.NW, y1 = a.y + L.NH / 2, x2 = b.x, y2 = b.y + L.NH / 2;
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    const d = x2 > x1 ? `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1 + 90},${y1 - 30} ${x2 - 90},${y2 - 30} ${x2},${y2}`;
    const p = s('path', { d, class: 'gedge' + (e.ghost ? ' ghost' : '') + (e.cond.length ? ' cond' : '') + (e.kind === 'bank' ? ' bank' : '') });
    eg.append(p); edgeEls.push({ e, p });
  }
  for (const n of conv.nodes) {
    const p = L.xy.get(n.i), tf = textFor(conv, n);
    const spk = n.s !== undefined ? `hsl(${hue(guidOf(n.s))},42%,52%)` : null;
    const gn = s('g', { class: 'gnode ' + n.t, transform: `translate(${p.x},${p.y})`, tabindex: 0, 'data-id': n.i, 'data-t': n.t });
    const label = tf.t || STATUS_TEXT[tf.s] && 'text unavailable' || (n.t === 'S' ? 'script' : n.t === 'B' ? 'bank' : '');
    gn.append(s('title', null, `#${n.i} ${whoText(n)}\n${stripTags(tf.t || label)}`));
    gn.append(s('rect', { width: L.NW, height: L.NH, rx: n.t === 'P' ? 14 : 6 }));
    if (spk) gn.append(s('rect', { class: 'spk', x: 0, y: 8, width: 3, height: L.NH - 16, rx: 1.5, style: '--sp:' + spk }));
    gn.append(s('text', { x: 7, y: 17, class: 'gid' }, `#${n.i}${n.i === 0 ? ' entry' : ''}  ${(whoText(n) || TYPE_LABEL[n.t]).slice(0, 22)}`));
    const snippet = stripTags(label).replace(/\s+/g, ' ');
    gn.append(s('text', { x: 7, y: 34 }, snippet.length > 30 ? snippet.slice(0, 29) + '…' : snippet));
    gn.addEventListener('click', (ev) => { ev.stopPropagation(); if (!gstate.moved) selectNode(n.i); });
    gn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') selectNode(n.i); });
    ng.append(gn); els.set(n.i, gn);
  }
  root.append(eg, ng); svg.append(root); wrap.append(svg);
  const legend = h('div', { class: 'glegend', 'aria-label': 'Legend' },
    h('span', null, h('i', { style: 'border-top-color:var(--acc)' }), 'Highlighted path'), h('span', null, h('i'), 'Link'), h('span', null, h('i', { style: 'border-top-style:dashed' }), 'Ghost link'),
    h('span', null, h('i', { style: 'border-top-color:var(--sim-m)' }), 'Condition gated'), h('span', null, h('i', { style: 'border-top-style:dotted;border-top-color:var(--muted)' }), 'Bank child'),
    h('span', { text: 'Rounded = player choice · bar = speaker' }));
  const pct = h('button', { type: 'button', class: 'pct', title: 'Reset to 100%', onclick: () => gstate && gstate.reset() }, '100%');
  wrap.append(legend, h('div', { class: 'gzoom' },
    h('button', { type: 'button', 'aria-label': 'Zoom out', text: '−', onclick: () => gstate && gstate.zoomBy(1 / 1.3) }), pct,
    h('button', { type: 'button', 'aria-label': 'Fit to view', text: 'Fit', onclick: () => gstate && gstate.fit() }),
    h('button', { type: 'button', 'aria-label': 'Zoom in', text: '+', onclick: () => gstate && gstate.zoomBy(1.3) })));
  const fsBtn = h('button', { type: 'button', class: 'gfs', 'aria-label': 'Full screen graph', title: 'Full screen ( F ) · Esc to exit', onclick: () => gstate && gstate.toggleFs() }, ico('expand', 15));
  wrap.append(fsBtn);
  const onFs = () => {
    if (!wrap.isConnected) { document.removeEventListener('fullscreenchange', onFs); return; }
    const on = document.fullscreenElement === wrap, d = $('#detail');
    fsBtn.replaceChildren(ico(on ? 'shrink' : 'expand', 15)); fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen graph'); fsBtn.title = on ? 'Exit full screen ( F · Esc )' : 'Full screen ( F ) · Esc to exit';
    if (on) { S.detailOpen = true; wrap.append(d); } else $('.shell').append(d);
    renderDetail(); if (gstate) requestAnimationFrame(() => gstate.fit());
  };
  document.addEventListener('fullscreenchange', onFs);
  box.append(wrap);

  const st = gstate = { k: 1, x: 12, y: 12, moved: false, edgeEls, L };
  const apply = () => { root.setAttribute('transform', `translate(${st.x},${st.y}) scale(${st.k})`); pct.textContent = Math.round(st.k * 100) + '%'; };
  st.toggleFs = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (wrap.requestFullscreen) wrap.requestFullscreen().catch((e) => console.warn('Full screen unavailable', e)); };
  st.reset = () => { const r = wrap.getBoundingClientRect(), mx = r.width / 2, my = r.height / 2, k2 = 1; st.x = mx - (mx - st.x) / st.k; st.y = my - (my - st.y) / st.k; st.k = k2; apply(); };
  st.fit = () => {
    const r = wrap.getBoundingClientRect();
    const k = Math.min(1, (r.width - 24) / (L.width || 1), (r.height - 24) / (L.height || 1));
    if (k < 0.3) { // too wide to read at once: start at the entry node, readable size
      st.k = 0.55; const p = L.xy.get(g.byId.has(0) ? 0 : conv.nodes[0].i) || { x: 0, y: 0 };
      st.x = 12 - p.x * st.k; st.y = r.height / 2 - (p.y + L.NH / 2) * st.k;
    } else { st.k = k; st.x = 12; st.y = Math.max(12, (r.height - L.height * st.k) / 2); }
    apply();
  };
  st.zoomBy = (f) => {
    const r = wrap.getBoundingClientRect(), mx = r.width / 2, my = r.height / 2;
    const k2 = Math.min(3, Math.max(0.05, st.k * f));
    st.x = mx - (mx - st.x) * (k2 / st.k); st.y = my - (my - st.y) * (k2 / st.k); st.k = k2; apply();
  };
  st.focusOn = (id) => {
    const p = L.xy.get(id); if (!p) return; const r = wrap.getBoundingClientRect();
    const dr = $('#detail'), overlap = !dr.hidden && !dr.classList.contains('closed') && getComputedStyle(dr).position === 'fixed' ? Math.max(0, r.bottom - dr.getBoundingClientRect().top) : 0;
    const visibleH = Math.max(120, r.height - overlap);
    st.k = Math.max(st.k, 0.8); st.x = r.width / 2 - (p.x + L.NW / 2) * st.k; st.y = visibleH / 2 - (p.y + L.NH / 2) * st.k; apply();
  };
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    const k2 = Math.min(3, Math.max(0.05, st.k * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)));
    st.x = mx - (mx - st.x) * (k2 / st.k); st.y = my - (my - st.y) * (k2 / st.k); st.k = k2; apply();
  }, { passive: false });
  const ptrs = new Map(); let drag = null, pinch = null;
  svg.addEventListener('pointerdown', (ev) => {
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    st.moved = false;
    if (ptrs.size === 1) drag = { x: ev.clientX, y: ev.clientY, ox: st.x, oy: st.y };
    else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: st.k }; drag = null; }
  });
  svg.addEventListener('pointermove', (ev) => {
    if (!ptrs.has(ev.pointerId)) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = svg.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top, k2 = Math.min(3, Math.max(0.05, pinch.k * d / (pinch.d || 1)));
      st.x = mx - (mx - st.x) * (k2 / st.k); st.y = my - (my - st.y) * (k2 / st.k); st.k = k2; st.moved = true; apply(); return;
    }
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) { st.moved = true; svg.classList.add('drag'); }
    if (st.moved) { st.x = drag.ox + dx; st.y = drag.oy + dy; apply(); }
  });
  const endPtr = (ev) => {
    ptrs.delete(ev.pointerId); if (ptrs.size < 2) pinch = null; if (!ptrs.size) drag = null;
    svg.classList.remove('drag'); setTimeout(() => { st.moved = false; }, 0);
  };
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) svg.addEventListener(t, endPtr);
  requestAnimationFrame(() => { st.fit(); if (S.sel !== null) st.focusOn(S.sel); });
}
function simSummary() {
  const r = S.sim.res;
  return `Reachable ${fmt(r.y)} · maybe (unknown conditions) ${fmt(r.m)} · blocked by conditions ${fmt(r.n)}`;
}
function simPanel(conv) {
  const sim = S.sim, vars = [...simVars(conv).entries()].sort((a, b) => (S.m.vars[a[0]] || a[0]).localeCompare(S.m.vars[b[0]] || b[0]));
  const summary = h('p', { class: 'hint', text: simSummary() });
  const update = () => { sim.res = simulate(conv, sim); summary.textContent = simSummary(); paintSelection(); if (S.sel !== null) renderDetail(); };
  const rows = vars.map(([id, ops]) => {
    const inp = h('input', { type: 'number', step: '1', placeholder: 'unset', 'aria-label': 'Value of ' + (S.m.vars[id] || id),  });
    if (sim.vars.has(id)) inp.value = sim.vars.get(id);
    inp.addEventListener('input', () => { if (inp.value === '') sim.vars.delete(id); else sim.vars.set(id, Number(inp.value)); update(); });
    return h('label', { class: 'simvar' }, inp, h('span', { class: 'mono', text: ' ' + (S.m.vars[id] || id.slice(0, 8) + '…') }), h('span', { class: 'hint', text: '  tested: ' + [...ops].join(', ') }));
  });
  const unset = h('select', { 'aria-label': 'Unset variables' }, h('option', { value: 'unknown', text: 'Unset variables = unknown' }), h('option', { value: 'zero', text: 'Unset variables = 0' }));
  unset.value = sim.unset;
  unset.addEventListener('change', () => { sim.unset = unset.value; update(); });
  const reset = h('button', { class: 'btn sm', text: 'Reset values', onclick: () => { sim.vars.clear(); sim.unset = 'unknown'; sim.res = simulate(conv, sim); renderConv(true); } });
  return h('details', { class: 'simpanel', open: true },
    h('summary', { text: `Reachability simulation (${vars.length} variable${vars.length === 1 ? '' : 's'} tested in this conversation)` }),
    h('p', { class: 'hint', text: 'Set global values; the entry node is followed through links and nodes whose conditions pass. Green = reachable, amber = depends on conditions that cannot be evaluated here (day/hour, background, skill checks, "has been played"), red = blocked by the values you set. Scripts that change variables during play are not applied.' }),
    h('div', { class: 'row2' }, unset, reset), rows.length ? h('div', { class: 'simvars' }, rows) : h('p', { class: 'hint', text: 'This conversation tests no global variables.' }), summary);
}

function convLabel(k) { const c = S.m.convs.find((x) => x.k === k); return c ? c.f : k; }
function convRef(k, node) {
  const label = convLabel(k) + (node !== undefined ? ' #' + node : '');
  return h('span', { class: 'ref', tabindex: 0, text: label, onclick: () => openConv(k, node), onkeydown: (e) => { if (e.key === 'Enter') openConv(k, node); } });
}
function usagePanel(conv) {
  const us = conv.us || {}, shared = conv.rel ? conv.rel.dup.map((d) => d.f).join(', ') : '';
  const ul = (items) => h('ul', { class: 'uslist' }, items.map((x) => h('li', null, x)));
  const sec = [];
  if (us.cut && us.cut.length) sec.push(h('h3', { text: `Cutscenes that play it (${us.cut.length})` }), ul(us.cut.map((c) => h('span', null,
    h('b', { text: c.n }), h('span', { class: 'hint mono', text: `  ${c.p} · starts at node #${c.s}` }),
    c.by ? h('span', null, '  · started by ', ...c.by.map((b, i) => [i ? ', ' : '', convRef(b[0], b[1])]).flat()) : h('span', { class: 'hint', text: '  · not started by any conversation script' })))));
  if (us.mini && us.mini.length) sec.push(h('h3', { text: 'Minigames' }), ul(us.mini.map((m) => h('b', { text: m }))));
  if (us.start && us.start.length) sec.push(h('h3', { text: `Started by conversation scripts (${us.start.length})` }), ul(us.start.map((s) => convRef(s[0], s[1]))));
  if (us.st && us.st.length) sec.push(h('h3', { text: `Cutscenes it starts (${us.st.length})` }), ul(us.st.map((s) => h('span', null, `#${s[0]} ${s[1]} → `, h('b', { text: s[2] })))));
  if (us.tested && us.tested.length) {
    const by = new Map();
    for (const t of us.tested) { const key = t[0]; if (!by.has(key)) by.set(key, []); by.get(key).push(t); }
    sec.push(h('h3', { text: `Its nodes are tested by conditions in conversation scripts (${us.tested.length} in ${by.size} conversation${by.size > 1 ? 's' : ''})` }),
      ul([...by.entries()].map(([k, list]) => h('span', null, k === conv.k ? h('b', { text: 'this conversation' }) : convRef(k), ': ',
        ...list.slice(0, 8).map((t, i) => [i ? ', ' : '', convRef(k, t[1]), h('span', { class: 'hint', text: ` ${t[2] ? 'passes' : 'played'} #${t[3]}` })]).flat(),
        list.length > 8 ? h('span', { class: 'hint', text: ` … ${list.length - 8} more` }) : null))));
  }
  const total = ['cut', 'mini', 'start', 'st', 'tested'].reduce((n, k) => n + (us[k] ? us[k].length : 0), 0);
  return h('details', { class: 'usagepanel' }, h('summary', { text: `Where it is used (${total} reference${total === 1 ? '' : 's'})` }),
    conv.rel ? h('p', { class: 'hint', text: `References are by conversation ID, which this file shares with ${shared}; the entries below belong to the ID and may refer to either file.` }) : null,
    sec.length ? sec : h('p', { class: 'hint', text: 'No gamedata cutscene, minigame or conversation script refers to this conversation. Scene objects inside the Addressables bundles are not parsed, so this does not prove it is unused.' }));
}
const DISP_LABEL = { variant_of_sibling: 'variant of a sibling', template_unfilled: 'unfilled template', stub_unreferenced: 'unreferenced stub', dev_test: 'developer test', unavailable_no_table: 'text not shipped', unavailable_no_id: 'text id missing' };
function openBtn(k, label) { return h('button', { class: 'btn sm', text: label, onclick: () => openConv(k) }); }
function relBanner(conv) {
  const rel = conv.rel, kin = rel.kin, names = rel.dup.map((d) => d.f).join(', ');
  const parts = [h('div', null, h('b', { text: 'Shared conversation ID. ' }),
    `This file has the same ID as ${names}. Game cutscenes refer to conversations by ID, so they cannot tell the two apart from the data alone.`)];
  if (kin) {
    const sib = rel.dup.find((d) => d.k === kin.of);
    parts.push(h('div', null, `Dialogue text unavailable: no string table named "${conv.k}" exists. The sibling ${sib ? sib.f : kin.of} has text and ${kin.shared} of this file's ${conv.n} node IDs also exist there; ${kin.same} have the same type, speaker and listener, ${kin.links} the same outgoing links. `,
      h('i', { text: 'Inference: ' }), 'this file looks like a reduced variant of the sibling, and the game most likely loads the sibling. ',
      kin.only.length ? `Nodes only in this file: ${kin.only.map((i) => '#' + i).join(', ')}. ` : '', 'No text is borrowed from the sibling here.'));
    parts.push(h('div', { class: 'row2' }, openBtn(kin.of, 'Open ' + (sib ? sib.f : 'sibling'))));
  } else {
    parts.push(h('div', { class: 'row2' }, rel.dup.map((d) => openBtn(d.k, 'Open ' + d.f))));
  }
  return h('div', { class: 'banner' }, parts);
}

// ------------------------------------------------------------------ conversation page
let convEls = new Map();
async function ensureAlso(act) {
  const have = new Set(S.m.textShards);
  await Promise.all(S.alsoShow.filter((l) => have.has(act + ':' + l)).map((l) => loadShard(`text_${act}_${l}.js`, `text:${act}:${l}`)));
}
function alsoCandidates() { return S.m.locales.filter((l) => l.code !== S.locale); }
function renderConv(keepScroll) {
  const conv = S.conv; if (!conv) return;
  const view = $('#view-conv'), main = $('#main');
  if ($('#detail').parentElement !== $('.shell')) { $('.shell').append($('#detail')); if (document.fullscreenElement) document.exitFullscreen(); }
  const scroll = keepScroll ? main.scrollTop : 0;
  convEls = new Map();
  const g = graph(conv);
  const banner = conv.rel ? relBanner(conv) : conv.st === 'no_table' ? h('div', { class: 'banner', text: `Dialogue text unavailable: no string table named "${conv.k}" exists in any of the ${S.m.locales.length} locales. Graph, scripts and conditions are intact. Disposition: ${conv.disp || 'unreviewed'}.` })
    : conv.st === 'no_text_nodes' ? h('div', { class: 'banner', text: 'This conversation has no text-bearing nodes with explicit IDs (graph/script only); no string table is expected.' })
    : conv.nodes.some((n) => n.ts) ? h('div', { class: 'banner', text: `${conv.nodes.filter((n) => n.ts).length} node(s) reference text IDs that are missing from every locale; they are shown as "text unavailable".` }) : null;
  const goto = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Go to node ID' });
  const gerr = h('span', { class: 'goto-err', role: 'alert', hidden: true });
  goto.addEventListener('input', () => { gerr.hidden = true; });
  goto.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || goto.value.trim() === '') return;
    const raw = goto.value.trim().replace(/^#/, ''), v = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (g.byId.has(v)) { gerr.hidden = true; selectNode(v); return; }
    const top = Math.max(...conv.nodes.map((n) => n.i));
    gerr.textContent = `No node #${raw} in ${conv.f} (${fmt(conv.n)} nodes, #0–#${top})`; gerr.hidden = false;
  });
  const seg = h('div', { class: 'seg tall', role: 'group', 'aria-label': 'View' },
    h('button', { type: 'button', 'aria-pressed': String(S.view === 'read'), text: 'Read', onclick: () => { S.view = 'read'; renderConv(); syncHash(false); } }),
    h('button', { type: 'button', 'aria-pressed': String(S.view === 'graph'), text: 'Graph', onclick: () => { S.view = 'graph'; renderConv(); syncHash(false); } }));
  const only = h('input', { type: 'checkbox', checked: S.onlyHl });
  only.addEventListener('change', () => { S.onlyHl = only.checked; renderConv(true); });
  // parallel languages
  const cand = alsoCandidates(), quick = cand.filter((l) => ['zhch', 'dede'].includes(l.code)).slice(0, 2), restN = cand.length - quick.length;
  const toggleLoc = async (code) => {
    const i = S.alsoShow.indexOf(code); if (i >= 0) S.alsoShow.splice(i, 1); else S.alsoShow.push(code);
    setStatus('Loading language…'); await ensureAlso(conv.a); await updateStatus(); renderConv(true); renderDetail();
  };
  const moreBtn = popBtn('also', { class: 'lng' }, `+ ${restN}`);
  POPB.also = () => h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Also show languages', style: 'right:0;top:34px;width:240px' },
    h('span', { class: 'cap', text: 'Also show' }),
    ...cand.map((l) => h('label', { class: 'item' }, h('input', { type: 'checkbox', checked: S.alsoShow.includes(l.code), onchange: () => { closePop(); toggleLoc(l.code); } }), h('span', { style: 'flex:1', lang: langOf(l.code), text: l.label }), h('span', { class: 'n', text: l.code }))),
    h('span', { class: 'note', text: 'Each extra language loads one text file for this act on first use.' }));
  moreBtn.wrap.style.position = 'relative';
  const head = h('div', { class: 'page' },
    h('a', { class: 'back', href: '#/', onclick: (e) => { e.preventDefault(); setTab('results'); } }, ico('left'), S.q ? `Results for “${S.q}”` : 'Search'),
    h('div', { class: 'chead' },
      h('div', { class: 't' }, h('h1', { text: conv.f }), h('span', { class: 'badge', text: ACT_LABEL[conv.a] }),
        conv.sub ? h('span', { class: 'badge', text: conv.sub }) : null,
        conv.rel ? h('span', { class: 'badge warn', title: 'Shares its conversation ID with ' + conv.rel.dup.map((d) => d.f).join(', '), text: 'shared ID' }) : null,
        conv.disp && DISP_LABEL[conv.disp] ? h('span', { class: 'badge', text: DISP_LABEL[conv.disp] }) : null,
        h('span', { class: 'count', text: `${fmt(conv.n)} nodes · ${fmt(g.edges.length)} edges` })),
      h('span', { class: 'src', title: 'Source path', text: conv.src })),
    banner,
    h('div', { class: 'ctool' }, seg, h('div', { class: 'goto-wrap' }, h('label', { class: 'goto' }, 'Go to #', goto), gerr),
      h('label', { class: 'chk' }, only, 'Only highlighted'),
      h('button', { type: 'button', class: 'btn' + (S.sim ? ' on' : ''), text: 'Simulate reachability', onclick: () => { S.sim = S.sim ? null : { vars: new Map(), unset: 'unknown', res: null }; if (S.sim) S.sim.res = simulate(conv, S.sim); renderConv(true); } }),
      h('span', { class: 'sp' }), h('span', { style: 'color:var(--muted)', text: 'Also show' }),
      ...quick.map((l) => h('button', { type: 'button', class: 'lng', 'aria-pressed': String(S.alsoShow.includes(l.code)), title: l.label, text: locCode(l.code), onclick: () => toggleLoc(l.code) })),
      restN > 0 ? moreBtn.wrap : null,
      ...S.alsoShow.filter((c) => !quick.some((q) => q.code === c)).map((c) => h('button', { type: 'button', class: 'lng', 'aria-pressed': 'true', title: 'Hide ' + c, text: locCode(c), onclick: () => toggleLoc(c) }))));
  head.append(usagePanel(conv));
  if (S.sim) head.append(simPanel(conv));
  const box = h('div', { class: S.view === 'read' ? 'tree' : '' });
  head.append(box);
  view.replaceChildren(head);
  if (S.view === 'read') renderRead(conv, box, convEls); else renderGraph(conv, box, convEls);
  paintSelection();
  if (keepScroll) main.scrollTop = scroll;
}

function paintSelection() {
  for (const [id, el] of convEls) {
    const hc = hlClass(id), dim = S.onlyHl && S.hl && !S.hl.set.has(id) && id !== (S.hl && S.hl.id);
    if (el.classList.contains('card')) {
      el.className = 'card ' + el.dataset.t + (el.dataset.entry ? ' entry' : '') + (id === S.sel ? ' sel' : '') + (hc ? ' ' + hc : '') + simClass(id);
    } else {
      el.setAttribute('class', 'gnode ' + el.getAttribute('data-t') + (id === S.sel ? ' sel' : '') + (hc ? ' ' + hc : '') + (dim ? ' dim' : '') + simClass(id));
    }
  }
  if (gstate && S.view === 'graph') {
    for (const { e, p } of gstate.edgeEls) {
      let on = false, dim = false;
      if (S.hl) {
        const set = S.hl.set;
        if (S.hl.mode === 'path') { const path = S.hl.path || []; on = path.some((v, i) => v === e.f && path[i + 1] === e.t); }
        else on = (set.has(e.f) || e.f === S.hl.id) && (set.has(e.t) || e.t === S.hl.id);
        dim = S.onlyHl && !on;
      }
      p.setAttribute('class', 'gedge' + (e.ghost ? ' ghost' : '') + (e.cond.length ? ' cond' : '') + (e.kind === 'bank' ? ' bank' : '') + (on ? ' hl' : '') + (dim ? ' dim' : ''));
    }
  }
}

// ------------------------------------------------------------------ selection + inspector
function selectNode(id, quiet) {
  S.sel = id; S.hl = S.hl && S.hl.id === id ? S.hl : null;
  if ((narrow() || document.fullscreenElement) && !quiet) S.detailOpen = true;
  paintSelection(); renderDetail(); $('#detail').scrollTop = 0;
  const el = convEls.get(id);
  if (el) {
    if (S.view === 'graph' && gstate) gstate.focusOn(id);
    else { el.scrollIntoView({ block: 'center', behavior: 'auto' }); if (el.focus) el.focus({ preventScroll: true }); }
  }
  syncHash(false);
}
function setHl(mode) {
  if (S.sel === null) return;
  S.hl = mode ? computeHl(S.conv, mode, S.sel) : null;
  if (S.onlyHl) renderConv(true); else paintSelection();
  renderDetail();
}
function kv(pairs) {
  const dl = h('dl', { class: 'kv' });
  for (const [k, v] of pairs) if (v !== undefined && v !== null && v !== '') dl.append(h('dt', { text: k }), h('dd', null, v));
  return dl;
}
function condList(list) {
  return h('div', null, list.map((c) => h('div', null, h('code', { text: c[0] }), h('details', null, h('summary', { text: 'raw' }), h('pre', { class: 'raw', text: JSON.stringify(JSON.parse(c[1]), null, 1) })))));
}
function nodeLink(id) { return h('a', { class: 'ref', href: '#', tabindex: 0, text: '#' + id, onclick: (e) => { e.preventDefault(); selectNode(id); } }); }
const sec = (label, ...kids) => h('section', { class: 'sec' }, h('span', { class: 'cap', text: label }), ...kids);
function paneTop(eyebrow) {
  return h('div', { class: 'top' }, h('span', { class: 'cap', text: eyebrow }),
    h('button', { type: 'button', class: 'ibtn', 'aria-label': 'Close detail panel', title: 'Close ( ] )', onclick: toggleDetail }, ico('close')));
}
function toggleDetail() { if (!$('#detail') || $('#detail').hidden) return; S.detailOpen = !S.detailOpen; renderDetail(); }
async function loadAllLangs(act) {
  const have = new Set(S.m.textShards);
  setStatus('Loading all languages…');
  await Promise.all(S.m.locales.filter((l) => have.has(act + ':' + l.code)).map((l) => loadShard(`text_${act}_${l.code}.js`, `text:${act}:${l.code}`)));
  await updateStatus(); renderDetail();
}
function langSection(conv, node) {
  if (!node.tx) return null;
  const locs = S.m.locales.filter((l) => l.code !== S.locale), loaded = locs.filter((l) => PD.store['text:' + conv.a + ':' + l.code]);
  const rows = loaded.map((l) => { const t = pickLoc(conv, node, l.code); return h('p', Object.assign({ class: 'lng' }, gl(l.code)), h('span', { class: 'code', text: locCode(l.code) }), t !== undefined ? renderMarkup(t) : h('em', { style: 'font-style:normal;color:var(--warn)', text: '○ Text unavailable' })); });
  const need = locs.length - loaded.length;
  return sec(`All languages · ${S.m.locales.length}`, ...rows, need > 0 ? h('button', { type: 'button', class: 'btn sm', style: 'align-self:flex-start', text: `Load ${need} more language${need > 1 ? 's' : ''} for this act`, onclick: () => loadAllLangs(conv.a) }) : null);
}
function lineInspector() {
  const conv = convIndex.get(S.selLine.k), node = conv && graph(conv).byId.get(S.selLine.i); if (!node) return h('div');
  const tf = textFor(conv, node);
  return h('div', { class: 'pane' }, paneTop('Line'),
    h('a', { href: '#/c/' + enc(conv.k) + '/n/' + node.i, style: 'font-weight:500', onclick: (e) => { e.preventDefault(); openConv(conv.k, node.i); } }, 'Open in reader →'),
    tf.t ? h('p', Object.assign({ class: 'hero' }, gl()), renderMarkup(tf.t, S.q.trim().toLowerCase())) : h('p', { class: 'hero plain', style: 'font-size:14px;font-weight:400;color:var(--warn)', text: STATUS_TEXT[tf.s] || 'No text on this node.' }),
    tf.s === 'fallback' ? h('span', { class: 'badge warn', style: 'align-self:flex-start', text: '◐ Fallback: English (selected language has no entry)' }) : null,
    kv([['Speaker', node.s !== undefined ? nameOf(node.s) : undefined], ['Listener', node.l !== undefined ? nameOf(node.l) : undefined],
      ['Conversation', h('code', { text: conv.f })], ['Node', h('code', { text: `#${node.i} · ${TYPE_LABEL[node.t] || node.t}` })],
      ['Conditions', h('code', { text: node.c && node.c.length ? `${node.c.length} node condition${node.c.length > 1 ? 's' : ''}` : 'none' })]]),
    langSection(conv, node), h('span', { class: 'src', text: conv.src }));
}
function nodeInspector() {
  const conv = S.conv, g = graph(conv), node = g.byId.get(S.sel);
  const tf = textFor(conv, node), outs = g.out.get(node.i), ins = g.inn.get(node.i);
  const tools = h('div', { class: 'row2' },
    ...[['anc', 'Ancestors'], ['desc', 'Descendants'], ['both', 'Reachable'], ['path', 'Path from entry']].map(([m, l]) =>
      h('button', { type: 'button', class: 'btn sm' + (S.hl && S.hl.mode === m ? ' on' : ''), text: l, onclick: () => setHl(S.hl && S.hl.mode === m ? null : m) })),
    S.hl ? h('button', { type: 'button', class: 'btn sm quiet', text: 'Clear', onclick: () => setHl(null) }) : null);
  const hlInfo = S.hl ? h('p', { class: 'hint', text: S.hl.mode === 'path' ? (S.hl.missing ? 'Not reachable from the entry node.' : `Shortest path: ${S.hl.path.map((p) => '#' + p).join(' → ')}`) : `${fmt(S.hl.set.size)} node(s) highlighted.` }) : null;
  const linkRow = (e, dir) => h('div', { class: 'lbox' }, h('span', { class: 'ids' }, nodeLink(dir === 'out' ? e.t : e.f), ' ',
    e.kind === 'bank' ? h('span', { class: 'badge', text: 'bank child' }) : null, e.ghost ? h('span', { class: 'badge', text: 'ghost' }) : null,
    e.q !== undefined ? h('span', { class: 'badge', text: 'question display ' + e.q }) : null), e.cond.length ? condList(e.cond) : null);
  const scripts = [['On enter', node.se], ['On exit', node.sx], ['On update', node.su]].filter(([, v]) => v && v.length);
  const tested = (conv.us && conv.us.tested || []).filter((t) => t[3] === node.i);
  const hero = tf.t ? h('div', null, h('p', Object.assign({ class: 'hero' }, gl()), renderMarkup(tf.t)), /<[^<>]+>/.test(tf.t) ? h('details', null, h('summary', { text: 'Raw markup' }), h('pre', { class: 'raw', text: tf.t })) : null)
    : h('p', { class: 'hero plain', style: 'font-size:14px;font-weight:400;color:var(--warn)', text: STATUS_TEXT[tf.s] || (node.tx ? '' : 'No text reference on this node.') });
  return h('div', { class: 'pane' }, paneTop(`Node #${node.i}${node.i === 0 ? ' (entry)' : ''} · ${TYPE_LABEL[node.t] || node.ty || '?'}`), hero,
    S.sim && S.sim.res ? h('p', { class: 'hint', text: 'Simulation: ' + ({ y: 'reachable', m: 'maybe (depends on conditions that cannot be evaluated)', n: 'blocked by the values set' }[S.sim.res.status.get(node.i)] || 'not reachable from the entry node') }) : null,
    langSection(conv, node),
    sec('Metadata', kv([
      ['Type', typeBadge(node)], ['Ordinal', String(node.o)], ['Source-order', `${node.o + 1} of ${conv.n}`],
      ['Speaker', node.s !== undefined ? h('span', null, nameOf(node.s), h('br'), h('code', { text: guidOf(node.s) })) : undefined],
      ['Listener', node.l !== undefined ? h('span', null, nameOf(node.l), h('br'), h('code', { text: guidOf(node.l) })) : undefined],
      ['Text key', node.tx ? h('code', { text: `${S.locale} | ${conv.k} | ${node.i}` }) : undefined],
      ['Text language', tf.s === 'fallback' ? 'English (fallback; selected language has no entry)' : tf.s === 'ok' ? S.locale : undefined],
      ['Voice-over', node.vo ? 'yes' : undefined], ['DisplayType', node.dt !== undefined ? String(node.dt) : undefined],
      ['Persistence', node.pe !== undefined ? String(node.pe) : undefined], ['TimelineHash', node.th !== undefined ? String(node.th) : undefined],
      ['Question node', node.qn ? 'yes' : undefined], ['Container', node.ct !== undefined ? nodeLink(node.ct) : undefined],
      ['Bank children', node.ch ? h('span', null, node.ch.map((c) => [nodeLink(c), ' '])) : undefined],
      ['Degree', `in ${ins.length} · out ${outs.length}`], ['Conversation', h('code', { text: conv.k })],
      ['Feedback / direction', [node.fb, node.sd].filter((v) => v !== undefined).join(' / ') || undefined],
      ['Other properties', node.x ? node.x.join(', ') : undefined],
      ['Conditions', node.c && node.c.length ? undefined : h('code', { text: 'none' })]])),
    node.c && node.c.length ? sec('Node conditions', condList(node.c)) : null,
    tested.length ? sec('Tested by conditions elsewhere', ...tested.map((t) => h('div', null, convRef(t[0], t[1]), ' ', h('span', { class: 'badge', text: t[2] ? 'DoesConversationNodePass' : 'HasConversationNodeBeenPlayed' })))) : null,
    ...scripts.map(([label, list]) => sec(label + ' scripts', condList(list))),
    sec(`Links · out ${outs.length} · in ${ins.length}`,
      h('span', { class: 'cap', style: 'text-transform:none;letter-spacing:0', text: `Outgoing (${outs.length})` }), ...(outs.length ? outs.map((e) => linkRow(e, 'out')) : [h('span', { class: 'hint', text: 'None.' })]),
      h('span', { class: 'cap', style: 'text-transform:none;letter-spacing:0', text: `Incoming (${ins.length})` }), ...(ins.length ? ins.map((e) => linkRow(e, 'in')) : [h('span', { class: 'hint', text: 'None.' })])),
    sec('Highlight from this node', tools, hlInfo),
    h('details', null, h('summary', { text: 'Raw normalized node' }), h('pre', { class: 'raw', text: JSON.stringify(node, null, 1) })),
    h('span', { class: 'src', text: conv.src }));
}
function objInspector() {
  const q = QS && QS.find((x) => x.k === S.quest), n = q && q.nodes.find((x) => x.t === 'O' && x.i === S.qobj); if (!n) return h('div');
  const name = qText(q, n.i), by = n.by || [];
  return h('div', { class: 'pane' }, paneTop(`Objective #${n.i} · Unlock condition`),
    name.t ? h('p', Object.assign({ class: 'hero plain' }, gl()), renderMarkup(name.t)) : h('p', { class: 'hero plain', text: 'Objective #' + n.i }),
    n.v ? sec('Condition', kv([['Variable', h('code', { text: n.v[1] })], ['Value', h('code', { text: String(n.v[2]) })], ['GUID', h('code', { text: n.v[0] })]])) : sec('Condition', h('span', { class: 'hint', text: 'This objective carries no unlock variable.' })),
    n.v ? sec(by.length ? `Set by ${by.length} dialogue node${by.length > 1 ? 's' : ''}` : 'Set by', ...(by.length ? by.map(([ck, nid, fn, val]) => h('a', { class: 'lbox', href: '#/c/' + enc(ck) + '/n/' + nid, style: 'text-decoration:none', onclick: (e) => { e.preventDefault(); openConv(ck, nid); } },
      h('span', { class: 'ids', text: `${ck.split('/').pop()} #${nid} ›` }), h('span', { style: 'font-size:12px;color:var(--ink3)', text: `${fn.replace('GlobalValue', '').replace('SetGlobalIfGlobal', 'SetIfGlobal')} → ${val}` }))) : [h('span', { class: 'hint', text: 'No dialogue node sets it: set by game script.' })])) : null,
    h('span', { class: 'src', text: q.src }));
}
function renderDetail() {
  const box = $('#detail'), main = $('#main'); if (!box) return;
  let build = null, rail = 'detail';
  if (S.tab === 'results' && S.selLine && convIndex.get(S.selLine.k)) build = lineInspector;
  else if (S.tab === 'conv' && S.sel !== null && S.conv && graph(S.conv).byId.get(S.sel)) build = nodeInspector;
  else if (S.tab === 'quests' && S.qobj !== null && QS && QS.some((x) => x.k === S.quest)) build = objInspector;
  if (!build) { box.hidden = true; main.classList.remove('pad-sheet'); return; }
  box.hidden = false; box.classList.toggle('closed', !S.detailOpen);
  box.replaceChildren(S.detailOpen ? build() : h('div', { class: 'rail' }, h('button', { type: 'button', class: 'ibtn', 'aria-label': 'Open detail panel', title: 'Detail panel ( ] )', onclick: toggleDetail }, ico('panelR', 16))));
  main.classList.toggle('pad-sheet', narrow() && S.detailOpen);
  const gw = $('.graphwrap'); if (gw) gw.classList.toggle('fs-detail', !!document.fullscreenElement && !box.hidden && S.detailOpen);
}

// ------------------------------------------------------------------ opening conversations
async function openConv(key, nodeId, push) {
  const info = S.m.convs.find((c) => c.k === key); if (!info) return;
  setStatus('Opening ' + info.f + '…');
  await ensureActs([info.a]); await ensureAlso(info.a);
  S.conv = convIndex.get(key); S.sel = null; S.hl = null; S.sim = null;
  setTab('conv', false); renderConv(); syncHash(push !== false);
  if (nodeId !== undefined) selectNode(nodeId, false); else renderDetail();
  await updateStatus();
}
async function updateStatus() {
  const loaded = [...S.acts].filter((a) => structs[a]);
  const n = loaded.reduce((s_, a) => s_ + structs[a].reduce((t, c) => t + c.n, 0), 0);
  const loc = S.m.locales.find((l) => l.code === S.locale);
  setStatus(`${fmt(n)} nodes loaded (${loaded.map((a) => ACT_LABEL[a]).join(', ') || 'none'}) · ${loc.label}`);
}

// ------------------------------------------------------------------ corpus + about
function dispositionRows() { return S.m.dispositions; }
function dispKind(d) { return d.status === 'intentional_no_text' ? 'notext' : d.kind === 'missing_table' ? 'table' : 'id'; }
const KIND_LABEL = { table: 'Missing string table', notext: 'No text nodes', id: 'Missing text ID' };
function renderCorpus() {
  const m = S.m, t = m.totals, view = $('#view-corpus');
  const all = m.dispositions, counts = { table: 0, notext: 0, id: 0 };
  for (const d of all) counts[dispKind(d)]++;
  const filt = S.qFilter, rows = all.filter((d) => !filt || dispKind(d) === filt);
  const shown = S.dqShowAll ? rows : rows.slice(0, 12);
  const trs = shown.map((d) => {
    const name = d.source.split(/[\\/]/).pop().replace('.conversationasset', '').toLowerCase();
    const conv = m.convs.find((c) => c.f === name);
    return h('tr', null, h('td', null, conv ? h('a', { class: 'ref', href: '#/c/' + enc(conv.k), text: conv.f, onclick: (e) => { e.preventDefault(); openConv(conv.k); } }) : name),
      h('td', { text: d.kind === 'missing_table' ? 'string table' : 'text ID ' + d.identifier }), h('td', null, h('span', { class: 'badge warn', text: '○ ' + d.status })),
      h('td', { text: conv ? fmt(conv.tn !== undefined ? conv.tn : conv.n) : '' }));
  });
  view.replaceChildren(h('div', { class: 'page prose' },
    h('a', { class: 'back', href: '#/', onclick: (e) => { e.preventDefault(); setTab('results'); } }, ico('left'), 'Back'),
    h('section', { id: 'cp-overview' }, h('h1', { text: m.corpus.name }),
      h('p', { text: m.corpus.description }),
      h('p', { class: 'muted', text: m.corpus.notice }),
      h('div', { class: 'stats' }, ...[[m.convs.length, 'Conversations'], [t.nodes, 'Nodes'], [t.links, 'Link edges'], [t.bank_edges, 'Bank-child edges'], [t.text_nodes, 'Text-bearing nodes'], [m.locales.length, 'Languages']].map(([v, k]) => h('div', { class: 'stat' }, h('div', { class: 'v', text: fmt(v) }), h('div', { class: 'k', text: k }))))),
    h('section', { id: 'cp-interpretation' }, h('h2', { text: 'How the data is read' }), h('ul', null,
      h('li', { text: 'The serializer omits default values: a node with no NodeID is the entry node (ID 0, always first) and a link with no FromNodeID leaves that node.' }),
      h('li', { text: 'Text is keyed by (language, string-table name, entry ID) and never by ID alone. Entry nodes have no text.' }),
      h('li', { text: 'Branch queries (ancestors, descendants, reachable, shortest path) follow link edges, ghost links and bank-child edges. Condition operators are shown as stored; "OR" prefixes an operand whose stored operator flag is 1.' }),
      h('li', { text: 'Speaker/Listener names come from game data CharacterComponent records and the game/characters string table. A GUID shared by several records shows all names.' }),
      h('li', { text: 'Game markup is rendered as styles: red/blue/green/xg ink colours, whisper, shake and frantic effects, italics, glossary links, and <dt> translation lines. Searching ignores the tags; the inspector keeps a Raw markup view.' }),
      h('li', { text: 'Quests: objective title text id equals the objective NodeID and description id equals DescriptionID. "Set by dialogue" lists conversation nodes whose scripts set or increment the unlocking variable.' }),
      h('li', { text: 'Location filtering is not offered: no verified conversation-to-location relationship exists in the data yet.' }))),
    h('section', { id: 'cp-quality' },
      h('div', { class: 'qtitle' }, h('h2', { text: 'Data quality' }), h('span', { class: 'badge warn', text: `${all.length} reference${all.length === 1 ? '' : 's'} without text` })),
      h('p', { text: 'These references have no text source in the string tables. Their graphs are preserved; text is never aliased or invented.' }),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Issue type', style: 'align-self:flex-start;flex-wrap:wrap' },
        h('button', { type: 'button', 'aria-pressed': String(!filt), text: `All · ${all.length}`, onclick: () => { S.qFilter = null; renderCorpus(); } }),
        ...Object.keys(counts).filter((k) => counts[k]).map((k) => h('button', { type: 'button', 'aria-pressed': String(filt === k), text: `${KIND_LABEL[k]} · ${counts[k]}`, onclick: () => { S.qFilter = k; S.dqShowAll = false; renderCorpus(); } }))),
      h('div', { class: 'twrap' }, h('table', { class: 'diag' }, h('thead', null, h('tr', null, ['Conversation', 'Missing', 'Disposition', 'Text nodes'].map((x) => h('th', { text: x })))), h('tbody', null, ...trs))),
      h('div', { class: 'row2' }, rows.length > 12 ? h('button', { type: 'button', class: 'btn sm', text: S.dqShowAll ? 'Show fewer' : `Show all ${rows.length}`, onclick: () => { S.dqShowAll = !S.dqShowAll; renderCorpus(); } }) : null,
        h('button', { type: 'button', class: 'btn sm', text: 'Filter search to unavailable text', onclick: () => { S.textStatus = 'unavailable'; refreshChips(); changed(true); setTab('results'); } })),
      h('p', { class: 'foot', text: 'Affected lines show “Text unavailable” wherever they appear.' }))));
}
function renderAbout() {
  const kb = (...keys) => h('span', null, ...keys.flatMap((k, i) => [i ? ' ' : null, h('kbd', { text: k })]));
  $('#view-about').replaceChildren(h('div', { class: 'page prose narrow about' },
    h('a', { class: 'back', href: '#/', onclick: (e) => { e.preventDefault(); setTab('results'); } }, ico('left'), 'Back'),
    h('section', null, svgFrom(LOGO.replace('width="24" height="24"', 'width="64" height="64"')), h('div', { class: 'id' }, h('h1', { text: 'Sprachspiel' }), h('span', { class: 'ver', text: 'v' + VERSION })),
      h('p', null, h('em', { text: 'Sprachspiel' }), ' — Wittgenstein’s “language-game”: meaning lives in use. A reading and analysis workspace for dialogue extracted from games, where the text is the interface.')),
    h('section', null, h('h2', { text: 'What it does' }), h('ul', null,
      h('li', { text: 'Search every line across scenes, characters and every language a game ships.' }), h('li', { text: 'Read conversations as branching scripts, or explore them as graphs.' }),
      h('li', { text: 'Compare a line across translations; see conditions, scripts and links.' }), h('li', { text: 'Report data gaps: nothing is aliased or invented.' }))),
    h('section', null, h('h2', { text: 'Shortcuts' }), h('dl', null,
      h('dt', null, kb('⌘K')), h('dd', { text: 'Search (Ctrl K on Windows and Linux)' }), h('dt', null, kb('↑'), ' ', kb('↓'), ' · ', kb('W'), ' ', kb('S')), h('dd', { text: 'Previous / next line' }),
      h('dt', null, kb('←'), ' ', kb('→'), ' · ', kb('A'), ' ', kb('D')), h('dd', { text: 'Collapse or go to parent / expand or go to first branch' }),
      h('dt', null, kb('Enter')), h('dd', { text: 'Open in conversation' }),
      h('dt', null, kb('['), ' ', kb(']')), h('dd', { text: 'Toggle left side panel / right detail panel' }), h('dt', null, kb('F')), h('dd', { text: 'Full-screen graph' }), h('dt', null, kb('Esc')), h('dd', { text: 'Back / close panel / exit full screen' })),
      h('p', { text: 'Navigation keys work when the result list or conversation tree has focus, never while typing in a field.' })),
    h('section', null, h('h2', { text: 'Build' }), h('dl', null,
      h('dt', { text: 'Version' }), h('dd', { text: VERSION }),
      h('dt', { text: 'Developer' }), h('dd', null, 'Chris Qihui Zhang · ', h('a', { href: 'https://github.com/chrisqhzhang', target: '_blank', rel: 'noopener noreferrer', text: 'github.com/chrisqhzhang' })),
      h('dt', { text: 'Runs' }), h('dd', { text: 'Offline, from file:// — no network, no tracking' }),
      h('dt', { text: 'Extraction' }), h('dd', { text: 'Own Python reader for plain JSON game files' }),
      h('dt', { text: 'License' }), h('dd', { text: 'GNU General Public License v3.0' }))),
    h('p', { class: 'foot', text: 'Game text belongs to its publishers. Sprachspiel is a research tool; do not redistribute extracted corpora.' })));
}

// ------------------------------------------------------------------ quests
let QS = null;
const questOpen = new Set();
async function ensureQuests() {
  if (!QS) QS = await loadShard('quests.js', 'quests');
  await Promise.all([...new Set([S.locale, 'enus'])].map((l) => loadShard(`quests_text_${l}.js`, 'qtext:' + l)));
}
function qText(q, id) {
  const get = (loc) => { const sh = PD.store['qtext:' + loc]; return sh && sh[q.k] ? sh[q.k][id] : undefined; };
  const t = get(S.locale);
  if (t !== undefined) return { t, fb: false };
  return { t: get('enus'), fb: true };
}
async function refreshQuests() {
  const view = $('#view-quests'), loc = S.locale;
  try { await ensureQuests(); if (loc !== S.locale) return; } catch (err) { view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'banner', text: 'Could not load quest data: ' + err.message }))); return; }
  renderQuests(); renderSide(); renderDetail();
}
function questMatches(q, needle) {
  // Search only the ids the page renders (placeholder entries such as id 10000 stay out).
  const sh = PD.store['qtext:' + S.locale] || {}, tab = sh[q.k] || {};
  const ids = [0, ...q.ad, ...q.al];
  for (const n of q.nodes) if (n.t === 'O') ids.push(n.i, n.d, ...(n.ad || []), ...(n.al || []));
  return ids.some((id) => tab[id] && stripTags(tab[id]).toLowerCase().includes(needle));
}
function visibleQuests() { const needle = S.q.trim().toLowerCase(); return QS ? QS.filter((q) => S.acts.has(q.a) && (!needle || questMatches(q, needle))) : []; }
function selectQuest(k) { S.quest = k; S.qobj = null; renderQuests(); renderSide(); renderDetail(); syncHash(true); $('#main').scrollTop = 0; }
function renderQuests() {
  const view = $('#view-quests'); if (!QS) return;
  const list = visibleQuests(), needle = S.q.trim().toLowerCase();
  let q = list.find((x) => x.k === S.quest) || list[0];
  if (!q) {
    const sel = S.m.acts.filter((a) => S.acts.has(a.id)).map((a) => a.label), def = defaultActs();
    const acts = S.acts.size === def.size && [...def].every((x) => S.acts.has(x)) ? '' : sel.length > 1 ? sel.slice(0, -1).join(', ') + ' and ' + sel[sel.length - 1] : sel[0] || '';
    const msg = needle ? `No quests ${acts ? 'in ' + acts + ' ' : ''}mention ‘${S.q.trim()}’.` : 'No quests in the selected acts.';
    view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty2', style: 'padding:0' }, h('p', { class: 'eh', text: msg }),
      needle ? h('div', { class: 'eacts' }, h('button', { type: 'button', class: 'btn', text: 'Clear search', onclick: () => { const qb = $('#qbox'); if (qb) qb.value = ''; applyQuery(''); changed(true); renderSide(); } })) : null)));
    return;
  }
  if (S.quest !== q.k) { S.quest = q.k; S.qobj = null; }
  if (S.tab === 'quests') syncHash(false);
  const title = qText(q, 0), objs = q.nodes.filter((n) => n.t === 'O').sort((a, b) => a.i - b.i);
  const key = (id) => q.k + '#' + id;
  const items = objs.map((n) => {
    const name = qText(q, n.i), desc = n.d !== undefined ? qText(q, n.d) : { t: undefined }, open = questOpen.has(key(n.i)) || !!needle;
    const li = h('li', { class: 'qobj' + (S.qobj === n.i ? ' sel' : ''), 'data-oid': n.i },
      h('button', { type: 'button', 'aria-expanded': String(open), onclick: () => { if (questOpen.has(key(n.i))) questOpen.delete(key(n.i)); else questOpen.add(key(n.i)); S.qobj = n.i; if (narrow()) S.detailOpen = true; renderQuests(); renderDetail(); } },
        h('span', { class: 'mono', style: 'color:var(--muted)', text: '#' + n.i }), h('span', Object.assign({ class: 'nm' }, gl()), name.t ? renderMarkup(name.t, needle) : '(untitled)'),
        n.v ? h('span', { class: 'tag mono', title: n.v[0], text: `${n.v[1]} = ${n.v[2]}` }) : null, h('span', { style: 'color:var(--muted)', text: open ? '▾' : '▸' })));
    if (open) {
      const extras = [...(n.ad || []).map((id) => ['Addendum', id]), ...(n.al || []).map((id) => ['Alternate', id])];
      const by = n.by || [];
      li.append(h('div', { class: 'qd' }, desc.t ? h('p', Object.assign({}, gl()), renderMarkup(desc.t, needle)) : null,
        ...extras.map(([label, id]) => { const t = qText(q, id); return t.t ? h('p', Object.assign({}, gl()), h('span', { class: 'badge', text: label + ' ' + id }), ' ', renderMarkup(t.t, needle)) : null; }),
        h('div', { class: 'row2' }, n.pb !== undefined ? h('span', { class: 'tag', text: 'branch ' + n.pb }) : null,
          n.cf !== undefined ? h('span', { class: 'tag', title: 'ChildFailedConditional', text: 'fails when child = ' + n.cf }) : null,
          n.v ? h('span', { text: 'Set by' }) : null,
          ...by.map(([ck, nid]) => h('a', { class: 'ref', href: '#/c/' + enc(ck) + '/n/' + nid, text: `${ck.split('/').pop()} #${nid}`, onclick: (e) => { e.preventDefault(); openConv(ck, nid); } })),
          n.v && !by.length ? h('span', { text: 'no dialogue node — set by game script' }) : null)));
    }
    return li;
  });
  const keep = $('#main').scrollTop;
  view.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'qhead' }, h('span', { class: 'cap', text: `${ACT_LABEL[q.a]} · Quest` }),
      h('h1', Object.assign({}, gl()), title.t ? renderMarkup(title.t, needle) : q.f),
      h('div', { class: 'row2' }, h('span', { class: 'tag', text: `${objs.length} objective${objs.length === 1 ? '' : 's'}` }), h('span', { class: 'mono', text: q.f }),
        title.fb && title.t ? h('span', { class: 'badge warn', text: 'EN' }) : null, h('span', { style: 'flex:1' }),
        h('button', { type: 'button', class: 'btn sm', text: 'Expand all', onclick: () => { objs.forEach((n) => questOpen.add(key(n.i))); renderQuests(); } }),
        h('button', { type: 'button', class: 'btn sm', text: 'Collapse all', onclick: () => { objs.forEach((n) => questOpen.delete(key(n.i))); renderQuests(); } }))),
    h('p', { class: 'hint', text: `${list.length} of ${QS.length} quests · the side panel follows the Act, Language and search filters` }),
    objs.length ? h('ol', { class: 'qlist' }, ...items) : h('div', { class: 'hint', text: 'This quest has no objective nodes.' }),
    h('details', null, h('summary', { text: 'Quest structure & source' }),
      kv([['Source', h('span', { class: 'mono', text: q.src })], ['Quest ID', h('code', { text: q.id })], ['XP weight', q.w !== undefined ? String(q.w) : undefined], ['Text table', h('code', { text: q.k })]]),
      h('pre', { class: 'raw', text: q.nodes.map((n) => `#${n.i} ${n.t}${n.v ? ' ' + n.v[1] + '=' + n.v[2] : ''}${n.k ? ' -> ' + n.k.map((l) => l[1]).join(',') : ''}`).join('\n') }))));
  $('#main').scrollTop = keep;
}

// ------------------------------------------------------------------ keyboard
function typing(el) { return !!el && (el.matches && el.matches('input, textarea, select') || el.isContentEditable); }
function moveCards(delta) {
  const cards = $$('#view-conv .card').filter((c) => c.offsetParent !== null);
  if (!cards.length) return;
  let i = cards.findIndex((c) => Number(c.dataset.id) === S.sel);
  i = i < 0 ? (delta > 0 ? 0 : cards.length - 1) : Math.max(0, Math.min(cards.length - 1, i + delta));
  selectNode(Number(cards[i].dataset.id));
}
function convArrow(dir) {
  if (S.view !== 'read') return;
  const card = convEls.get(S.sel); if (!card) return;
  const wrap = card.parentElement, kids = wrap && wrap.querySelector(':scope > .kids');
  if (dir < 0) {
    if (kids && !kids.hidden) { setCollapsed(kids, kids.__tgl, kids.__n, true); return; }
    const parent = wrap.parentElement && wrap.parentElement.closest('.node'); const pc = parent && parent.querySelector(':scope > .card');
    if (pc) selectNode(Number(pc.dataset.id));
  } else {
    if (kids && kids.hidden) { setCollapsed(kids, kids.__tgl, kids.__n, false); return; }
    const first = wrap.querySelector(':scope > .kids .card, :scope > .chain .card'); if (first) selectNode(Number(first.dataset.id));
  }
}
function onKey(e) {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); const q = $('#qbox'); q.focus(); q.select(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k === 'Escape') {
    if (typing(e.target)) { e.target.blur(); return; }
    if (S.pop) { closePop(); return; }
    if ($('#side').classList.contains('drawer')) { closeDrawer(); return; }
    if (narrow() && !$('#detail').hidden && S.detailOpen) { S.detailOpen = false; renderDetail(); return; }
    if (S.tab !== 'results') setTab('results');
    return;
  }
  if (typing(e.target)) return;
  if (k === '[') { e.preventDefault(); toggleSide(); return; }
  if (k === ']') { e.preventDefault(); toggleDetail(); return; }
  if ((k === 'f' || k === 'F') && S.tab === 'conv' && S.view === 'graph' && gstate) { e.preventDefault(); gstate.toggleFs(); return; }
  const up = k === 'ArrowUp' || k === 'w' || k === 'W', down = k === 'ArrowDown' || k === 's' || k === 'S';
  const left = k === 'ArrowLeft' || k === 'a' || k === 'A', right = k === 'ArrowRight' || k === 'd' || k === 'D';
  if (S.tab === 'results') {
    const rows = $$('.rrow'); if (!rows.length) return;
    if (up || down) {
      e.preventDefault();
      let i = rows.findIndex((r) => S.selLine && r.dataset.k === S.selLine.k && Number(r.dataset.i) === S.selLine.i);
      i = i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (down ? 1 : -1)));
      selectLine(rows[i].dataset.k, Number(rows[i].dataset.i), true);
    } else if (k === 'Enter' && S.selLine && (e.target === document.body || e.target.classList.contains('rrow'))) { e.preventDefault(); openConv(S.selLine.k, S.selLine.i); }
  } else if (S.tab === 'conv' && S.conv) {
    if (up || down) { e.preventDefault(); moveCards(down ? 1 : -1); }
    else if (left || right) { e.preventDefault(); convArrow(right ? 1 : -1); }
  } else if (S.tab === 'quests' && QS) {
    const items = $$('#view-quests .qobj'); if (!items.length) return;
    const cur = items.findIndex((li) => Number(li.dataset.oid) === S.qobj);
    if (up || down) {
      e.preventDefault(); const i = cur < 0 ? 0 : Math.max(0, Math.min(items.length - 1, cur + (down ? 1 : -1)));
      S.qobj = Number(items[i].dataset.oid); if (narrow()) S.detailOpen = true; renderQuests(); renderDetail();
      const el = $(`#view-quests .qobj[data-oid="${S.qobj}"] > button`); if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); }
    } else if ((left || right || k === 'Enter') && cur >= 0 && (k !== 'Enter' || e.target === document.body)) {
      const q = QS.find((x) => x.k === S.quest), id = S.qobj, key = S.quest + '#' + id;
      if (k === 'Enter') { if (questOpen.has(key)) questOpen.delete(key); else questOpen.add(key); } else if (right) questOpen.add(key); else questOpen.delete(key);
      e.preventDefault(); renderQuests(); const el = $(`#view-quests .qobj[data-oid="${id}"] > button`); if (el) el.focus({ preventScroll: true });
    }
  }
}

// ------------------------------------------------------------------ boot
function buildShell() {
  const nav = buildNav();
  const side = h('aside', { id: 'side', class: 'side', 'aria-label': 'Side panel', hidden: true });
  const main = h('main', { id: 'main', class: 'main' },
    h('section', { id: 'view-results', class: 'view' }, h('div', { class: 'empty', text: 'Loading…' })),
    ...['conv', 'quests', 'corpus', 'about'].map((t) => h('section', { id: 'view-' + t, class: 'view', hidden: true })));
  const detail = h('aside', { id: 'detail', class: 'detail', 'aria-label': 'Detail panel', hidden: true });
  const filters = h('div', { id: 'fbar', class: 'fbar', role: 'toolbar', 'aria-label': 'Filters' });
  main.querySelector('#view-results').before(filters);
  filters.id = 'fbar';
  document.body.prepend(h('div', { id: 'status', class: 'nav-status', role: 'status' }), nav, h('div', { class: 'shell' }, side, main, detail), h('div', { id: 'scrim', class: 'scrim', hidden: true, onclick: closeDrawer }));
}
async function boot() {
  try {
    S.m = await loadShard('manifest.js', 'manifest');
    S.m.acts.forEach((a, i) => { ACT_LABEL[a.id] = a.label; ACT_ORDER[a.id] = i; });
    S.acts = new Set(S.m.acts.filter((a) => /\d/.test(a.label)).map((a) => a.id));
    buildShell();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(null, null));
    await ensureNames();
    buildFilterBar(); renderAbout(); renderNavTabs();
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', route);
    const hashConv = location.hash.match(/^#\/c\/([^/]+)/);
    const initial = new Set(S.acts);
    if (hashConv) { const info = S.m.convs.find((c) => c.k === decodeURIComponent(hashConv[1])); if (info) initial.add(info.a); }
    await ensureActs(initial);
    await updateStatus();
    renderResults();
    await route();
  } catch (err) {
    console.error(err);
    const msg = 'Could not load the data shards. This folder is the viewer only: build a corpus first (python -m sprachspiel demo). ' + err.message;
    const root = $('#view-results') || document.body;
    root.replaceChildren(h('div', { class: 'banner', style: 'margin:24px', text: msg }));
  }
}
window.__pm = { refreshQuests, renderMarkup, stripTags, S, structs, graph, layoutGraph, runSearch, openConv, selectNode };
boot();
})();
