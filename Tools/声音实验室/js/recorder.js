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
    this.mode = mode; $('#recordPanel').dataset.mode = mode;
    $$('#captureMode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.capture === mode)));
    const list = this.formats(mode);
    $('#captureFormat').innerHTML = list.map(([id, label]) => `<option value="${id}">${label}</option>`).join('') || '<option value="">当前浏览器不支持录制</option>';
    $('#captureNote').textContent = mode === 'audio' ? (list[0]?.[0] === 'mp4a' ? 'MP4 音频由浏览器原生编码；需要无损素材时选择 WAV。' : '当前浏览器不能输出纯音频 MP4：可选「MP4 声音 + 波形画面」，或 WAV / WebM。') : '录制主体画面、可选参数叠加与生成音轨；导入对象需要可绘制的画布、视频或图像。';
  }
  open(mode = 'audio') { this.opened = true; $('#recordPanel').hidden = false; this.setMode(mode); this.draw(performance.now()); }
  close() { if (this.active) { this.toast('录制仍在进行，请先停止并导出。'); return; } this.opened = false; $('#recordPanel').hidden = true; }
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
        else { stream = (fmt === 'mp4w' ? this.wave : this.canvas).captureStream(30); for (const t of this.audio.recordDestination.stream.getAudioTracks()) stream.addTrack(t); if (this.mode === 'video') this.importer?.setMirror(true); }
        this.stream = stream;
        try { this.mediaRecorder = new MediaRecorder(stream, {mimeType: def[2], audioBitsPerSecond: 192000, videoBitsPerSecond: 6000000}); } catch { this.mediaRecorder = new MediaRecorder(stream); }
        this.mediaRecorder.ondataavailable = e => { if (e.data?.size) this.chunks.push(e.data); };
        this.mediaRecorder.onstop = () => this.finish();
        this.mediaRecorder.start(500);
      }
      this.maxTimer = setTimeout(() => this.stop(), this.mode === 'audio' ? 300000 : 120000);
      $('#captureStart').disabled = true; $('#captureStop').disabled = false; $('#captureStart').textContent = '录制中…'; $('#recordPanel').dataset.rec = 'on';
      this.toast(this.audio.audible ? '开始录制 · 现在的每一次触达与节拍都会被记录。' : '已开始录制，但声音尚未开启——点「声音」后才会有音轨。');
    } catch (error) { this.active = false; this.toast(error.message || '无法开始录制'); this.reset(); }
  }
  async ensureAudio() { if (!this.audio.ready) await this.audio.ensure(); if (!this.audio.tapNode) await new Promise(r => setTimeout(r, 120)); }
  stop() {
    if (!this.active) return;
    this.active = false; clearTimeout(this.maxTimer); this.importer?.setMirror(false);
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
  draw(now) {
    const ctx = this.ctx, w = this.canvas.width, h = this.canvas.height, render = this.engine.renderers(), pal = SL.Vision.palette(this.config, render.visual);
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, pal.bgTop); g.addColorStop(1, pal.bgBot); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const cover = image => { if (!image?.width || !image?.height) return; const s = Math.max(w / image.width, h / image.height), dw = image.width * s, dh = image.height * s; ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh); };
    const fit = (image, rect) => { if (!image?.width) return; const r = rect || [0, 0, 1, 1]; const box = {x: r[0] * w, y: r[1] * h, w: r[2] * w, h: r[3] * h}, s = Math.min(box.w / image.width, box.h / image.height); ctx.drawImage(image, box.x + (box.w - image.width * s) / 2, box.y + (box.h - image.height * s) / 2, image.width * s, image.height * s); };
    if (this.pet?.ok) cover(this.pet.canvas);
    if (this.importer?.active && this.importer.mirror) fit(this.importer.mirror, this.importer.mirrorRect);
    cover(this.organism.canvas);
    if (!$('#recordOverlay').checked) return;
    const f = render.dna.final;
    ctx.fillStyle = 'rgba(255,255,255,.62)'; ctx.beginPath(); ctx.roundRect?.(28, 24, 470, 74, 18); ctx.fill();
    ctx.fillStyle = rgba(pal.deep, .9); ctx.font = '600 20px "PingFang SC", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`声音实验室 · ${SCENES[this.config.scene].name}`, 48, 56);
    ctx.font = '12px monospace'; ctx.fillStyle = rgba(pal.deep, .6); ctx.fillText(`${SL.MATERIALS[this.config.material].name} → ${render.sound.modelName} · ${SL.RHYTHM_SOURCES[this.config.rhythm].name} · ${CONDITIONS[this.config.condition].code}`, 48, 80);
    if (this.active) { ctx.fillStyle = '#E4808D'; ctx.beginPath(); ctx.arc(w - 120, 40, 6, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = rgba(pal.deep, .8); ctx.font = '13px monospace'; ctx.fillText(`REC ${formatTime((now - this.startedAt) / 1000)}`, w - 106, 45); }
    const keys = Object.keys(SL.DNA_RECIPES), bw = 54, x0 = w - keys.length * bw - 30, y0 = h - 40;
    ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.roundRect?.(x0 - 14, y0 - 118, keys.length * bw + 22, 136, 18); ctx.fill();
    keys.forEach((k, i) => { const v = f[k], x = x0 + i * bw; ctx.fillStyle = rgba(pal.identity, .2); ctx.fillRect(x, y0 - 90, 14, 90); ctx.fillStyle = SL.Vision.lutColorAt(pal, v); ctx.fillRect(x, y0 - 90 * v, 14, 90 * v); ctx.fillStyle = rgba(pal.deep, .75); ctx.font = '12px "PingFang SC", sans-serif'; ctx.fillText(SL.DNA_RECIPES[k].name, x - 4, y0 + 12); });
  }
}
Object.assign(SL, {VideoRecorder, encodeWav});
})();
