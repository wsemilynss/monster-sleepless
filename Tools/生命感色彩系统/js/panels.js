/* 生境光谱场 · 面板布局：分区停靠、自由拖动 / 缩放、磁吸对齐、归位与布局记忆 */
(() => {
'use strict';
const LS = window.LS = window.LS || {};
const $ = (s, r = document) => r.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const STORE = 'living-spectrum-layout-v1';
const GAP = 12, EDGE = 8, SIDE = 20, TOP = 80, FOOT = 18;
const SNAP = 12, HOME = 28, START = 5, NEAR = 40, NARROW = 820, BOTH_OPEN = 700;
const STYLE_KEYS = ['left', 'top', 'right', 'bottom', 'width', 'height', 'maxWidth', 'maxHeight', 'zIndex'];
const HOME_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.6h4.6"/></svg>';
const DOCKS = ['paramDock', 'dataDock'];

/* resize：'xy' 可调宽高，'x' 只调宽，缺省为只能移动（按钮条保持自身尺寸） */
const DEFS = [
  {id: 'paramDock', name: '参数', sel: '#paramDock', handle: '.dock-head', host: '.dock-head', resize: 'xy', minW: 240, minH: 180, dock: true},
  {id: 'dataDock', name: '实时数据', sel: '#dataDock', handle: '.dock-head', host: '.dock-head', resize: 'xy', minW: 240, minH: 180, dock: true},
  {id: 'modeRail', name: '光的形态', sel: '#modeRail'},
  {id: 'materialBar', name: '材料', sel: '#materialBar'},
  {id: 'viewBar', name: '取景与雾', sel: '.view-bar'},
  {id: 'viewMeter', name: '视点提示', sel: '#viewMeter'},
  {id: 'lifebar', name: '生命条', sel: '.lifebar', handle: '.ribbon-head', resize: 'x', minW: 480},
  {id: 'recordPanel', name: '录制面板', sel: '#recordPanel', handle: '.record-head', host: '.record-head', hostBefore: '#recordClose', resize: 'x', minW: 280, maxW: 720},
  {id: 'sampleLeft', name: '取样设置', sel: '.sample-left', handle: ':scope > .eyebrow', host: ':scope > .eyebrow', resize: 'xy', minW: 260, minH: 220},
  {id: 'sampleRight', name: '提取光谱', sel: '.sample-right', handle: ':scope > .eyebrow', host: ':scope > .eyebrow', resize: 'xy', minW: 260, minH: 220}
];

const panels = new Map();
let order = [], enabled = true, snapOn = true, busy = false, lastDock = 'paramDock', storedOpen = {}, railW = 70;
let toast = () => {}, guideX, guideY, ghost;

const rectOf = el => { const r = el.getBoundingClientRect(); return {l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height}; };
const floating = p => enabled && !!p.st;
const isOpen = p => !p.def.dock || p.el.dataset.open === 'true';
const shown = p => { const r = p.el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !(p.def.id === 'viewMeter' && p.el.dataset.show !== 'true'); };
const neighbours = p => [...panels.values()].filter(o => o !== p && shown(o)).map(o => rectOf(o.el));
const noMagnet = e => e.ctrlKey || e.metaKey || e.altKey;

/* ---------- 记忆 ---------- */
function validState(s) {
  if (!s || !['l', 'r'].includes(s.ax) || !['t', 'b'].includes(s.ay) || !Number.isFinite(s.dx) || !Number.isFinite(s.dy)) return null;
  return {ax: s.ax, ay: s.ay, dx: s.dx, dy: s.dy, w: Number.isFinite(s.w) ? s.w : null, h: Number.isFinite(s.h) ? s.h : null};
}
function readStore() {
  try { const d = JSON.parse(localStorage.getItem(STORE) || 'null'); return d && d.v === 1 ? d : null; } catch { return null; }
}
function save() {
  clearTimeout(save.t);
  save.t = setTimeout(() => {
    if (enabled) for (const id of DOCKS) if (panels.has(id)) storedOpen[id] = isOpen(panels.get(id));
    const data = {v: 1, snap: snapOn, open: storedOpen, panels: {}};
    for (const [id, p] of panels) if (p.st) data.panels[id] = p.st;
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch { /* 存储不可用时静默 */ }
  }, 200);
}

/* ---------- 浮动定位：按就近的屏幕边记录，窗口缩放时跟随该边 ---------- */
function anchor(p, l, t, w, h) {
  const st = p.st, vw = innerWidth, vh = innerHeight;
  st.ax = l + w / 2 > vw / 2 ? 'r' : 'l';
  st.dx = st.ax === 'l' ? l : vw - l - w;
  // 可折叠的栏始终以顶边为准，折叠 / 展开时标题不跳动
  st.ay = !p.def.dock && t + h / 2 > vh / 2 ? 'b' : 't';
  st.dy = st.ay === 't' ? t : vh - t - h;
}
function setPos(p) {
  const st = p.st, s = p.el.style;
  s.left = st.ax === 'l' ? `${st.dx}px` : 'auto'; s.right = st.ax === 'r' ? `${st.dx}px` : 'auto';
  s.top = st.ay === 't' ? `${st.dy}px` : 'auto'; s.bottom = st.ay === 'b' ? `${st.dy}px` : 'auto';
  p.el.dataset.ax = st.ax;
}
function place(p) {
  const el = p.el, st = p.st, s = el.style, vw = innerWidth, vh = innerHeight, open = isOpen(p);
  el.classList.add('is-floating');
  s.width = st.w != null && open ? `${Math.min(st.w, vw - EDGE * 2)}px` : '';
  s.height = st.h != null && open ? `${Math.min(st.h, vh - EDGE * 2)}px` : '';
  s.maxWidth = `${vw - EDGE * 2}px`; s.maxHeight = `${vh - EDGE * 2}px`;
  setPos(p);
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const l = clamp(r.left, EDGE, Math.max(EDGE, vw - r.width - EDGE)), t = clamp(r.top, EDGE, Math.max(EDGE, vh - r.height - EDGE));
  if (Math.abs(l - r.left) > .5 || Math.abs(t - r.top) > .5) { anchor(p, l, t, r.width, r.height); setPos(p); }
}
function clearFloat(p) {
  p.el.classList.remove('is-floating', 'is-dragging', 'is-resizing');
  delete p.el.dataset.ax;
  for (const k of STYLE_KEYS) p.el.style[k] = '';
}
function dock(p) {
  clearFloat(p); p.st = null; order = order.filter(x => x !== p);
  if (p.def.dock) lastDock = p.def.id;
}
function floatAt(p) {
  const r = rectOf(p.el), def = p.def, open = isOpen(p), col = $('.dock-col');
  p.st = {ax: 'l', ay: 't', dx: r.l, dy: r.t,
    w: !def.resize ? null : def.dock && !open && col ? col.offsetWidth : r.w,
    h: def.resize === 'xy' && open ? r.h : null};
  anchor(p, r.l, r.t, r.w, r.h); place(p);
}
function raise(p) {
  if (!floating(p) || !p.el.closest('.stage-ui')) return;
  order = order.filter(x => x !== p); order.push(p);
  order.forEach((x, i) => { x.el.style.zIndex = String(20 + i); });
}
/* 默认位置：临时撤掉浮动样式量一次，不产生绘制 */
function measureHome(p) {
  if (!floating(p)) return rectOf(p.el);
  const el = p.el, keep = {};
  for (const k of STYLE_KEYS) { keep[k] = el.style[k]; el.style[k] = ''; }
  el.classList.add('panel-measuring'); el.classList.remove('is-floating');
  const r = rectOf(el);
  el.classList.add('is-floating'); for (const k of STYLE_KEYS) el.style[k] = keep[k];
  void el.offsetWidth; el.classList.remove('panel-measuring');
  return r;
}

/* ---------- 默认分区：停靠的栏互不遮挡 ---------- */
function syncZones() {
  const ui = $('#labUI'), tools = $('.top-tools'), col = $('.dock-col');
  if (!ui || !tools || !col || !ui.getClientRects().length) return;
  const vw = innerWidth, vh = innerHeight, set = (k, v) => document.body.style.setProperty(k, `${Math.round(v)}px`);
  const zr = DOCKS.some(id => panels.has(id) && !floating(panels.get(id))) ? col.offsetWidth + SIDE + GAP : SIDE;
  set('--zone-right', zr);
  const tr = tools.getBoundingClientRect(), zt = tr.height > 0 ? tr.bottom + GAP : tr.top;
  set('--zone-top', zt);
  let zb = FOOT;
  const life = panels.get('lifebar');
  if (life && shown(life)) {
    const r = rectOf(life.el);
    if (!floating(life) || (r.t > vh / 2 && r.r > vw - zr)) zb = vh - r.t + GAP;
  }
  set('--zone-bottom', zb);
  const rail = panels.get('modeRail');
  let recLeft = SIDE, recTop = zt;
  if (rail && !floating(rail)) {
    delete rail.el.dataset.flow;
    if (enabled && vh - zt - zb < rail.el.offsetHeight + GAP) rail.el.dataset.flow = 'row';
    const r = rectOf(rail.el);
    if (r.w) {
      if (rail.el.dataset.flow === 'row' || !enabled) recTop = r.b + GAP;
      else { if (!rail.el.matches(':hover')) railW = r.w; recLeft = r.l + railW + GAP; }
    }
  }
  set('--rec-left', recLeft); set('--rec-top', recTop);
}
/* 停靠列放不下两栏同时展开时，只保留最近操作的一栏 */
function dockFit() {
  const a = panels.get('paramDock'), b = panels.get('dataDock'), col = $('.dock-col');
  if (!a || !b || !col || floating(a) || floating(b) || !isOpen(a) || !isOpen(b) || !col.clientHeight) return;
  if (enabled && col.clientHeight >= BOTH_OPEN) return;
  (lastDock === 'dataDock' ? a : b).el.dataset.open = 'false';
}
function syncDockAria() {
  for (const id of DOCKS) { const p = panels.get(id), tab = p && $('.dock-tab', p.el); if (tab) tab.setAttribute('aria-expanded', String(isOpen(p))); }
}
function settle() { showGuides(null, null); dockFit(); syncDockAria(); syncZones(); save(); }

/* ---------- 磁吸 ---------- */
function nearest(list, v) {
  let best = null;
  for (const [value, guide] of list) { const d = Math.abs(value - v); if (d <= SNAP && (!best || d < best.d)) best = {v: value, g: guide, d}; }
  return best;
}
function snapMove(r, others) {
  const vw = innerWidth, vh = innerHeight, xs = [], ys = [], right = r.l + r.w, bottom = r.t + r.h;
  xs.push([SIDE, SIDE], [vw - SIDE - r.w, vw - SIDE], [(vw - r.w) / 2, vw / 2]);
  ys.push([TOP, TOP], [vh - FOOT - r.h, vh - FOOT]);
  for (const o of others) {
    const nearY = r.t < o.b + NEAR && bottom > o.t - NEAR, nearX = r.l < o.r + NEAR && right > o.l - NEAR;
    // 左右相邻：留出栏间距并对齐上下边；上下相邻：留出栏间距并对齐左右边
    if (nearY) { xs.push([o.r + GAP, o.r + GAP / 2], [o.l - GAP - r.w, o.l - GAP / 2]); ys.push([o.t, o.t], [o.b - r.h, o.b]); }
    if (nearX) { ys.push([o.b + GAP, o.b + GAP / 2], [o.t - GAP - r.h, o.t - GAP / 2]); xs.push([o.l, o.l], [o.r - r.w, o.r]); }
  }
  const x = nearest(xs, r.l), y = nearest(ys, r.t);
  return {l: x ? x.v : r.l, t: y ? y.v : r.t, gx: x ? x.g : null, gy: y ? y.g : null};
}
function snapEdge(v, horizontal, r, others) {
  const list = horizontal ? [[SIDE, SIDE], [innerWidth - SIDE, innerWidth - SIDE]] : [[innerHeight - FOOT, innerHeight - FOOT]];
  for (const o of others) {
    if (horizontal ? !(r.t < o.b + 120 && r.b > o.t - 120) : !(r.l < o.r + 120 && r.r > o.l - 120)) continue;
    const a = horizontal ? o.l : o.t, b = horizontal ? o.r : o.b;
    list.push([a, a], [b, b], [a - GAP, a - GAP / 2], [b + GAP, b + GAP / 2]);
  }
  return nearest(list, v);
}
function homeHit(home, l, t, w, h) {
  if (!home || !home.w) return null;
  const corners = [[l, t, home.l, home.t], [l + w, t, home.r, home.t], [l, t + h, home.l, home.b], [l + w, t + h, home.r, home.b]];
  let best = null;
  corners.forEach(([x, y, hx, hy], i) => { const d = Math.hypot(x - hx, y - hy); if (d <= HOME && (!best || d < best.d)) best = {d, i}; });
  if (!best) return null;
  return {l: best.i % 2 ? home.r - w : home.l, t: best.i > 1 ? home.b - h : home.t};
}
function showGuides(x, y) {
  if (!guideX) return;
  guideX.hidden = x == null; guideY.hidden = y == null;
  if (x != null) guideX.style.left = `${Math.round(x)}px`;
  if (y != null) guideY.style.top = `${Math.round(y)}px`;
}
function showGhost(p, r) {
  if (!r || !r.w) return;
  Object.assign(ghost.style, {left: `${r.l}px`, top: `${r.t}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: getComputedStyle(p.el).borderRadius});
  ghost.dataset.hit = 'false'; ghost.hidden = false;
}
function suppressClick() {
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  window.addEventListener('click', stop, {capture: true, once: true});
  setTimeout(() => window.removeEventListener('click', stop, true), 60);
}

/* ---------- 拖动 ---------- */
function bindMove(p) {
  const handle = p.handle;
  let d = null;
  // 越过阈值才算拖动，单击仍然落在栏内的按钮上；按下后在窗口级跟踪，快速甩出细长的栏也不会丢
  const track = on => { for (const [type, fn] of [['pointermove', onMove], ['pointerup', end], ['pointercancel', end]]) window[on ? 'addEventListener' : 'removeEventListener'](type, fn, true); };
  handle.addEventListener('pointerdown', e => {
    if (!enabled || e.button !== 0 || !e.isPrimary || e.target.closest('input, select, textarea, a, .panel-grip, .panel-home')) return;
    if (d) track(false);
    d = {id: e.pointerId, x: e.clientX, y: e.clientY, on: false};
    track(true);
  });
  const onMove = e => {
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (!(e.buttons & 1)) { d = null; track(false); return; }
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < START) return;
      start();
    }
    move(e);
  };
  const start = () => {
    d.on = true; busy = true;
    const before = rectOf(p.el);
    d.home = measureHome(p); d.wasDocked = !floating(p);
    if (d.wasDocked) floatAt(p);
    p.el.classList.add('is-dragging'); document.body.classList.add('panel-dragging');
    raise(p);
    try { handle.setPointerCapture(d.id); } catch { /* 指针已结束 */ }
    // 浮动或收拢后栏的尺寸可能变化：尽量保持原来的左上角，握不住时改为以指针为中心
    const r = rectOf(p.el);
    d.l = d.x >= before.l && d.x <= before.l + r.w ? before.l : d.x - r.w / 2;
    d.t = d.y >= before.t && d.y <= before.t + r.h ? before.t : d.y - r.h / 2;
    d.others = neighbours(p);
    showGhost(p, d.home);
  };
  const move = e => {
    const el = p.el, w = el.offsetWidth, h = el.offsetHeight;
    let l = d.l + e.clientX - d.x, t = d.t + e.clientY - d.y, gx = null, gy = null;
    const home = noMagnet(e) ? null : homeHit(d.home, l, t, w, h);
    if (home) ({l, t} = home);
    else if (snapOn && !noMagnet(e)) ({l, t, gx, gy} = snapMove({l, t, w, h}, d.others));
    const cl = clamp(l, EDGE, Math.max(EDGE, innerWidth - w - EDGE)), ct = clamp(t, EDGE, Math.max(EDGE, innerHeight - h - EDGE));
    d.home.hit = !!home;
    Object.assign(el.style, {left: `${cl}px`, top: `${ct}px`, right: 'auto', bottom: 'auto'});
    ghost.dataset.hit = String(!!home);
    showGuides(cl === l ? gx : null, ct === t ? gy : null);
  };
  function end(e) {
    if (!d || e.pointerId !== d.id) return;
    const was = d; d = null; track(false);
    if (!was.on) return;
    busy = false; ghost.hidden = true;
    p.el.classList.remove('is-dragging'); document.body.classList.remove('panel-dragging');
    suppressClick();
    if (e.type === 'pointerup' && was.home.hit) { dock(p); if (!was.wasDocked) toast(`「${p.def.name}」已归位`); }
    else { const r = rectOf(p.el); anchor(p, r.l, r.t, r.w, r.h); place(p); }
    settle();
  }
  handle.addEventListener('lostpointercapture', end);
  handle.addEventListener('dblclick', e => { if (!e.altKey || !floating(p)) return; e.preventDefault(); e.stopPropagation(); reset(p.def.id); });
}

/* ---------- 缩放 ---------- */
function beginSize(p) {
  if (!floating(p)) floatAt(p);
  raise(p);
  const r = rectOf(p.el);
  Object.assign(p.el.style, {left: `${r.l}px`, top: `${r.t}px`, right: 'auto', bottom: 'auto', width: `${r.w}px`});
  return {r, others: neighbours(p)};
}
function sizeTo(p, side, d, dx, dy, magnet) {
  const {r, others} = d, def = p.def, s = p.el.style;
  let gx = null, gy = null;
  if (side.includes('l') || side.includes('r')) {
    const right = side.includes('r');
    let x = (right ? r.r : r.l) + dx;
    const hit = magnet ? snapEdge(x, true, r, others) : null;
    if (hit) x = hit.v;
    const maxW = Math.min(def.maxW || Infinity, right ? innerWidth - EDGE - r.l : r.r - EDGE);
    const w = clamp(right ? x - r.l : r.r - x, Math.min(def.minW, maxW), maxW);
    s.width = `${w}px`; if (!right) s.left = `${r.r - w}px`;
    if (hit && Math.abs((right ? r.l + w : r.r - w) - hit.v) < .5) gx = hit.g;
  }
  if (side.includes('b')) {
    let y = r.b + dy;
    const hit = magnet ? snapEdge(y, false, r, others) : null;
    if (hit) y = hit.v;
    const maxH = innerHeight - EDGE - r.t, h = clamp(y - r.t, Math.min(def.minH, maxH), maxH);
    s.height = `${h}px`;
    if (hit && Math.abs(r.t + h - hit.v) < .5) gy = hit.g;
  }
  showGuides(gx, gy);
}
function endSize(p, side) {
  const r = rectOf(p.el);
  p.st.w = r.w; if (side.includes('b')) p.st.h = r.h;
  anchor(p, r.l, r.t, r.w, r.h); place(p); settle();
}
function bindResize(p, grip, side) {
  let d = null;
  grip.addEventListener('pointerdown', e => {
    if (!enabled || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    d = {...beginSize(p), id: e.pointerId, x: e.clientX, y: e.clientY};
    busy = true; p.el.classList.add('is-resizing'); document.body.classList.add('panel-dragging');
    try { grip.setPointerCapture(e.pointerId); } catch { /* 指针已结束 */ }
  });
  grip.addEventListener('pointermove', e => { if (d && e.pointerId === d.id) sizeTo(p, side, d, e.clientX - d.x, e.clientY - d.y, snapOn && !noMagnet(e)); });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    d = null; busy = false;
    p.el.classList.remove('is-resizing'); document.body.classList.remove('panel-dragging');
    endSize(p, side);
  };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end); grip.addEventListener('lostpointercapture', end);
  if (side.length > 1) return;
  grip.addEventListener('keydown', e => {
    if (!enabled) return;
    const step = e.shiftKey ? 48 : 12, k = e.key;
    const dx = side === 'b' ? 0 : k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
    const dy = side !== 'b' ? 0 : k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    e.preventDefault(); sizeTo(p, side, beginSize(p), dx, dy, false); endSize(p, side);
  });
}
function buildGrips(p) {
  const sides = p.def.resize === 'xy' ? ['l', 'r', 'b', 'bl', 'br'] : p.def.resize === 'x' ? ['l', 'r'] : [];
  for (const side of sides) {
    const g = document.createElement('span');
    g.className = `panel-grip panel-grip-${side}`;
    if (side.length === 1) {
      g.tabIndex = 0; g.setAttribute('role', 'separator'); g.setAttribute('aria-orientation', side === 'b' ? 'horizontal' : 'vertical');
      g.setAttribute('aria-label', `${p.def.name}：拖动${{l: '左', r: '右', b: '下'}[side]}边缘调整${side === 'b' ? '高度' : '宽度'}，方向键微调`);
    } else g.setAttribute('aria-hidden', 'true');
    p.el.appendChild(g); bindResize(p, g, side);
  }
}
function buildHome(p) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'panel-home'; b.innerHTML = HOME_ICON;
  b.title = '归位：回到默认位置与大小'; b.setAttribute('aria-label', `${p.def.name}归位`);
  const host = p.def.host ? $(p.def.host, p.el) : null;
  if (host) host.insertBefore(b, p.def.hostBefore ? $(p.def.hostBefore, host) : null);
  else { b.classList.add('is-corner'); p.el.appendChild(b); }
  b.addEventListener('click', e => { e.stopPropagation(); reset(p.def.id); });
}

/* ---------- 对外 ---------- */
function toggleDock(id, force) {
  const p = panels.get(id); if (!p) return;
  const open = typeof force === 'boolean' ? force : !isOpen(p);
  p.el.dataset.open = String(open); lastDock = id;
  if (floating(p)) {
    if (open && p.st.h == null) p.st.h = clamp(440, p.def.minH, innerHeight - EDGE * 2);
    place(p); raise(p);
  }
  settle();
}
function reset(id) {
  const p = panels.get(id); if (!p || !p.st) return;
  dock(p); settle(); toast(`「${p.def.name}」已归位`);
}
function resetAll() {
  for (const p of panels.values()) { if (p.st) dock(p); if (p.def.dock) p.el.dataset.open = String(enabled); }
  lastDock = 'paramDock'; settle(); toast('已恢复默认布局');
}
function setSnap(on) {
  snapOn = !!on;
  const b = $('#snapToggle');
  if (b) { b.setAttribute('aria-pressed', String(snapOn)); b.textContent = `磁吸对齐 · ${snapOn ? '开' : '关'}`; }
}
function refresh() {
  const on = innerWidth > NARROW;
  if (on !== enabled || !document.body.dataset.layout) { enabled = on; document.body.dataset.layout = on ? 'free' : 'fixed'; }
  for (const p of panels.values()) { if (!p.st) continue; if (enabled) place(p); else clearFloat(p); }
  dockFit(); syncDockAria(); syncZones();
}
function init(opts = {}) {
  if (panels.size) return;
  if (opts.toast) toast = opts.toast;
  const stored = readStore();
  storedOpen = stored && stored.open && typeof stored.open === 'object' ? {...stored.open} : {};
  enabled = innerWidth > NARROW;
  for (const def of DEFS) {
    const el = $(def.sel), handle = el && (def.handle ? $(def.handle, el) : el);
    if (!handle) continue;
    const p = {def, el, handle, st: validState(stored && stored.panels && stored.panels[def.id])};
    panels.set(def.id, p);
    el.classList.add('ui-panel'); handle.classList.add('panel-handle');
    buildGrips(p); buildHome(p); bindMove(p);
    el.addEventListener('pointerdown', () => raise(p), true);
    if (def.dock) el.dataset.open = String(enabled && storedOpen[def.id] !== false);
    if (p.st) order.push(p);
  }
  const mk = cls => { const n = document.createElement('div'); n.className = cls; n.hidden = true; n.setAttribute('aria-hidden', 'true'); document.body.appendChild(n); return n; };
  guideX = mk('snap-guide snap-guide-x'); guideY = mk('snap-guide snap-guide-y');
  ghost = mk('panel-ghost'); ghost.innerHTML = '<span>松开归位</span>';
  setSnap(!stored || stored.snap !== false);
  const menu = $('#layoutMenu');
  $('#layoutReset')?.addEventListener('click', () => { resetAll(); if (menu) menu.open = false; });
  $('#snapToggle')?.addEventListener('click', () => { setSnap(!snapOn); save(); toast(`磁吸对齐已${snapOn ? '开启' : '关闭'}`); });

  let frame = 0;
  const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (!busy) refresh(); }); };
  window.addEventListener('resize', later);
  new MutationObserver(later).observe(document.body, {attributes: true, attributeFilter: ['data-stage']});
  const rec = $('#recordPanel');
  if (rec) new MutationObserver(() => { document.body.dataset.record = rec.hidden ? 'closed' : 'open'; later(); }).observe(rec, {attributes: true, attributeFilter: ['hidden']});
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => { if (!busy) syncZones(); });
    for (const s of ['.top-tools', '.lifebar', '.dock-col']) { const el = $(s); if (el) ro.observe(el); }
  }
  refresh();
  order.forEach((x, i) => { if (x.el.closest('.stage-ui')) x.el.style.zIndex = String(20 + i); });
}

LS.panels = {init, toggleDock, reset, resetAll, refresh};
})();
