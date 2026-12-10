(() => {
'use strict';
const SL = window.SL;
const {TAU, clamp, lerp, rgba, formatTime} = SL;

function fitCanvas(canvas, ctx, maxDpr = 1.6) {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1), w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return {w: canvas.clientWidth, h: canvas.clientHeight, dpr};
}
function radial(ctx, x, y, r0, r1, stops) {
  const g = ctx.createRadialGradient(x, y, Math.max(0, r0), x, y, Math.max(.01, r1));
  for (const stop of stops) g.addColorStop(stop[0], stop[1]);
  return g;
}
const freqToBin = (hz, bins, sr) => clamp(Math.round(hz / (sr / 2) * bins), 1, bins - 1);

/* ============================================================
   舞台：透视地面、纵深缩放、接触阴影；主体在 WebGL，叠加层在 2D。
   叠加层让「声音在视觉中可见」：主体周围的频谱光环用主体自身的色谱着色。
   ============================================================ */
class OrganismRenderer {
  constructor(canvas, engine, config, pet) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.engine = engine; this.config = config; this.pet = pet || null; this.view = 'experience'; this.motion = true;
    this.ripples = []; this.replay = null; this.frozen = null; this.lastRender = null; this.features = null; this.tool = 'squeeze'; this.gesture = null; this.flash = {text: '', until: 0};
    this.free = null; this.geom = null; this.palette = null; this.haloHistory = new Float32Array(64);
  }
  setMotion(value) { this.motion = value; if (!value && this.lastRender) this.frozen = this.lastRender; }
  addEvent(event) { this.ripples.push({...event, born: this.engine.time}); if (this.ripples.length > 40) this.ripples.shift(); }
  note(text) { this.flash = {text, until: performance.now() + 1400}; }
  startReplay(events) {
    const relevant = events.filter(e => ['input', 'sound'].includes(e.track) && ['touch', 'touch_response', 'motif_recall', 'voice_onset'].includes(e.type)).slice(-40);
    if (!relevant.length) return 0;
    this.replay = {start: performance.now(), origin: relevant[0].engineTime, events: relevant, cursor: 0, duration: relevant[relevant.length - 1].engineTime - relevant[0].engineTime};
    return this.replay.duration;
  }
  updateReplay() {
    if (!this.replay) return;
    const r = this.replay, elapsed = (performance.now() - r.start) / 1000;
    while (r.cursor < r.events.length && r.events[r.cursor].engineTime - r.origin <= elapsed) {
      const e = r.events[r.cursor++], memory = this.engine.memories.find(m => m.eventId === (e.parentEventId || e.eventId));
      this.ripples.push({born: this.engine.time, kind: e.type === 'motif_recall' ? 'recall' : 'touch', x: memory?.x || 0, y: memory?.y || 0, replay: true});
    }
    if (elapsed > r.duration + 1.8) this.replay = null;
  }
  /* 自由舞台区域（扣除停靠面板），由布局模块提供；没有时用整个画布 */
  freeRect(w, h) {
    const f = this.freeCache || SL.Layout?.freeRect?.(this.canvas) || null;
    return f && f.w > 120 && f.h > 120 ? f : {x: 0, y: 0, w, h};
  }
  geometry(w, h) {
    const s = this.engine.state, f = this.freeRect(w, h), small = Math.min(f.w, f.h);
    const r0 = clamp(small * (f.w < 560 ? .3 : .2), 64, 240), depth = s.depth, persp = clamp(1 / (1 + .78 * depth), .5, 1.65);
    const cx0 = f.x + f.w / 2, cy0 = f.y + f.h * .47, horizon = cy0 + r0 * .32;
    const contact0 = cy0 + r0 * 1.02, contact = horizon + (contact0 - horizon) * persp;
    const lift = clamp(s.position.y, -1, .35) * f.h * .26 * persp;
    const r = r0 * persp, x = cx0 + s.position.x * f.w * .34 * Math.sqrt(persp);
    const c = {x, y: contact - r * 1.02 + lift};
    return {free: f, r0, r, persp, c, horizon, contact: {x, y: contact}, lift: -lift};
  }
  center(w, h) { return this.geometry(w, h).c; }
  /* 指针 → 主体坐标（以主体半径为单位） */
  toObject(px, py) { const g = this.geom || this.geometry(this.canvas.clientWidth, this.canvas.clientHeight); return {x: (px - g.c.x) / g.r, y: (py - g.c.y) / g.r}; }
  lightHandle() {
    const g = this.geom; if (!g) return null;
    const L = this.config.light, a = L.azimuth * Math.PI / 180, e = L.elevation * Math.PI / 180, R = g.r * 2.05;
    return {x: g.c.x + Math.sin(a) * Math.cos(e) * R, y: g.c.y - Math.sin(e) * R * .82 - (1 - Math.cos(a)) * 0, R};
  }
  setLightFrom(px, py) {
    const g = this.geom; if (!g) return;
    const R = g.r * 2.05, dx = (px - g.c.x) / R, dy = -(py - g.c.y) / (R * .82);
    const len = Math.hypot(dx, dy), k = len > 1 ? 1 / len : 1, lx = dx * k, ly = dy * k, lz = Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly));
    this.config.light.azimuth = clamp(Math.atan2(lx, lz) * 180 / Math.PI, -180, 180);
    this.config.light.elevation = clamp(Math.asin(clamp(ly, -1, 1)) * 180 / Math.PI, -10, 90);
  }
  render() {
    const {ctx, canvas, engine, config} = this, {w, h} = fitCanvas(canvas, ctx);
    let render = engine.renderers(); this.lastRender = render;
    if (!this.motion && this.frozen) render = this.frozen;
    const v = render.visual, time = this.motion ? engine.time : (this.frozenTime ??= engine.time);
    if (this.motion) this.frozenTime = engine.time;
    const pal = this.palette = SL.Vision.palette(config, v), g = this.geom = this.geometry(w, h), c = g.c, r = g.r * v.radius;
    const motionTime = time * (v.motionRate || 1), pt = engine.pointer, importActive = !!engine.imported?.active, overlay = engine.imported?.showOverlay !== false;
    this.ptr = {x: pt.x * 1.02, y: pt.y * 1.02, down: pt.down, hover: clamp(pt.hover), v: clamp(pt.velocity), mode: pt.mode};
    const H = canvas.clientHeight, toSp = (py) => (H / 2 - py) / (H / 2), toSx = (px) => (px - canvas.clientWidth / 2) / (H / 2);
    const lift = clamp(g.lift / (g.r * 2.4)), shadow = {x: toSx(g.contact.x), y: toSp(g.contact.y), w: (g.r * 1.05) / (H / 2) * (1 + lift * .4), a: (.32 - lift * .2) * (config.condition === 'audio' ? 0 : 1)};
    const room = {horizon: toSp(g.horizon), floor: .9, shadow};
    const gl = !!(this.pet && this.pet.ok);
    ctx.clearRect(0, 0, w, h);
    if (gl) this.pet.render({center: c, radius: r, time: motionTime, engineTime: time, engine, render, palette: pal, ptr: this.ptr, events: this.ripples, hide: !v.visible || importActive, w, h, room});
    else this.drawFallback(c, r, motionTime, render, pal, w, h);
    if (!v.visible) {
      ctx.fillStyle = 'rgba(28,41,41,.42)'; ctx.textAlign = 'center'; ctx.font = '10px "Cascadia Mono", monospace'; ctx.fillText('A–ONLY · LISTENING FIELD', c.x, c.y);
      ctx.font = '12px "PingFang SC", sans-serif'; ctx.fillStyle = 'rgba(28,41,41,.5)'; ctx.fillText('没有可见主体，只有声音的方向、材料与时间。', c.x, c.y + 25);
      return;
    }
    const ig = importActive ? this.importGeom?.() : null;
    if (importActive) this.drawFieldFlashes(pal);
    if (ig) { if (overlay && (engine.imported.features?.fieldness ?? 0) < .5) { this.drawPopulation(ig.c, ig.r, time, render, pal); this.drawHalo(ig.c, ig.r, time, render, pal); } this.drawGesture(ig.c, ig.r, render, pal); return; }
    this.drawPopulation(c, r, time, render, pal);
    this.drawHalo(c, r, time, render, pal);
    if (config.scene === 'memory') this.drawAfterimages(c, r, time, pal);
    this.drawRipples(c, r, render, pal);
    this.drawLight(c, r, pal);
    this.drawGesture(c, r, render, pal);
    this.updateReplay();
    if (this.replay) {
      const elapsed = (performance.now() - this.replay.start) / 1000;
      ctx.strokeStyle = rgba(pal.accent, .5); ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.arc(c.x, c.y, r * 1.62, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(elapsed / Math.max(.1, this.replay.duration))); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = rgba(pal.deep, .65); ctx.textAlign = 'center'; ctx.font = '9px "Cascadia Mono", monospace'; ctx.fillText(`REPLAY · ${elapsed.toFixed(1)} s`, c.x, c.y + r * 1.75);
    }
  }
  /* 声音 → 视觉：频谱光环。频率沿圆周排布，颜色取主体色谱同一位置——听到的亮度就是看到的颜色 */
  drawHalo(c, r, time, render, pal) {
    const ctx = this.ctx, f = this.features, N = 64, sound = render.sound, inner = r * 1.24;
    const hist = this.haloHistory;
    for (let i = 0; i < N; i++) {
      let v;
      if (f?.spectrum && f.sampleRate) { const hz = 70 * Math.pow(11000 / 70, i / (N - 1)), bin = freqToBin(hz, f.spectrum.length, f.sampleRate); v = f.spectrum[bin] || 0; }
      else v = Math.max(0, Math.exp(-((i / N - sound.centroidNorm * .8) ** 2) / .02) * .35 * render.rhythm.pulse);
      hist[i] = hist[i] * .72 + v * .28;
    }
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const a = -Math.PI / 2 + (i / N) * TAU, v = hist[i], len = 2 + v * r * .42;
      if (v < .015) continue;
      ctx.strokeStyle = rgba(SL.Vision.lutColorAt(pal, i / (N - 1)), .22 + v * .55); ctx.lineWidth = Math.max(1, r * .018);
      ctx.beginPath(); ctx.moveTo(c.x + Math.cos(a) * inner, c.y + Math.sin(a) * inner); ctx.lineTo(c.x + Math.cos(a) * (inner + len), c.y + Math.sin(a) * (inner + len)); ctx.stroke();
    }
    const rms = f?.rms || 0, ring = inner - 4 + clamp(rms * 6) * r * .08;
    ctx.strokeStyle = rgba(pal.identity, (rms ? .1 : .035) + clamp(rms * 8) * .35); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(c.x, c.y, ring, 0, TAU); ctx.stroke();
    if (f?.centroid) {
      const u = clamp(Math.log(f.centroid / 70) / Math.log(11000 / 70)), a = -Math.PI / 2 + u * TAU;
      ctx.fillStyle = rgba(SL.Vision.lutColorAt(pal, u), .95); ctx.beginPath(); ctx.arc(c.x + Math.cos(a) * (inner - 9), c.y + Math.sin(a) * (inner - 9), 3, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  /* 动态节拍源：萤火 / 振荡器个体环绕主体闪烁，群体同步即可被看见 */
  drawPopulation(c, r, time, render, pal) {
    const pop = this.engine.clock.population; if (!pop) return;
    const ctx = this.ctx; ctx.save();
    for (const a of pop.agents) {
      const swarm = pop.kind === 'swarm', ang = swarm ? Math.atan2(a.y, a.x) + time * .02 : a.theta, dist = swarm ? r * (1.55 + Math.hypot(a.x, a.y) * .9) : r * (1.6 + a.omega * .5);
      const x = c.x + Math.cos(ang) * dist, y = c.y + Math.sin(ang) * dist * .8, fl = a.flash;
      ctx.fillStyle = radial(ctx, x, y, 0, 6 + fl * 12, [[0, rgba(pal.accent, .25 + fl * .7)], [1, rgba(pal.accent, 0)]]);
      ctx.beginPath(); ctx.arc(x, y, 6 + fl * 12, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(pal.deep, .25 + fl * .5); ctx.beginPath(); ctx.arc(x, y, 1.3 + fl * 1.4, 0, TAU); ctx.fill();
    }
    ctx.font = '9px "Cascadia Mono", monospace'; ctx.fillStyle = rgba(pal.deep, .55); ctx.textAlign = 'center';
    ctx.fillText(`${pop.kind === 'swarm' ? 'FIREFLY SYNC' : 'KURAMOTO'} · ORDER ${pop.order.toFixed(2)}`, c.x, c.y - r * 2.05);
    ctx.restore();
  }
  /* 场景事件在画面上的位置：区域音发声处绽开一圈柔光（琴 = 暖白，箫 = 冷青，磬 = 金） */
  drawFieldFlashes(pal) {
    const T = this.engine.transport, rect = this.importRect?.(); if (!T?.flashes || !rect || this.engine.imported?.showOverlay === false) return;
    const ctx = this.ctx, now = performance.now(), colors = {qin: '#FFF1D6', xiao: '#BFEAF2', bowl: '#F2D27A'};
    T.flashes = T.flashes.filter(fl => now - fl.born < 2600);
    ctx.save();
    for (const fl of T.flashes) {
      const age = (now - fl.born) / 1000; if (age < 0) continue;
      const x = rect.x + (fl.col + .5) / 8 * rect.w, y = rect.y + (fl.row + .5) / 4 * rect.h, k = 1 - age / 2.6, R = 8 + age * (fl.model === 'bowl' ? 120 : 46);
      ctx.strokeStyle = rgba(colors[fl.model] || pal.light, .75 * k * fl.gain); ctx.lineWidth = 1.5 + fl.gain * 1.5;
      ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.stroke();
      ctx.fillStyle = radial(ctx, x, y, 0, 14, [[0, rgba(colors[fl.model] || pal.light, .7 * k)], [1, rgba('#FFFFFF', 0)]]); ctx.beginPath(); ctx.arc(x, y, 14, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  drawAfterimages(c, r, time, pal) {
    const ctx = this.ctx, mems = this.engine.memories.slice(-6);
    ctx.save();
    mems.forEach((m, i) => {
      const age = this.engine.time - m.at, decay = clamp(Math.exp(-age / this.config.traceDecay)) * .5;
      if (decay < .02) return;
      const x = c.x + m.x * r, y = c.y + m.y * r, prev = mems[i - 1];
      if (prev) { ctx.strokeStyle = rgba(pal.trace, decay * .4); ctx.lineWidth = .8; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(c.x + prev.x * r, c.y + prev.y * r); ctx.quadraticCurveTo(c.x, c.y - r * .2, x, y); ctx.stroke(); ctx.setLineDash([]); }
      const recall = clamp(1 - (this.engine.time - m.lastRecall) / 1.4);
      if (recall > 0) { ctx.strokeStyle = rgba(pal.accent, recall * .7); ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 6 + (1 - recall) * r * .5, 0, TAU); ctx.stroke(); }
    });
    ctx.restore();
  }
  drawRipples(c, r, render, pal) {
    const ctx = this.ctx;
    this.ripples = this.ripples.filter(e => this.engine.time - e.born < 3.2);
    for (const e of this.ripples) {
      const age = this.engine.time - e.born, x = c.x + (e.x || 0) * r, y = c.y + (e.y || 0) * r, echo = clamp(1 - age / 2.2);
      if (echo <= .02 || e.kind === 'pulse' || e.kind === 'drum') continue;
      /* 乐器轨音符回到画面：轨道色的涟漪，力度越大越亮 */
      if (e.kind === 'track') { ctx.strokeStyle = rgba(e.color || pal.accent, echo * (.25 + (e.strength || .5) * .5)); ctx.lineWidth = 1.2 + (e.strength || .5) * 1.4; ctx.beginPath(); ctx.ellipse(x, y, r * (.1 + age * .9), r * (.09 + age * .78), 0, 0, TAU); ctx.stroke(); continue; }
      ctx.strokeStyle = rgba(e.kind === 'recall' ? pal.accent : pal.deep, echo * .16); ctx.lineWidth = .7;
      ctx.beginPath(); ctx.ellipse(x, y, r * (.14 + age * .72), r * (.12 + age * .6), 0, 0, TAU); ctx.stroke();
    }
  }
  drawLight(c, r, pal) {
    if (this.view === 'experience' && this.tool !== 'light') return;
    const ctx = this.ctx, hpos = this.lightHandle(); if (!hpos) return;
    const L = this.config.light, active = this.tool === 'light' || this.gesture?.kind === 'light';
    ctx.save();
    ctx.strokeStyle = rgba(pal.deep, active ? .3 : .05); ctx.setLineDash([2, 5]); ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(hpos.x, hpos.y); ctx.stroke(); ctx.setLineDash([]);
    const warm = L.warmth, col = warm >= 0 ? `rgba(255,${Math.round(236 - warm * 40)},${Math.round(206 - warm * 90)},` : `rgba(${Math.round(220 + warm * 30)},${Math.round(236 + warm * 10)},255,`;
    ctx.fillStyle = radial(ctx, hpos.x, hpos.y, 0, 22 * (.6 + L.intensity * .5), [[0, col + '.95)'], [.4, col + '.35)'], [1, col + '0)']]);
    ctx.beginPath(); ctx.arc(hpos.x, hpos.y, 22 * (.6 + L.intensity * .5), 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = rgba(pal.deep, .4); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(hpos.x, hpos.y, 6, 0, TAU); ctx.fill(); ctx.stroke();
    if (active) { ctx.font = '9px "Cascadia Mono", monospace'; ctx.fillStyle = rgba(pal.deep, .7); ctx.textAlign = 'center'; ctx.fillText(`光源 ${Math.round(L.azimuth)}° / ${Math.round(L.elevation)}° → 光泽 ${(this.lastRender?.dna?.final?.sparkle ?? 0).toFixed(2)}`, hpos.x, hpos.y - 16); }
    ctx.restore();
  }
  /* 手势反馈：转动角度、纵深与即时声学读数（空间变化同步可见） */
  drawGesture(c, r, render, pal) {
    const ctx = this.ctx, g = this.gesture, s = this.engine.state, now = performance.now();
    if (g?.kind === 'rotate') {
      ctx.save(); ctx.strokeStyle = rgba(pal.accent, .55); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(c.x, c.y, r * 1.45, r * .42, 0, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(c.x, c.y, r * .42, r * 1.45, 0, 0, TAU); ctx.stroke(); ctx.restore();
      this.note(`转动 X ${Math.round(s.rot.x)}° · Y ${Math.round(s.rot.y)}° → 宽度 ${render.dna.final.width.toFixed(2)}`);
    }
    if (g?.kind === 'move') this.note(`位置 ${s.position.x.toFixed(2)}, ${s.position.y.toFixed(2)} → 声像 ${render.sound.pan.toFixed(2)} · 速度 ${this.engine.motion.speed.toFixed(2)}`);
    if (this.flash.until > now && this.flash.text) {
      const a = clamp((this.flash.until - now) / 400);
      ctx.save(); ctx.font = '11px "HarmonyOS Sans SC", "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      const tw = ctx.measureText(this.flash.text).width + 22, y = c.y + r * 1.7;
      ctx.fillStyle = `rgba(255,255,255,${.78 * a})`; ctx.beginPath(); ctx.roundRect?.(c.x - tw / 2, y - 14, tw, 22, 11); ctx.fill();
      ctx.fillStyle = rgba(pal.deep, .85 * a); ctx.fillText(this.flash.text, c.x, y + 1); ctx.restore();
    }
  }
  drawFallback(c, r, time, render, pal, w, h) {
    const ctx = this.ctx;
    const bg = ctx.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, pal.bgTop); bg.addColorStop(1, pal.bgBot); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const bd = window.SoundLab?.backdrop?.active ? window.SoundLab.backdrop.el : null, bw = bd?.videoWidth || bd?.naturalWidth, bh = bd?.videoHeight || bd?.naturalHeight;
    if (bd && bw && bh) { const k = Math.max(w / bw, h / bh); try { ctx.drawImage(bd, (w - bw * k) / 2, (h - bh * k) / 2, bw * k, bh * k); } catch {} }
    ctx.fillStyle = radial(ctx, c.x - r * .3, c.y - r * .35, r * .05, r * 1.2, [[0, pal.light], [.5, pal.identity], [1, pal.deep]]);
    ctx.beginPath(); const N = 90;
    for (let i = 0; i <= N; i++) { const a = i / N * TAU, rr = r * (1 + .03 * Math.sin(a * 3 + time * .4) + render.visual.jelly * .05 * Math.sin(a * 2 - time * 6)); const x = c.x + Math.cos(a) * rr, y = c.y + Math.sin(a) * rr * (1 + render.visual.compression * .3); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.closePath(); ctx.fill();
  }
}

/* 声音视图：频谱柱按主体色谱着色，谱质心旁标出主体明度——视觉在听觉里可见 */
class ScopeRenderer {
  constructor(canvas, engine, config, dark = false) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.engine = engine; this.config = config; this.mode = 'spectrum'; this.dark = dark; this.history = document.createElement('canvas'); this.lastColumn = 0; }
  colors() { return this.dark ? {bg: '#142321', grid: 'rgba(183,220,205,.1)', text: 'rgba(226,239,231,.6)'} : {bg: 'rgba(255,255,255,0)', grid: 'rgba(28,41,41,.07)', text: 'rgba(28,41,41,.5)'}; }
  render(features) {
    const {ctx, canvas} = this, {w, h} = fitCanvas(canvas, ctx, 1.4), col = this.colors();
    ctx.clearRect(0, 0, w, h); if (this.dark) { ctx.fillStyle = col.bg; ctx.fillRect(0, 0, w, h); }
    const render = this.engine.renderers(), pal = SL.Vision.palette(this.config, render.visual);
    if (this.mode === 'spectrogram') this.drawSpectrogram(features, w, h, pal, col);
    else if (this.mode === 'wave') this.drawWave(features, w, h, pal, col, render);
    else this.drawSpectrum(features, w, h, pal, col, render);
  }
  drawWave(features, w, h, pal, col, render) {
    const ctx = this.ctx, data = features?.waveform;
    ctx.strokeStyle = col.grid; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, i * h / 4); ctx.lineTo(w, i * h / 4); ctx.stroke(); }
    const g = ctx.createLinearGradient(0, 0, w, 0); pal.stops.forEach(s => g.addColorStop(s.u, s.hex));
    ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let i = 0; i < 400; i++) {
      const value = data ? data[Math.floor(i / 400 * data.length)] * 2.4 : Math.sin(i / 400 * TAU * 5 + this.engine.phase) * .2 * render.rhythm.breath;
      const x = i / 399 * w, y = h / 2 - clamp(value, -1, 1) * h * .44; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke(); ctx.fillStyle = col.text; ctx.font = '8px monospace'; ctx.fillText(data ? '波形 · 色彩 = 主体色谱' : '模型预览 · 开启声音后显示实测', 6, 11);
  }
  drawSpectrum(features, w, h, pal, col, render) {
    const ctx = this.ctx, data = features?.spectrum, sr = features?.sampleRate || 48000, bars = 56, sound = render.sound;
    ctx.strokeStyle = col.grid; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, i * h / 4); ctx.lineTo(w, i * h / 4); ctx.stroke(); }
    for (let i = 0; i < bars; i++) {
      const hz = 70 * Math.pow(11000 / 70, i / (bars - 1));
      let value;
      if (data) value = data[freqToBin(hz, data.length, sr)] || 0;
      else value = Math.max(0, Math.exp(-((i / bars - sound.centroidNorm * .8) ** 2) / .02) * .5 + Math.sin(i * .5) * .04) * (.4 + render.rhythm.pulse * .6);
      const bh = clamp(value) * h * .82, x = i / bars * w, color = SL.Vision.lutColorAt(pal, i / (bars - 1));
      ctx.fillStyle = rgba(color, .45 + value * .5); ctx.fillRect(x + 1, h - 12 - bh, w / bars - 2, bh);
    }
    const cHz = features?.centroid || (380 + sound.centroidNorm * 2400), u = clamp(Math.log(cHz / 70) / Math.log(11000 / 70)), cx = u * w;
    ctx.strokeStyle = rgba(pal.deep, .6); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(cx, 4); ctx.lineTo(cx, h - 12); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = render.visual ? SL.oklchToHex({L: render.visual.L, C: render.visual.C, h: render.visual.h}) : pal.identity;
    ctx.beginPath(); ctx.arc(cx, 8, 5, 0, TAU); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = col.text; ctx.font = '8px monospace'; ctx.textAlign = 'left'; ctx.fillText(`质心 ${Math.round(cHz)} Hz ◂ 主体明度 L ${render.visual.L.toFixed(2)}`, Math.min(cx + 8, w - 150), 11);
    ctx.fillText('70', 2, h - 2); ctx.textAlign = 'center'; ctx.fillText('1 k', freqPos(1000) * w, h - 2); ctx.textAlign = 'right'; ctx.fillText('11 kHz', w - 2, h - 2); ctx.textAlign = 'left';
  }
  drawSpectrogram(features, w, h, pal, col) {
    const ctx = this.ctx, now = this.engine.time;
    if (this.history.width !== Math.max(2, Math.floor(w)) || this.history.height !== Math.max(2, Math.floor(h))) { this.history.width = Math.max(2, Math.floor(w)); this.history.height = Math.max(2, Math.floor(h)); this.lastColumn = now; }
    const hc = this.history.getContext('2d'), data = features?.spectrum, sr = features?.sampleRate || 48000;
    if (now - this.lastColumn > .06) {
      this.lastColumn = now; hc.drawImage(this.history, -1, 0);
      for (let y = 0; y < this.history.height; y += 1) {
        const f = y / this.history.height, hz = 70 * Math.pow(11000 / 70, f), value = data ? data[freqToBin(hz, data.length, sr)] || 0 : 0;
        hc.fillStyle = rgba(SL.Vision.lutColorAt(pal, f), clamp(value * 1.2)); hc.clearRect(this.history.width - 1, this.history.height - 1 - y, 1, 1); hc.fillRect(this.history.width - 1, this.history.height - 1 - y, 1, 1);
      }
    }
    ctx.drawImage(this.history, 0, 0, w, h);
    ctx.fillStyle = col.text; ctx.font = '8px monospace'; ctx.fillText('11k', 3, 9); ctx.fillText('1k', 3, h * (1 - freqPos(1000)) + 3); ctx.fillText('70', 3, h - 3); ctx.fillText('现在 ▸', w - 34, h - 3);
  }
}
const freqPos = hz => clamp(Math.log(hz / 70) / Math.log(11000 / 70));

class TimelineRenderer {
  constructor(canvas, store, engine) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.store = store; this.engine = engine; }
  render() {
    const {ctx, canvas} = this, {w, h} = fitCanvas(canvas, ctx, 1.4), events = this.store.events.filter(e => e.engineTime >= this.engine.time - 20 && e.engineTime <= this.engine.time + .2);
    ctx.clearRect(0, 0, w, h);
    const tracks = [{id: 'input', name: '输入', color: '#9E91B9'}, {id: 'state', name: '状态', color: '#D5A37E'}, {id: 'visual', name: '视觉', color: '#6C9F98'}, {id: 'sound', name: '声音', color: '#769BB7'}];
    const left = 36, right = 8, width = w - left - right, row = h / 4;
    ctx.font = '9px "PingFang SC", sans-serif';
    tracks.forEach((track, i) => { const y = row * (i + .5); ctx.strokeStyle = 'rgba(28,41,41,.075)'; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(w - right, y); ctx.stroke(); ctx.fillStyle = 'rgba(28,41,41,.5)'; ctx.textAlign = 'left'; ctx.fillText(track.name, 0, y + 3); });
    const xAt = time => left + clamp((time - (this.engine.time - 20)) / 20) * width, yAt = track => row * (tracks.findIndex(t => t.id === track) + .5);
    const visible = new Map(events.map(e => [e.eventId, e]));
    for (const e of events) {
      if (!e.parentEventId || !visible.has(e.parentEventId)) continue;
      const parent = visible.get(e.parentEventId), x1 = xAt(parent.engineTime), x2 = xAt(e.engineTime);
      ctx.strokeStyle = 'rgba(82,98,97,.14)'; ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(x1, yAt(parent.track)); ctx.bezierCurveTo(x1 + 8, yAt(parent.track), x2 - 8, yAt(e.track), x2, yAt(e.track)); ctx.stroke();
    }
    for (const e of events) {
      const track = tracks.find(t => t.id === e.track); if (!track) continue;
      const x = xAt(e.engineTime), y = yAt(e.track), emphasis = ['touch', 'touch_response', 'motif_recall'].includes(e.type);
      ctx.fillStyle = track.color; ctx.globalAlpha = e.audible === false && e.track === 'sound' ? .32 : .85;
      ctx.beginPath(); ctx.arc(x, y, emphasis ? 3.4 : 2.2, 0, TAU); ctx.fill();
      if (emphasis) { ctx.globalAlpha = .2; ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    return events.length;
  }
}

/* 节拍源波形：静态节拍源画一个完整周期 + 相位游标；动态节拍源画滚动历史与同步度 */
class RhythmRenderer {
  constructor(canvas, engine) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.engine = engine; this.history = []; }
  render(rhythm, motion = true) {
    const {ctx, canvas} = this, {w, h} = fitCanvas(canvas, ctx, 1.4), clock = this.engine.clock, src = clock.source;
    if (motion) { this.history.push(rhythm.pulse); if (this.history.length > 200) this.history.shift(); }
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(28,41,41,.08)'; ctx.beginPath(); ctx.moveTo(0, h - 3); ctx.lineTo(w, h - 3); ctx.stroke();
    ctx.strokeStyle = src.color; ctx.lineWidth = 1.4; ctx.beginPath();
    if (src.dynamic) this.history.forEach((v, i) => { const x = i / 199 * w, y = h - 3 - clamp(v) * (h - 8); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    else for (let i = 0; i <= 160; i++) { const x = i / 160 * w, y = h - 3 - clamp(clock.sampleRelative(i / 160) / 1.1) * (h - 8); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    if (!src.dynamic) {
      const px = rhythm.cyclePhase * w; ctx.fillStyle = 'rgba(28,41,41,.18)'; ctx.fillRect(px, 0, 1, h);
      ctx.fillStyle = src.color; ctx.beginPath(); ctx.arc(px, h - 3 - clamp(rhythm.pulse / 1.1) * (h - 8), 3, 0, TAU); ctx.fill();
      for (const o of clock.cycle.onsets) { ctx.fillStyle = o.kind === 'main' ? 'rgba(28,41,41,.45)' : 'rgba(28,41,41,.2)'; ctx.fillRect(o.u * w - .5, h - 3, 1, 3); }
    }
  }
}

Object.assign(SL, {fitCanvas, OrganismRenderer, ScopeRenderer, TimelineRenderer, RhythmRenderer, freqPos});
})();
