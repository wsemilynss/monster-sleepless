/* 生境光谱场 · 内部画布录制：区域裁剪 → MediaRecorder → MP4 / H.264 */
(() => {
'use strict';
const LS = window.LS = window.LS || {};
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const $ = id => document.getElementById(id);

class VideoRecorder {
  constructor(source, toast) {
    this.source = source; this.toast = toast;
    this.crop = {x: 0, y: 0, w: 1, h: 1};
    this.canvas = document.createElement('canvas'); this.ctx = this.canvas.getContext('2d');
    this.panel = $('recordPanel'); this.preview = $('recordPreview'); this.pctx = this.preview.getContext('2d');
    this.recorder = null; this.stream = null; this.track = null; this.active = false; this.chunks = []; this.drag = null;
    this.lastPreview = 0; this.lastTick = 0; this.lastFrameAt = 0;
    this.mime = typeof MediaRecorder === 'undefined' ? null : [
      'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'
    ].find(type => MediaRecorder.isTypeSupported(type)) || null;
    this.bind(); this.updateSupport(); this.updateCropUI();
  }
  bind() {
    $('recordClose').addEventListener('click', () => this.close());
    $('recordCropAll').addEventListener('click', () => this.resetCrop());
    $('recordStart').addEventListener('click', () => this.start());
    $('recordStop').addEventListener('click', () => this.stop());
    const wrap = $('recordPreviewWrap');
    wrap.addEventListener('pointerdown', e => {
      if (this.recorder || e.button !== 0) return;
      e.preventDefault();
      const p = this.point(e); this.drag = {...p, previous: {...this.crop}};
      wrap.setPointerCapture(e.pointerId);
    });
    wrap.addEventListener('pointermove', e => {
      if (!this.drag) return;
      const p = this.point(e), d = this.drag;
      this.crop = {x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w: Math.abs(p.x - d.x), h: Math.abs(p.y - d.y)};
      this.updateCropUI();
    });
    const end = () => {
      if (!this.drag) return;
      if (this.crop.w < .02 || this.crop.h < .02) this.crop = this.drag.previous;
      this.drag = null; this.updateCropUI();
    };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
    window.addEventListener('beforeunload', e => { if (this.active) { e.preventDefault(); e.returnValue = ''; } });
  }
  updateSupport() {
    $('recordStart').disabled = !this.mime || !!this.recorder;
    if (!this.mime) $('recordStatus').textContent = '当前浏览器不支持 MP4 录制，请使用新版 Chrome、Edge 或 Safari。';
    else if (!this.recorder && !$('recordStatus').textContent) $('recordStatus').textContent = 'MP4 · H.264 · 最高 30 FPS · 无音轨';
  }
  open() {
    this.panel.hidden = false; this.updateSupport(); this.drawPreview(true); this.updateCropUI();
  }
  close() {
    if (this.recorder) { this.toast('请先停止录制并等待 MP4 导出'); return; }
    this.panel.hidden = true;
  }
  point(e) {
    const r = this.preview.getBoundingClientRect();
    return {x: clamp((e.clientX - r.left) / Math.max(1, r.width)), y: clamp((e.clientY - r.top) / Math.max(1, r.height))};
  }
  resetCrop() {
    if (this.recorder) return;
    this.crop = {x: 0, y: 0, w: 1, h: 1}; this.updateCropUI();
  }
  sourceRect() {
    const src = this.source(), w = src.width, h = src.height, c = this.crop;
    let x = Math.floor(c.x * w), y = Math.floor(c.y * h);
    let rw = Math.min(w - x, Math.max(2, Math.round(c.w * w))), rh = Math.min(h - y, Math.max(2, Math.round(c.h * h)));
    rw -= rw % 2; rh -= rh % 2;
    rw = Math.max(2, rw); rh = Math.max(2, rh);
    x = clamp(x, 0, Math.max(0, w - rw)); y = clamp(y, 0, Math.max(0, h - rh));
    return {x, y, w: Math.min(rw, w - x), h: Math.min(rh, h - y)};
  }
  updateCropUI() {
    const c = this.crop, frame = $('recordCropFrame');
    Object.assign(frame.style, {left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%`});
    const full = c.x === 0 && c.y === 0 && c.w === 1 && c.h === 1, r = this.sourceRect();
    $('recordCropLabel').textContent = `${full ? '全部区域' : '裁剪区域'} · ${r.w}×${r.h}`;
  }
  drawPreview(force = false) {
    if (this.panel.hidden) return;
    const now = performance.now(); if (!force && now - this.lastPreview < 100) return;
    this.lastPreview = now;
    const src = this.source(); if (!src.width || !src.height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(this.preview.clientWidth * ratio)), h = Math.max(2, Math.round(w * src.height / src.width));
    if (this.preview.width !== w || this.preview.height !== h) {
      this.preview.width = w; this.preview.height = h;
      this.preview.style.aspectRatio = `${src.width} / ${src.height}`;
    }
    this.pctx.drawImage(src, 0, 0, w, h); this.updateCropUI();
  }
  drawRecording() {
    const src = this.source(), r = this.sourceRect();
    this.ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, this.canvas.width, this.canvas.height);
    const now = performance.now();
    if (this.active && now - this.lastFrameAt >= 1000 / 30) { this.track?.requestFrame?.(); this.lastFrameAt = now; }
  }
  draw() {
    if (this.active) {
      this.drawRecording();
      const now = performance.now();
      if (now - this.lastTick > 250) {
        this.lastTick = now;
        const sec = Math.floor((now - this.startedAt) / 1000), r = this.sourceRect();
        $('recordStatus').textContent = `录制中 ${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} · ${this.canvas.width}×${this.canvas.height} · 源区域 ${r.w}×${r.h}`;
      }
    }
    this.drawPreview();
  }
  start() {
    if (this.recorder) return;
    if (!this.mime) { this.toast('当前浏览器不支持 MP4 录制'); return; }
    const src = this.source();
    if (!src.width || !src.height || !src.captureStream) { this.toast('当前画布无法录制'); return; }
    try {
      const r = this.sourceRect(); this.canvas.width = r.w; this.canvas.height = r.h;
      this.drawRecording();
      this.stream = this.canvas.captureStream(30); this.track = this.stream.getVideoTracks()[0]; this.lastFrameAt = 0;
      this.recorder = new MediaRecorder(this.stream, {mimeType: this.mime, videoBitsPerSecond: 8000000});
      this.chunks = [];
      this.recorder.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
      this.recorder.onerror = e => {
        this.cleanup(); this.toast(`录制失败：${e.error?.message || '未知错误'}`); this.updateSupport();
      };
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, {type: this.mime});
        if (blob.size) {
          const url = URL.createObjectURL(blob), a = document.createElement('a');
          a.href = url; a.download = `生境光谱场-${new Date().toISOString().replace(/[:.]/g, '-')}.mp4`;
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
          $('recordStatus').textContent = `已导出 MP4 · ${(blob.size / 1024 / 1024).toFixed(2)} MB · ${this.canvas.width}×${this.canvas.height}`;
          this.toast('MP4 视频已导出');
        } else $('recordStatus').textContent = '未录制到有效画面，请重试。';
        this.cleanup(); this.updateSupport();
      };
      this.active = true; this.startedAt = performance.now();
      this.recorder.start(250);
      $('recordStart').disabled = true; $('recordStop').disabled = false; $('recordCropAll').disabled = true;
      this.toast('开始录制光空间画布');
    } catch (err) {
      this.cleanup(); this.updateSupport(); this.toast(`无法开始录制：${err.message}`);
    }
  }
  stop() {
    if (!this.recorder || !this.active) return;
    this.active = false; $('recordStop').disabled = true; $('recordStatus').textContent = '正在封装 MP4…';
    this.recorder.stop();
  }
  cleanup() {
    this.active = false;
    if (this.stream) this.stream.getTracks().forEach(track => track.stop());
    this.stream = null; this.track = null; this.recorder = null; this.chunks = [];
    $('recordStop').disabled = true; $('recordCropAll').disabled = false;
  }
}

LS.VideoRecorder = VideoRecorder;
})();
