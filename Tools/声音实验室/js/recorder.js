/* ============================================================
   声音实验室 · 录制与导出
   声音文件：MP4（AAC，浏览器支持时）/ MP4 声音 + 波形画面 / WAV 无损 / WebM Opus
   声画视频：主体画面 + 导入对象镜像 + 声音基因叠加 + 生成音轨（MP4 优先，WebM 回退）
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {SCENES, CONDITIONS, formatTime, clamp, rgba} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const supported = type => !!window.MediaRecorder && MediaRecorder.isTypeSupported(type);
const firstSupported = list => list.find(supported) || '';

function encodeWav(chunks, frames, sampleRate) {
  const buffer = new ArrayBuffer(44 + frames * 4), view = new DataView(buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, 36 + frames * 4, true); str(8, 'WAVE'); str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, frames * 4, true);
  let o = 44;
  for (const [l, r] of chunks) for (let i = 0; i < l.length; i++) { view.setInt16(o, clamp(l[i], -1, 1) * 32767, true); view.setInt16(o + 2, clamp(r[i], -1, 1) * 32767, true); o += 4; }
  return new Blob([buffer], {type: 'audio/wav'});
}

class VideoRecorder {
  constructor(app) {
    Object.assign(this, app); this.canvas = $('#recordPreview'); this.canvas.width = 1280; this.canvas.height = 720; this.ctx = this.canvas.getContext('2d');
    this.wave = document.createElement('canvas'); this.wave.width = 720; this.wave.height = 720; this.wctx = this.wave.getContext('2d');
    this.active = false; this.opened = false; this.mode = 'audio'; this.lastFrame = 0; this.chunks = []; this.levels = new Float32Array(240);
    let saved = null; try { saved = JSON.parse(localStorage.getItem('living-sound-capture-v1') || 'null'); } catch {}
    this.cam = {aspect: saved?.aspect || 'auto', res: saved?.res === 1080 ? 1080 : 720, zoom: 1, ox: 0, oy: 0}; this.bindCam();
    $$('#captureMode button').forEach(b => b.addEventListener('click', () => this.setMode(b.dataset.capture)));
    $('#captureStart').addEventListener('click', () => this.start()); $('#captureStop').addEventListener('click', () => this.stop());
    $('#recordClose').addEventListener('click', () => this.close());
    this.setMode('audio');
  }
  formats(mode) {
    if (mode === 'audio') return [
      ['mp4a', 'MP4 · AAC 音频', firstSupported(['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'])],
      ['mp4w', 'MP4 · 声音 + 波形画面', firstSupported(['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'])],
      ['wav', 'WAV · 无损 PCM 16-bit（适合二次制作）', 'audio/wav'],
      ['webm', 'WebM · Opus 音频', firstSupported(['audio/webm;codecs=opus', 'audio/webm'])]
    ].filter(f => f[2]);
    return [
      ['mp4', 'MP4 · H.264 / AAC', firstSupported(['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'])],
      ['webm', 'WebM · VP9 / Opus', firstSupported(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])]
    ].filter(f => f[2]);
  }
  setMode(mode) {
    if (this.active) return;
    this.mode = mode; $('#recordPanel').dataset.mode = mode; this.importer?.setMirror(this.opened && mode === 'video');
    $('#captureNote').dataset.m = mode;
    $$('#captureMode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.capture === mode)));
    const list = this.formats(mode);
    $('#captureFormat').innerHTML = list.map(([id, label]) => `<option value="${id}">${label}</option>`).join('') || '<option value="">当前浏览器不支持录制</option>';
    $('#captureNote').textContent = mode === 'audio' ? (list[0]?.[0] === 'mp4a' ? 'MP4 音频由浏览器原生编码；需要无损素材时选择 WAV。' : '当前浏览器不能输出纯音频 MP4：可选「MP4 声音 + 波形画面」，或 WAV / WebM。')     : '录制舞台上除工具栏与面板外的全部可见内容：背景、主体、导入的视觉对象，以及手机 / 平板机身。在预览上拖动平移、滚轮缩放，录制中也可以继续调整取景。';
  }
  open(mode = 'audio') { this.opened = true; $('#recordPanel').hidden = false; this.setMode(mode); this.draw(performance.now()); }
      close() { if (this.active) { this.toast('录制仍在进行，请先停止并导出。'); return; } this.opened = false; $('#recordPanel').hidden = true; this.importer?.setMirror(false); }
  async start() {
    if (this.active) return;
    const fmt = $('#captureFormat').value, def = this.formats(this.mode).find(f => f[0] === fmt);
    if (!def) { this.toast('当前浏览器不支持所选格式'); return; }
    try {
      await this.ensureAudio();
      this.format = def; this.chunks = []; this.startedAt = performance.now(); this.active = true;
      if (fmt === 'wav') this.audio.startCapture();
      else {
        let stream;
        if (this.mode === 'audio' && fmt !== 'mp4w') stream = new MediaStream(this.audio.recordDestination.stream.getAudioTracks());
        else { if (this.mode === 'video') { const fr = this.frame(); this.canvas.width = fr.W; this.canvas.height = fr.H; this.draw(performance.now()); } stream = (fmt === 'mp4w' ? this.wave : this.canvas).captureStream(30); for (const t of this.audio.recordDestination.stream.getAudioTracks()) stream.addTrack(t); if (this.mode === 'video') this.importer?.setMirror(true); }
        this.stream = stream;
        try { this.mediaRecorder = new MediaRecorder(stream, {mimeType: def[2], audioBitsPerSecond: 192000, videoBitsPerSecond: 6000000}); } catch { this.mediaRecorder = new MediaRecorder(stream); }
        this.mediaRecorder.ondataavailable = e => { if (e.data?.size) this.chunks.push(e.data); };
        this.mediaRecorder.onstop = () => this.finish();
        this.mediaRecorder.start(500);
      }
      this.maxTimer = setTimeout(() => this.stop(), this.mode === 'audio' ? 300000 : 120000);
      $('#captureStart').disabled = true; $('#captureStop').disabled = false; $('#captureStart').textContent = '录制中…'; $('#recordPanel').dataset.rec = 'on'; $('#capAspect').disabled = $('#capRes').disabled = true;
      this.toast(this.audio.audible ? '开始录制 · 现在的每一次触达与节拍都会被记录。' : '已开始录制，但声音尚未开启——点「声音」后才会有音轨。');
    } catch (error) { this.active = false; this.toast(error.message || '无法开始录制'); this.reset(); }
  }
  async ensureAudio() { if (!this.audio.ready) await this.audio.ensure(); if (!this.audio.tapNode) await new Promise(r => setTimeout(r, 120)); }
  stop() {
    if (!this.active) return;
    this.active = false; clearTimeout(this.maxTimer); if (!this.opened) this.importer?.setMirror(false); if (this.pet) this.pet.boost = 1;
    $('#capAspect') && ($('#capAspect').disabled = false); $('#capRes') && ($('#capRes').disabled = false);
    if (this.format?.[0] === 'wav') { const cap = this.audio.stopCapture(); this.save(encodeWav(cap?.chunks || [], cap?.frames || 0, this.audio.ctx.sampleRate), 'wav'); this.reset(); return; }
    try { this.mediaRecorder.stop(); } catch { this.finish(); }
    this.reset();
  }
  finish() {
    const type = this.format?.[2] || 'video/webm', blob = new Blob(this.chunks, {type: type.split(';')[0]});
    for (const t of this.stream?.getVideoTracks() || []) t.stop();
    const ext = type.includes('mp4') ? 'mp4' : type.includes('wav') ? 'wav' : 'webm';
    this.save(blob, ext);
  }
  save(blob, ext) {
    if (!blob.size || blob.size < 100) { this.toast('没有录到有效数据，请确认声音已开启后重试。'); return; }
    const name = `声音实验室-${SCENES[this.config.scene].name}-${SL.MATERIALS[this.config.material].name}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`;
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    $('#recordDetail').textContent = `EXPORTED · ${(blob.size / 1024 / 1024).toFixed(2)} MB · ${ext.toUpperCase()}`; this.toast(`已导出 ${ext.toUpperCase()} · ${(blob.size / 1024 / 1024).toFixed(2)} MB`);
  }
  reset() { $('#captureStart').disabled = false; $('#captureStop').disabled = true; $('#captureStart').textContent = '开始录制'; delete $('#recordPanel').dataset.rec; }
  update(now) {
    if (!this.opened && !this.active) return;
    if (now - this.lastFrame < 33) return;
    this.lastFrame = now;
    const dv = document.body.dataset.device; if (dv !== this._dv) { this._dv = dv; this.resetCam(); }
    const f = this.getFeatures(); this.levels.copyWithin(0, 1); this.levels[this.levels.length - 1] = f?.rms || 0;
    $('#levelBar').style.width = `${clamp((f?.rms || 0) * 7) * 100}%`;
    this.drawWave(f, now);
    if (this.mode === 'video' || this.format?.[0] === 'mp4w') this.draw(now);
    if (this.active) { $('#recordTimer').textContent = formatTime((now - this.startedAt) / 1000); $('#recordDetail').textContent = `REC · ${this.format[1]}`; }
  }
  drawWave(f, now) {
    const small = $('#captureWave'), sctx = small.getContext('2d'), {w, h} = SL.fitCanvas(small, sctx, 1.5), render = this.engine.renderers(), pal = SL.Vision.palette(this.config, render.visual);
    sctx.clearRect(0, 0, w, h); sctx.strokeStyle = pal.identity; sctx.lineWidth = 1.2; sctx.beginPath();
    this.levels.forEach((v, i) => { const x = i / (this.levels.length - 1) * w, y = h / 2 - clamp(v * 7) * h * .45; i ? sctx.lineTo(x, y) : sctx.moveTo(x, y); });
    for (let i = this.levels.length - 1; i >= 0; i--) { const x = i / (this.levels.length - 1) * w, y = h / 2 + clamp(this.levels[i] * 7) * h * .45; sctx.lineTo(x, y); }
    sctx.closePath(); sctx.fillStyle = rgba(pal.identity, .25); sctx.fill(); sctx.stroke();
    if (this.format?.[0] !== 'mp4w' || !this.active) return;
    const c = this.wctx, W = 720, H = 720;
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, pal.bgTop); g.addColorStop(1, pal.bgBot); c.fillStyle = g; c.fillRect(0, 0, W, H);
    const data = f?.spectrum, N = 96;
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2 - Math.PI / 2, v = data ? data[Math.round(SL.clamp(70 * Math.pow(11000 / 70, i / N) / (f.sampleRate / 2), 0, 1) * (data.length - 1))] || 0 : 0; c.strokeStyle = rgba(SL.Vision.lutColorAt(pal, i / N), .3 + v * .7); c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(W / 2 + Math.cos(a) * 170, H / 2 + Math.sin(a) * 170); c.lineTo(W / 2 + Math.cos(a) * (176 + v * 150), H / 2 + Math.sin(a) * (176 + v * 150)); c.stroke(); }
    const rg = c.createRadialGradient(W / 2 - 40, H / 2 - 50, 10, W / 2, H / 2, 150); rg.addColorStop(0, pal.light); rg.addColorStop(.6, pal.identity); rg.addColorStop(1, pal.deep); c.fillStyle = rg; c.beginPath(); c.arc(W / 2, H / 2, 140 * (1 + render.visual.jelly * .06), 0, Math.PI * 2); c.fill();
    c.fillStyle = rgba(pal.deep, .7); c.font = '600 22px "PingFang SC", sans-serif'; c.textAlign = 'center'; c.fillText(`${SL.MATERIALS[this.config.material].name} · ${render.sound.modelName}`, W / 2, H - 60);
  }
  /* ---------- 取景：把舞台（背景 + 主体 + 导入对象 + 手机 / 平板机身）按取景框合成到输出 ---------- */
  baseRect() {
    if (document.body.dataset.device !== 'full') {
      const r = $('.device-body')?.getBoundingClientRect(); if (r?.width) { const pad = Math.max(r.width, r.height) * .08; return {x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2}; }
    }
    const cr = this.organism.canvas.getBoundingClientRect(), f = SL.Layout.freeRect(this.organism.canvas);
    return {x: cr.left + f.x, y: cr.top + f.y, w: f.w, h: f.h};
  }
  outSize(base = this.baseRect()) {
    const a = this.cam.aspect === 'auto' ? clamp(base.w / base.h, .4, 2.4) : Number(this.cam.aspect), S = this.cam.res;
    const even = v => Math.max(2, Math.round(v / 2) * 2);
    return a >= 1 ? [even(S * a), even(S)] : [even(S), even(S / a)];
  }
  /* 未缩放的取景框（包含基准区域、与输出同比例）与当前取景框 */
  frame0(base, W, H) { const a = W / H, w = base.w / base.h < a ? base.h * a : base.w, h = w / a; return {cx: base.x + base.w / 2, cy: base.y + base.h / 2, w, h}; }
  frame() {
    const base = this.baseRect(), [W, H] = this.outSize(base), f0 = this.frame0(base, W, H), z = this.cam.zoom;
    const w = f0.w / z, h = f0.h / z, cx = f0.cx + this.cam.ox * f0.w, cy = f0.cy + this.cam.oy * f0.h;
    return {x: cx - w / 2, y: cy - h / 2, w, h, f0, W, H, base};
  }
  resetCam(keepFormat = true) { Object.assign(this.cam, {zoom: 1, ox: 0, oy: 0}); this.syncCam(); }
  fitSubject() {
    const g = this.organism.geom, cr = this.organism.canvas.getBoundingClientRect(); if (!g) return;
    const fr = this.frame(), f0 = fr.f0, r = (g.r || 100) * 3.2;
    this.cam.zoom = clamp(Math.min(f0.w, f0.h) / r, .25, 6);
    this.cam.ox = (cr.left + g.c.x - f0.cx) / f0.w; this.cam.oy = (cr.top + g.c.y - f0.cy) / f0.h; this.syncCam();
  }
  syncCam() {
    const c = this.cam, set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) { el.value = v; el.style.setProperty('--fill', `${(v - el.min) / (el.max - el.min) * 100}%`); } };
    set('#capZoom', c.zoom); set('#capPanX', c.ox); set('#capPanY', c.oy);
    $('#capZoomOut') && ($('#capZoomOut').textContent = `${Math.round(c.zoom * 100)}%`);
    $('#capAspect') && ($('#capAspect').value = String(c.aspect)); $('#capRes') && ($('#capRes').value = String(c.res));
    try { localStorage.setItem('living-sound-capture-v1', JSON.stringify({aspect: c.aspect, res: c.res})); } catch {}
  }
  bindCam() {
    const cam = this.cam, cv = this.canvas;
    $('#capAspect')?.addEventListener('change', e => { cam.aspect = e.target.value; this.syncCam(); });
    $('#capRes')?.addEventListener('change', e => { cam.res = Number(e.target.value); this.syncCam(); });
    const bindRange = (id, key) => $(id)?.addEventListener('input', e => { cam[key] = Number(e.target.value); this.syncCam(); });
    bindRange('#capZoom', 'zoom'); bindRange('#capPanX', 'ox'); bindRange('#capPanY', 'oy');
    $('#capFitSubject')?.addEventListener('click', () => this.fitSubject());
    $('#capReset')?.addEventListener('click', () => this.resetCam());
    let drag = null;
    cv.addEventListener('pointerdown', e => { if (this.mode !== 'video') return; cv.setPointerCapture(e.pointerId); drag = {x: e.clientX, y: e.clientY, ox: cam.ox, oy: cam.oy}; cv.style.cursor = 'grabbing'; });
    cv.addEventListener('pointermove', e => {
      if (!drag) return; const fr = this.frame(), k = fr.W / cv.clientWidth / (fr.W / fr.w);
      cam.ox = clamp(drag.ox - (e.clientX - drag.x) * k / fr.f0.w, -2, 2); cam.oy = clamp(drag.oy - (e.clientY - drag.y) * k / fr.f0.h, -2, 2); this.syncCam();
    });
    const end = () => { drag = null; cv.style.cursor = ''; }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', e => {
      if (this.mode !== 'video') return; e.preventDefault();
      const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width, my = (e.clientY - r.top) / r.height, fr = this.frame(), px = fr.x + mx * fr.w, py = fr.y + my * fr.h;
      cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * .0016), .25, 6);
      const w = fr.f0.w / cam.zoom, h = fr.f0.h / cam.zoom, cx = px - (mx - .5) * w, cy = py - (my - .5) * h;
      cam.ox = clamp((cx - fr.f0.cx) / fr.f0.w, -2, 2); cam.oy = clamp((cy - fr.f0.cy) / fr.f0.h, -2, 2); this.syncCam();
    }, {passive: false});
    this.syncCam();
  }
  rrectPath(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); if (r > 0 && ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
  radiusOf(el) { return parseFloat(el.style.borderRadius) || parseFloat(getComputedStyle(el).borderRadius) || 0; }
  /* 场景（视口坐标）：背景 / 机身 → 主体 WebGL（含背景图 / 视频）→ 导入对象镜像 → 2D 叠加层。不含工具栏与面板 */
  drawScene(ctx, pal, s) {
    const W = innerWidth, H = innerHeight, dev = document.body.dataset.device !== 'full', big = 6000;
    if (dev) { const g = ctx.createRadialGradient(W / 2, H * .46, 0, W / 2, H * .46, Math.max(W, H) * .75); g.addColorStop(0, '#1e1c25'); g.addColorStop(.58, '#121117'); g.addColorStop(1, '#09090c'); ctx.fillStyle = g; }
    else { const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, pal.bgTop); g.addColorStop(1, pal.bgBot); ctx.fillStyle = g; }
    ctx.fillRect(-big, -big, W + big * 2, H + big * 2);
    if (dev) {
      const body = $('.device-body')?.getBoundingClientRect();
      if (body?.width) {
        ctx.save(); ctx.shadowColor = rgba(pal.glow, .55); ctx.shadowBlur = 70 * s; this.rrectPath(ctx, body.left, body.top, body.width, body.height, this.radiusOf($('.device-body')));
        const g = ctx.createLinearGradient(body.left, body.top, body.right, body.bottom); g.addColorStop(0, '#2b2a31'); g.addColorStop(.42, '#0d0d10'); g.addColorStop(1, '#19181d'); ctx.fillStyle = g; ctx.fill(); ctx.restore();
        ctx.save(); this.rrectPath(ctx, body.left + .5, body.top + .5, body.width - 1, body.height - 1, this.radiusOf($('.device-body'))); ctx.strokeStyle = 'rgba(255,255,255,.13)'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
      }
    }
    const layer = (el, draw) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return; ctx.save(); this.rrectPath(ctx, r.left, r.top, r.width, r.height, this.radiusOf(el)); ctx.clip(); draw(r); ctx.restore(); };
    if (this.pet?.ok) layer($('#petCanvas'), r => ctx.drawImage(this.pet.canvas, r.left, r.top, r.width, r.height));
    const imp = this.importer;
    if (imp?.active && !$('#importStage').hidden) layer($('#importStage'), r => {
      if (imp.mirror) { const q = imp.mirrorRect || [0, 0, 1, 1]; ctx.drawImage(imp.mirror, r.left + q[0] * r.width, r.top + q[1] * r.height, q[2] * r.width, q[3] * r.height); }
      else if (imp.lowres) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(imp.lowres, r.left, r.top, r.width, r.height); }
    });
    layer($('#organismCanvas'), r => ctx.drawImage(this.organism.canvas, r.left, r.top, r.width, r.height));
  }
  draw(now) {
    const fr = this.frame(), cv = this.canvas;
    if ((cv.width !== fr.W || cv.height !== fr.H) && !this.active) { cv.width = fr.W; cv.height = fr.H; }
    const ctx = this.ctx, Wo = cv.width, Ho = cv.height, render = this.engine.renderers(), pal = SL.Vision.palette(this.config, render.visual), s = Wo / fr.w;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.save(); ctx.setTransform(s, 0, 0, s, -fr.x * s, -fr.y * s); this.drawScene(ctx, pal, s); ctx.restore();
    if (this.pet) this.pet.boost = this.active && this.cam.zoom > 1.15 ? Math.min(2, this.cam.zoom * .9) : 1;
    if (!$('#recordOverlay').checked) return;
    const k = Math.min(Wo, Ho) / 720; ctx.save(); ctx.setTransform(k, 0, 0, k, 0, 0);
    const w = Wo / k, h = Ho / k, f = render.dna.final;
    ctx.fillStyle = 'rgba(255,255,255,.62)'; ctx.beginPath(); ctx.roundRect?.(28, 24, 470, 74, 18); ctx.fill();
    ctx.fillStyle = rgba(pal.deep, .9); ctx.font = '600 20px "PingFang SC", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`声音实验室 · ${SCENES[this.config.scene].name}`, 48, 56);
    ctx.font = '12px monospace'; ctx.fillStyle = rgba(pal.deep, .6); ctx.fillText(`${SL.MATERIALS[this.config.material].name} → ${render.sound.modelName} · ${SL.RHYTHM_SOURCES[this.config.rhythm].name} · ${CONDITIONS[this.config.condition].code}`, 48, 80);
    if (this.active) { ctx.fillStyle = '#E4808D'; ctx.beginPath(); ctx.arc(w - 120, 40, 6, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = rgba(pal.deep, .8); ctx.font = '13px monospace'; ctx.fillText(`REC ${formatTime((now - this.startedAt) / 1000)}`, w - 106, 45); }
    const keys = Object.keys(SL.DNA_RECIPES), bw = Math.min(54, (w - 60) / keys.length), x0 = w - keys.length * bw - 30, y0 = h - 40;
    ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.roundRect?.(x0 - 14, y0 - 118, keys.length * bw + 22, 136, 18); ctx.fill();
    keys.forEach((k, i) => { const v = f[k], x = x0 + i * bw; ctx.fillStyle = rgba(pal.identity, .2); ctx.fillRect(x, y0 - 90, 14, 90); ctx.fillStyle = SL.Vision.lutColorAt(pal, v); ctx.fillRect(x, y0 - 90 * v, 14, 90 * v); ctx.fillStyle = rgba(pal.deep, .75); ctx.font = `${bw < 40 ? 9 : 12}px "PingFang SC", sans-serif`; ctx.fillText(SL.DNA_RECIPES[k].name, x - 4, y0 + 12); });
    ctx.restore();
  }
}
Object.assign(SL, {VideoRecorder, encodeWav});
})();
