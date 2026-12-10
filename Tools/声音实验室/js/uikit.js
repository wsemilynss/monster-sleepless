/* ============================================================
   声音实验室 · 控件与可视化
   · 旋钮：拖动（上下）/ 滚轮 / 方向键调值，Shift 精细，双击输入数值，Alt+单击回到默认；
     外圈第二道弧 = 视觉联动后的实际值——设定值与画面造成的偏移同时可见
   · knobify：把已有的滑块行转为旋钮，原滑块保留为数据源（其余代码无需修改）
   · 可视化：ADSR 包络、滤波器频响（读真实节点）、振荡器波形、LFO、音色指纹（声谱图）
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp} = SL;
const SWEEP = 270, START = -135;
const polar = (cx, cy, r, deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
const arc = (cx, cy, r, a0, a1) => {
  if (Math.abs(a1 - a0) < .01) return '';
  const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1), large = Math.abs(a1 - a0) > 180 ? 1 : 0, sweep = a1 > a0 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};
const decimals = step => { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; };

/* ---------- 旋钮 ---------- */
function knob(o) {
  const el = document.createElement('div');
  const min = o.min ?? 0, max = o.max ?? 1, step = o.step ?? (o.steps ? 1 : (max - min) / 200), def = o.def ?? o.value ?? min;
  el.className = `knob${o.size === 'lg' ? ' knob-lg' : o.size === 'sm' ? ' knob-sm' : ''}`;
  el.tabIndex = 0; el.setAttribute('role', 'slider'); el.setAttribute('aria-label', o.label || '参数');
  el.setAttribute('aria-valuemin', min); el.setAttribute('aria-valuemax', max);
  if (o.title) el.title = o.title;
  el.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><path class="k-track" d="${arc(24, 24, 19, START, START + SWEEP)}"/><path class="k-mod"/><path class="k-arc"/><circle class="k-cap" cx="24" cy="24" r="13.5"/><line class="k-ptr" x1="24" y1="24" x2="24" y2="13"/></svg><b class="k-val"></b><span class="k-label">${o.label || ''}</span>`;
  if (o.color) el.style.setProperty('--k', o.color);
  const svgArc = el.querySelector('.k-arc'), svgMod = el.querySelector('.k-mod'), ptr = el.querySelector('.k-ptr'), val = el.querySelector('.k-val');
  let value = clamp(o.value ?? def, min, max), mod = null;
  const fmt = v => o.steps ? o.steps[Math.round(v - min)] ?? v : o.format ? o.format(v) : Number(v).toFixed(decimals(step));
  const norm = v => (v - min) / (max - min || 1);
  const quant = v => { const q = Math.round((v - min) / step) * step + min; return clamp(Number(q.toFixed(6)), min, max); };
  const draw = () => {
    const bipolar = min < 0 && max > 0, a = START + norm(value) * SWEEP, zero = bipolar ? START + norm(0) * SWEEP : START;
    svgArc.setAttribute('d', arc(24, 24, 19, Math.min(zero, a), Math.max(zero, a)));
    ptr.setAttribute('transform', `rotate(${a} 24 24)`);
    if (mod != null && Math.abs(mod - value) > (max - min) * .004) { const b = START + norm(mod) * SWEEP; svgMod.setAttribute('d', arc(24, 24, 22.5, Math.min(a, b), Math.max(a, b))); el.dataset.mod = 'true'; }
    else { svgMod.setAttribute('d', ''); delete el.dataset.mod; }
    val.textContent = o.display ? o.display() : fmt(value);
    el.setAttribute('aria-valuenow', value); el.setAttribute('aria-valuetext', val.textContent);
  };
  const set = (v, emit = true, commit = false) => { const nv = quant(v); const changed = nv !== value; value = nv; draw(); if (emit && changed) o.onInput?.(value); if (commit) o.onChange?.(value); };
  let drag = null;
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.altKey) { set(def, true, true); return; }
    e.preventDefault(); el.focus({preventScroll: true});
    drag = {y: e.clientY, x: e.clientX, v: value, id: e.pointerId}; el.setPointerCapture(e.pointerId); el.dataset.active = 'true';
  });
  el.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const range = max - min, sens = e.shiftKey ? 900 : 180, d = ((drag.y - e.clientY) + (e.clientX - drag.x) * .35) / sens * range;
    set(drag.v + d);
  });
  const end = e => { if (!drag || (e && e.pointerId !== drag.id)) return; drag = null; delete el.dataset.active; o.onChange?.(value); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', () => end());
  el.addEventListener('wheel', e => { if (!el.matches(':hover')) return; e.preventDefault(); const k = o.steps ? 1 : (max - min) / (e.shiftKey ? 400 : 60); set(value - Math.sign(e.deltaY) * k, true); clearTimeout(el._w); el._w = setTimeout(() => o.onChange?.(value), 250); }, {passive: false});
  el.addEventListener('keydown', e => {
    const k = o.steps ? 1 : (max - min) / (e.shiftKey ? 400 : 50), map = {ArrowUp: k, ArrowRight: k, ArrowDown: -k, ArrowLeft: -k, PageUp: k * 5, PageDown: -k * 5};
    if (e.key === 'Home') { set(min, true, true); e.preventDefault(); } else if (e.key === 'End') { set(max, true, true); e.preventDefault(); }
    else if (map[e.key] != null) { e.preventDefault(); e.stopPropagation(); set(value + map[e.key], true, true); }
  });
  el.addEventListener('dblclick', e => {
    if (o.steps) return; e.preventDefault();
    const input = document.createElement('input'); input.type = 'number'; input.className = 'k-input'; input.step = 'any'; input.value = Number(value.toFixed(4));
    val.replaceWith(input); input.focus(); input.select();
    const done = ok => { if (ok && Number.isFinite(Number(input.value))) set(Number(input.value), true, true); input.replaceWith(val); draw(); };
    input.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true), {once: true});
  });
  draw();
  el.knob = {set: v => set(v, false), setMod: v => { mod = v; draw(); }, get value() { return value; }, redraw: draw};
  return el;
}

/* ---------- 把滑块行转换成旋钮（.range-row > label + output + input[range]） ---------- */
function knobify(root, opts = {}) {
  for (const row of root.querySelectorAll('.range-row')) {
    const input = row.querySelector('input[type="range"]'); if (!input || row.dataset.knob) continue;
    row.dataset.knob = '1';
    const label = row.querySelector('label')?.textContent.trim() || '', out = row.querySelector('output');
    const k = knob({label: label.replace(/（.*?）/g, ''), title: label, min: Number(input.min), max: Number(input.max), step: Number(input.step) || .01, value: Number(input.value), def: Number(input.getAttribute('value') ?? input.value), color: opts.color,
      display: () => out?.textContent || input.value,
      onInput: v => { input.value = String(v); input.dispatchEvent(new Event('input', {bubbles: true})); },
      onChange: () => input.dispatchEvent(new Event('change', {bubbles: true}))});
    k.dataset.for = input.id || ''; k._input = input;
    row.classList.add('as-knob'); row.before(k);
    if (input.disabled) k.setAttribute('aria-disabled', 'true');
  }
}
function syncKnobs(root = document) {
  for (const k of root.querySelectorAll('.knob')) {
    if (!k._input || k.dataset.active) continue;
    const v = Number(k._input.value); if (v !== k.knob.value) k.knob.set(v); else k.knob.redraw();
    k.toggleAttribute('aria-disabled', k._input.disabled);
  }
}

/* ---------- 画布工具 ---------- */
function fit(canvas) {
  const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  return {ctx, w, h};
}
const css = (name, fb) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb;
function grid(ctx, w, h, nx = 4, ny = 3) {
  ctx.strokeStyle = 'rgba(35,32,50,.07)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = 1; i < nx; i++) { const x = Math.round(w * i / nx) + .5; ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let i = 1; i < ny; i++) { const y = Math.round(h * i / ny) + .5; ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}
function fillStroke(ctx, color, h, alpha = .16) {
  ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.lineTo(ctx._lx ?? 0, h); ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1;
}

/* ADSR：a / d / r 为秒，s 为 0–1；phase = 最近一个音在包络中的位置（秒），用来画实时游标 */
function drawADSR(canvas, {a, d, s, r}, color, phase = null) {
  const f = fit(canvas); if (!f) return; const {ctx, w, h} = f, pad = 6, hold = .35, total = a + d + hold + r, X = t => pad + t / total * (w - pad * 2), Y = v => h - pad - v * (h - pad * 2);
  grid(ctx, w, h, 6, 2);
  ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(a), Y(1));
  for (let i = 1; i <= 16; i++) { const t = i / 16; ctx.lineTo(X(a + d * t), Y(s + (1 - s) * Math.exp(-t * 4))); }
  ctx.lineTo(X(a + d + hold), Y(s));
  for (let i = 1; i <= 16; i++) { const t = i / 16; ctx.lineTo(X(a + d + hold + r * t), Y(s * Math.exp(-t * 4.6))); }
  ctx._lx = X(total); fillStroke(ctx, color, h);
  ctx.fillStyle = 'rgba(35,32,50,.45)'; ctx.font = '600 8.5px ui-monospace, monospace';
  [['A', a / 2], ['D', a + d / 2], ['S', a + d + hold / 2], ['R', a + d + hold + r / 2]].forEach(([t, x]) => ctx.fillText(t, X(x) - 3, h - 2));
  if (phase != null && phase >= 0 && phase < total) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(phase), Y(phase < a ? phase / a : phase < a + d ? s + (1 - s) * Math.exp(-(phase - a) / d * 4) : phase < a + d + hold ? s : s * Math.exp(-(phase - a - d - hold) / r * 4.6)), 3.2, 0, Math.PI * 2); ctx.fill(); }
}
/* 滤波器频响：读取真实 BiquadFilterNode（含 LFO 与画面带来的实时变化） */
const FR = {f: null, m: null, p: null};
function drawFilter(canvas, nodes, color, marker = null) {
  const f = fit(canvas); if (!f) return; const {ctx, w, h} = f, N = 128;
  if (!FR.f) { FR.f = new Float32Array(N); FR.m = new Float32Array(N); FR.p = new Float32Array(N); for (let i = 0; i < N; i++) FR.f[i] = 20 * (20000 / 20) ** (i / (N - 1)); }
  grid(ctx, w, h, 3, 4);
  const mag = new Float32Array(N).fill(1);
  for (const node of nodes) { if (!node?.getFrequencyResponse) continue; node.getFrequencyResponse(FR.f, FR.m, FR.p); for (let i = 0; i < N; i++) mag[i] *= FR.m[i]; }
  const Y = db => h * .3 - db / 24 * h * .55;
  ctx.beginPath();
  for (let i = 0; i < N; i++) { const x = i / (N - 1) * w, db = 20 * Math.log10(Math.max(1e-4, mag[i])); i ? ctx.lineTo(x, clamp(Y(db), 2, h)) : ctx.moveTo(x, clamp(Y(db), 2, h)); }
  ctx._lx = w; fillStroke(ctx, color, h, .14);
  ctx.fillStyle = 'rgba(35,32,50,.4)'; ctx.font = '8.5px ui-monospace, monospace'; [[100, '100'], [1000, '1k'], [10000, '10k']].forEach(([hz, t]) => ctx.fillText(t, Math.log(hz / 20) / Math.log(1000) * w + 2, h - 3));
  if (marker) { const x = Math.log(clamp(marker, 20, 20000) / 20) / Math.log(1000) * w; ctx.strokeStyle = color; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); ctx.setLineDash([]); }
}
const WAVE_FN = {sine: p => Math.sin(p * Math.PI * 2), triangle: p => 1 - 4 * Math.abs(((p + .25) % 1) - .5), sawtooth: p => 2 * (p % 1) - 1, square: p => (p % 1) < .5 ? 1 : -1};
function drawOsc(canvas, types, mix, detune, color, color2) {
  const f = fit(canvas); if (!f) return; const {ctx, w, h} = f; grid(ctx, w, h, 4, 2);
  const cyc = 2, k = 1 + detune / 1200 * 12;
  const line = (fn, c, a) => { ctx.beginPath(); for (let x = 0; x <= w; x++) { const v = fn(x / w * cyc); const y = h / 2 - v * h * .36; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.strokeStyle = c; ctx.globalAlpha = a; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1; };
  const f1 = WAVE_FN[types[0]] || WAVE_FN.sine, f2 = WAVE_FN[types[1]] || WAVE_FN.sine;
  line(f1, color2 || color, .35); line(p => f2(p * k), color2 || color, .35);
  ctx.beginPath(); for (let x = 0; x <= w; x++) { const p = x / w * cyc, v = f1(p) * (1 - mix) + f2(p * k) * mix; const y = h / 2 - v * h * .36; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
}
function drawLFO(canvas, shape, rate, depth, color, t) {
  const f = fit(canvas); if (!f) return; const {ctx, w, h} = f; grid(ctx, w, h, 4, 2);
  const fn = WAVE_FN[shape] || WAVE_FN.sine, cycles = 2;
  ctx.beginPath(); for (let x = 0; x <= w; x++) { const v = fn(x / w * cycles) * depth; const y = h / 2 - v * h * .4; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke();
  const ph = ((t * rate) % cycles) / cycles, v = fn(ph * cycles) * depth;
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(ph * w, h / 2 - v * h * .4, 3.4, 0, Math.PI * 2); ctx.fill();
}

/* ---------- FFT（基 2，就地） ---------- */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr; } }
  }
}
/* 音色指纹：上半为声谱图（时间 × 对数频率），下半为波形包络，并标出谱质心随时间的轨迹 */
function drawFingerprint(canvas, fp, color) {
  const f = fit(canvas); if (!f) return; const {ctx, w, h} = f;
  if (!fp) { ctx.fillStyle = 'rgba(35,32,50,.4)'; ctx.font = '11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('该音色随画面实时生成 · 无离线指纹', w / 2, h / 2); ctx.textAlign = 'left'; return; }
  const {data, sr} = fp, N = 1024, frames = Math.max(24, Math.min(90, Math.floor(w / 4))), hop = Math.floor((data.length - N) / frames), specH = h * .68;
  const rows = 64, img = ctx.createImageData(frames, rows), centroid = [];
  const [cr, cg, cb] = SL.parseHex(SL.isHex(color) ? color : '#b48fd8').map(v => v * 255);
  const re = new Float32Array(N), im = new Float32Array(N);
  let maxDb = -120;
  const mags = [];
  for (let fr = 0; fr < frames; fr++) {
    const off = fr * hop; for (let i = 0; i < N; i++) { re[i] = (data[off + i] || 0) * (.5 - .5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
    fft(re, im); const m = new Float32Array(N / 2); let num = 0, den = 0;
    for (let k = 1; k < N / 2; k++) { m[k] = Math.hypot(re[k], im[k]); num += m[k] * k; den += m[k]; }
    centroid.push(den > 1e-6 ? num / den * sr / N : 0); mags.push(m);
    for (let k = 1; k < N / 2; k++) maxDb = Math.max(maxDb, 20 * Math.log10(m[k] + 1e-9));
  }
  for (let fr = 0; fr < frames; fr++) for (let r = 0; r < rows; r++) {
    const hz = 60 * (sr / 2 / 60) ** (r / (rows - 1)), k = Math.min(N / 2 - 1, Math.max(1, Math.round(hz / sr * N)));
    const db = 20 * Math.log10(mags[fr][k] + 1e-9), v = clamp((db - maxDb + 72) / 72), idx = ((rows - 1 - r) * frames + fr) * 4;
    img.data[idx] = cr; img.data[idx + 1] = cg; img.data[idx + 2] = cb; img.data[idx + 3] = Math.round(v ** 1.6 * 255);
  }
  const tmp = document.createElement('canvas'); tmp.width = frames; tmp.height = rows; tmp.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(tmp, 0, 0, w, specH);
  ctx.beginPath(); centroid.forEach((c, i) => { const y = specH - Math.log(Math.max(60, c) / 60) / Math.log(sr / 2 / 60) * specH, x = (i + .5) / frames * w; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.strokeStyle = 'rgba(35,32,50,.55)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  const wy = specH + (h - specH) / 2, wh = (h - specH) * .42, step = Math.max(1, Math.floor(data.length / w));
  ctx.beginPath();
  for (let x = 0; x < w; x++) { let pk = 0; for (let i = x * step; i < (x + 1) * step && i < data.length; i++) pk = Math.max(pk, Math.abs(data[i])); ctx.moveTo(x + .5, wy - pk * wh * 2.2); ctx.lineTo(x + .5, wy + pk * wh * 2.2); }
  ctx.strokeStyle = color; ctx.globalAlpha = .7; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(35,32,50,.45)'; ctx.font = '8.5px ui-monospace, monospace'; ctx.fillText('SPECTROGRAM · 谱质心轨迹 (虚线)', 6, 11); ctx.fillText(`${fp.seconds.toFixed(1)} s`, w - 30, h - 4);
}
function meter(canvas, level, peak, color) {
  const f = fit(canvas); if (!f) return; const {ctx, w, h} = f, db = v => clamp((20 * Math.log10(Math.max(1e-5, v)) + 60) / 60);
  ctx.fillStyle = 'rgba(35,32,50,.08)'; ctx.fillRect(0, 0, w, h);
  const vertical = h > w, v = db(level * 1.8), p = db(peak);
  const g = vertical ? ctx.createLinearGradient(0, h, 0, 0) : ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, color); g.addColorStop(.78, color); g.addColorStop(.9, '#f0b45a'); g.addColorStop(1, '#e46a5a');
  ctx.fillStyle = g;
  if (vertical) { ctx.fillRect(0, h * (1 - v), w, h * v); ctx.fillRect(0, h * (1 - p), w, 1.5); } else { ctx.fillRect(0, 0, w * v, h); ctx.fillRect(w * p - 1, 0, 1.5, h); }
}

SL.UI = {knob, knobify, syncKnobs, fit, drawADSR, drawFilter, drawOsc, drawLFO, drawFingerprint, meter, fft, css};
/* 液态玻璃折射：只有 Chromium 正确渲染 backdrop-filter 中的 SVG 滤镜，其他浏览器保留磨砂玻璃 */
if (navigator.userAgentData?.brands?.some(b => /Chromium/i.test(b.brand))) document.documentElement.classList.add('lg-refract');
})();
