/* ============================================================
   声音实验室 · 布局
   · 面板：拖动标题栏移动、双击归位、折叠；位置写入本地记忆；点击置顶
   · 舞台自由区：扣除停靠面板后的中心区域，主体始终居中于可见空间
   · 取景：全屏 / 手机 / 平板（参照《生境光谱场》）——暗色环境、屏幕溢光、拖动机身平移、双击复位
   · 数值编辑：每一个滑块旁自动生成数字输入框，双向同步
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE = 'living-sound-layout-v2';
const DEVICES = {
  full: {name: '全屏', en: 'FULL'},
  phone: {name: '手机', en: 'PHONE', cm: [7.4, 16], bezel: .3, radius: 1.05, screenR: .82},
  tablet: {name: '平板', en: 'TABLET', cm: [26.4, 19], bezel: .62, radius: 1.15, screenR: .55}
};
let store = {panels: {}, collapsed: {}, device: 'full', deviceOffset: {x: 0, y: 0}};
try { store = {...store, ...JSON.parse(localStorage.getItem(STORE) || '{}')}; } catch {}
const save = () => { clearTimeout(save.t); save.t = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(store)); } catch {} }, 200); };
let zTop = 30, onChange = () => {}, toast = () => {};
const narrow = () => innerWidth < 760;

function place(panel, x, y) {
  const r = panel.getBoundingClientRect(), nx = clamp(x, 6 - r.width * .6, innerWidth - 40), ny = clamp(y, 6, innerHeight - 36);
  Object.assign(panel.style, {left: `${nx}px`, top: `${ny}px`, right: 'auto', bottom: 'auto'});
  panel.dataset.floating = 'true';
  return {x: nx, y: ny};
}
function reset(panel) {
  for (const k of ['left', 'top', 'right', 'bottom']) panel.style[k] = '';
  delete panel.dataset.floating; delete store.panels[panel.dataset.panel]; save(); onChange();
}
function setupPanel(panel) {
  const id = panel.dataset.panel, head = $('.panel-head', panel);
  if (!head || panel.dataset.ready) return; panel.dataset.ready = '1';
  panel.addEventListener('pointerdown', () => { panel.style.zIndex = ++zTop; }, true);
  if (store.collapsed[id]) panel.dataset.collapsed = 'true';
  $('[data-collapse]', panel)?.addEventListener('click', e => { e.stopPropagation(); const c = panel.dataset.collapsed !== 'true'; panel.dataset.collapsed = String(c); store.collapsed[id] = c; save(); setTimeout(onChange, 260); });
  let drag = null;
  head.addEventListener('pointerdown', e => {
    if (narrow() || e.button !== 0 || e.target.closest('button, input, select, a, label')) return;
    const r = panel.getBoundingClientRect(); drag = {dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false, id: e.pointerId};
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.movementX, e.movementY) < .5 && !panel.dataset.floating) { drag.moved = true; }
    drag.moved = true; panel.dataset.dragging = 'true';
    store.panels[id] = place(panel, e.clientX - drag.dx, e.clientY - drag.dy);
  });
  const end = () => { if (!drag) return; drag = null; delete panel.dataset.dragging; save(); onChange(); };
  head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
  head.addEventListener('dblclick', e => { if (e.target.closest('button, input, select')) return; reset(panel); toast('面板已归位'); });
  if (store.panels[id] && !narrow()) requestAnimationFrame(() => place(panel, store.panels[id].x, store.panels[id].y));
}
function resetAll() { $$('.panel[data-panel]').forEach(p => { for (const k of ['left', 'top', 'right', 'bottom']) p.style[k] = ''; delete p.dataset.floating; delete p.dataset.collapsed; }); store.panels = {}; store.collapsed = {}; save(); onChange(); }

/* 自由舞台：可见、停靠在边缘的面板会把舞台中心推向剩余空间 */
function freeRect(canvas, ignoreDevice = false) {
  const cr = canvas.getBoundingClientRect();
  if (!ignoreDevice && document.body.dataset.device !== 'full' && !narrow()) return {x: 0, y: 0, w: cr.width, h: cr.height};
  let x0 = cr.left, x1 = cr.right, y0 = cr.top + 64, y1 = cr.bottom;
  for (const p of $$('.panel[data-panel], .lifebar')) {
    if (p.dataset.collapsed === 'true' && p.classList.contains('panel')) continue;
    const r = p.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const tall = r.height > cr.height * .38, wide = r.width > cr.width * .45;
    if (narrow()) { if (wide && r.top > cr.height * .45) y1 = Math.min(y1, r.top); continue; }
    if (tall && r.left < cr.left + cr.width * .3 && r.right < cr.left + cr.width * .5) x0 = Math.max(x0, r.right);
    else if (tall && r.right > cr.left + cr.width * .7 && r.left > cr.left + cr.width * .5) x1 = Math.min(x1, r.left);
    else if (wide && r.top > cr.top + cr.height * .5) y1 = Math.min(y1, r.top);
  }
  if (x1 - x0 < 260) { x0 = cr.left; x1 = cr.right; }
  if (y1 - y0 < 220) { y0 = cr.top + 40; y1 = cr.bottom; }
  return {x: x0 - cr.left, y: y0 - cr.top, w: x1 - x0, h: y1 - y0};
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
  document.body.dataset.device = id; stage.hidden = false;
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
  addEventListener('resize', () => { clearTimeout(setupDevice.t); setupDevice.t = setTimeout(() => { layoutDevice(); if (narrow()) $$('.panel[data-floating]').forEach(p => { for (const k of ['left', 'top', 'right', 'bottom']) p.style[k] = ''; }); }, 120); });
}
function screenGlow(hex) { document.documentElement.style.setProperty('--screen', hex); }

/* ---------- 数值编辑：滑块 ⇄ 数字输入 ---------- */
const decimals = step => { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; };
function enhanceRanges(root = document) {
  for (const range of $$('input[type="range"]', root)) {
    if (range.dataset.num || range.closest('[data-no-num]')) continue;
    range.dataset.num = '1';
    const num = document.createElement('input');
    num.type = 'number'; num.className = 'num'; num.min = range.min; num.max = range.max; num.step = range.step || 'any'; num.inputMode = 'decimal';
    num.setAttribute('aria-label', `${range.getAttribute('aria-label') || range.labels?.[0]?.textContent || '数值'} · 精确输入`);
    num.value = Number(range.value).toFixed(decimals(range.step));
    if (range.disabled) num.disabled = true;
    range.insertAdjacentElement('afterend', num);
    range._num = num;
    range.addEventListener('input', () => { if (document.activeElement !== num) num.value = Number(range.value).toFixed(decimals(range.step)); });
    const commit = () => {
      const v = Number(num.value); if (!Number.isFinite(v)) { num.value = range.value; return; }
      range.value = String(clamp(v, Number(range.min), Number(range.max)));
      range.dispatchEvent(new Event('input', {bubbles: true})); range.dispatchEvent(new Event('change', {bubbles: true}));
    };
    num.addEventListener('change', commit);
    num.addEventListener('keydown', e => { if (e.key === 'Enter') { commit(); num.blur(); } });
  }
}
function syncNumbers() {
  for (const range of $$('input[type="range"][data-num]')) {
    const num = range._num; if (!num || document.activeElement === num) continue;
    const text = Number(range.value).toFixed(decimals(range.step)); if (num.value !== text) num.value = text;
    num.disabled = range.disabled;
  }
}

function init(opts = {}) {
  onChange = opts.onChange || onChange; toast = opts.toast || toast;
  $$('.panel[data-panel]').forEach(setupPanel);
  setupDevice();
  $$('button[data-device]').forEach(b => b.addEventListener('click', () => setDevice(b.dataset.device)));
  enhanceRanges();
  new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('.panel[data-panel]')) setupPanel(n); enhanceRanges(n); } }).observe(document.body, {childList: true, subtree: true});
  setDevice(store.device);
}

SL.Layout = {init, freeRect, setDevice, layoutDevice, resetAll, enhanceRanges, syncNumbers, screenGlow, get device() { return store.device; }, DEVICES};
})();
