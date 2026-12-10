/* ============================================================
   声音实验室 · 参考音频分离与采样库
   参考音频不再用振荡器「合成」近似，而是把音频里真实的声音取出来：
   · 旋律 / 低音：对每个识别出的音符，在原始采样率（立体声）上做 STFT，按逐帧精修的基频与其谐波构造高斯谐波掩模，
     只保留属于这个音的声音（保留真实的起音、颤音、气息与空间），再逆变换为干净的音符采样；
   · 和声：先从原音里减去已提取的旋律与低音，再按和弦音级做音级掩模，得到持续的和声底；
   · 打击：在打击起音处取样，用 HPSS（频率方向 / 时间方向中值滤波的维纳掩模）分出瞬态，挑选最干净的击点按力度分层，
     每一次击点使用真实的鼓声采样。
   采样库在「参考采样音色」中播放：未编辑的音符原样还原（保持原调音与时间），改音高时按原采样移调，改力度时按比例增益。
   全部在浏览器的 Web Worker 里完成，不上传。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const MAX_SEC = 300;

const WORKER = String.raw`
const tabs = {};
function fftN(re, im, inv) {
  const n = re.length; let T = tabs[n];
  if (!T) {
    const bits = Math.round(Math.log2(n)), rev = new Uint32Array(n), c = new Float64Array(n >> 1), s = new Float64Array(n >> 1);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if ((i >> b) & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
    for (let i = 0; i < n >> 1; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = Math.sin(2 * Math.PI * i / n); }
    T = tabs[n] = {rev, c, s};
  }
  const rev = T.rev, c = T.c, s = T.s, sg = inv ? 1 : -1;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, st = n / len;
    for (let i = 0; i < n; i += len) for (let j = 0, k = 0; j < h; j++, k += st) {
      const wr = c[k], wi = sg * s[k], a = i + j, b = a + h, tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const hann = n => { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = .5 - .5 * Math.cos(2 * Math.PI * i / n); return w; };
const median = a => { const s = Array.from(a).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
/* 两个实信号（L、R）打包进一次复数 FFT：re = L，im = R；同一个对称实掩模可直接乘到打包谱上 */
function stft(L, R, a, n, N, hop) {
  const nf = Math.floor((n + N) / hop) + 1, w = hann(N), Zr = [], Zi = [];
  for (let f = 0; f < nf; f++) {
    const re = new Float32Array(N), im = new Float32Array(N), s0 = a - N + f * hop;
    for (let i = 0; i < N; i++) { const p = s0 + i; if (p >= 0 && p < L.length) { re[i] = L[p] * w[i]; im[i] = R[p] * w[i]; } }
    fftN(re, im, false); Zr.push(re); Zi.push(im);
  }
  return {nf, Zr, Zi, w, N, hop, n};
}
function midMag(zr, zi, N) {
  const H = N >> 1, m = new Float32Array(H + 1);
  for (let k = 0; k <= H; k++) {
    const k2 = (N - k) & (N - 1), zR = zr[k], zI = zi[k], cR = zr[k2], cI = -zi[k2];
    const xlr = (zR + cR) / 2, xli = (zI + cI) / 2, xrr = (zI - cI) / 2, xri = -(zR - cR) / 2;
    m[k] = Math.hypot((xlr + xrr) / 2, (xli + xri) / 2);
  }
  return m;
}
function istft(S, masks) {
  const N = S.N, hop = S.hop, H = N >> 1, len = (S.nf - 1) * hop + N, yL = new Float32Array(len), yR = new Float32Array(len), ws = new Float32Array(len), w = S.w, re = new Float32Array(N), im = new Float32Array(N);
  for (let f = 0; f < S.nf; f++) {
    const mk = masks[f], zr = S.Zr[f], zi = S.Zi[f];
    for (let k = 0; k < N; k++) { const g = mk[k <= H ? k : N - k]; re[k] = zr[k] * g; im[k] = zi[k] * g; }
    fftN(re, im, true);
    const o = f * hop; for (let i = 0; i < N; i++) { const v = w[i]; yL[o + i] += re[i] * v; yR[o + i] += im[i] * v; ws[o + i] += v * v; }
  }
  const L = new Float32Array(S.n), R = new Float32Array(S.n);
  for (let i = 0; i < S.n; i++) { const d = ws[N + i] || 1; L[i] = yL[N + i] / d; R[i] = yR[N + i] / d; }
  return {L, R};
}
function fade(x, sr, inMs, outMs) {
  const a = Math.min(x.length >> 1, Math.round(sr * inMs / 1000)), b = Math.min(x.length >> 1, Math.round(sr * outMs / 1000));
  for (let i = 0; i < a; i++) x[i] *= .5 - .5 * Math.cos(Math.PI * i / a);
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= .5 - .5 * Math.cos(Math.PI * i / b);
}
const mix = (S, f) => S.Zr[f];
/* 谐波掩模：逐帧精修基频 → 各次谐波处的高斯窗，其余按 floor 保留极少量以免「空洞感」 */
function tonal(L, R, sr, a, n, mm, o) {
  const N = o.N, hop = N >> 2, H = N >> 1, binHz = sr / N, S = stft(L, R, a, n, N, hop), base = 440 * Math.pow(2, (mm - 69) / 12);
  const mags = S.Zr.map((zr, f) => midMag(zr, S.Zi[f], N)), cs = new Float32Array(S.nf), en = new Float32Array(S.nf);
  for (let f = 0; f < S.nf; f++) {
    const mag = mags[f]; let best = -1, bc = 0;
    for (let c = -o.span; c <= o.span; c += 4) {
      const f0 = base * Math.pow(2, c / 1200); let sc = 0;
      for (let h = 1; h <= o.hs; h++) { const b = f0 * h / binHz, i = Math.floor(b); if (f0 * h > sr * .45 || i + 1 > H) break; const t = b - i; sc += (mag[i] * (1 - t) + mag[i + 1] * t) * Math.pow(h, -.6); }
      if (sc > best) { best = sc; bc = c; }
    }
    cs[f] = bc; en[f] = best;
  }
  const sm = new Float32Array(S.nf);
  for (let f = 0; f < S.nf; f++) { const w = []; for (let j = -2; j <= 2; j++) w.push(cs[Math.max(0, Math.min(S.nf - 1, f + j))]); sm[f] = median(w); }
  const masks = [];
  for (let f = 0; f < S.nf; f++) {
    const mk = new Float32Array(H + 1).fill(o.floor), f0 = base * Math.pow(2, sm[f] / 1200);
    for (let h = 1; h <= o.hmax; h++) {
      const fh = f0 * h; if (fh > o.maxHz || fh > sr * .46) break;
      const b = fh / binHz, sg = Math.max(1.3, o.width * fh / binHz), lo = Math.max(0, Math.floor(b - 4 * sg)), hi = Math.min(H, Math.ceil(b + 4 * sg));
      for (let k = lo; k <= hi; k++) { const v = Math.exp(-.5 * ((k - b) / sg) * ((k - b) / sg)); if (v > mk[k]) mk[k] = v; }
    }
    masks.push(mk);
  }
  const y = istft(S, masks); fade(y.L, sr, o.fin, o.fout); fade(y.R, sr, o.fin, o.fout);
  return {L: y.L, R: y.R, m: mm + median(sm) / 100};
}
const CHORD_IV = {'': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus2: [0, 2, 7], sus4: [0, 5, 7]};
function chordMask(N, sr, pcs) {
  const H = N >> 1, mk = new Float32Array(H + 1), binHz = sr / N;
  for (let k = 0; k <= H; k++) {
    const f = k * binHz; if (f < 55) { mk[k] = .05; continue; }
    const p = 12 * Math.log2(f / 440) + 69; let d = 1e9;
    for (const pc of pcs) { let x = ((p - pc) % 12 + 12) % 12; if (x > 6) x -= 12; d = Math.min(d, Math.abs(x) * 100); }
    mk[k] = Math.max(.05, Math.exp(-.5 * (d / 34) * (d / 34))) * (f > 9000 ? .5 : 1);
  }
  return mk;
}
/* 和声底 = 减去旋律 / 低音后的残余里「持续的、有音高的」部分：时间方向与频率方向均值滤波得到谐波 / 瞬态估计，取维纳掩模 */
function pad(L, R, sr, a, n, root, q, subs) {
  const sl = new Float32Array(n), sr2 = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = a + i; sl[i] = p < L.length ? L[p] : 0; sr2[i] = p < R.length ? R[p] : 0; }
  for (const it of subs) { const s0 = it.s - a, len = it.L.length; for (let i = Math.max(0, -s0); i < len && s0 + i < n; i++) { sl[s0 + i] -= it.L[i]; sr2[s0 + i] -= it.R[i]; } }
  const N = 2048, hop = 512, H = N >> 1, S = stft(sl, sr2, 0, n, N, hop), nf = S.nf, mags = S.Zr.map((zr, f) => midMag(zr, S.Zi[f], N));
  const pre = []; for (let f = 0; f <= nf; f++) pre.push(new Float32Array(H + 1));
  for (let f = 0; f < nf; f++) for (let k = 0; k <= H; k++) pre[f + 1][k] = pre[f][k] + mags[f][k];
  const masks = [], TW = 4, FW = 7;
  for (let f = 0; f < nf; f++) {
    const lo = Math.max(0, f - TW), hi = Math.min(nf, f + TW + 1), m = mags[f], mk = new Float32Array(H + 1), cs = new Float32Array(H + 2);
    for (let k = 0; k <= H; k++) cs[k + 1] = cs[k] + m[k];
    for (let k = 0; k <= H; k++) {
      const Hm = (pre[hi][k] - pre[lo][k]) / (hi - lo), k0 = Math.max(0, k - FW), k1 = Math.min(H, k + FW) + 1, Pm = (cs[k1] - cs[k0]) / (k1 - k0), r = Hm * Hm / (Hm * Hm + Pm * Pm + 1e-12);
      mk[k] = r;
    }
    masks.push(mk);
  }
  const y = istft(S, masks); fade(y.L, sr, 50, 50); fade(y.R, sr, 50, 50); return y;
}
/* HPSS：瞬态 = 频率方向中值 vs 时间方向中值的维纳掩模 */
function hit(L, R, sr, a, n) {
  const N = 1024, hop = 256, H = N >> 1, S = stft(L, R, a, n, N, hop), mags = S.Zr.map((zr, f) => midMag(zr, S.Zi[f], N)), masks = [];
  for (let f = 0; f < S.nf; f++) {
    const mk = new Float32Array(H + 1), m = mags[f];
    for (let k = 0; k <= H; k++) {
      const pw = [], hw = [];
      for (let j = -7; j <= 7; j++) pw.push(m[Math.max(0, Math.min(H, k + j))]);
      for (let j = -4; j <= 4; j++) hw.push(mags[Math.max(0, Math.min(S.nf - 1, f + j))][k]);
      const P = median(pw), Hh = median(hw), r = P * P / (P * P + Hh * Hh + 1e-12);
      mk[k] = r * r * (3 - 2 * r);
    }
    masks.push(mk);
  }
  const y = istft(S, masks); fade(y.L, sr, 1, 25); fade(y.R, sr, 1, 25); return y;
}
const rms = (x, a, b) => { let s = 0, c = 0; for (let i = Math.max(0, a); i < Math.min(x.length, b); i++) { s += x[i] * x[i]; c++; } return c ? Math.sqrt(s / c) : 0; };
const toBuf = a => a.buffer;

self.onmessage = e => {
  try {
    const {L, R, sr, res} = e.data, items = {melody: [], bass: [], pad: [], drums: []}, tr = [], prog = p => self.postMessage({progress: p});
    const maxT = L.length / sr - .1;
    /* 1 旋律 */
    const mel = res.melody.filter(n => n.t < maxT && n.d >= .06);
    const melItems = [];
    mel.forEach((n, i) => {
      const pre = .04, tail = Math.min(.45, .12 + n.d * .35), a = Math.max(0, Math.round((n.t - pre) * sr)), b = Math.min(L.length, Math.round((n.t + n.d + tail) * sr));
      if (b - a < 256) return;
      const y = tonal(L, R, sr, a, b - a, n.m, {N: 4096, span: 80, hs: 8, hmax: 28, maxHz: 17000, width: .0075, floor: .02, fin: 3, fout: 45});
      const it = {s: a, t: n.t, pre: n.t - a / sr, dur: n.d, m: y.m, mi: Math.round(y.m), v: n.v, L: y.L, R: y.R}; melItems.push(it);
      if (i % 12 === 0) prog(.02 + .42 * i / mel.length);
    });
    /* 2 低音 */
    const bas = res.bass.filter(n => n.t < maxT), basItems = [];
    bas.forEach((n, i) => {
      const pre = .05, tail = .35, a = Math.max(0, Math.round((n.t - pre) * sr)), b = Math.min(L.length, Math.round((n.t + n.d + tail) * sr));
      if (b - a < 512) return;
      const y = tonal(L, R, sr, a, b - a, n.m, {N: 8192, span: 60, hs: 10, hmax: 14, maxHz: 3500, width: .007, floor: .015, fin: 4, fout: 60});
      basItems.push({s: a, t: n.t, pre: n.t - a / sr, dur: n.d, m: y.m, mi: Math.round(y.m), v: .75, L: y.L, R: y.R});
      if (i % 8 === 0) prog(.44 + .14 * i / bas.length);
    });
    /* 3 和声：减去旋律与低音，再用和弦音级掩模 */
    const ex = melItems.concat(basItems), padItems = [], segs = [];
    for (const c0 of res.chords) { const c = c0.root >= 0 ? c0 : {...c0, root: 0, q: ''}; for (let t = c.t; t < c.t + c.d - .3 && t < maxT; t += 8) segs.push({t, d: Math.min(8, c.t + c.d - t), root: c.root, q: c.q}); }
    segs.forEach((c, i) => {
      const pre = .05, a = Math.max(0, Math.round((c.t - pre) * sr)), d = c.d, b = Math.min(L.length, Math.round((c.t + d + .05) * sr)); if (b - a < 4096) return;
      let e = 0, cnt = 0; for (let j = a; j < b; j += 16) { const m = (L[j] + R[j]) * .5; e += m * m; cnt++; } if (Math.sqrt(e / Math.max(1, cnt)) < 2e-4) return;
      const subs = ex.filter(it => it.s < b && it.s + it.L.length > a), y = pad(L, R, sr, a, b - a, c.root, c.q, subs);
      padItems.push({s: a, t: c.t, pre: c.t - a / sr, dur: d, m: 48 + c.root, mi: 48 + c.root, v: .6, L: y.L, R: y.R, q: c.q});
      if (i % 4 === 0) prog(.58 + .3 * i / segs.length);
    });
    /* 4 打击：先用分频段的瞬态对比验证每个击点（把调性起音等误检剔除），再挑最干净的击点做分层采样，并按真实响度标定每次击点的力度 */
    const cls = m => m <= 37 ? 0 : m <= 41 ? 1 : 2, LEN = [.36, .3, .13], CM = [36, 38, 42];
    /* 击点验证只在击点附近局部滤波（kick：<180 Hz；snare：1.2–6 kHz；hat：>7 kHz），不分配整首歌长度的滤波信号 */
    const onep = (x, fc) => { const y = new Float32Array(x.length), k = 1 - Math.exp(-2 * Math.PI * fc / sr); let s = 0; for (let i = 0; i < x.length; i++) { s += k * (x[i] - s); y[i] = s; } return y; };
    const bandPE = (c, s0) => {
      const a = Math.max(0, s0 - Math.round(.12 * sr)), b = Math.min(L.length, s0 + Math.round(.05 * sr)), x = new Float32Array(b - a); for (let i = 0; i < x.length; i++) x[i] = (L[a + i] + R[a + i]) * .5;
      let sig; if (c === 0) sig = onep(onep(x, 180), 180); else if (c === 1) { const p = onep(x, 1200), q = onep(x, 6000); sig = q.map((v, i) => v - p[i]); } else { const h = onep(x, 7000); sig = x.map((v, i) => v - h[i]); }
      const o = s0 - a; return [rms(sig, o, o + Math.round(.03 * sr)), rms(sig, o - Math.round(.07 * sr), o - Math.round(.008 * sr))];
    };
    const drums = res.drums.filter(d => d.t < maxT - .4).map(d => {
      const c = cls(d.m), [po, pr] = bandPE(c, Math.round(d.t * sr)); return {...d, c, po, pr, ratio: po / (pr + 1e-6)};
    }).filter(d => d.ratio > 2.2 && d.po > 8e-4);
    const kit = [];
    for (let c = 0; c < 3; c++) {
      const hs = drums.filter(d => d.c === c).map(d => ({d, iso: d.po / (d.pr + d.po + 1e-9), post: d.po})).sort((a, b) => a.post - b.post);
      if (!hs.length) continue;
      for (let layer = 0; layer < 3; layer++) {
        const grp = hs.slice(Math.floor(layer * hs.length / 3), Math.floor((layer + 1) * hs.length / 3)).sort((a, b) => b.iso - a.iso).slice(0, 2);
        for (const h of grp) {
          const pre = .006, a = Math.max(0, Math.round((h.d.t - pre) * sr)), n = Math.min(L.length - a, Math.round(LEN[c] * sr)); if (n < 512) continue;
          const y = hit(L, R, sr, a, n); kit.push({cls: c, layer, t: h.d.t, pre: h.d.t - a / sr, dur: LEN[c], m: CM[c], mi: CM[c], v: .5, amp: h.post, L: y.L, R: y.R});
        }
      }
    }
    prog(.96);
    const hitsOut = drums.map(d => {
      const cand = kit.map((k, i) => ({k, i})).filter(x => x.k.cls === d.c);
      if (!cand.length) return null;
      cand.sort((a, b) => Math.abs(Math.log(a.k.amp / d.po)) - Math.abs(Math.log(b.k.amp / d.po)));
      const top = cand.slice(0, 2), pick = top[(Math.round(d.t * 1000)) % top.length], g = d.po / pick.k.amp;
      return {t: d.t, m: CM[d.c], v: Math.min(1, Math.max(.03, .5 * Math.pow(g, 1.25))), k: pick.i};
    }).filter(Boolean);
    const strip = it => ({t: it.t, pre: it.pre, dur: it.dur, m: it.m, mi: it.mi, v: it.v, cls: it.cls, q: it.q, L: it.L, R: it.R});
    const out = {melody: melItems.map(strip), bass: basItems.map(strip), pad: padItems.map(strip), drums: kit.map(strip), hits: hitsOut, sr};
    const tl = []; for (const k of ['melody', 'bass', 'pad', 'drums']) for (const it of out[k]) { tl.push(it.L.buffer); tl.push(it.R.buffer); }
    self.postMessage({result: out}, tl);
  } catch (err) { self.postMessage({error: String((err && err.stack) || err)}); }
};
`;

/* ---------- 采样库 ---------- */
class Bank {
  constructor(key, kind, sr, items) { this.key = key; this.kind = kind; this.sr = sr; this.items = items; this.cache = new Map(); }
  buffer(i) {
    let b = this.cache.get(i); if (b) return b;
    const it = this.items[i]; if (!it) return null;
    b = new AudioBuffer({length: it.L.length, sampleRate: this.sr, numberOfChannels: 2}); b.copyToChannel(it.L, 0); b.copyToChannel(it.R, 1); this.cache.set(i, b); return b;
  }
}
const banks = new Map();

function run(L, R, sr, res, onProgress) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([WORKER], {type: 'text/javascript'})), w = new Worker(url), done = () => { w.terminate(); URL.revokeObjectURL(url); };
    w.onmessage = e => { if (e.data.progress != null) onProgress?.(e.data.progress); if (e.data.result) { done(); resolve(e.data.result); } if (e.data.error) { done(); reject(new Error(e.data.error)); } };
    w.onerror = e => { done(); reject(new Error(e.message || 'worker error')); };
    w.postMessage({L, R, sr, res}, [L.buffer, R.buffer]);
  });
}
/* 返回 {notes: {melody, bass, pad, drums}} 并把采样库登记到 SL.Banks（key = clipId:kind） */
async function build(clip, res, onProgress) {
  const buf = clip.buffer, n = Math.min(buf.length, Math.floor(buf.sampleRate * MAX_SEC)), L = buf.getChannelData(0).slice(0, n), R = (buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0)).slice(0, n);
  const slim = {melody: res.melody.map(x => ({t: x.t, d: x.d, m: x.m, v: x.v})), bass: res.bass.map(x => ({t: x.t, d: x.d, m: x.m, v: x.v})), chords: res.chords, drums: res.drums.map(x => ({t: x.t, m: x.m, v: x.v}))};
  const out = await run(L, R, buf.sampleRate, slim, onProgress);
  const notes = {};
  for (const kind of ['melody', 'bass', 'pad', 'drums']) {
    const key = `${clip.id}:${kind}`; banks.set(key, new Bank(key, kind, out.sr, out[kind]));
    if (kind === 'drums') notes[kind] = out.hits.map(h => ({t: h.t, d: .2, m: h.m, v: +h.v.toFixed(2), k: h.k}));
    else notes[kind] = out[kind].map((it, k) => ({t: +it.t.toFixed(4), d: +it.dur.toFixed(3), m: it.mi, v: +it.v.toFixed(2), k}));
  }
  return {notes, counts: Object.fromEntries(['melody', 'bass', 'pad', 'drums'].map(k => [k, out[k].length]))};
}
SL.Banks = {get: key => banks.get(key) || null, has: key => banks.has(key), all: banks};
SL.Separator = {build, MAX_SEC};
})();
