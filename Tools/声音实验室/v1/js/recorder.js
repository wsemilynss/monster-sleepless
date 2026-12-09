(() => {
'use strict';
const SL = window.SL;
const {SCENES, CONDITIONS, formatTime, clamp} = SL;
const $ = (s, r = document) => r.querySelector(s);

class VideoRecorder {
  constructor(app) {
    Object.assign(this, app); this.canvas = $('#recordPreview'); this.canvas.width = 1280; this.canvas.height = 720; this.ctx = this.canvas.getContext('2d');
    this.active = false; this.opened = false; this.frames = 0; this.lastFrame = 0; this.chunks = []; this.lastBlob = null; this.lastMime = '';
    this.draw(0);
  }
  open() {
    this.opened = true; $('#videoPanel').hidden = false; this.draw(performance.now());
    const mime = this.mimeType(); $('#recordFormat').textContent = mime ? mime.includes('mp4') ? 'MP4 · H.264 / AAC' : 'WEBM · VP9 / VP8 + OPUS' : '当前浏览器不支持 MediaRecorder';
  }
  close() {if (this.active) {this.toast('内录仍在继续，请先停止并导出。'); return;} this.opened = false; $('#videoPanel').hidden = true;}
  mimeType() {
    if (!window.MediaRecorder) return '';
    const candidates = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    return candidates.find(type => MediaRecorder.isTypeSupported(type)) || '';
  }
  async start() {
    if (this.active) return;
    if (!window.MediaRecorder || !this.canvas.captureStream) {this.toast('当前浏览器不支持画布内录，请使用新版 Chrome 或 Edge。'); return;}
    try {
      if (!this.audio.ready) await this.audio.ensure();
      const mime = this.mimeType(); if (!mime) throw new Error('没有可用的视频编码格式');
      this.stream = this.canvas.captureStream(30);
      for (const track of this.audio.recordDestination.stream.getAudioTracks()) this.stream.addTrack(track);
      this.chunks = []; this.lastBlob = null; this.lastMime = mime;
      try {this.mediaRecorder = new MediaRecorder(this.stream, {mimeType: mime, videoBitsPerSecond: 6000000, audioBitsPerSecond: 128000});}
      catch {this.mediaRecorder = new MediaRecorder(this.stream);}
      this.mediaRecorder.ondataavailable = event => {if (event.data?.size) this.chunks.push(event.data);};
      this.mediaRecorder.onstop = () => this.finish();
      this.mediaRecorder.onerror = event => {this.toast(`内录编码错误：${event.error?.message || '未知错误'}`); this.resetButtons();};
      this.active = true; this.frames = 0; this.startedAt = performance.now(); this.draw(performance.now());
      this.mediaRecorder.start(500); this.updateButtons();
      this.maxTimer = setTimeout(() => this.stop(), 120000);
      this.toast(this.audio.audible ? '开始内录 · 画布、参数 overlay 与生成声音同步记录。' : '开始无声内录 · 开启声音后，生成音轨也会被记录。');
    } catch (error) {this.toast(error.message || '无法开始内录'); this.stopTracks(); this.active = false; this.resetButtons();}
  }
  stop() {if (!this.active) return; this.active = false; clearTimeout(this.maxTimer); try {this.mediaRecorder.stop();} catch {this.finish();} this.resetButtons();}
  finish() {
    const type = this.lastMime || this.mediaRecorder?.mimeType || 'video/webm', blob = new Blob(this.chunks, {type});
    this.lastBlob = blob; this.stopTracks();
    if (blob.size) {
      const url = URL.createObjectURL(blob), a = document.createElement('a'), extension = type.includes('mp4') ? 'mp4' : 'webm';
      a.href = url; a.download = `声音实验室-内录-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      $('#recordDetail').textContent = `EXPORTED · ${(blob.size / 1024 / 1024).toFixed(2)} MB · ${extension.toUpperCase()}`; this.toast(`内录已导出 ${extension.toUpperCase()} · ${(blob.size / 1024 / 1024).toFixed(2)} MB`);
    } else this.toast('内录没有产生有效数据，请重试。');
  }
  stopTracks() {if (this.stream) for (const track of this.stream.getVideoTracks()) track.stop();}
  resetButtons() {this.active = false; $('#videoStart').disabled = false; $('#videoStop').disabled = true; $('#videoStart').textContent = '开始内录';}
  updateButtons() {$('#videoStart').disabled = true; $('#videoStop').disabled = false; $('#videoStart').textContent = '内录中…';}
  update(now) {
    if (!this.opened && !this.active) return;
    if (now - this.lastFrame < 32) return;
    this.lastFrame = now; this.draw(now);
    if (this.active) {const seconds = (now - this.startedAt) / 1000; $('#recordTimer').textContent = formatTime(seconds); $('#recordDetail').textContent = `REC · ${this.frames} FRAMES · ${this.stream.getAudioTracks().length} AUDIO / ${this.stream.getVideoTracks().length} VIDEO`;}
  }
  draw(now) {
    const ctx = this.ctx, w = this.canvas.width, h = this.canvas.height, source = this.organism.canvas;
    ctx.fillStyle = '#EEF1ED'; ctx.fillRect(0, 0, w, h);
    const drawCover = image => {if (!image?.width || !image?.height) return; const scale = Math.max(w / image.width, h / image.height), dw = image.width * scale, dh = image.height * scale; ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);};
    if (this.pet?.ok) drawCover(this.pet.canvas);
    drawCover(source);
    if (!$('#recordOverlay').checked) {this.frames++; return;}
    const top = ctx.createLinearGradient(0, 0, 0, 118); top.addColorStop(0, 'rgba(17,30,28,.55)'); top.addColorStop(1, 'rgba(17,30,28,0)'); ctx.fillStyle = top; ctx.fillRect(0, 0, w, 118);
    const bottom = ctx.createLinearGradient(0, h - 160, 0, h); bottom.addColorStop(0, 'rgba(17,30,28,0)'); bottom.addColorStop(1, 'rgba(17,30,28,.68)'); ctx.fillStyle = bottom; ctx.fillRect(0, h - 160, w, 160);
    ctx.fillStyle = 'rgba(241,247,242,.88)'; ctx.font = '600 20px "PingFang SC", sans-serif'; ctx.fillText(`声音实验室 · ${SCENES[this.config.scene].name}`, 34, 42);
    ctx.font = '12px monospace'; ctx.fillStyle = 'rgba(232,241,235,.68)'; ctx.fillText(`${CONDITIONS[this.config.condition].code} / ${this.config.chord.toUpperCase()} / SEED ${this.config.seed}`, 35, 66);
    if (this.active) {ctx.fillStyle = '#E4A18D'; ctx.beginPath(); ctx.arc(w - 116, 35, 5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#F3E8E2'; ctx.fillText(`REC ${formatTime((now - this.startedAt) / 1000)}`, w - 102, 40);}
    const telemetry = this.audio.getTelemetry(this.engine, this.getFeatures());
    ctx.font = '13px monospace'; ctx.fillStyle = 'rgba(237,245,239,.8)';
    ctx.fillText(`CUTOFF ${Math.round(telemetry.cutoffHz)}Hz  FM ${telemetry.fmIndex.toFixed(2)}  VOICES ${telemetry.voiceCount}+${telemetry.oneShots}  AZ ${telemetry.azimuth.toFixed(0)}°  DIST ${telemetry.distance.toFixed(2)}m`, 34, h - 62);
    ctx.fillText(`RMS ${telemetry.rms.toFixed(4)}  PEAK ${telemetry.peak.toFixed(3)}  DRIVE ${Math.round(telemetry.drive * 100)}%  REVERB ${telemetry.reverbSend.toFixed(2)}  BPM ${this.config.bpm}`, 34, h - 35);
    const features = this.getFeatures(), wave = features?.waveform, x0 = w - 270, y0 = h - 104, ww = 230, hh = 58;
    ctx.strokeStyle = 'rgba(195,227,208,.66)'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 160; i++) {const value = wave ? wave[Math.floor(i / 160 * wave.length)] * 2 : Math.sin(i * .18 + now * .002) * .16, x = x0 + i / 159 * ww, y = y0 + hh / 2 - clamp(value, -1, 1) * hh * .45; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);} ctx.stroke();
    this.frames++;
  }
}
Object.assign(SL, {VideoRecorder});
})();
