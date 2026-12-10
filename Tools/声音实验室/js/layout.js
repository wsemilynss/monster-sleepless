/* ============================================================
   声音实验室 · 布局（参照《生命感色彩系统》的面板系统）
   · 停靠：左栏（视觉）/ 右栏（声音 · 研究）/ 中下堆叠（生命节拍 · 制作台 · 对照 · 时间线）互不遮挡；
     停靠面板的内侧边缘可拖动伸缩，相邻面板与舞台随之重新排布（磁吸平铺）
   · 浮动：拖动标题栏（工具条拖动左端握把）即可脱离停靠，自由移动、四边缩放；
     靠近屏幕边、居中线或其他面板边缘时自动吸附并显示参考线（按住 Ctrl / ⌘ / Alt 暂停磁吸）；
     拖回原位附近出现「松开归位」虚影，松开即重新停靠
   · 版式：设计 / 编曲 / 对照 / 舞台 四种预设，分别优化「调视觉」「写音乐」「看声画对应」「只看舞台」
   · 舞台：在所有可见面板之外寻找最大的空白矩形，主体始终居中于其中——编辑时画面不会被挡住
   · 取景（全屏 / 手机 / 平板）与数值输入框沿用原有功能
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE = 'living-sound-layout-v3', OLD = 'living-sound-layout-v2';
const M = 16, G = 12, EDGE = 8, SNAP = 12, HOME = 32, START = 5, NEAR = 44, NARROW = 760;
const DEVICES = {
  full: {name: '全屏', en: 'FULL'},
  phone: {name: '手机', en: 'PHONE', cm: [7.4, 16], bezel: .3, radius: 1.05, screenR: .82},
  tablet: {name: '平板', en: 'TABLET', cm: [26.4, 19], bezel: .62, radius: 1.15, screenR: .55}
};
const WORKSPACES = {
  design: {name: '设计', note: '左视觉 · 右声音 · 中间舞台；制作台在两栏之间', deckVh: .42},
  arrange: {name: '编曲', note: '分轨编曲铺满底部，舞台在上方居中，两侧面板缩到编曲区之上', deckVh: .54},
  compare: {name: '对照', note: '舞台 + 声画对照 + 制作台同时可见：边改边看两者如何互相影响', deckVh: .34},
  stage: {name: '舞台', note: '只留工具条与节拍，面板全部收起，用于体验与录制', deckVh: .42}
};
const ICON_HOME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.6h4.6"/></svg>';
/* resize：xy = 四边缩放；x = 只调宽；缺省 = 只移动。edge / zone：停靠时可拖动的内侧边缘与其对应的布局变量 */
const DEFS = [
  {id: 'visual', name: '视觉对象', sel: '#visualPanel', handle: '.panel-head', resize: 'xy', minW: 240, minH: 140, edge: 'r', zone: 'lw', zmin: 240, zmax: 560},
  {id: 'sound', name: '声音设计', sel: '#soundPanel', handle: '.panel-head', resize: 'xy', minW: 260, minH: 140, edge: 'l', zone: 'rw', zmin: 260, zmax: 600},
  {id: 'research', name: '实验检查器', sel: '#researchPanel', handle: '.panel-head', resize: 'xy', minW: 260, minH: 140, edge: 'l', zone: 'rw', zmin: 260, zmax: 600},
  {id: 'compare', name: '声画对照', sel: '#comparePanel', handle: '.panel-head', resize: 'xy', minW: 380, minH: 110, edge: 't', zone: 'cmp', zmin: 120, zmax: 620},
  {id: 'timeline', name: '事件时间线', sel: '#timelinePanel', handle: '.panel-head', resize: 'xy', minW: 380, minH: 110, edge: 't', zone: 'tlh', zmin: 120, zmax: 520},
  {id: 'deck', name: '深度制作台', sel: '#studioDeck', handle: '.studio-head', resize: 'xy', minW: 560, minH: 220, edge: 't', zone: 'deckH', zmin: 220, zmax: 9999},
  {id: 'lifebar', name: '生命节拍', sel: '#lifebar', handle: '.bar-grip', resize: 'x', minW: 420, grip: true},
  {id: 'tools', name: '舞台工具', sel: '.stage-tools', handle: '.bar-grip', grip: true},
  {id: 'presence', name: '状态', sel: '.presence', handle: null},
  {id: 'record', name: '录制与导出', sel: '#recordPanel', handle: '.panel-head', resize: 'x', minW: 300}
];

let store = {v: 3, snap: true, ws: 'design', zones: {}, deckH: {}, panels: {}, collapsed: {}, device: 'full', deviceOffset: {x: 0, y: 0}};
try { const old = JSON.parse(localStorage.getItem(OLD) || 'null'); if (old) { store.device = old.device || 'full'; store.deviceOffset = old.deviceOffset || store.deviceOffset; store.collapsed = old.collapsed || {}; } } catch {}
try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && s.v === 3) store = {...store, ...s}; } catch {}
const save = () => { clearTimeout(save.t); save.t = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(store)); } catch {} }, 200); };
const panels = new Map();
let onChange = () => {}, toast = () => {}, enabled = true, busy = false, order = [], guideX, guideY, ghost;
const narrow = () => innerWidth <= NARROW;
const rectOf = el => { const r = el.getBoundingClientRect(); return {l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height}; };
const shown = p => { if (!p.el || p.el.hidden) return false; const r = p.el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(p.el).display !== 'none'; };
const floating = p => enabled && !!store.panels[p.def.id];
const noMagnet = e => e.ctrlKey || e.metaKey || e.altKey;
const cssNum = (name, fb) => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)); return Number.isFinite(v) ? v : fb; };

/* ---------- 停靠分区：计算各区的 CSS 变量 ---------- */
function zone(name, fb) { return Number.isFinite(store.zones[name]) ? store.zones[name] : fb; }
function deckH() { const ws = store.ws, v = store.deckH[ws]; return clamp(Number.isFinite(v) ? v : innerHeight * WORKSPACES[ws].deckVh, 220, innerHeight - 180); }
function syncZones() {
  const B = document.body, set = (k, v) => B.style.setProperty(k, `${Math.round(v)}px`);
  B.dataset.workspace = store.ws;
  for (const [k, css] of [['lw', '--lw'], ['rw', '--rw'], ['cmp', '--cmp']]) { if (Number.isFinite(store.zones[k])) set(css, k === 'cmp' ? Math.min(store.zones[k], innerHeight * .6) : Math.min(store.zones[k], Math.max(240, innerWidth * .3))); else B.style.removeProperty(css); }
  if (!enabled) return;
  const docked = id => { const p = panels.get(id); return p && !floating(p) && shown(p) && p.el.dataset.collapsed !== 'true' ? p : null; };
  const dockedAny = id => { const p = panels.get(id); return p && !floating(p) && shown(p) ? p : null; };
  const lw = cssNum('--lw', 304), rw = cssNum('--rw', 336);
  const left = dockedAny('visual') ? M + (B.style.getPropertyValue('--lw') ? parseFloat(B.style.getPropertyValue('--lw')) : lw) + G : M;
  const right = dockedAny('sound') || dockedAny('research') ? M + (B.style.getPropertyValue('--rw') ? parseFloat(B.style.getPropertyValue('--rw')) : rw) + G : M;
  const life = dockedAny('lifebar'), lifeH = life ? life.el.offsetHeight : 0, deck = dockedAny('deck'), dh = deckH();
  let colL = M, colR = M, base = M;
  if ((store.ws === 'arrange' || innerWidth < 1200) && deck) {
    set('--deck-l', M); set('--deck-r', M); set('--deck-b', M);
    colL = colR = M + dh + G;
    set('--life-l', left); set('--life-r', right); set('--life-b', colL);
    base = colL + (life ? lifeH + G : 0);
  } else {
    set('--life-l', left); set('--life-r', right); set('--life-b', M);
    base = M + (life ? lifeH + G : 0);
    set('--deck-l', left); set('--deck-r', right); set('--deck-b', base);
    if (deck) base += dh + G;
  }
  set('--deck-h', dh); set('--colL-b', colL); set('--colR-b', colR);
  set('--mid-l', left); set('--mid-r', right); set('--mid-b', base);
  set('--tl-h', zone('tlh', 176));
}

/* ---------- 浮动 ---------- */
function anchor(st, l, t, w, h) {
  st.ax = l + w / 2 > innerWidth / 2 ? 'r' : 'l'; st.dx = st.ax === 'l' ? l : innerWidth - l - w;
  st.ay = t + h / 2 > innerHeight / 2 ? 'b' : 't'; st.dy = st.ay === 't' ? t : innerHeight - t - h;
}
function place(p) {
  const st = store.panels[p.def.id], s = p.el.style; if (!st) return;
  p.el.classList.add('is-floating'); p.el.dataset.floating = 'true';
  const collapsed = p.el.dataset.collapsed === 'true';
  s.width = st.w != null ? `${Math.min(st.w, innerWidth - EDGE * 2)}px` : '';
  s.height = st.h != null && !collapsed ? `${Math.min(st.h, innerHeight - EDGE * 2)}px` : '';
  s.left = st.ax === 'l' ? `${st.dx}px` : 'auto'; s.right = st.ax === 'r' ? `${st.dx}px` : 'auto';
  s.top = st.ay === 't' ? `${st.dy}px` : 'auto'; s.bottom = st.ay === 'b' ? `${st.dy}px` : 'auto';
  s.transform = 'none';
  const r = p.el.getBoundingClientRect(); if (!r.width) return;
  const l = clamp(r.left, EDGE, Math.max(EDGE, innerWidth - r.width - EDGE)), t = clamp(r.top, EDGE, Math.max(EDGE, innerHeight - Math.min(r.height, 48) - EDGE));
  if (Math.abs(l - r.left) > .5 || Math.abs(t - r.top) > .5) { anchor(st, l, t, r.width, r.height); place(p); }
}
function clearFloat(p) { p.el.classList.remove('is-floating', 'is-dragging', 'is-resizing'); delete p.el.dataset.floating; for (const k of ['left', 'top', 'right', 'bottom', 'width', 'height', 'zIndex', 'transform']) p.el.style[k] = ''; }
function dock(p) { clearFloat(p); delete store.panels[p.def.id]; order = order.filter(x => x !== p); }
function floatAt(p) {
  const r = rectOf(p.el), st = {w: p.def.resize ? r.w : null, h: p.def.resize === 'xy' && p.el.dataset.collapsed !== 'true' ? r.h : null};
  anchor(st, r.l, r.t, r.w, r.h); store.panels[p.def.id] = st; place(p);
}
function raise(p) { if (!floating(p)) return; order = order.filter(x => x !== p); order.push(p); order.forEach((x, i) => { x.el.style.zIndex = String(30 + i); }); }
function measureHome(p) {
  if (!floating(p)) return rectOf(p.el);
  const keep = {}; for (const k of ['left', 'top', 'right', 'bottom', 'width', 'height', 'transform']) { keep[k] = p.el.style[k]; p.el.style[k] = ''; }
  p.el.classList.remove('is-floating'); const r = rectOf(p.el); p.el.classList.add('is-floating');
  for (const k of Object.keys(keep)) p.el.style[k] = keep[k];
  return r;
}
function neighbours(p) { return [...panels.values()].filter(o => o !== p && shown(o)).map(o => rectOf(o.el)).concat([rectOf($('.topbar'))].filter(r => r.w)); }

/* ---------- 磁吸 ---------- */
function nearest(list, v) { let best = null; for (const [value, guide] of list) { const d = Math.abs(value - v); if (d <= SNAP && (!best || d < best.d)) best = {v: value, g: guide, d}; } return best; }
function snapMove(r, others) {
  const vw = innerWidth, vh = innerHeight, xs = [[M, M], [vw - M - r.w, vw - M], [(vw - r.w) / 2, vw / 2]], ys = [[cssNum('--top', 72), cssNum('--top', 72)], [vh - M - r.h, vh - M], [(vh - r.h) / 2, vh / 2]];
  const right = r.l + r.w, bottom = r.t + r.h;
  for (const o of others) {
    const nearY = r.t < o.b + NEAR && bottom > o.t - NEAR, nearX = r.l < o.r + NEAR && right > o.l - NEAR;
    if (nearY) { xs.push([o.r + G, o.r + G / 2], [o.l - G - r.w, o.l - G / 2]); ys.push([o.t, o.t], [o.b - r.h, o.b]); }
    if (nearX) { ys.push([o.b + G, o.b + G / 2], [o.t - G - r.h, o.t - G / 2]); xs.push([o.l, o.l], [o.r - r.w, o.r]); }
  }
  const x = nearest(xs, r.l), y = nearest(ys, r.t);
  return {l: x ? x.v : r.l, t: y ? y.v : r.t, gx: x?.g ?? null, gy: y?.g ?? null};
}
function snapEdge(v, horizontal, r, others) {
  const list = horizontal ? [[M, M], [innerWidth - M, innerWidth - M], [innerWidth / 2, innerWidth / 2]] : [[innerHeight - M, innerHeight - M], [cssNum('--top', 72), cssNum('--top', 72)]];
  for (const o of others) {
    if (horizontal ? !(r.t < o.b + 120 && r.b > o.t - 120) : !(r.l < o.r + 120 && r.r > o.l - 120)) continue;
    const a = horizontal ? o.l : o.t, b = horizontal ? o.r : o.b;
    list.push([a, a], [b, b], [a - G, a - G / 2], [b + G, b + G / 2]);
  }
  return nearest(list, v);
}
function homeHit(home, l, t, w, h) {
  if (!home?.w) return null;
  const corners = [[l, t, home.l, home.t], [l + w, t, home.r, home.t], [l, t + h, home.l, home.b], [l + w, t + h, home.r, home.b]];
  let best = null; corners.forEach(([x, y, hx, hy], i) => { const d = Math.hypot(x - hx, y - hy); if (d <= HOME && (!best || d < best.d)) best = {d, i}; });
  return best ? {l: best.i % 2 ? home.r - w : home.l, t: best.i > 1 ? home.b - h : home.t} : null;
}
function guides(x, y) {
  guideX.hidden = x == null; guideY.hidden = y == null;
  if (x != null) guideX.style.left = `${Math.round(x)}px`; if (y != null) guideY.style.top = `${Math.round(y)}px`;
}
function suppressClick() { const stop = e => { e.preventDefault(); e.stopPropagation(); }; window.addEventListener('click', stop, {capture: true, once: true}); setTimeout(() => window.removeEventListener('click', stop, true), 60); }
function settle() { guides(null, null); syncZones(); save(); onChange(); }

/* ---------- 拖动 ---------- */
function bindMove(p) {
  const handle = p.handle; let d = null;
  const track = on => { for (const [type, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) window[on ? 'addEventListener' : 'removeEventListener'](type, fn, true); };
  handle.addEventListener('pointerdown', e => {
    if (!enabled || e.button !== 0 || !e.isPrimary) return;
    if (handle !== e.target && e.target.closest('button, input, select, textarea, a, label, summary, .knob, .panel-grip, .module-tabs') && !e.target.closest('.bar-grip')) return;
    d = {id: e.pointerId, x: e.clientX, y: e.clientY, on: false}; track(true);
  });
  function move(e) {
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) { if (!(e.buttons & 1)) { d = null; track(false); return; } if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < START) return; begin(); }
    const el = p.el, w = el.offsetWidth, h = el.offsetHeight;
    let l = d.l + e.clientX - d.x, t = d.t + e.clientY - d.y, gx = null, gy = null;
    const home = noMagnet(e) ? null : homeHit(d.home, l, t, w, h);
    if (home) ({l, t} = home); else if (store.snap && !noMagnet(e)) ({l, t, gx, gy} = snapMove({l, t, w, h}, d.others));
    const cl = clamp(l, EDGE, Math.max(EDGE, innerWidth - w - EDGE)), ct = clamp(t, EDGE, Math.max(EDGE, innerHeight - Math.min(h, 60) - EDGE));
    d.hit = !!home; Object.assign(el.style, {left: `${cl}px`, top: `${ct}px`, right: 'auto', bottom: 'auto'});
    ghost.dataset.hit = String(!!home); guides(cl === l ? gx : null, ct === t ? gy : null);
  }
  function begin() {
    d.on = true; busy = true;
    const before = rectOf(p.el); d.home = measureHome(p); d.was = floating(p);
    if (!d.was) floatAt(p);
    p.el.classList.add('is-dragging'); document.body.classList.add('panel-dragging'); raise(p);
    const r = rectOf(p.el); d.l = before.l; d.t = before.t;
    if (d.x < before.l || d.x > before.l + r.w) d.l = d.x - r.w / 2;
    d.others = neighbours(p);
    Object.assign(ghost.style, {left: `${d.home.l}px`, top: `${d.home.t}px`, width: `${d.home.w}px`, height: `${Math.max(36, d.home.h)}px`, borderRadius: getComputedStyle(p.el).borderRadius});
    ghost.dataset.hit = 'false'; ghost.hidden = false;
  }
  function end(e) {
    if (!d || e.pointerId !== d.id) return;
    const was = d; d = null; track(false); if (!was.on) return;
    busy = false; ghost.hidden = true; p.el.classList.remove('is-dragging'); document.body.classList.remove('panel-dragging'); suppressClick();
    if (e.type === 'pointerup' && was.hit) { dock(p); if (was.was) toast(`「${p.def.name}」已归位`); }
    else { const r = rectOf(p.el), st = store.panels[p.def.id]; anchor(st, r.l, r.t, r.w, r.h); place(p); }
    settle();
  }
  handle.addEventListener('dblclick', e => { if (e.target.closest('button, input, select, .knob')) return; if (floating(p)) { dock(p); settle(); toast(`「${p.def.name}」已归位`); } });
}

/* ---------- 缩放：浮动 = 改自身尺寸；停靠 = 改布局变量（相邻面板与舞台一起重排） ---------- */
function bindResize(p, grip, side) {
  let d = null;
  grip.addEventListener('pointerdown', e => {
    if (!enabled || e.button !== 0) return; e.preventDefault(); e.stopPropagation();
    const docked = grip.classList.contains('dock-grip');
    if (!docked && !floating(p)) floatAt(p);
    const r = rectOf(p.el);
    d = {id: e.pointerId, x: e.clientX, y: e.clientY, r, docked, start: docked ? zoneValue(p) : null, others: neighbours(p)};
    if (!docked) Object.assign(p.el.style, {left: `${r.l}px`, top: `${r.t}px`, right: 'auto', bottom: 'auto', width: `${r.w}px`});
    busy = true; p.el.classList.add('is-resizing'); document.body.classList.add('panel-dragging'); raise(p);
    try { grip.setPointerCapture(e.pointerId); } catch {}
  });
  grip.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y, magnet = store.snap && !noMagnet(e);
    if (d.docked) { const delta = side === 'r' ? dx : side === 'l' ? -dx : -dy; setZone(p, d.start + delta); return; }
    const {r, others} = d, def = p.def, s = p.el.style; let gx = null, gy = null;
    if (side.includes('l') || side.includes('r')) {
      const rt = side.includes('r'); let x = (rt ? r.r : r.l) + dx; const hit = magnet ? snapEdge(x, true, r, others) : null; if (hit) x = hit.v;
      const maxW = rt ? innerWidth - EDGE - r.l : r.r - EDGE, w = clamp(rt ? x - r.l : r.r - x, Math.min(def.minW || 200, maxW), maxW);
      s.width = `${w}px`; if (!rt) s.left = `${r.r - w}px`; if (hit) gx = hit.g;
    }
    if (side.includes('b') || side.includes('t')) {
      const bt = side.includes('b'); let y = (bt ? r.b : r.t) + dy; const hit = magnet ? snapEdge(y, false, r, others) : null; if (hit) y = hit.v;
      const maxH = bt ? innerHeight - EDGE - r.t : r.b - EDGE, h = clamp(bt ? y - r.t : r.b - y, Math.min(def.minH || 120, maxH), maxH);
      s.height = `${h}px`; if (!bt) s.top = `${r.b - h}px`; if (hit) gy = hit.g;
    }
    guides(gx, gy);
  });
  const end = e => {
    if (!d || (e && e.pointerId !== d.id)) return;
    const was = d; d = null; busy = false; p.el.classList.remove('is-resizing'); document.body.classList.remove('panel-dragging');
    if (!was.docked) { const r = rectOf(p.el), st = store.panels[p.def.id]; st.w = r.w; if (p.def.resize === 'xy') st.h = r.h; anchor(st, r.l, r.t, r.w, r.h); place(p); }
    settle();
  };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end); grip.addEventListener('lostpointercapture', () => end());
  grip.addEventListener('dblclick', e => { if (!grip.classList.contains('dock-grip')) return; e.stopPropagation(); if (p.def.zone === 'deckH') delete store.deckH[store.ws]; else delete store.zones[p.def.zone]; settle(); });
  grip.addEventListener('keydown', e => {
    if (!grip.classList.contains('dock-grip')) return;
    const k = e.key, step = e.shiftKey ? 48 : 12, s = p.def.edge;
    const delta = (s === 'r' && k === 'ArrowRight') || (s === 'l' && k === 'ArrowLeft') || (s === 't' && k === 'ArrowUp') ? step : (s === 'r' && k === 'ArrowLeft') || (s === 'l' && k === 'ArrowRight') || (s === 't' && k === 'ArrowDown') ? -step : 0;
    if (!delta) return; e.preventDefault(); setZone(p, zoneValue(p) + delta); settle();
  });
}
function zoneValue(p) {
  const z = p.def.zone; if (z === 'deckH') return deckH();
  if (z === 'lw' || z === 'rw' || z === 'cmp') return zone(z, cssNum(`--${z}`, z === 'cmp' ? 214 : 300));
  return zone(z, 176);
}
function setZone(p, v) {
  const z = p.def.zone, max = z === 'deckH' ? innerHeight - 180 : z === 'lw' || z === 'rw' ? Math.min(p.def.zmax, innerWidth * .42) : Math.min(p.def.zmax, innerHeight * .6);
  v = clamp(v, p.def.zmin, max);
  if (z === 'deckH') store.deckH[store.ws] = v; else store.zones[z] = v;
  syncZones(); onChange();
}
function buildGrips(p) {
  if (p.def.zone) {
    const g = document.createElement('span'); g.className = `panel-grip dock-grip dock-grip-${p.def.edge}`; g.tabIndex = 0;
    g.setAttribute('role', 'separator'); g.setAttribute('aria-orientation', p.def.edge === 't' ? 'horizontal' : 'vertical');
    g.setAttribute('aria-label', `${p.def.name}：拖动边缘伸缩（相邻面板随之重排），双击恢复，方向键微调`); g.title = '拖动伸缩 · 双击恢复默认';
    p.el.appendChild(g); bindResize(p, g, p.def.edge);
  }
  const sides = p.def.resize === 'xy' ? ['l', 'r', 't', 'b', 'bl', 'br'] : p.def.resize === 'x' ? ['l', 'r'] : [];
  for (const side of sides) { const g = document.createElement('span'); g.className = `panel-grip float-grip float-grip-${side}`; g.setAttribute('aria-hidden', 'true'); p.el.appendChild(g); bindResize(p, g, side); }
}
function buildHome(p) {
  const head = p.def.handle && p.def.handle !== '.bar-grip' ? $(p.def.handle, p.el) : null; if (!head) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'icon tiny panel-home'; b.innerHTML = ICON_HOME; b.title = '归位：回到停靠位置'; b.setAttribute('aria-label', `${p.def.name}归位`);
  const before = $('[data-collapse], #deckClose, #recordClose', head); (before?.parentElement === head ? head : before?.parentElement || head).insertBefore(b, before || null);
  b.addEventListener('click', e => { e.stopPropagation(); dock(p); settle(); toast(`「${p.def.name}」已归位`); });
}

/* ---------- 版式预设 ---------- */
function setWorkspace(ws, quiet = false) {
  if (!WORKSPACES[ws]) return;
  store.ws = ws; for (const p of panels.values()) if (store.panels[p.def.id] && p.def.id !== 'record') dock(p);
  const B = document.body, col = (id, c) => { const el = panels.get(id)?.el; if (!el) return; el.dataset.collapsed = String(c); store.collapsed[id] = c; };
  if (ws === 'stage') { B.dataset.deck = 'closed'; col('visual', true); col('sound', true); col('research', true); col('compare', true); col('timeline', true); }
  else {
    col('visual', false); col('sound', false); col('research', false); col('timeline', false);
    if (ws === 'design') { const open = document.body.dataset.deck === 'open', c = panels.get('compare'); col('compare', open); if (c) c.auto = open; }
    if (ws === 'arrange') { col('compare', true); openDeck('arrange'); }
    if (ws === 'compare') { col('compare', false); openDeck(window.SoundLab?.production?.module || 'arrange'); }
  }
  $$('[data-workspace-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.workspaceSet === ws)));
  syncZones(); save(); setTimeout(() => { syncZones(); onChange(); }, 280);
  if (!quiet) toast(`版式「${WORKSPACES[ws].name}」· ${WORKSPACES[ws].note}`);
}
function openDeck(module) {
  const app = window.SoundLab; document.body.dataset.deck = 'open';
  if (app && document.body.dataset.view !== 'studio') app.setView('studio');
  if (app && module) app.production.setModule(module);
}
function setSnap(on) { store.snap = !!on; const b = $('#snapToggle'); if (b) { b.setAttribute('aria-pressed', String(store.snap)); b.querySelector('b') && (b.querySelector('b').textContent = store.snap ? '开' : '关'); } }

/* ---------- 舞台自由区：所有可见面板之外的最大空白矩形（偏好接近方形） ---------- */
function freeRect(canvas, ignoreDevice = false, relaxed = false) {
  const cr = canvas.getBoundingClientRect(), minW = relaxed ? 60 : 160, minH = relaxed ? 50 : 140;
  if (!ignoreDevice && document.body.dataset.device !== 'full' && !narrow()) return {x: 0, y: 0, w: cr.width, h: cr.height};
  const top = cr.top + (narrow() ? 64 : cssNum('--top', 72) - 4), bounds = {l: cr.left + 4, t: top, r: cr.right - 4, b: cr.bottom - 4};
  const rects = [];
  for (const el of $$('.panel[data-panel], .lifebar, .stage-tools, .mobile-tabs')) {
    if (el.hidden) continue; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') continue;
    if (el.classList.contains('stage-tools') && r.height < 80) continue;
    rects.push({l: r.left - 6, t: r.top - 6, r: r.right + 6, b: r.bottom + 6});
  }
  const xs = [...new Set([bounds.l, bounds.r, ...rects.flatMap(r => [r.l, r.r])].map(x => clamp(x, bounds.l, bounds.r)))].sort((a, b) => a - b);
  let best = null;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const x0 = xs[i], x1 = xs[j], w = x1 - x0; if (w < minW) continue;
    const blocks = rects.filter(r => r.l < x1 && r.r > x0).map(r => [r.t, r.b]).sort((a, b) => a[0] - b[0]);
    let y = bounds.t;
    const consider = (y0, y1) => { const h = y1 - y0; if (h < minH) return; const score = Math.min(w, h * 1.5) ** 1.4 * Math.sqrt(w * h) ** .6; if (!best || score > best.score) best = {x: x0, y: y0, w, h, score}; };
    for (const [t, b] of blocks) { if (t > y) consider(y, Math.min(t, bounds.b)); y = Math.max(y, b); if (y >= bounds.b) break; }
    if (y < bounds.b) consider(y, bounds.b);
  }
  if (!best) return relaxed ? {x: 0, y: 40, w: cr.width, h: cr.height - 40} : freeRect(canvas, ignoreDevice, true);
  return {x: best.x - cr.left, y: best.y - cr.top, w: best.w, h: best.h};
}

/* ---------- 取景：手机 / 平板 ---------- */
function stageCanvases() { return ['#petCanvas', '#organismCanvas', '#importStage'].map(s => $(s)).filter(Boolean); }
function setDevice(id) {
  if (!DEVICES[id]) id = 'full';
  if (narrow() && id !== 'full') { toast('窄屏下仅支持全屏取景'); id = 'full'; }
  if (store.device !== id) store.deviceOffset = {x: 0, y: 0};
  store.device = id; document.body.dataset.device = id; layoutDevice(); save();
  $$('button[data-device]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.device === id)));
}
function layoutDevice() {
  const id = narrow() ? 'full' : store.device, dev = DEVICES[id], stage = $('#deviceStage');
  document.body.dataset.device = id;
  if (id === 'full') { stageCanvases().forEach(c => c.removeAttribute('style')); if (stage) stage.hidden = true; onChange(); return; }
  stage.hidden = false;
  const area = freeRect({getBoundingClientRect: () => ({left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight})}, true);
  const [cw, ch] = dev.cm, ppc = id === 'phone' ? Math.min(area.h * .9 / ch, area.w * .7 / cw) : Math.min(area.w * .9 / cw, area.h * .9 / ch);
  const dw = cw * ppc, dh = ch * ppc, baseX = area.x + (area.w - dw) / 2, baseY = area.y + (area.h - dh) / 2;
  const dx = clamp(baseX + store.deviceOffset.x, 8, Math.max(8, innerWidth - dw - 8)), dy = clamp(baseY + store.deviceOffset.y, 8, Math.max(8, innerHeight - dh - 8));
  store.deviceOffset = {x: dx - baseX, y: dy - baseY};
  const bz = dev.bezel * ppc, scr = {left: `${dx + bz}px`, top: `${dy + bz}px`, width: `${dw - bz * 2}px`, height: `${dh - bz * 2}px`, borderRadius: `${dev.screenR * ppc}px`};
  stageCanvases().forEach(c => Object.assign(c.style, scr));
  for (const el of $$('.device-glow, .device-bloom, .device-body', stage)) Object.assign(el.style, {left: `${dx}px`, top: `${dy}px`, width: `${dw}px`, height: `${dh}px`, borderRadius: `${dev.radius * ppc}px`});
  onChange();
}
function setupDevice() {
  const stage = $('#deviceStage'); if (!stage) return;
  let drag = null;
  stage.addEventListener('pointerdown', e => { if (store.device === 'full' || e.button !== 0) return; drag = {x: e.clientX, y: e.clientY}; stage.setPointerCapture(e.pointerId); stage.dataset.drag = 'true'; });
  stage.addEventListener('pointermove', e => { if (!drag) return; store.deviceOffset.x += e.clientX - drag.x; store.deviceOffset.y += e.clientY - drag.y; drag = {x: e.clientX, y: e.clientY}; layoutDevice(); });
  const end = () => { if (!drag) return; drag = null; delete stage.dataset.drag; save(); };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('dblclick', () => { store.deviceOffset = {x: 0, y: 0}; layoutDevice(); save(); toast('设备位置已复位'); });
}
function screenGlow(hex) { document.documentElement.style.setProperty('--screen', hex); }

/* ---------- 数值编辑：滑块 ⇄ 数字输入 ---------- */
const decimals = step => { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; };
function enhanceRanges(root = document) {
  for (const range of $$('input[type="range"]', root)) {
    if (range.dataset.num || range.closest('[data-no-num]') || range.closest('.as-knob')) continue;
    range.dataset.num = '1';
    const num = document.createElement('input');
    num.type = 'number'; num.className = 'num'; num.min = range.min; num.max = range.max; num.step = range.step || 'any'; num.inputMode = 'decimal';
    num.setAttribute('aria-label', `${range.getAttribute('aria-label') || range.labels?.[0]?.textContent || '数值'} · 精确输入`);
    num.value = Number(range.value).toFixed(decimals(range.step)); if (range.disabled) num.disabled = true;
    range.insertAdjacentElement('afterend', num); range._num = num;
    range.addEventListener('input', () => { if (document.activeElement !== num) num.value = Number(range.value).toFixed(decimals(range.step)); });
    const commit = () => { const v = Number(num.value); if (!Number.isFinite(v)) { num.value = range.value; return; } range.value = String(clamp(v, Number(range.min), Number(range.max))); range.dispatchEvent(new Event('input', {bubbles: true})); range.dispatchEvent(new Event('change', {bubbles: true})); };
    num.addEventListener('change', commit); num.addEventListener('keydown', e => { if (e.key === 'Enter') { commit(); num.blur(); } });
  }
}
function syncNumbers() {
  for (const range of $$('input[type="range"][data-num]')) {
    const num = range._num; if (!num || document.activeElement === num) continue;
    const text = Number(range.value).toFixed(decimals(range.step)); if (num.value !== text) num.value = text; num.disabled = range.disabled;
  }
}

/* ---------- 初始化 ---------- */
function refresh() {
  const on = !narrow();
  if (on !== enabled) { enabled = on; document.body.dataset.layout = on ? 'free' : 'fixed'; }
  for (const p of panels.values()) { if (!store.panels[p.def.id]) continue; if (enabled) place(p); else clearFloat(p); }
  syncZones(); layoutDevice();
}
function resetAll() {
  for (const p of panels.values()) dock(p);
  store.zones = {}; store.deckH = {}; for (const p of panels.values()) { delete p.el.dataset.collapsed; } store.collapsed = {};
  settle();
}
function init(opts = {}) {
  onChange = opts.onChange || onChange; toast = opts.toast || toast;
  enabled = !narrow(); document.body.dataset.layout = enabled ? 'free' : 'fixed';
  for (const def of DEFS) {
    const el = $(def.sel); if (!el) continue;
    if (def.grip && !$('.bar-grip', el)) { const g = document.createElement('span'); g.className = 'bar-grip'; g.title = '拖动移动 · 双击归位'; g.setAttribute('aria-hidden', 'true'); el.prepend(g); }
    const handle = def.handle ? $(def.handle, el) : el; if (!handle) continue;
    const p = {def, el, handle}; panels.set(def.id, p);
    el.classList.add('ui-panel'); handle.classList.add('panel-handle');
    buildGrips(p); buildHome(p); bindMove(p);
    el.addEventListener('pointerdown', () => raise(p), true);
    if (store.collapsed[def.id] && el.querySelector('[data-collapse]')) el.dataset.collapsed = 'true';
    const btn = $('[data-collapse]', el);
    btn?.addEventListener('click', e => { e.stopPropagation(); const c = el.dataset.collapsed !== 'true'; el.dataset.collapsed = String(c); store.collapsed[def.id] = c; if (store.panels[def.id]) place(p); syncZones(); save(); setTimeout(onChange, 280); });
    if (store.panels[def.id]) order.push(p);
  }
  const mk = cls => { const n = document.createElement('div'); n.className = cls; n.hidden = true; n.setAttribute('aria-hidden', 'true'); document.body.appendChild(n); return n; };
  guideX = mk('snap-guide snap-guide-x'); guideY = mk('snap-guide snap-guide-y'); ghost = mk('panel-ghost'); ghost.innerHTML = '<span>松开归位</span>';
  setSnap(store.snap);
  $('#snapToggle')?.addEventListener('click', () => { setSnap(!store.snap); save(); toast(`磁吸对齐已${store.snap ? '开启' : '关闭'}`); });
  $$('[data-workspace-set]').forEach(b => b.addEventListener('click', () => { setWorkspace(b.dataset.workspaceSet); const m = b.closest('details'); if (m) m.open = false; }));
  $$('[data-workspace-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.workspaceSet === store.ws)));
  setupDevice();
  $$('button[data-device]').forEach(b => b.addEventListener('click', () => setDevice(b.dataset.device)));
  enhanceRanges();
  new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) enhanceRanges(n); }).observe(document.body, {childList: true, subtree: true});
  let frame = 0; const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (!busy) refresh(); }); };
  addEventListener('resize', later);
  /* 视图 / 制作台 / 录制面板开关会改变停靠堆叠：随之重排。
     设计版式下打开制作台时，停靠的声画对照自动收起为标题栏（关闭制作台后恢复），给舞台留出空间 */
  let deckWas = document.body.dataset.deck;
  new MutationObserver(() => {
    const deck = document.body.dataset.deck, cmp = panels.get('compare');
    if (deck !== deckWas && cmp && !store.panels.compare && store.ws === 'design') {
      if (deck === 'open' && cmp.el.dataset.collapsed !== 'true') { cmp.el.dataset.collapsed = 'true'; cmp.auto = true; }
      else if (deck !== 'open' && cmp.auto) { cmp.el.dataset.collapsed = 'false'; cmp.auto = false; }
    }
    deckWas = deck; syncZones(); onChange();
  }).observe(document.body, {attributes: true, attributeFilter: ['data-view', 'data-deck', 'data-object']});
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!busy) { syncZones(); onChange(); } }); for (const p of panels.values()) ro.observe(p.el); }
  for (const p of order) place(p);
  order.forEach((x, i) => { x.el.style.zIndex = String(30 + i); });
  syncZones(); setDevice(store.device);
}

/* 工程文件：保存 / 复原完整版式（版式、停靠分区、浮动面板位置、折叠、取景设备） */
function getState() { return JSON.parse(JSON.stringify(store)); }
function setState(s) {
  if (!s || s.v !== 3) return;
  for (const p of panels.values()) dock(p);
  store = {...store, ...JSON.parse(JSON.stringify(s))};
  for (const p of panels.values()) {
    if (store.collapsed[p.def.id] && p.el.querySelector('[data-collapse]')) p.el.dataset.collapsed = 'true'; else delete p.el.dataset.collapsed;
    if (store.panels[p.def.id]) { order.push(p); if (enabled) place(p); }
  }
  order.forEach((x, i) => { x.el.style.zIndex = String(30 + i); });
  setSnap(store.snap); $$('[data-workspace-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.workspaceSet === store.ws)));
  syncZones(); setDevice(store.device); save(); setTimeout(() => { syncZones(); onChange(); }, 280);
}

SL.Layout = {init, freeRect, setDevice, layoutDevice, resetAll, enhanceRanges, syncNumbers, screenGlow, setWorkspace, syncZones, getState, setState, get device() { return store.device; }, get workspace() { return store.ws; }, DEVICES, WORKSPACES};
})();
