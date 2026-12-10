/* ============================================================
   声音实验室 · 背景导入（视觉对象 → 背景）
   · 背景图像 / 视频铺在舞台最底层，并作为纹理送进主体着色器：玻璃、水、棱镜真实地折射它。
   · 识别：OKLab 主色（k-means 5 色）、明度 / 彩度 / 色温、对比、肌理（边缘密度）、天地分区、视频运动。
   · 和弦：画面从左到右分成四个色块，每块的明暗与冷暖决定一个级数（亮 → 大三和弦，暗 → 小三和弦；
     暖 → 下属方向，冷 → 属方向），彩度决定扩展音（7 / 9），整体明暗与冷暖决定大调或小调。调主音沿用主体的根音。
   · 声音：「背景氛围」= 调式持续音 + 气流肌理 + 高光微光；「背景和弦」= 随进行换和弦的柔和声垫。
     两者都是调音台通道，作为视觉推导层的新轨出现在分轨编曲中；去除背景时一并移除。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL, APP = window.SoundLab;
if (!APP) return;
const {clamp, lerp, rgbToOklch, oklchToHex, escapeHtml} = SL;
const $ = (s, r = document) => r.querySelector(s);
const OPTS_KEY = 'living-sound-backdrop-v1', ASSET_ID = 'backdrop';
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];
/* 候选级数：[级数, 明暗倾向, 冷暖倾向, 大 / 小] */
const CAND = {
  major: [[0, 0, 0, 'M'], [3, .3, .65, 'M'], [4, .6, -.35, 'M'], [5, -.6, .2, 'm'], [1, -.3, -.6, 'm'], [2, -.45, -.1, 'm']],
  minor: [[0, 0, 0, 'm'], [3, -.35, .45, 'm'], [6, .35, -.35, 'M'], [5, .45, .6, 'M'], [2, .65, 0, 'M'], [4, -.2, -.6, 'm']]
};

function labOf(r, g, b) { const o = rgbToOklch([r / 255, g / 255, b / 255]), a = o.h * Math.PI / 180; return [o.L, o.C * Math.cos(a), o.C * Math.sin(a)]; }
const warmOf = (A, B) => { const C = Math.hypot(A, B), h = Math.atan2(B, A) * 180 / Math.PI; return Math.cos((h - 55) * Math.PI / 180) * clamp(C / .12, .2, 1.4); };
const hexOf = ([L, A, B]) => oklchToHex({L, C: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360});

class Backdrop {
  constructor() {
    Object.assign(this, {app: APP, audio: APP.audio, config: APP.config, active: false, kind: null, name: '', type: '', el: null, url: null, bytes: null, analysis: null, chords: [], nodes: null, chordIdx: -1, lastAna: 0, prevLum: null});
    let saved = null; try { saved = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null'); } catch {}
    this.opts = {ambience: true, chords: true, blur: 0, fade: 0, level: .7, ...(saved?.opts || {})};
    this.cv = document.createElement('canvas'); this.cv.width = 96; this.cv.height = 60; this.g = this.cv.getContext('2d', {willReadFrequently: true});
    this.bindUI(); this.syncUI();
    if (saved?.active) SL.Assets.get(ASSET_ID).then(rec => { if (rec?.bytes && !this.active) this.loadBytes(rec.bytes, rec.type, rec.name, false); });
  }
  /* ---------- 界面 ---------- */
  bindUI() {
    $('#bgFile')?.addEventListener('change', e => { const f = e.target.files[0]; if (f) this.loadFile(f); e.target.value = ''; $$('details.menu').forEach(d => d.open = false); });
    $('#bgRemove')?.addEventListener('click', () => this.remove());
    $('#bgAmb')?.addEventListener('change', e => { this.opts.ambience = e.target.checked; this.optsChanged(true); });
    $('#bgChord')?.addEventListener('change', e => { this.opts.chords = e.target.checked; this.optsChanged(true); });
    $('#bgRanges')?.addEventListener('input', e => { const k = e.target.dataset.bg; if (!k) return; this.opts[k] = Number(e.target.value); e.target.style.setProperty('--fill', `${e.target.value * 100}%`); const o = $(`[data-bg-out="${k}"]`); if (o) o.textContent = `${Math.round(e.target.value * 100)}%`; this.optsChanged(false); });
  }
  optsChanged(structure) {
    if (this.el) APP.pet?.setBackdrop(this.el, this.shaderOpts());
    this.persist(); if (structure) { this.syncUI(); APP.arranger?.render(); APP.arranger?.renderEditor(); }
  }
  shaderOpts() { return {mix: 1, blur: this.opts.blur, fade: this.opts.fade * .85}; }
  persist() { try { localStorage.setItem(OPTS_KEY, JSON.stringify({active: this.active, opts: this.opts})); } catch {} }
  syncUI() {
    const card = $('#bgCard'), empty = $('#bgEmpty'); if (!card) return;
    card.hidden = !this.active; empty.hidden = this.active;
    $('#bgAmb').checked = this.opts.ambience; $('#bgChord').checked = this.opts.chords;
    for (const el of document.querySelectorAll('#bgRanges input[data-bg]')) { el.value = this.opts[el.dataset.bg]; el.style.setProperty('--fill', `${this.opts[el.dataset.bg] * 100}%`); const o = $(`[data-bg-out="${el.dataset.bg}"]`); if (o) o.textContent = `${Math.round(this.opts[el.dataset.bg] * 100)}%`; }
    if (!this.active) return;
    $('#bgName').textContent = this.name; $('#bgKind').textContent = `${this.kind === 'video' ? '视频' : '图像'} · 已折射进主体材质`;
    const th = $('#bgThumb'); th.style.backgroundImage = this.kind === 'image' ? `url("${this.url}")` : ''; th.dataset.kind = this.kind;
    this.renderRecognition();
  }
  renderRecognition() {
    const a = this.analysis; if (!a || !$('#bgCard') || $('#bgCard').hidden) return;
    $('#bgPalette').innerHTML = a.palette.map(p => `<i style="background:${p.hex};flex:${Math.max(.08, p.share).toFixed(3)}" title="${p.hex} · ${Math.round(p.share * 100)}%"></i>`).join('');
    const rows = [['明度', a.L, '→ 调式明暗 / 滤波'], ['彩度', clamp(a.C / .18), '→ 和弦扩展音'], ['色温', clamp(a.warm * .5 + .5), a.warm > .15 ? '暖 → 下属 / 大调' : a.warm < -.15 ? '冷 → 属 / 小调' : '中性'], ['肌理', a.edge, '→ 气流与沙沙声'], ['运动', a.motion, this.kind === 'video' ? '→ 换和弦更快' : '静态图像']];
    $('#bgRecog').innerHTML = rows.map(([n, v, hint]) => `<div class="recog-row"><span>${n}</span><i style="--v:${Math.round(clamp(v) * 100)}%"></i><b>${clamp(v).toFixed(2)}</b><small>${hint}</small></div>`).join('');
    const cur = this.chordIdx;
    $('#bgChords').innerHTML = `<span class="bg-mode">${a.modeName}</span>` + this.chords.map((c, i) => `<b data-on="${i === cur}" style="--cc:${c.hex}" title="${c.why}">${escapeHtml(c.name)}<small>${c.roman}</small></b>`).join('<em>→</em>');
  }
  /* ---------- 载入 / 去除 ---------- */
  async loadFile(file) {
    if (!/^image\/|^video\//.test(file.type) && !/\.(png|jpe?g|webp|gif|avif|svg|mp4|webm|mov|m4v)$/i.test(file.name)) { APP.toast('背景只支持图像或视频'); return; }
    try { await this.loadBytes(await file.arrayBuffer(), file.type || (/\.(mp4|webm|mov|m4v)$/i.test(file.name) ? 'video/mp4' : 'image/png'), file.name, true); APP.toast(`背景「${file.name}」已导入 · 主体会折射它；色彩已识别为氛围与和弦，并加入编曲的视觉推导层`); }
    catch (err) { APP.toast(`背景无法载入：${err.message || err}`); }
  }
  async loadBytes(bytes, type, name, persist = true) {
    const video = type.startsWith('video/');
    if (this.url) URL.revokeObjectURL(this.url);
    const url = URL.createObjectURL(new Blob([bytes], {type}));
    const el = video ? Object.assign(document.createElement('video'), {muted: true, loop: true, playsInline: true, autoplay: true, src: url}) : Object.assign(new Image(), {src: url, decoding: 'async'});
    await new Promise((resolve, reject) => { if (video) { el.onloadeddata = resolve; el.onerror = () => reject(new Error('视频无法解码')); } else { el.onload = resolve; el.onerror = () => reject(new Error('图像无法解码')); } });
    if (video) el.play().catch(() => {});
    const was = this.active;
    Object.assign(this, {active: true, kind: video ? 'video' : 'image', name, type, el, url, bytes, prevLum: null});
    this.analyse(true);
    APP.pet?.setBackdrop(el, this.shaderOpts());
    document.body.dataset.backdrop = 'on';
    if (persist) SL.Assets.put({id: ASSET_ID, kind: 'backdrop', name, type, bytes});
    this.persist(); this.syncUI();
    if (!was) { APP.arranger?.render(); APP.arranger?.applyMix(); }
    APP.store?.log('state', 'backdrop_imported', APP.engine.time, {origin: 'user', payload: {kind: this.kind, bytes: bytes.byteLength, mode: this.analysis?.mode, chords: this.chords.map(c => c.name)}});
  }
  remove(quiet = false) {
    if (!this.active) return;
    this.active = false; this.analysis = null; this.chords = []; this.chordIdx = -1;
    if (this.el?.pause) this.el.pause();
    APP.pet?.setBackdrop(null); delete document.body.dataset.backdrop;
    if (this.url) URL.revokeObjectURL(this.url);
    Object.assign(this, {el: null, url: null, bytes: null, kind: null, name: ''});
    this.teardownAudio(); SL.Assets.del(ASSET_ID); this.persist(); this.syncUI();
    const arr = APP.arranger; if (arr) { if (arr.p.sel === 'eng:bgamb' || arr.p.sel === 'eng:bgchord') arr.p.sel = null; arr.render(); arr.renderEditor(); }
    if (!quiet) APP.toast('背景已去除 · 背景氛围与背景和弦轨已从编曲中移除');
  }
  /* ---------- 识别 ---------- */
  analyse(full) {
    const el = this.el; if (!el) return;
    const sw = el.videoWidth || el.naturalWidth || el.width, sh = el.videoHeight || el.naturalHeight || el.height; if (!sw || !sh) return;
    const W = 96, H = 60, g = this.g; g.drawImage(el, 0, 0, W, H);
    let px; try { px = g.getImageData(0, 0, W, H).data; } catch { return; }
    const n = W * H, lab = new Float32Array(n * 3), lum = new Float32Array(n);
    let mL = 0, mA = 0, mB = 0;
    for (let i = 0; i < n; i++) { const [L, A, B] = labOf(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]); lab[i * 3] = L; lab[i * 3 + 1] = A; lab[i * 3 + 2] = B; lum[i] = L; mL += L; mA += A; mB += B; }
    mL /= n; mA /= n; mB /= n;
    let vL = 0, edge = 0, motion = 0, chromaSum = 0;
    for (let i = 0; i < n; i++) {
      vL += (lum[i] - mL) ** 2; chromaSum += Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]);
      const x = i % W, y = (i / W) | 0; if (x > 0 && y > 0 && x < W - 1 && y < H - 1) edge += Math.hypot(lum[i + 1] - lum[i - 1], lum[i + W] - lum[i - W]);
      if (this.prevLum) motion += Math.abs(lum[i] - this.prevLum[i]);
    }
    this.prevLum = lum;
    const a = {L: mL, C: chromaSum / n, warm: warmOf(mA, mB), hue: (Math.atan2(mB, mA) * 180 / Math.PI + 360) % 360, contrast: clamp(Math.sqrt(vL / n) * 3.2), edge: clamp(edge / n * 9), motion: this.prevLum && this.kind === 'video' ? clamp(motion / n * 18) : 0};
    a.motion = this.analysis ? lerp(this.analysis.motion, a.motion, .4) : a.motion;
    /* 天地：上 1/3 与下 1/3 的明度 */
    let top = 0, bot = 0; const third = Math.floor(H / 3);
    for (let y = 0; y < third; y++) for (let x = 0; x < W; x++) { top += lum[y * W + x]; bot += lum[(H - 1 - y) * W + x]; }
    a.sky = top / (third * W); a.ground = bot / (third * W);
    if (full || !this.analysis || performance.now() - (this._palAt || 0) > 4000) {
      this._palAt = performance.now();
      a.palette = this.kmeans(lab, n, 5);
      a.slices = [0, 1, 2, 3].map(k => { let L = 0, A = 0, B = 0, c = 0; for (let y = 0; y < H; y++) for (let x = Math.floor(k * W / 4); x < Math.floor((k + 1) * W / 4); x++) { const i = y * W + x; L += lab[i * 3]; A += lab[i * 3 + 1]; B += lab[i * 3 + 2]; c++; } return [L / c, A / c, B / c]; });
    } else { a.palette = this.analysis.palette; a.slices = this.analysis.slices; }
    this.analysis = a;
    this.derive();
  }
  kmeans(lab, n, k) {
    const step = Math.max(1, Math.floor(n / 1500)), pts = []; for (let i = 0; i < n; i += step) pts.push([lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]);
    pts.sort((p, q) => p[0] - q[0]);
    let cs = Array.from({length: k}, (_, j) => pts[Math.floor((j + .5) / k * pts.length)].slice());
    const asg = new Uint8Array(pts.length);
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < pts.length; i++) { let best = 0, bd = Infinity; for (let j = 0; j < k; j++) { const d = (pts[i][0] - cs[j][0]) ** 2 + ((pts[i][1] - cs[j][1]) * 1.6) ** 2 + ((pts[i][2] - cs[j][2]) * 1.6) ** 2; if (d < bd) { bd = d; best = j; } } asg[i] = best; }
      const sum = cs.map(() => [0, 0, 0, 0]); for (let i = 0; i < pts.length; i++) { const s = sum[asg[i]]; s[0] += pts[i][0]; s[1] += pts[i][1]; s[2] += pts[i][2]; s[3]++; }
      cs = cs.map((c, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c);
    }
    const counts = new Array(k).fill(0); for (const a of asg) counts[a]++;
    return cs.map((c, j) => ({hex: hexOf(c), lab: c, share: counts[j] / pts.length})).filter(p => p.share > .01).sort((p, q) => q.share - p.share);
  }
  /* 色块 → 和弦进行 */
  derive() {
    const a = this.analysis; if (!a) return;
    const minor = a.L < .5 || (a.warm < -.2 && a.L < .72), lydian = !minor && a.C > .1 && a.L > .74;
    const mode = minor ? 'minor' : 'major', scale = minor ? MINOR : MAJOR, keyRoot = ((Math.round(this.config.rootMidi) % 12) + 12) % 12;
    a.mode = mode; a.modeName = `${NAMES[keyRoot]} ${minor ? '小调 · 暗 / 冷' : lydian ? '大调（利底亚色彩）· 明亮多彩' : '大调 · 明 / 暖'}`;
    const chords = []; let prev = -1;
    a.slices.forEach((s, k) => {
      const b = clamp((s[0] - a.L) * 6, -1, 1), w = clamp((warmOf(s[1], s[2]) - a.warm) * 2.2, -1, 1), C = Math.hypot(s[1], s[2]);
      let pick = CAND[mode][0];
      if (k > 0) { let bd = Infinity; for (const c of CAND[mode]) { if (c[0] === prev) continue; const d = (c[1] - b) ** 2 + (c[2] - w) ** 2 + (c[0] === 0 ? .25 : 0); if (d < bd) { bd = d; pick = c; } } }
      prev = pick[0];
      const deg = pick[0], rootPc = (keyRoot + scale[deg]) % 12, majorQ = pick[3] === 'M';
      let iv = majorQ ? [0, 4, 7] : [0, 3, 7], suffix = majorQ ? '' : 'm';
      if (C < .03 && k > 0) { iv = [0, 2, 7]; suffix = 'sus2'; }
      else if (C > .13) { const seventh = majorQ ? (deg === 4 && !minor ? 10 : 11) : 10; iv = [...iv, seventh, 14]; suffix = majorQ ? (seventh === 10 ? '9' : 'maj9') : 'm9'; }
      else if (C > .07) { const seventh = majorQ ? (deg === 4 && !minor ? 10 : 11) : 10; iv = [...iv, seventh]; suffix = majorQ ? (seventh === 10 ? '7' : 'maj7') : 'm7'; }
      if (lydian && deg === 3 && majorQ) { iv = [0, 4, 6, 11]; suffix = 'maj7♯11'; }
      let base = 48 + rootPc; if (base < 50) base += 12;
      const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][deg], romanQ = majorQ ? roman : roman.toLowerCase();
      chords.push({deg, rootPc, notes: iv.map(x => base + x), name: `${NAMES[rootPc]}${suffix}`, roman: romanQ, hex: hexOf(s), why: `色块 ${k + 1}：明暗 ${b >= 0 ? '+' : ''}${b.toFixed(2)} · 冷暖 ${w >= 0 ? '+' : ''}${w.toFixed(2)} · 彩度 ${C.toFixed(3)} → ${romanQ}`});
    });
    this.chords = chords;
  }
  progression() { return this.chords.map(c => ({name: c.name, notes: c.notes.slice(), roman: c.roman})); }
  /* ---------- 编曲中的视觉推导层 ---------- */
  layers() {
    if (!this.active) return [];
    const L = [], a = this.analysis || {};
    if (this.opts.ambience) L.push({id: 'bgamb', name: '背景氛围', en: 'BACKDROP AMBIENCE', bg: true, drivers: ['背景明度', '肌理', '运动'], dna: ['ambience', 'air'], edit: null,
      desc: '由背景识别：调式持续音（根音 + 五度）、按肌理成形的气流噪声与高光微光。暗背景更低沉，肌理越密气流越明显，视频运动越强起伏越大。',
      readout: () => `明度 ${(a.L ?? 0).toFixed(2)} · 肌理 ${(a.edge ?? 0).toFixed(2)} · 运动 ${(a.motion ?? 0).toFixed(2)}`});
    if (this.opts.chords && this.chords.length) L.push({id: 'bgchord', name: '背景和弦', en: 'BACKDROP CHORDS', bg: true, drivers: ['色块明暗', '冷暖', '彩度'], dna: ['harmony', 'warmth'], edit: null,
      desc: '背景从左到右四个色块 → 四个和弦：亮 → 大三和弦、暗 → 小三和弦；暖 → 下属方向、冷 → 属方向；彩度越高扩展音越多（7 / 9）。编曲播放时两小节一换，否则随画面运动自由换和弦。',
      readout: () => `${a.modeName || ''} · ${this.chords.map((c, i) => i === this.chordIdx ? `[${c.name}]` : c.name).join(' → ')}`});
    return L;
  }
  /* ---------- 声音 ---------- */
  buildAudio() {
    const A = this.audio, c = A.ctx; if (!c || this.nodes) return;
    if (this._tear) { clearTimeout(this._tear.timer); this._tear.finish(); }
    const n = this.nodes = {all: []}, keep = x => { n.all.push(x); return x; };
    /* 背景和弦：4 声部 × 2 振荡器（三角 + 微失谐正弦）→ 低通 → 颤音 → 立体分布 */
    n.chordOut = keep(c.createGain()); n.chordOut.gain.value = .0001;
    n.chordTrem = keep(c.createGain()); n.chordTrem.gain.value = 1; n.chordTrem.connect(n.chordOut);
    n.chordLP = keep(c.createBiquadFilter()); n.chordLP.type = 'lowpass'; n.chordLP.Q.value = .5; n.chordLP.connect(n.chordTrem);
    n.chordPort = A.port('bgchord', A.preMaster); n.chordOut.connect(n.chordPort);
    n.chordSend = keep(c.createGain()); n.chordSend.gain.value = .55; n.chordOut.connect(n.chordSend); n.chordSend.connect(A.port('bgchord', A.reverbPre, false));
    n.voices = [0, 1, 2, 3, 4].map(i => {
      const g = keep(c.createGain()), pn = keep(c.createStereoPanner()), o1 = keep(c.createOscillator()), o2 = keep(c.createOscillator()), g2 = keep(c.createGain());
      o1.type = 'triangle'; o2.type = 'sine'; o2.detune.value = 7 - i * 3; g2.gain.value = .6; pn.pan.value = (i - 2) * .28; g.gain.value = 0;
      o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(pn); pn.connect(n.chordLP); o1.start(); o2.start();
      return {g, o1, o2};
    });
    n.trem = keep(c.createOscillator()); n.tremG = keep(c.createGain()); n.trem.frequency.value = .18; n.tremG.gain.value = .12; n.trem.connect(n.tremG); n.tremG.connect(n.chordTrem.gain); n.trem.start();
    /* 背景氛围：持续音（根 + 五度 + 八度）+ 气流 + 高光微光 */
    n.ambOut = keep(c.createGain()); n.ambOut.gain.value = .0001;
    n.ambPort = A.port('bgamb', A.preMaster); n.ambOut.connect(n.ambPort);
    n.ambSend = keep(c.createGain()); n.ambSend.gain.value = .7; n.ambOut.connect(n.ambSend); n.ambSend.connect(A.port('bgamb', A.reverbPre, false));
    n.droneLP = keep(c.createBiquadFilter()); n.droneLP.type = 'lowpass'; n.droneLP.frequency.value = 700; n.droneLP.connect(n.ambOut);
    n.drone = [0, 7, 12].map((st, i) => { const o = keep(c.createOscillator()), g = keep(c.createGain()); o.type = i === 2 ? 'triangle' : 'sine'; g.gain.value = [.09, .05, .025][i]; o.connect(g); g.connect(n.droneLP); o.start(); return {o, st}; });
    const noise = A.noiseBuffer;
    n.air = keep(c.createBufferSource()); n.air.buffer = noise; n.air.loop = true; n.air.playbackRate.value = .91;
    n.airBP = keep(c.createBiquadFilter()); n.airBP.type = 'bandpass'; n.airBP.Q.value = .9; n.airG = keep(c.createGain()); n.airG.gain.value = 0; n.airPan = keep(c.createStereoPanner());
    n.air.connect(n.airBP); n.airBP.connect(n.airG); n.airG.connect(n.airPan); n.airPan.connect(n.ambOut); n.air.start(0, .37);
    n.glim = keep(c.createBufferSource()); n.glim.buffer = noise; n.glim.loop = true; n.glim.playbackRate.value = 2.7;
    n.glimHP = keep(c.createBiquadFilter()); n.glimHP.type = 'highpass'; n.glimHP.frequency.value = 6500; n.glimG = keep(c.createGain()); n.glimG.gain.value = 0;
    n.glim.connect(n.glimHP); n.glimHP.connect(n.glimG); n.glimG.connect(n.ambOut); n.glim.start(0, 1.1);
    n.swell = keep(c.createOscillator()); n.swellG = keep(c.createGain()); n.swell.frequency.value = .05; n.swellG.gain.value = 0; n.swell.connect(n.swellG); n.swellG.connect(n.airG.gain); n.swell.start();
    APP.arranger?.applyMix();
  }
  teardownAudio() {
    const n = this.nodes; if (!n) return; this.nodes = null;
    const c = this.audio.ctx, t = c.currentTime;
    n.chordOut.gain.setTargetAtTime(0, t, .15); n.ambOut.gain.setTargetAtTime(0, t, .15);
    const finish = () => { this._tear = null; for (const x of n.all) { try { x.stop?.(); } catch {} try { x.disconnect(); } catch {} } this.audio.removeStrip('bgamb'); this.audio.removeStrip('bgchord'); };
    this._tear = {finish, timer: setTimeout(finish, 900)};
  }
  frame(now) {
    if (!this.active) { if (this.nodes) this.teardownAudio(); return; }
    /* 主体根音改变（音高关系 / 参考音频）时，背景和弦随之移调 */
    if (this._root !== this.config.rootMidi) { this._root = this.config.rootMidi; this.derive(); this.chordIdx = -1; this.renderRecognition(); }
    if (this.kind === 'video' && now - this.lastAna > 450) { this.lastAna = now; const before = this.chords.map(c => c.name).join(); this.analyse(false); if (this.chords.map(c => c.name).join() !== before) APP.arranger?.render(); }
    if (now - (this._ui || 0) > 300) { this._ui = now; this.renderRecognition(); }
    const A = this.audio; if (!A.ctx) return;
    if (!this.nodes) this.buildAudio();
    const n = this.nodes, a = this.analysis; if (!n || !a) return;
    const c = A.ctx, t = c.currentTime, set = (p, v, tau = .3) => p.setTargetAtTime(v, t, tau), lvl = this.opts.level, audible = this.config.condition !== 'visual';
    /* 换和弦：编曲播放时两小节一个，否则按画面运动自由换 */
    const arr = APP.arranger, N = this.chords.length;
    let idx = 0;
    if (N) { if (arr?.playing) idx = Math.floor(arr.positionNow() / 8) % N; else { const sec = clamp(9 - a.motion * 5 - a.edge * 2, 3.5, 10); idx = Math.floor(APP.engine.time / sec) % N; } }
    if (idx !== this.chordIdx && N) {
      this.chordIdx = idx; const ch = this.chords[idx];
      n.voices.forEach((v, i) => { const m = ch.notes[i]; if (m == null) { set(v.g.gain, 0, .5); return; } const hz = SL.midiHz(m); set(v.o1.frequency, hz, .35); set(v.o2.frequency, hz * 1.002, .35); set(v.g.gain, .05 / Math.sqrt(ch.notes.length), .6); });
      n.chordOut.gain.cancelScheduledValues(t); n.chordOut.gain.setTargetAtTime(this.opts.chords && audible ? .55 * lvl : .0001, t, .5);
      const rootHz = SL.midiHz(ch.notes[0] - 12);
      n.drone.forEach(d => set(d.o.frequency, rootHz * 2 ** (d.st / 12), 1.2));
      this.renderRecognition();
    }
    set(n.chordLP.frequency, clamp(500 + a.L * 2600 + a.C * 4000, 300, 6000), .6);
    set(n.chordOut.gain, this.opts.chords && audible ? .55 * lvl : .0001, .8);
    set(n.ambOut.gain, this.opts.ambience && audible ? (.5 + a.contrast * .3) * lvl : .0001, .8);
    set(n.droneLP.frequency, clamp(260 + a.L * 900 + (a.warm < 0 ? 300 : 0), 200, 2000), 1);
    set(n.airBP.frequency, clamp(300 + a.edge * 3600 + a.motion * 1500 + (a.sky - a.ground) * 400, 200, 7000), .6);
    set(n.airG.gain, (.012 + a.edge * .05 + a.motion * .06), .5);
    set(n.swellG.gain, .01 + a.motion * .03, 1);
    set(n.airPan.pan, clamp(Math.sin(APP.engine.time * .07) * .5 + (a.warm > 0 ? .1 : -.1), -1, 1), .8);
    set(n.glimG.gain, clamp((a.L - .55) * .05 + a.C * .05, 0, .04), .8);
  }
  /* ---------- 工程文件 ---------- */
  async serialize() { if (!this.active || !this.bytes) return null; return {name: this.name, type: this.type, opts: {...this.opts}, data: await SL.toDataUrl(this.bytes, this.type)}; }
  async restore(rec) {
    if (!rec?.data) { this.remove(true); return; }
    Object.assign(this.opts, rec.opts || {});
    await this.loadBytes(await SL.fromDataUrl(rec.data), rec.type, rec.name, true);
  }
}
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const boot = () => { try { APP.backdrop = new Backdrop(); } catch (e) { console.error('Backdrop', e); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
