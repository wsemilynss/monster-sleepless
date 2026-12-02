/* 生境光谱场 · 01 取样：十种导光介质 —— 模糊掉细节，只留下光与色的关系 */
(() => {
'use strict';
const LS = window.LS = window.LS || {};
const MEDIA = {
  frost: {name: '磨砂', en: 'FROST', group: '散射', note: '散射：细节被均匀抹平，保留大面积色块与明暗走向。'},
  opal: {name: '乳白', en: 'OPAL', group: '散射', note: '漫透：乳白亚克力把光柔化成粉彩，只剩最大的明暗关系。'},
  prism: {name: '棱镜', en: 'PRISM', group: '折射', note: '色散：RGB 分离出彩虹边，显出颜色之间的边界张力。'},
  ribbed: {name: '长虹', en: 'RIBBED', group: '折射', note: '长虹玻璃：竖向棱条把景物压缩成一列列重复的色带。'},
  fresnel: {name: '菲涅尔', en: 'FRESNEL', group: '折射', note: '同心环透镜：环带交替放大与收缩，色彩被切成一圈圈层次。'},
  ripple: {name: '水波', en: 'RIPPLE', group: '折射', note: '水面折射：横向错位的波纹与焦散亮线，色彩被拉成流动的带。'},
  dichroic: {name: '二向色', en: 'DICHROIC', group: '干涉', note: '镀膜玻璃：透射与反射互补，色相随角度偏移——移动取样窗即改变角度。'},
  fiber: {name: '光纤', en: 'FIBER', group: '导光', note: '光纤束：中心一行的光被导成竖向光丝，色彩只沿一个方向流动。'},
  mirror: {name: '反光镜', en: 'MIRROR', group: '反射', note: '反射：窗内景物清晰翻转映入，保留锐利轮廓与镜面高光。'},
  convex: {name: '凸面镜', en: 'CONVEX', group: '反射', note: '汇聚：边缘压缩更大范围的环境，取到整片画面的平均光。'}
};
const FINISH = {
  frost: {grain: .12, bevel: 18, bevelBlur: 7}, opal: {grain: .035, bevel: 14, bevelBlur: 6},
  prism: {grain: .006, bevel: 6, bevelBlur: 1.5}, ribbed: {grain: .01, bevel: 8, bevelBlur: 2},
  fresnel: {grain: .008, bevel: 7, bevelBlur: 2}, ripple: {grain: .004, bevel: 5, bevelBlur: 1},
  dichroic: {grain: .005, bevel: 5, bevelBlur: 1}, fiber: {grain: .012, bevel: 6, bevelBlur: 1.5},
  mirror: {grain: .001, bevel: 3, bevelBlur: .4}, convex: {grain: .002, bevel: 5, bevelBlur: 1}
};

function noisePattern() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), d = x.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data.set([v, v, v, 255], i); }
  x.putImageData(d, 0, 0); return c;
}

class Sampler {
  constructor(canvas, onExtract) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.onExtract = onExtract;
    const small = window.innerWidth < 820;
    this.lens = {cx: .5, cy: small ? .46 : .5, w: small ? 120 : 200, h: small ? 220 : 420, shape: 'capsule', medium: 'frost', blur: 30, count: 5};
    this.lc = document.createElement('canvas'); this.lctx = this.lc.getContext('2d');
    this.tc = document.createElement('canvas'); this.tctx = this.tc.getContext('2d');
    this.ec = document.createElement('canvas'); this.ectx = this.ec.getContext('2d', {willReadFrequently: true});
    this.stage = document.createElement('canvas'); this.sctx = this.stage.getContext('2d');
    this.noise = noisePattern();
    this.dirty = true; this.stageKey = ''; this.stops = []; this.drag = null; this.source = null; this.dpr = 1;
    this.bind();
  }
  setSource(img) { this.source = img; this.stageKey = ''; this.dirty = true; }
  set(key, value) {
    this.lens[key] = value;
    if (key === 'shape' && value === 'circle') { const s = Math.max(this.lens.w, this.lens.h) * .8; this.lens.w = this.lens.h = s; }
    if (key === 'shape' && value === 'capsule' && Math.abs(this.lens.w - this.lens.h) < 20) this.lens.h = this.lens.w * 2;
    this.dirty = true;
  }
  size() { return {w: this.canvas.clientWidth, h: this.canvas.clientHeight}; }
  box() { const {w, h} = this.size(), l = this.lens; return {x: l.cx * w - l.w / 2, y: l.cy * h - l.h / 2, w: l.w, h: l.h}; }
  path(ctx, b, inset = 0) {
    const x = b.x + inset, y = b.y + inset, w = b.w - inset * 2, h = b.h - inset * 2;
    ctx.beginPath();
    if (this.lens.shape === 'circle') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.roundRect(x, y, w, h, this.lens.shape === 'capsule' ? Math.min(w, h) / 2 : Math.min(34, Math.min(w, h) / 3));
  }
  /* 舞台：竖幅作品完整居中（contain），两侧以同一画面的柔焦放大铺底，取样窗在两者之上都能取光 */
  composeStage() {
    const {w, h} = this.size(), dpr = this.dpr, key = `${w}x${h}@${dpr}`;
    if (this.stageKey === key) return;
    this.stageKey = key;
    const S = this.stage, x = this.sctx, img = this.source, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    S.width = Math.round(w * dpr); S.height = Math.round(h * dpr);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cover = Math.max(w / iw, h / ih);
    x.filter = 'blur(42px) saturate(1.15) brightness(1.04)';
    x.drawImage(img, (w - iw * cover * 1.1) / 2, (h - ih * cover * 1.1) / 2, iw * cover * 1.1, ih * cover * 1.1);
    x.filter = 'none';
    x.fillStyle = 'rgba(246,246,244,.18)'; x.fillRect(0, 0, w, h);
    const wide = w > 820;
    const area = wide ? {x: 352, y: 82, w: w - 704, h: h - 140} : {x: 0, y: 0, w, h};
    const s = wide ? Math.min(area.w / iw, area.h / ih) : cover;
    const dw = iw * s, dh = ih * s, dx = area.x + (area.w - dw) / 2, dy = area.y + (area.h - dh) / 2;
    if (wide) { x.save(); x.shadowColor = 'rgba(20,24,30,.28)'; x.shadowBlur = 50; x.shadowOffsetY = 18; x.fillStyle = '#fff'; x.fillRect(dx, dy, dw, dh); x.restore(); }
    x.drawImage(img, dx, dy, dw, dh);
  }
  drawStage(ctx, sx, sy, sw, sh, dx, dy, dw, dh) {
    const d = this.dpr;
    ctx.drawImage(this.stage, sx * d, sy * d, sw * d, sh * d, dx, dy, dw, dh);
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), {w, h} = this.size();
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); this.dirty = true;
    }
    this.dpr = dpr;
    return dpr;
  }
  buildLens(b, dpr) {
    const l = this.lens, m = Math.ceil(l.blur * 1.6 + 12);
    const W = b.w + m * 2, H = b.h + m * 2;
    for (const c of [this.lc, this.tc]) { c.width = Math.ceil(W * dpr); c.height = Math.ceil(H * dpr); }
    const x = this.lctx, t = this.tctx;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); t.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.filter = 'none'; x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    (MEDIA_IMPL[l.medium] || MEDIA_IMPL.frost).call(this, {l, b, m, W, H, x, t, vertical: b.h >= b.w});
    x.filter = 'none'; x.globalCompositeOperation = 'overlay'; x.globalAlpha = FINISH[l.medium]?.grain ?? .01;
    x.fillStyle = x.createPattern(this.noise, 'repeat'); x.fillRect(0, 0, W, H);
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    return m;
  }
  extract(b, m, dpr) {
    const vertical = b.h >= b.w, N = 64, A = 9;
    this.ec.width = vertical ? A : N; this.ec.height = vertical ? N : A;
    const e = this.ectx; e.imageSmoothingQuality = 'high';
    const inset = .05;
    const sx = (m + b.w * (vertical ? .3 : inset)) * dpr, sy = (m + b.h * (vertical ? inset : .3)) * dpr;
    const sw = b.w * (vertical ? .4 : 1 - 2 * inset) * dpr, sh = b.h * (vertical ? 1 - 2 * inset : .4) * dpr;
    e.clearRect(0, 0, this.ec.width, this.ec.height);
    e.drawImage(this.lc, sx, sy, sw, sh, 0, 0, this.ec.width, this.ec.height);
    const d = e.getImageData(0, 0, this.ec.width, this.ec.height).data;
    const samples = [];
    for (let i = 0; i < N; i++) {
      const acc = [0, 0, 0];
      for (let j = 2; j < A - 2; j++) {
        const k = (vertical ? i * A + j : j * N + i) * 4;
        acc[0] += d[k]; acc[1] += d[k + 1]; acc[2] += d[k + 2];
      }
      samples.push(acc.map(v => v / ((A - 4) * 255)));
    }
    this.stops = LS.color.stopsFromSamples(samples, this.lens.count);
    this.onExtract?.(this.stops);
  }
  render() {
    if (!this.dirty || !this.source) return;
    this.dirty = false;
    const dpr = this.resize(), ctx = this.ctx, {w, h} = this.size();
    this.composeStage();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.stage, 0, 0, w, h);

    const b = this.box(), m = this.buildLens(b, dpr);
    ctx.save();
    ctx.shadowColor = 'rgba(16,22,30,.32)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 22;
    this.path(ctx, b); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
    ctx.save(); this.path(ctx, b); ctx.clip();
    ctx.drawImage(this.lc, m * dpr, m * dpr, b.w * dpr, b.h * dpr, b.x, b.y, b.w, b.h);
    const finish = FINISH[this.lens.medium] || FINISH.frost;
    ctx.filter = `blur(${finish.bevelBlur}px)`; ctx.lineWidth = finish.bevel;
    const bev = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    bev.addColorStop(0, 'rgba(255,255,255,.55)'); bev.addColorStop(.5, 'rgba(255,255,255,.06)'); bev.addColorStop(1, 'rgba(30,36,44,.22)');
    ctx.strokeStyle = bev; this.path(ctx, b); ctx.stroke();
    ctx.restore();
    const rim = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    rim.addColorStop(0, 'rgba(255,255,255,.95)'); rim.addColorStop(.6, 'rgba(255,255,255,.35)'); rim.addColorStop(1, 'rgba(255,255,255,.7)');
    ctx.lineWidth = 1.2; ctx.strokeStyle = rim; this.path(ctx, b, .5); ctx.stroke();

    this.extract(b, m, dpr);
    const vertical = b.h >= b.w;
    const at = u => vertical ? [b.x + b.w / 2, b.y + b.h * (.05 + .9 * u)] : [b.x + b.w * (.05 + .9 * u), b.y + b.h / 2];
    ctx.save(); ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(...at(0)); ctx.lineTo(...at(1)); ctx.stroke(); ctx.restore();
    this.stops.forEach(stop => {
      const [px, py] = at(stop.u);
      ctx.beginPath(); ctx.arc(px, py, 7.5, 0, Math.PI * 2); ctx.fillStyle = stop.hex; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke();
    });
    const hx = b.x + b.w + 4, hy = b.y + b.h + 4;
    ctx.beginPath(); ctx.arc(hx, hy, 11, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fill();
    ctx.strokeStyle = 'rgba(28,32,38,.55)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(hx - 4, hy - 4); ctx.lineTo(hx + 4, hy + 4); ctx.moveTo(hx + 4, hy); ctx.lineTo(hx + 4, hy + 4); ctx.lineTo(hx, hy + 4);
    ctx.moveTo(hx - 4, hy); ctx.lineTo(hx - 4, hy - 4); ctx.lineTo(hx, hy - 4); ctx.stroke();
    const label = `${MEDIA[this.lens.medium].name} · ${MEDIA[this.lens.medium].en}`;
    ctx.font = '600 11px "HarmonyOS Sans SC","PingFang SC","Microsoft YaHei",sans-serif';
    const tw = ctx.measureText(label).width + 22;
    ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.beginPath(); ctx.roundRect(b.x + b.w / 2 - tw / 2, b.y - 34, tw, 22, 11); ctx.fill();
    ctx.fillStyle = '#1c2026'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, b.x + b.w / 2, b.y - 23);
  }
  hit(px, py) {
    const b = this.box();
    if (Math.hypot(px - (b.x + b.w + 4), py - (b.y + b.h + 4)) < 20) return 'resize';
    return px > b.x && px < b.x + b.w && py > b.y && py < b.y + b.h ? 'move' : 'jump';
  }
  clampLens() {
    const {w, h} = this.size(), l = this.lens;
    l.w = Math.max(90, Math.min(w * .9, l.w)); l.h = Math.max(90, Math.min(h * .9, l.h));
    if (l.shape === 'circle') l.w = l.h = Math.min(l.w, l.h, Math.min(w, h) * .9);
    l.cx = Math.max(.02, Math.min(.98, l.cx)); l.cy = Math.max(.04, Math.min(.96, l.cy));
  }
  bind() {
    const c = this.canvas, pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', e => {
      const [x, y] = pos(e), mode = this.hit(x, y), {w, h} = this.size(), b = this.box();
      if (mode === 'jump') { this.lens.cx = x / w; this.lens.cy = y / h; }
      this.drag = {mode: mode === 'jump' ? 'move' : mode, x, y, cx: this.lens.cx, cy: this.lens.cy, bw: b.w, bh: b.h};
      c.setPointerCapture(e.pointerId); c.dataset.drag = this.drag.mode; this.dirty = true;
    });
    c.addEventListener('pointermove', e => {
      const [x, y] = pos(e), {w, h} = this.size();
      if (!this.drag) { const m = this.hit(x, y); c.style.cursor = m === 'resize' ? 'nwse-resize' : m === 'move' ? 'grab' : 'crosshair'; return; }
      const d = this.drag;
      if (d.mode === 'move') { this.lens.cx = d.cx + (x - d.x) / w; this.lens.cy = d.cy + (y - d.y) / h; }
      else {
        const nw = Math.max(90, d.bw + (x - d.x) * 2), nh = Math.max(90, d.bh + (y - d.y) * 2);
        if (this.lens.shape === 'circle') this.lens.w = this.lens.h = Math.max(nw, nh); else { this.lens.w = nw; this.lens.h = nh; }
      }
      this.clampLens(); this.dirty = true;
    });
    const end = () => { this.drag = null; delete c.dataset.drag; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * .0012);
      this.lens.w *= k; this.lens.h *= k; this.clampLens(); this.dirty = true;
    }, {passive: false});
    c.addEventListener('keydown', e => {
      const step = (e.shiftKey ? 40 : 10), {w, h} = this.size();
      const map = {ArrowLeft: [-step / w, 0], ArrowRight: [step / w, 0], ArrowUp: [0, -step / h], ArrowDown: [0, step / h]};
      if (!map[e.key]) return;
      e.preventDefault(); this.lens.cx += map[e.key][0]; this.lens.cy += map[e.key][1]; this.clampLens(); this.dirty = true;
    });
    window.addEventListener('resize', () => { this.clampLens(); this.stageKey = ''; this.dirty = true; });
  }
  center() { const b = this.box(); return {x: b.x + b.w / 2, y: b.y + b.h / 2}; }
}

const MEDIA_IMPL = {
  frost({l, b, m, W, H, x}) {
    x.filter = `blur(${l.blur}px) saturate(1.08) brightness(1.05)`;
    this.drawStage(x, b.x - m, b.y - m, W, H, 0, 0, W, H);
    x.filter = 'none';
    x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(0, 0, W, H);
    const g = x.createLinearGradient(0, m, 0, m + b.h); g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(.45, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  },
  opal({l, b, m, W, H, x}) {
    x.filter = `blur(${l.blur * 1.35 + 6}px) saturate(.9) contrast(.84) brightness(1.1)`;
    this.drawStage(x, b.x - m * 1.4, b.y - m * 1.4, W + m * .8, H + m * .8, 0, 0, W, H);
    x.filter = 'none';
    x.fillStyle = 'rgba(250,250,248,.28)'; x.fillRect(0, 0, W, H);
    const g = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(b.w, b.h) * .7);
    g.addColorStop(0, 'rgba(255,255,255,.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  },
  prism({l, b, m, W, H, x, t, vertical}) {
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    const disp = 4 + Math.min(b.w, b.h) * .035;
    ['#ff0000', '#00ff00', '#0000ff'].forEach((channel, i) => {
      t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, W, H); t.filter = `blur(${l.blur * .055}px) contrast(1.08)`;
      const o = (i - 1) * disp;
      this.drawStage(t, b.x - m + (vertical ? o : 0), b.y - m + (vertical ? 0 : o), W, H, 0, 0, W, H);
      t.filter = 'none'; t.globalCompositeOperation = 'multiply'; t.fillStyle = channel; t.fillRect(0, 0, W, H);
      x.globalCompositeOperation = 'lighter'; x.drawImage(this.tc, 0, 0, W, H);
    });
    t.globalCompositeOperation = 'source-over';
    x.globalCompositeOperation = 'screen'; x.globalAlpha = .17;
    const g = vertical ? x.createLinearGradient(m, 0, m + b.w, 0) : x.createLinearGradient(0, m, 0, m + b.h);
    ['#ff6a6a', '#ffd86a', '#7dff9a', '#6ad8ff', '#a66aff'].forEach((c, i) => g.addColorStop(.15 + i * .17, c));
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalAlpha = .55;
    const sheen = x.createLinearGradient(0, H, W, 0);
    sheen.addColorStop(.32, 'rgba(255,255,255,0)'); sheen.addColorStop(.43, 'rgba(255,255,255,.55)'); sheen.addColorStop(.48, 'rgba(255,255,255,0)');
    x.fillStyle = sheen; x.fillRect(0, 0, W, H);
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  },
  ribbed({l, b, m, W, H, x}) {
    const n = Math.max(5, Math.round(b.w / 22)), fw = b.w / n;
    x.filter = `blur(${l.blur * .035}px) contrast(1.06)`;
    this.drawStage(x, b.x - m, b.y - m, W, H, 0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const fx = m + i * fw, cx = b.x + i * fw + fw / 2, span = fw * 2.8;
      x.save(); x.beginPath(); x.rect(fx, 0, fw + .5, H); x.clip();
      this.drawStage(x, cx - span / 2, b.y - m, span, H, fx, 0, fw, H);
      x.restore();
    }
    x.filter = 'none';
    for (let i = 0; i < n; i++) {
      const fx = m + i * fw, g = x.createLinearGradient(fx, 0, fx + fw, 0);
      g.addColorStop(0, 'rgba(20,24,30,.22)'); g.addColorStop(.22, 'rgba(255,255,255,.48)'); g.addColorStop(.38, 'rgba(255,255,255,.05)'); g.addColorStop(.72, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(20,24,30,.18)');
      x.fillStyle = g; x.fillRect(fx, 0, fw, H);
    }
  },
  fresnel({l, b, m, W, H, x}) {
    const cx = m + b.w / 2, cy = m + b.h / 2, N = 9, R = Math.hypot(b.w, b.h) / 2 + m;
    x.filter = `blur(${l.blur * .045}px) contrast(1.04)`;
    for (let i = N; i >= 1; i--) {
      const r = R * i / N, zoom = i % 2 ? 1 + .55 * i / N : .7 + .2 * i / N;
      x.save(); x.beginPath(); x.ellipse(cx, cy, r * b.w / Math.max(b.w, b.h) + 2, r * b.h / Math.max(b.w, b.h) + 2, 0, 0, Math.PI * 2); x.clip();
      this.drawStage(x, b.x + b.w / 2 - W * zoom / 2, b.y + b.h / 2 - H * zoom / 2, W * zoom, H * zoom, 0, 0, W, H);
      x.restore();
    }
    x.filter = 'none'; x.globalCompositeOperation = 'screen'; x.lineWidth = 1.2;
    for (let i = 1; i <= N; i++) {
      const r = R * i / N;
      x.strokeStyle = `rgba(255,255,255,${.16 + .3 * (i % 2)})`;
      x.beginPath(); x.ellipse(cx, cy, r * b.w / Math.max(b.w, b.h), r * b.h / Math.max(b.w, b.h), 0, 0, Math.PI * 2); x.stroke();
    }
    x.globalCompositeOperation = 'source-over';
  },
  ripple({l, b, m, W, H, x}) {
    const phase = this.lens.cy * 23 + this.lens.cx * 11, amp = 7 + b.w * .075, step = 3;
    x.filter = `blur(${l.blur * .055}px) contrast(1.05)`;
    for (let y = 0; y < H; y += step) {
      const off = Math.sin(y * .045 + phase) * amp + Math.sin(y * .11 + phase * 1.7) * amp * .4;
      this.drawStage(x, b.x - m + off, b.y - m + y + Math.sin(y * .03 + phase) * 4, W, step, 0, y, W, step + .6);
    }
    x.filter = 'blur(.7px)'; x.globalCompositeOperation = 'screen'; x.strokeStyle = 'rgba(255,255,255,.32)'; x.lineWidth = 1.4;
    for (let k = 0; k < 7; k++) {
      x.beginPath();
      for (let px = 0; px <= W; px += 6) { const py = (k + .5) * H / 7 + Math.sin(px * .05 + phase + k * 1.9) * 9; px ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke();
    }
    x.filter = 'none'; x.globalCompositeOperation = 'source-over';
  },
  dichroic({l, b, m, W, H, x}) {
    x.filter = `blur(${l.blur * .06}px) saturate(1.35) contrast(1.08)`;
    this.drawStage(x, b.x - m, b.y - m, W, H, 0, 0, W, H);
    x.filter = 'none';
    const angle = (this.lens.cx * 1.7 + this.lens.cy) * Math.PI;
    const dx = Math.cos(angle) * W / 2, dy = Math.sin(angle) * H / 2;
    const g = x.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
    ['#ff4fd8', '#ffb24f', '#4fffb0', '#4fb8ff', '#b04fff'].forEach((c, i) => g.addColorStop(i / 4, c));
    x.globalCompositeOperation = 'hue'; x.globalAlpha = .46; x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'soft-light'; x.globalAlpha = .38; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'screen'; x.globalAlpha = .5;
    const sheen = x.createLinearGradient(W - dx, H - dy, dx, dy);
    sheen.addColorStop(.38, 'rgba(255,255,255,0)'); sheen.addColorStop(.5, 'rgba(255,255,255,.48)'); sheen.addColorStop(.58, 'rgba(255,255,255,0)');
    x.fillStyle = sheen; x.fillRect(0, 0, W, H);
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  },
  fiber({l, b, m, W, H, x, vertical}) {
    x.filter = `blur(${Math.max(.6, l.blur * .025)}px) saturate(1.2) contrast(1.08)`;
    if (vertical) this.drawStage(x, b.x - m, b.y + b.h * .47, W, b.h * .06, 0, 0, W, H);
    else this.drawStage(x, b.x + b.w * .47, b.y - m, b.w * .06, H, 0, 0, W, H);
    x.filter = 'none';
    const step = 3.2;
    for (let p = 0; p < (vertical ? W : H); p += step) {
      const light = .5 + .5 * Math.sin(p * 2.37);
      x.fillStyle = `rgba(255,255,255,${.12 + light * .32})`;
      vertical ? x.fillRect(p, 0, 1.1, H) : x.fillRect(0, p, W, 1.1);
      x.fillStyle = `rgba(8,12,18,${.08 + (1 - light) * .2})`;
      vertical ? x.fillRect(p + 1.2, 0, 1.2, H) : x.fillRect(0, p + 1.2, W, 1.2);
    }
    const g = vertical ? x.createLinearGradient(0, 0, 0, H) : x.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,.28)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  },
  mirror({b, m, W, H, x}) {
    x.save(); x.translate(0, H); x.scale(1, -1);
    x.filter = 'contrast(1.12) saturate(.96)';
    this.drawStage(x, b.x - m, b.y - m, W, H, 0, 0, W, H);
    x.restore(); x.filter = 'none';
    x.globalCompositeOperation = 'soft-light'; x.globalAlpha = .3;
    const g = x.createLinearGradient(0, m, 0, m + b.h);
    g.addColorStop(0, 'rgba(255,255,255,.65)'); g.addColorStop(.5, 'rgba(120,120,130,.2)'); g.addColorStop(1, 'rgba(255,255,255,.5)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'screen'; x.globalAlpha = 1;
    const s = x.createLinearGradient(m, m, m + b.w, m + b.h);
    s.addColorStop(.28, 'rgba(255,255,255,0)'); s.addColorStop(.36, 'rgba(255,255,255,.48)'); s.addColorStop(.41, 'rgba(255,255,255,0)');
    x.fillStyle = s; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'source-over';
  },
  convex({l, b, m, W, H, x}) {
    const cx = m + b.w / 2, cy = m + b.h / 2, N = 7;
    x.filter = `blur(${l.blur * .035}px) contrast(1.08)`;
    for (let i = N - 1; i >= 0; i--) {
      const f = (i + 1) / N, zoom = 1 + 1.7 * f * f;
      x.save(); x.beginPath(); x.ellipse(cx, cy, (b.w / 2 + m) * f, (b.h / 2 + m) * f, 0, 0, Math.PI * 2); x.clip();
      this.drawStage(x, b.x + b.w / 2 - W * zoom / 2, b.y + b.h / 2 - H * zoom / 2, W * zoom, H * zoom, 0, 0, W, H);
      x.restore();
    }
    x.filter = 'none';
    const g = x.createRadialGradient(cx - b.w * .18, cy - b.h * .22, 0, cx, cy, Math.max(b.w, b.h) * .62);
    g.addColorStop(0, 'rgba(255,255,255,.52)'); g.addColorStop(.18, 'rgba(255,255,255,.08)'); g.addColorStop(.6, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(20,24,30,.28)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
};
LS.Sampler = Sampler;
LS.MEDIA = MEDIA;
})();
