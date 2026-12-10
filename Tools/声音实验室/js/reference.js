/* ============================================================
   声音实验室 · 参考音频（实验检查器 → 输入 → 本地音频）
   1) 试听：本地文件在浏览器内播放，可外放 / 静音监听、拖动定位、循环；同时继续提供实时特征（RMS / 质心 / 平坦度 / 音高）。
   2) 识别（Web Worker 离线分析，22.05 kHz 单声道，最多 180 秒）：
      速度与拍点（谱通量自相关）· 调式（Krumhansl 音级模板）· 和弦（每两拍音级向量 × 和弦模板）·
      主旋律（谐波求和显著度）· 低音 · 打击（低 / 中 / 高频分带起音）·
      音色：旋律谐波谱、低频谐波谱、32 段频谱包络、起音 / 衰减 / 持续、颤音速率与深度、噪声度、空间感、立体宽度。
   3) 模拟：在分轨编曲中生成「参考 · 原声」+ 旋律 / 和声 / 低音 / 打击 / 氛围 五条模拟轨，音色用加法重合成（参考模拟音色）。
      A / B 对照：模拟 ⇄ 原声 ⇄ 叠听；「评估相似度」离线渲染模拟并用同一套分析比较。
   4) 视觉推导层自动更新：把调式、速度与音色倾向（通透 / 柔和 / 颗粒 / 空间 / 宽度 / 律动 / 饱满 / 和声）
      以「参考强度」叠加到声音基因上，用于调整「画面 → 声音」推导音乐的初步效果；可一键撤销。
   原始音频只在本机浏览器中处理，不上传。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL, APP = window.SoundLab;
if (!APP) return;
const {clamp, lerp, escapeHtml} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ASSET_ID = 'reference', SR = 22050, MAX_SEC = 300;
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const fmtT = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/* ---------- 离线分析（Worker） ---------- */
const WORKER = String.raw`
const HOP = 512, N = 2048;
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < h; j++) { const a = i + j, b = a + h, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nc = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nc; } }
  }
}
const KS_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], KS_MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const TEMPL = [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]]];
const median = a => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };
const pct = (a, p) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function corr(a, b) { let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; } ma /= 12; mb /= 12; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < 12; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; } return ab / Math.sqrt(aa * bb + 1e-12); }
function analyse(x, sr, prog, opts) {
  const nF = Math.max(1, Math.floor((x.length - N) / HOP) + 1), half = N / 2, binHz = sr / N, fps = sr / HOP, dur = x.length / sr;
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (N - 1));
  const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(half), prevLm = new Float32Array(half);
  const rms = new Float32Array(nF), cen = new Float32Array(nF), flat = new Float32Array(nF), flux = new Float32Array(nF), fK = new Float32Array(nF), fS = new Float32Array(nF), fH = new Float32Array(nF), lowE = new Float32Array(nF), hiE = new Float32Array(nF), totE = new Float32Array(nF);
  const chroma = new Float32Array(nF * 12), mel = new Float32Array(nF), melC = new Float32Array(nF), bas = new Float32Array(nF), basC = new Float32Array(nF);
  const NB = 32, F0 = 50, F1 = 10000, envAcc = new Float64Array(NB); let envN = 0;
  const BF = opts && opts.bands ? new Float32Array(nF * NB) : null;
  const harmAcc = new Float64Array(12), bassAcc = new Float64Array(8); let harmN = 0, bassN = 0;
  const bandOf = new Int16Array(half), pcOf = new Int8Array(half);
  for (let k = 0; k < half; k++) { const hz = k * binHz; bandOf[k] = hz < F0 || hz > F1 ? -1 : Math.min(NB - 1, Math.floor(Math.log(hz / F0) / Math.log(F1 / F0) * NB)); pcOf[k] = hz < 55 || hz > 2200 ? -1 : ((Math.round(12 * Math.log2(hz / 440)) + 69) % 12 + 12) % 12; }
  const magAt = hz => { const b = hz / binHz; if (b >= half - 1) return 0; const i = Math.floor(b), t = b - i; return mag[i] * (1 - t) + mag[i + 1] * t; };
  const melCand = [], basCand = []; for (let m = 45; m <= 93; m += .25) melCand.push(440 * 2 ** ((m - 69) / 12)); for (let m = 28; m <= 57; m += .25) basCand.push(440 * 2 ** ((m - 69) / 12));
  const sal = new Float32Array(melCand.length);
  for (let f = 0; f < nF; f++) {
    const o = f * HOP; let s2 = 0;
    for (let i = 0; i < N; i++) { const v = x[o + i] || 0; s2 += v * v; re[i] = v * win[i]; im[i] = 0; }
    rms[f] = Math.sqrt(s2 / N); fft(re, im);
    let tot = 0, wsum = 0, msum = 0, logSum = 0, lin = 0, cnt = 0, fl = 0, fk = 0, fs = 0, fh = 0, lo = 0, hi = 0;
    for (let k = 1; k < half; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / (N / 4); mag[k] = m;
      const hz = k * binHz, p = m * m; tot += p; wsum += hz * m; msum += m;
      if (hz < 10000) { logSum += Math.log(m + 1e-9); lin += m; cnt++; }
      const lm = Math.log(1 + 1000 * m), d = lm - prevLm[k]; prevLm[k] = lm;
      if (d > 0) { fl += d; if (hz >= 40 && hz < 150) fk += d; else if (hz >= 1000 && hz < 4500) fs += d; else if (hz >= 6000) fh += d; }
      if (hz < 250) lo += p; else if (hz > 4000) hi += p;
      const b = bandOf[k]; if (b >= 0) { envAcc[b] += p; if (BF) BF[f * NB + b] += p; }
    }
    envN++;
    cen[f] = msum > 1e-9 ? wsum / msum : 0; flat[f] = lin > 1e-9 ? Math.exp(logSum / cnt) / (lin / cnt) : 1;
    flux[f] = fl; fK[f] = fk; fS[f] = fs * (.3 + flat[f]); fH[f] = fh; lowE[f] = lo; hiE[f] = hi; totE[f] = tot;
    for (let k = 2; k < half - 1; k++) { const pc = pcOf[k]; if (pc < 0) continue; const m = mag[k]; if (m > mag[k - 1] && m >= mag[k + 1]) chroma[f * 12 + pc] += m; }
    if (rms[f] > .003) {
      let best = 0, bi = 0, sum = 0;
      for (let c = 0; c < melCand.length; c++) { const f0 = melCand[c]; let s = 0, w = 1; for (let h = 1; h <= 8; h++) { s += w * magAt(f0 * h); w *= .8; } sal[c] = s; sum += s; if (s > best) { best = s; bi = c; } }
      const up = bi + 48; if (up < melCand.length && sal[up] > best * .78) bi = up;
      melC[f] = sal[bi] / (sum / melCand.length + 1e-9); mel[f] = 45 + bi * .25;
      let bb = 0, bj = 0, bs = 0;
      for (let c = 0; c < basCand.length; c++) { const f0 = basCand[c]; let s = 0, w = 1; for (let h = 1; h <= 4; h++) { s += w * magAt(f0 * h); w *= .7; } bs += s; if (s > bb) { bb = s; bj = c; } }
      bas[f] = 28 + bj * .25; basC[f] = bb / (bs / basCand.length + 1e-9) * Math.min(1, lo / (tot + 1e-12) * 4);
      if (melC[f] > 3) { const f0 = 440 * 2 ** ((mel[f] - 69) / 12), a1 = magAt(f0) + 1e-9; for (let h = 1; h <= 12; h++) harmAcc[h - 1] += Math.min(2, magAt(f0 * h) / a1); harmN++; }
      if (basC[f] > 2.2) { const f0 = 440 * 2 ** ((bas[f] - 69) / 12), a1 = magAt(f0) + 1e-9; for (let h = 1; h <= 8; h++) bassAcc[h - 1] += Math.min(2, magAt(f0 * h) / a1); bassN++; }
    }
    if (f % 250 === 0) prog(f / nF * .85);
  }
  /* 起音包络与速度 */
  const env = new Float32Array(nF); for (let f = 0; f < nF; f++) { let s = 0, c = 0; for (let j = Math.max(0, f - 8); j <= Math.min(nF - 1, f + 8); j++) { s += flux[j]; c++; } env[f] = Math.max(0, flux[f] - s / c); }
  const minLag = Math.max(2, Math.round(fps * 60 / 180)), maxLag = Math.round(fps * 60 / 55), acf = new Float64Array(maxLag + 2);
  let bestLag = minLag, bestScore = -1, acfMean = 0;
  for (let L = minLag; L <= maxLag; L++) { let s = 0; for (let f = 0; f + L < nF; f++) s += env[f] * env[f + L]; s /= Math.max(1, nF - L); acf[L] = s; acfMean += s; const bpm = 60 * fps / L, w = Math.exp(-.5 * (Math.log2(bpm / 110) / .9) ** 2), sc = s * w; if (sc > bestScore) { bestScore = sc; bestLag = L; } }
  acfMean /= (maxLag - minLag + 1);
  let lag = bestLag; if (bestLag > minLag && bestLag < maxLag) { const a = acf[bestLag - 1], b = acf[bestLag], c = acf[bestLag + 1], den = a - 2 * b + c; if (Math.abs(den) > 1e-12) lag = bestLag + .5 * (a - c) / den; }
  const tempo = 60 * fps / lag, bps = tempo / 60;
  let ph = 0, phS = -1; for (let p = 0; p < Math.round(lag); p++) { let s = 0; for (let t = p; t < nF; t += lag) s += env[Math.round(t)] || 0; if (s > phS) { phS = s; ph = p; } }
  const t0 = ph / fps, tempoConf = Math.min(1, acf[bestLag] / (acfMean + 1e-12) / 4);
  /* 起音点 */
  const peaks = (arr, k, gap) => { let m = 0, v = 0; for (let f = 0; f < nF; f++) m += arr[f]; m /= nF; for (let f = 0; f < nF; f++) v += (arr[f] - m) ** 2; const thr = m + k * Math.sqrt(v / nF), out = []; let last = -1e9; for (let f = 2; f < nF - 2; f++) { const a = arr[f]; if (a > thr && a >= arr[f - 1] && a >= arr[f + 1] && a >= arr[f - 2] && a >= arr[f + 2] && f - last >= gap * fps) { out.push(f); last = f; } } return {list: out, thr}; };
  const on = peaks(env, 1, .06);
  /* 调式 */
  const cs = new Float64Array(12); for (let f = 0; f < nF; f++) for (let p = 0; p < 12; p++) cs[p] += chroma[f * 12 + p];
  let key = {r: -2, root: 0, mode: 'major'};
  for (let k = 0; k < 12; k++) for (const [mode, prof] of [['major', KS_MAJ], ['minor', KS_MIN]]) { const rot = Array.from({length: 12}, (_, i) => prof[(i - k + 12) % 12]), r = corr(cs, rot); if (r > key.r) key = {r, root: k, mode}; }
  const scale = (key.mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10]).map(s => (s + key.root) % 12);
  /* 和弦：每两拍 */
  const chords = [], seg = 2 / bps; let csum = 0, cmax = 0; for (let f = 0; f < nF; f++) { let s = 0; for (let p = 0; p < 12; p++) s += chroma[f * 12 + p]; csum += s; cmax = Math.max(cmax, s); }
  for (let t = t0; t + seg * .5 < dur; t += seg) {
    const a = Math.floor(t * fps), b = Math.min(nF, Math.floor((t + seg) * fps)), c = new Float64Array(12); let e = 0;
    for (let f = a; f < b; f++) for (let p = 0; p < 12; p++) { c[p] += chroma[f * 12 + p]; e += chroma[f * 12 + p]; }
    if (b <= a || e / (b - a) < csum / nF * .25) { chords.push({t, d: seg, root: -1, q: 'N'}); continue; }
    const nrm = Math.sqrt(c.reduce((s, v) => s + v * v, 0)) + 1e-12; let best = {s: -1, root: 0, q: ''};
    for (let r = 0; r < 12; r++) for (const [q, iv] of TEMPL) { let s = 0; for (const x of iv) s += c[(r + x) % 12]; s = s / nrm / Math.sqrt(iv.length) + (scale.includes(r) ? .04 : 0) - (iv.length > 3 ? .025 : 0); if (s > best.s) best = {s, root: r, q}; }
    chords.push({t, d: seg, root: best.root, q: best.q});
  }
  const merged = []; for (const c of chords) { const l = merged[merged.length - 1]; if (l && l.root === c.root && l.q === c.q) l.d += c.d; else merged.push({...c}); }
  /* 主旋律音符 */
  const act = []; for (let f = 0; f < nF; f++) if (rms[f] > .003) act.push(melC[f]);
  const melThr = Math.max(2.6, pct(act, .45)), rmsAct = []; for (let f = 0; f < nF; f++) rmsAct.push(rms[f]);
  const rmsThr = Math.max(.004, pct(rmsAct, .25)), rmsTop = pct(rmsAct, .95) + 1e-9;
  const voiced = f => rms[f] > rmsThr && melC[f] > melThr;
  const onSet = new Uint8Array(nF); for (const f of on.list) onSet[f] = 1;
  const notes = []; let cur = null;
  const close = f => { if (cur && f - cur.a >= 3) { const ms = cur.ms, m = Math.round(median(ms)); notes.push({t: cur.a / fps, d: (f - cur.a) / fps, m, v: Math.min(1, .35 + cur.e / cur.n / rmsTop * .65), cents: ms}); } cur = null; };
  for (let f = 0; f < nF; f++) {
    if (!voiced(f)) { if (cur && ++cur.gap > 2) close(f - cur.gap + 1); continue; }
    const m = mel[f];
    if (cur && (Math.abs(m - median(cur.ms.slice(-6))) > .7 || (onSet[f] && f - cur.a > 4))) close(f);
    if (!cur) cur = {a: f, ms: [], e: 0, n: 0, gap: 0};
    cur.ms.push(m); cur.e += rms[f]; cur.n++; cur.gap = 0;
  }
  close(nF);
  /* 颤音：持续 ≥ 0.35 s 的音 */
  const vibR = [], vibD = [];
  for (const n of notes) { if (n.d < .35 || n.cents.length < 12) continue; const c = n.cents, L = c.length, mx = (L - 1) / 2; let sx = 0, sy = 0, sxy = 0, sxx = 0; c.forEach((y, i) => { sx += i; sy += y; sxy += i * y; sxx += i * i; }); const k = (L * sxy - sx * sy) / (L * sxx - sx * sx + 1e-9), b0 = (sy - k * sx) / L; const r = c.map((y, i) => (y - (b0 + k * i)) * 100); let zc = 0, v = 0; for (let i = 1; i < L; i++) { if ((r[i - 1] < 0) !== (r[i] < 0)) zc++; v += r[i] * r[i]; } const rate = zc / 2 / n.d, depth = Math.sqrt(v / L) * 1.4; if (rate > 3 && rate < 9 && depth > 4) { vibR.push(rate); vibD.push(depth); } }
  for (const n of notes) delete n.cents;
  /* 清理转写：合并同音的碎片，去掉过短且弱的音 */
  for (let i = notes.length - 1; i > 0; i--) { const a = notes[i - 1], b = notes[i]; if (a.m === b.m && b.t - (a.t + a.d) < .06) { a.d = b.t + b.d - a.t; a.v = Math.max(a.v, b.v); notes.splice(i, 1); } }
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].d < .08 && notes[i].v < .3) notes.splice(i, 1);
  /* 低音：每拍一个 */
  const bass = []; for (let t = t0; t + .5 / bps < dur; t += 1 / bps) { const a = Math.floor(t * fps), b = Math.min(nF, Math.floor((t + 1 / bps) * fps)), ms = []; let e = 0; for (let f = a; f < b; f++) if (basC[f] > 2.2 && rms[f] > rmsThr) { ms.push(bas[f]); e += lowE[f]; } if (ms.length >= Math.max(2, (b - a) * .3)) { const m = Math.round(median(ms)), l = bass[bass.length - 1]; if (l && l.m === m && Math.abs(l.t + l.d - t) < .02 && l.d < 4 / bps) l.d += 1 / bps; else bass.push({t, d: 1 / bps, m, v: .75}); } }
  /* 打击：分带起音 */
  const drums = []; for (const [arr, m, k] of [[fK, 36, 1.4], [fS, 38, 1.5], [fH, 42, 1.3]]) { const pk = peaks(arr, k, .09); for (const f of pk.list) drums.push({t: f / fps, m, v: Math.min(1, .45 + (arr[f] - pk.thr) / (pk.thr * 3 + 1e-9) * .5)}); }
  drums.sort((a, b) => a.t - b.t);
  /* 音色与动态 */
  const atk = [], dec = [], sus = [], rev = [];
  for (const f of on.list) { let pf = f, pv = rms[f]; for (let j = f; j < Math.min(nF, f + 18); j++) if (rms[j] > pv) { pv = rms[j]; pf = j; } if (pv < rmsThr * 1.5) continue; atk.push((pf - f + .5) / fps); let j = pf; while (j < Math.min(nF - 1, pf + fps * 2) && rms[j] > pv * .5) j++; dec.push((j - pf) / fps); const k3 = Math.min(nF - 1, pf + Math.round(fps * .3)), k25 = Math.min(nF - 1, pf + Math.round(fps * .25)); sus.push(Math.min(1, rms[k3] / pv)); rev.push(Math.min(1, rms[k25] / pv)); }
  const actF = []; for (let f = 0; f < nF; f++) if (rms[f] > rmsThr) actF.push(f);
  const harm = harmN ? Array.from(harmAcc, v => v / harmN) : null, bassHarm = bassN ? Array.from(bassAcc, v => v / bassN) : null;
  const norm1 = a => { if (!a) return null; const m = Math.max(...a, 1e-9); return a.map(v => +(v / m).toFixed(3)); };
  const envDb = Array.from(envAcc, v => 10 * Math.log10(v / Math.max(1, envN) + 1e-14)), envMax = Math.max(...envDb);
  let sumLow = 0, sumHi = 0, sumTot = 0, sumF = 0, sumP = 0; for (let f = 0; f < nF; f++) { sumLow += lowE[f]; sumHi += hiE[f]; sumTot += totE[f]; sumF += flux[f]; sumP += fK[f] + fS[f] + fH[f]; }
  const voicedShare = actF.filter(f => melC[f] > melThr).length / Math.max(1, actF.length);
  const step = Math.max(1, Math.floor(nF / 600)), curve = []; for (let f = 0; f < nF; f += step) { let m = 0; for (let j = f; j < Math.min(nF, f + step); j++) m = Math.max(m, rms[j]); curve.push(+(m / rmsTop).toFixed(3)); }
  const chromaAvg = Array.from(cs, v => +(v / (Math.max(...cs) || 1)).toFixed(3));
  const pcHist = new Float64Array(12); for (const n of notes) pcHist[((n.m % 12) + 12) % 12] += n.d;
  const bars = []; for (let t = t0; t + 2 / bps < dur; t += 4 / bps) { const a = Math.floor(t * fps), b = Math.min(nF, Math.floor((t + 4 / bps) * fps)); let fl = 0, e = 0; for (let f = a; f < b; f++) { fl += flat[f]; e += rms[f]; } bars.push({t, d: 4 / bps, flat: fl / Math.max(1, b - a), level: e / Math.max(1, b - a) / rmsTop}); }
  prog(1);
  return {
    duration: dur, sampleRate: sr, frames: nF, tempo, tempoConf, t0,
    key: {root: key.root, mode: key.mode, conf: key.r}, chords: merged, melody: notes.slice(0, 2000), bass: bass.slice(0, 1500), drums: drums.slice(0, 3000), bars,
    onsetRate: on.list.length / dur, chroma: chromaAvg, pcHist: Array.from(pcHist),
    timbre: {harm: norm1(harm), bassHarm: norm1(bassHarm), env: {f0: F0, f1: F1, bands: envDb.map(v => +(v - envMax).toFixed(2))},
      centroid: median(actF.map(f => cen[f])), flatness: median(actF.map(f => flat[f])), attack: median(atk) || .02, decay: median(dec) || .3, sustain: median(sus) || .5, reverb: median(rev) || .3,
      vibHz: vibR.length ? median(vibR) : 0, vibCt: vibD.length ? median(vibD) : 0, dynamics: 20 * Math.log10((pct(rmsAct, .95) + 1e-6) / (pct(rmsAct, .1) + 1e-6))},
    shares: {bass: sumLow / (sumTot + 1e-12), air: sumHi / (sumTot + 1e-12), perc: sumP / (sumF + 1e-12), tonal: voicedShare, texture: median(actF.map(f => flat[f]))},
    curve, bands: BF ? BF.map(v => 10 * Math.log10(v + 1e-12)) : null, peak: opts && opts.bands ? x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) : 0
  };
}
self.onmessage = e => { try { const r = analyse(e.data.x, e.data.sr, p => self.postMessage({progress: p}), e.data.opts); self.postMessage({result: r}); } catch (err) { self.postMessage({error: String((err && err.message) || err)}); } };
`;
function runWorker(x, onProgress, opts) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([WORKER], {type: 'text/javascript'})), w = new Worker(url);
    w.onmessage = e => { if (e.data.progress != null) onProgress?.(e.data.progress); if (e.data.result) { w.terminate(); URL.revokeObjectURL(url); resolve(e.data.result); } if (e.data.error) { w.terminate(); URL.revokeObjectURL(url); reject(new Error(e.data.error)); } };
    w.onerror = e => { w.terminate(); URL.revokeObjectURL(url); reject(new Error(e.message || 'worker error')); };
    w.postMessage({x, sr: SR, opts}, [x.buffer]);
  });
}
async function monoAt(buffer, seconds = MAX_SEC, start = 0) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext, len = Math.max(1, Math.floor(Math.min(buffer.duration - start, seconds) * SR)), ctx = new OAC(1, len, SR), src = ctx.createBufferSource();
  src.buffer = buffer; src.connect(ctx.destination); src.start(0, start); const out = await ctx.startRendering(); return out.getChannelData(0).slice();
}
function stereoWidth(buffer) {
  if (buffer.numberOfChannels < 2) return 0;
  const L = buffer.getChannelData(0), R = buffer.getChannelData(1), step = Math.max(1, Math.floor(L.length / 200000)); let m = 0, s = 0;
  for (let i = 0; i < L.length; i += step) { const a = (L[i] + R[i]) / 2, b = (L[i] - R[i]) / 2; m += a * a; s += b * b; }
  return clamp(Math.sqrt(s / (m + 1e-12)));
}
const chordName = c => c.root < 0 ? '—' : `${NAMES[c.root]}${c.q}`;
const CHORD_IV = {'': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus2: [0, 2, 7], sus4: [0, 5, 7]};
const inv = {atk: A => Math.sqrt(clamp((A - .001) / 2.2)), dec: D => Math.sqrt(clamp((D - .02) / 2)), rel: R => Math.sqrt(clamp((R - .02) / 4))};

class Reference {
  constructor() {
    Object.assign(this, {app: APP, audio: APP.audio, config: APP.config, clip: null, file: null, res: null, sim: null, busy: false, monitor: null, prev: null, similarity: null, eq: null, ab: 'sim'});
    let saved = null; try { saved = JSON.parse(localStorage.getItem('living-sound-reference-v1') || 'null'); } catch {}
    this.opts = {strength: .6, auto: true, tempo: true, monitor: true, volume: .8, loop: true, ...(saved?.opts || {})};
    this.bind(); this.syncControls();
    if (saved?.clipId) this.restoreSaved(saved.clipId);
  }
  persist() { try { localStorage.setItem('living-sound-reference-v1', JSON.stringify({opts: this.opts, clipId: this.clip?.id || null})); } catch {} if (this.clip && this.res) SL.Assets.put({id: ASSET_ID, kind: 'reference', clipId: this.clip.id, result: this.res, similarity: this.similarity, prev: this.prev, eq: this.eq}); }
  async restoreSaved(clipId) {
    const rec = await SL.Assets.get(ASSET_ID), clip = await SL.Clips.ensure(clipId); if (!clip) return;
    this.clip = clip; this.file = new File([clip.bytes], clip.name, {type: clip.type});
    if (rec?.clipId === clipId && rec.result) { this.res = rec.result; this.similarity = rec.similarity || null; this.prev = rec.prev || null; this.eq = rec.eq || null; this.sim = this.simulate(this.res); this.ensureBanks(); }
    this.render();
  }
  /* ---------- 绑定 ---------- */
  bind() {
    $('#audioFile')?.addEventListener('change', e => { const f = e.target.files[0]; if (f) this.load(f); e.target.value = ''; });
    $('#refPlay')?.addEventListener('click', () => this.togglePlay());
    $('#refMonitor')?.addEventListener('change', e => { this.opts.monitor = e.target.checked; this.applyMonitor(); this.persist(); });
    $('#refLoop')?.addEventListener('change', e => { this.opts.loop = e.target.checked; if (this.audio.mediaElement) this.audio.mediaElement.loop = this.opts.loop; this.persist(); });
    $('#refVol')?.addEventListener('input', e => { this.opts.volume = Number(e.target.value); e.target.style.setProperty('--fill', `${this.opts.volume * 100}%`); this.applyMonitor(); });
    $('#refVol')?.addEventListener('change', () => this.persist());
    $('#refWave')?.addEventListener('pointerdown', e => { const el = this.audio.mediaElement; if (!el || !this.clip) return; const r = e.currentTarget.getBoundingClientRect(); el.currentTime = clamp((e.clientX - r.left) / r.width) * (el.duration || this.clip.duration); });
    $('#refSim')?.addEventListener('click', () => this.sendToDeck(true));
    $('#refPlayArr')?.addEventListener('click', async () => { this.sendToDeck(false); const arr = APP.arranger; if (!arr) return; if (!arr.hasGroup('ref')) arr.applyReference(this.sim, this.clip); arr.setReferenceAB(this.ab); arr.openArrange(); arr.locate(0); if (!arr.playing) await arr.start(0); });
    $$('#refAB button').forEach(b => b.addEventListener('click', () => { this.ab = b.dataset.ab; $$('#refAB button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); APP.arranger?.setReferenceAB(this.ab); APP.toast({sim: 'A / B：只听模拟分轨', orig: 'A / B：只听参考原声', both: 'A / B：原声与模拟叠听'}[this.ab]); }));
    $('#refStrength')?.addEventListener('input', e => { this.opts.strength = Number(e.target.value); e.target.style.setProperty('--fill', `${this.opts.strength * 100}%`); $('#refStrengthOut').textContent = `${Math.round(this.opts.strength * 100)}%`; clearTimeout(this._st); this._st = setTimeout(() => { if (this.res && this.opts.auto) this.applyToDesign(); this.persist(); }, 160); });
    $('#refAuto')?.addEventListener('change', e => { this.opts.auto = e.target.checked; if (this.res) { if (this.opts.auto) this.applyToDesign(); else this.revert(true); } this.persist(); });
    $('#refTempo')?.addEventListener('change', e => { this.opts.tempo = e.target.checked; if (this.res && this.opts.auto) this.applyToDesign(); this.persist(); });
    $('#refRevert')?.addEventListener('click', () => { this.opts.auto = false; $('#refAuto').checked = false; this.revert(); this.persist(); });
    $('#refClear')?.addEventListener('click', () => this.clear());
    $('#refEval')?.addEventListener('click', () => this.evaluate());
    $('#refReanalyse')?.addEventListener('click', () => this.clip && this.analyzeClip(this.clip));
    window.addEventListener('sound-source-ended', () => this.render());
  }
  syncControls() {
    const set = (sel, v, prop = 'checked') => { const el = $(sel); if (el) el[prop] = v; };
    set('#refMonitor', this.opts.monitor); set('#refLoop', this.opts.loop); set('#refAuto', this.opts.auto); set('#refTempo', this.opts.tempo);
    set('#refVol', this.opts.volume, 'value'); set('#refStrength', this.opts.strength, 'value');
    $('#refVol')?.style.setProperty('--fill', `${this.opts.volume * 100}%`); $('#refStrength')?.style.setProperty('--fill', `${this.opts.strength * 100}%`);
    if ($('#refStrengthOut')) $('#refStrengthOut').textContent = `${Math.round(this.opts.strength * 100)}%`;
    $$('#refAB button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ab === this.ab)));
  }
  /* ---------- 载入与试听 ---------- */
  async load(file) {
    try {
      await this.startSource(file);
      APP.store.log('state', 'file_analysis_started', APP.engine.time, {origin: 'researcher', payload: {mime: file.type, bytes: file.size, fileNameRecorded: false}});
      const clip = await SL.Clips.add(file); this.file = file;
      await this.analyzeClip(clip);
    } catch (err) { console.warn(err); this.config.source = 'synth'; APP.syncUI?.(); APP.toast('音频无法解码，请尝试 MP3、WAV 或 M4A'); }
  }
  async startSource(file) {
    await this.audio.startFile(file);
    this.config.source = 'file'; this.audio.activeSource = 'file';
    const el = this.audio.mediaElement; el.loop = this.opts.loop;
    el.addEventListener('play', () => this.render()); el.addEventListener('pause', () => this.render());
    const c = this.audio.ctx; this.monitor = c.createGain(); this.monitor.gain.value = 0; this.audio.mediaSource.connect(this.monitor); this.monitor.connect(c.destination);
    this.applyMonitor(); $('#fileName') && ($('#fileName').textContent = file.name); APP.syncUI?.(); this.render();
  }
  applyMonitor() { if (!this.monitor || !this.audio.ctx) return; this.monitor.gain.setTargetAtTime(this.opts.monitor ? this.opts.volume : 0, this.audio.ctx.currentTime, .03); }
  playerReady() { return !!this.audio.mediaElement && this.audio.activeSource === 'file' && this.monitor; }
  async togglePlay() {
    if (!this.file) { $('#audioFile')?.click(); return; }
    if (!this.playerReady()) { await this.startSource(this.file); if (!this.opts.monitor) { this.opts.monitor = true; $('#refMonitor').checked = true; this.applyMonitor(); } return; }
    const el = this.audio.mediaElement; if (el.paused) { await this.audio.ensure(); el.play(); } else el.pause();
    this.render();
  }
  /* ---------- 识别 ---------- */
  async analyzeClip(clip, opts = {}) {
    if (this.busy) return; this.busy = true; this.clip = clip; this.file ||= new File([clip.bytes], clip.name, {type: clip.type});
    if (opts.fromTrack) { if (!this.playerReady()) this.file = new File([clip.bytes], clip.name, {type: clip.type}); APP.setView?.('lab'); this.openInputTab(); }
    this.res = null; this.sim = null; this.similarity = null; this.eq = null; this.render(); this.progress(0, '准备 · 重采样为 22.05 kHz 单声道…');
    try {
      const x = await monoAt(clip.buffer);
      const res = await runWorker(x, p => this.progress(p, p < .85 ? '识别中 · 频谱 / 音高 / 音级…' : '识别中 · 速度 / 和弦 / 音符…'));
      res.width = stereoWidth(clip.buffer); res.name = clip.name; res.truncated = clip.duration > MAX_SEC;
      try {
        this.progress(0, '分离 · 谐波掩模提取旋律 / 低音 / 和声，HPSS 取击点…');
        const sep = await SL.Separator.build(clip, res, p => this.progress(p, p < .44 ? '分离 · 提取旋律音符…' : p < .58 ? '分离 · 提取低音…' : p < .9 ? '分离 · 提取和声…' : '分离 · 取击点采样…'));
        res.sep = {notes: sep.notes, counts: sep.counts};
      } catch (err) { console.warn('separate failed', err); APP.toast('声源分离失败，已改用合成近似（音质会差一些）'); }
      this.res = res; this.sim = this.simulate(res);
      this.progress(null);
      APP.store.log('state', 'reference_analysed', APP.engine.time, {origin: 'system', payload: {tempo: +res.tempo.toFixed(1), key: `${NAMES[res.key.root]} ${res.key.mode}`, notes: res.melody.length, chords: res.chords.length, drums: res.drums.length}});
      this.sendToDeck(false);
      if (this.opts.auto) this.applyToDesign();
      this.render(); this.persist();
      APP.toast(`识别完成 · ${Math.round(res.tempo)} BPM · ${NAMES[res.key.root]} ${res.key.mode === 'major' ? '大调' : '小调'} · ${res.melody.length} 个旋律音 · 已分轨模拟到深度制作台`);
      this.evaluate(true);
    } catch (err) { console.error(err); this.progress(null); APP.toast(`识别失败：${err.message || err}`); }
    this.busy = false; this.render();
  }
  openInputTab() { const b = $('[data-tab="input"]'); b?.click(); }
  progress(p, text = '') { const el = $('#refProgress'); if (!el) return; el.hidden = p == null; if (p != null) { el.style.setProperty('--p', `${Math.round(p * 100)}%`); $('span', el).textContent = `${text} ${Math.round(p * 100)}%`; } }
  /* 分离出的真实采样 → 编曲分轨（音符时间不做量化，保持原有律动；k 指向采样库中的原音符） */
  simulateSampled(res) {
    const bpm = clamp(Math.round(res.tempo), 30, 220), bps = bpm / 60, S = ((Math.ceil(res.t0 * bps - 1e-6) - res.t0 * bps) + 1) % 1, B = t => +(S + t * bps).toFixed(4), beats = Math.ceil(res.duration * bps + S), key = k => `${this.clip.id}:${k}`;
    const mk = (kind, role, name, inst, color, vol, send, react, dMul) => ({role, name, inst, color, vol, send, react,
      notes: res.sep.notes[kind].map(n => ({t: B(n.t), d: +Math.max(.03, kind === 'drums' ? .25 : n.d * bps).toFixed(4), m: n.m, v: n.v, k: n.k})), profile: {bank: key(kind), label: `参考采样 · ${name}`}, params: {}});
    const tracks = [mk('melody', '旋律', '旋律', 'ref-sampler', '#7fa7c9', .9, .2, .6), mk('pad', '和声', '和声', 'ref-sampler', '#a8b9d9', .8, .3, .15), mk('bass', '低音', '低音', 'ref-sampler', '#6c6a9c', .9, .1, .35), mk('drums', '打击', '打击', 'ref-drums', '#8a7f99', .9, .12, .5)];
    for (const t of tracks) t.name = `模拟 · ${t.name}`;
    return {bpm, offsetBeats: S, beats, ab: this.ab, eq: null, sampler: true, tracks};
  }
  /* 识别结果 → 编曲分轨（拍点对齐到整数拍） */
  simulate(res) {
    if (res.sep && this.clip) return this.simulateSampled(res);
    const bpm = clamp(Math.round(res.tempo), 30, 220), bps = bpm / 60, S = ((Math.ceil(res.t0 * bps - 1e-6) - res.t0 * bps) + 1) % 1, B = t => S + t * bps, q = b => Math.round(b * 4) / 4;
    const T = res.timbre, keyRoot = res.key.root, beats = Math.ceil(res.duration * bps + S);
    const melody = res.melody.map(n => ({t: q(B(n.t)), d: Math.max(.25, q(n.d * bps)), m: n.m, v: +n.v.toFixed(2)}));
    const chordNotes = []; for (const c of res.chords) { if (c.root < 0) continue; let base = 48 + c.root; if (base < 52) base += 12; for (const iv of CHORD_IV[c.q] || [0, 4, 7]) chordNotes.push({t: q(B(c.t)), d: Math.max(.5, q(c.d * bps) - .05), m: base + iv, v: .55}); }
    const bass = res.bass.map(n => ({t: q(B(n.t)), d: Math.max(.25, q(n.d * bps) - .05), m: n.m, v: .75}));
    const drums = res.drums.map(n => ({t: q(B(n.t)), d: .2, m: n.m, v: +n.v.toFixed(2)})).filter((n, i, a) => !a.slice(Math.max(0, i - 4), i).some(o => o.m === n.m && o.t === n.t));
    const tex = []; if (res.shares.texture > .18) for (const b of res.bars) if (b.level > .25) { const r = 48 + keyRoot; tex.push({t: q(B(b.t)), d: Math.max(1, q(b.d * bps) - .1), m: r, v: clamp(b.level * .8, .2, .8)}, {t: q(B(b.t)), d: Math.max(1, q(b.d * bps) - .1), m: r + 7, v: clamp(b.level * .6, .15, .7)}); }
    const A = clamp(T.attack, .003, 1.2), D = clamp(T.decay, .05, 2), sus = clamp(T.sustain, .05, 1), rel = clamp(T.decay * 1.2, .05, 2.5);
    const kickTune = 0, hatTone = clamp((T.centroid / 2400 - .5), 0, 1);
    return {bpm, offsetBeats: S, beats, ab: this.ab, eq: this.eq, tracks: [
      {role: '旋律', name: '模拟 · 旋律', inst: 'resynth', color: '#7fa7c9', notes: melody, vol: .8, react: .6,
        profile: {harm: T.harm || [1, .5, .33, .25, .2, .16, .13, .1], noiseHz: clamp(T.centroid * 1.4, 400, 9000), noiseQ: .9, vibHz: T.vibHz || 5.2, vibCt: T.vibCt || 0, label: '旋律谐波谱'},
        params: {level: .8, bright: .5, body: .5, atk: inv.atk(A), dec: inv.dec(D), sus, rel: inv.rel(rel), noise: clamp(T.flatness * 1.3, 0, .8), vibrato: T.vibCt > 4 ? 1 : 0}},
      {role: '和声', name: '模拟 · 和声', inst: 'resynth', color: '#a8b9d9', notes: chordNotes, vol: .5, send: .35, react: .15,
        profile: {env: T.env, ensemble: 7, noiseHz: clamp(T.centroid, 300, 8000), noiseQ: .6, label: '整体频谱包络'},
        params: {level: .6, bright: .5, body: .55, atk: inv.atk(clamp(A * 4, .08, 1)), dec: .7, sus: .8, rel: inv.rel(clamp(rel * 1.5, .3, 3)), noise: clamp(T.flatness * .4, 0, .4), vibrato: 0}},
      {role: '低音', name: '模拟 · 低音', inst: 'resynth', color: '#6c6a9c', notes: bass, vol: .75, send: .08, react: .35,
        profile: {harm: T.bassHarm || [1, .45, .2, .1], label: '低频谐波谱'},
        params: {level: .85, bright: .45, body: .7, atk: inv.atk(clamp(A, .005, .2)), dec: .5, sus: .7, rel: .3, noise: .02, vibrato: 0}},
      {role: '打击', name: '模拟 · 打击', inst: 'drum-kit', color: '#8a7f99', notes: drums, vol: .65, send: .12, react: .5,
        params: {level: .8, tune: kickTune, decay: clamp(T.decay / 1.2, .1, 1), tone: hatTone}},
      {role: '氛围', name: '模拟 · 氛围', inst: 'resynth', color: '#9fc0b4', notes: tex, vol: .4, send: .5, react: .1,
        profile: {env: T.env, noiseHz: clamp(T.centroid * 1.2, 300, 9000), noiseQ: .5, label: '噪声纹理'},
        params: {level: .5, bright: .5, body: .4, atk: .65, dec: .8, sus: .9, rel: .7, noise: .9, vibrato: 0}}
    ]};
  }
  sendToDeck(open) {
    if (!this.res || !APP.arranger) return;
    this.sim ||= this.simulate(this.res); this.sim.ab = this.ab;
    APP.arranger.applyReference(this.sim, this.clip);
    if (open) { APP.arranger.openArrange(); APP.toast('参考音频已分轨到「深度制作台 → 分轨编曲」：原声 + 旋律 / 和声 / 低音 / 打击 / 氛围'); }
  }
  /* 视觉推导层：调式 / 速度 / 音色倾向叠加到声音基因（强度可调，可撤销） */
  targets(res = this.res) {
    const T = res.timbre, s = res.shares, chordQ = res.chords.filter(c => c.root >= 0), ext = chordQ.filter(c => c.q.length > 1 && c.q !== 'm').length / Math.max(1, chordQ.length), melMid = res.melody.length ? res.melody.map(n => n.m).sort((a, b) => a - b)[res.melody.length >> 1] : 60;
    return {
      air: clamp((T.centroid - 700) / 3300), sparkle: clamp(s.air * 4), attack: clamp(Math.log2(T.attack / .008) / 5), grain: clamp(T.flatness * 2.4), space: clamp(T.reverb * 1.1), width: clamp(res.width * 1.8),
      motion: clamp(res.onsetRate / 6), body: clamp(s.bass * 2.2), harmony: clamp(.3 + ext * .8), warmth: clamp(1 - (T.centroid - 600) / 3800) * .7 + clamp(s.bass * 2) * .3, pitch: clamp((melMid - 48) / 36), ambience: clamp(s.texture * 1.6), bounce: clamp(T.vibCt / 40 + s.perc * .25)
    };
  }
  applyToDesign() {
    const res = this.res; if (!res) return; const c = this.config;
    if (!this.prev) this.prev = {design: {...c.design}, rootMidi: c.rootMidi, chord: c.chord, musicMode: c.musicMode, rhythm: c.rhythm, bpm: c.bpm};
    Object.assign(c.design, this.prev.design); c.rhythm = this.prev.rhythm; c.bpm = this.prev.bpm;
    let root = res.key.root + 12 * Math.round((this.prev.rootMidi - res.key.root) / 12); while (root < 48) root += 12; while (root > 72) root -= 12;
    c.rootMidi = root; c.musicMode = 'tonal';
    const ext = res.chords.filter(ch => ch.q.includes('7')).length / Math.max(1, res.chords.length);
    c.chord = res.key.mode === 'major' ? (ext > .3 ? 'maj7' : 'add9') : (ext > .3 ? 'minor9' : 'minor7');
    if (this.opts.tempo) { const src = SL.RHYTHM_SOURCES.music; c.rhythm = 'music'; c.bpm = clamp(Math.round(res.tempo), src.min, src.max); }
    APP.engine.invalidate(); APP.transport?.retune();
    const d = APP.engine.renderers().dna, tg = this.targets(), k = this.opts.strength;
    for (const [key, v] of Object.entries(tg)) if (key in d.base) c.design[key] = clamp((this.prev.design[key] || 0) + (v - (d.base[key] + d.bias[key] + (this.prev.design[key] || 0))) * k, -1, 1);
    APP.engine.invalidate(); APP.changed?.(); APP.syncUI?.();
    APP.store.log('state', 'reference_applied', APP.engine.time, {origin: 'user', payload: {strength: k, rootMidi: c.rootMidi, chord: c.chord, bpm: c.bpm, design: {...c.design}}});
    this.renderApplied();
  }
  revert(quiet = false) {
    if (!this.prev) return; const c = this.config, p = this.prev;
    Object.assign(c.design, p.design); Object.assign(c, {rootMidi: p.rootMidi, chord: p.chord, musicMode: p.musicMode, rhythm: p.rhythm, bpm: p.bpm});
    this.prev = null; APP.engine.invalidate(); APP.transport?.retune(); APP.changed?.(); APP.syncUI?.(); this.renderApplied();
    if (!quiet) APP.toast('已撤销参考音频对视觉推导层的调整');
  }
  clear() {
    if (this.prev) this.revert(true);
    if (this.audio.activeSource === 'file') { this.audio.stopExternal(); this.config.source = 'synth'; }
    APP.arranger?.hasGroup('ref') && APP.arranger.removeGroup('ref');
    Object.assign(this, {clip: null, file: null, res: null, sim: null, similarity: null, eq: null, monitor: null});
    SL.Assets.del(ASSET_ID); this.persist(); APP.syncUI?.(); this.render(); APP.toast('参考音频已移除');
  }
  async ensureBanks() {
    if (!this.res?.sep || !this.clip || SL.Banks.has(`${this.clip.id}:melody`)) return;
    if (this._banking) return this._banking;
    this.render(); this.progress(0, '重建参考采样 · 分离…');
    this._banking = SL.Separator.build(this.clip, this.res, p => this.progress(p, '重建参考采样 · 分离…')).catch(e => console.warn('bank rebuild', e)).finally(() => { this._banking = null; this.progress(null); });
    return this._banking;
  }
  /* 相似度：离线渲染模拟的前 20 秒（含频谱匹配 EQ），用同一套分析与参考逐项比较；
     第一次评估后按两者的长时频谱包络差，自动求出 9 段倍频程 EQ（频谱匹配），再渲染一次验证 */
  async evaluate(quiet = false, match = true) {
    if (!this.res || !this.sim || this.evaluating) return; this.evaluating = true; this.render();
    try {
      await this.ensureBanks();
      const secs = Math.min(20, this.res.duration), INS = SL.Instruments, bps = this.sim.bpm / 60, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      /* 比较窗口：原声中最响的 20 秒（避免拿前奏的静音做比较） */
      let w0 = 0; { const cv = this.res.curve || [], per = cv.length / this.res.duration, win = Math.max(1, Math.round(secs * per)); let best = -1; for (let i = 0; i + win <= cv.length; i += Math.max(1, Math.round(per))) { let s = 0; for (let j = i; j < i + win; j++) s += cv[j] * cv[j]; if (s > best) { best = s; w0 = i / per; } } w0 = Math.max(0, Math.min(w0, this.res.duration - secs)); }
      const renderSim = async eq => {
        const ctx = new OAC(1, Math.floor(secs * SR), SR), out = ctx.createGain(); out.gain.value = 1; out.connect(ctx.destination);
        let head = out; if (eq) { const chain = eq.map(([f, g], i, a) => { const b = ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === a.length - 1 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = g; return b; }); for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]); chain[chain.length - 1].connect(out); head = chain[0]; }
        for (const t of this.sim.tracks) { if (t.mute) continue; for (const n of t.notes) { const at = (n.t - this.sim.offsetBeats) / bps - w0; if (at < -.5 || at > secs) continue; INS.play(ctx, head, t.inst, {...INS.BY_ID[t.inst].p, ...t.params}, {m: n.m, when: Math.max(0, at), dur: n.d / bps, vel: n.v, k: n.k}, {profile: t.profile}); } }
        return runWorker((await ctx.startRendering()).getChannelData(0).slice(), null, {bands: true});
      };
      const ref = await runWorker(await monoAt(this.clip.buffer, secs, w0), null, {bands: true});
      const cos = (a, b) => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; } return ab / Math.sqrt(aa * bb + 1e-12); };
      const diffs = sim => ref.timbre.env.bands.map((v, i) => Math.max(-60, v) - Math.max(-60, sim.timbre.env.bands[i]));
      const score = sim => { const d = diffs(sim), envDiff = Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
        let spectro = null, lsd = null;
        if (ref.bands && sim.bands) {
          const A = ref.bands, Bd = sim.bands, n = Math.min(A.length, Bd.length), mx = A.reduce((m, v) => Math.max(m, v), -1e9), fl = mx - 70;
          let ma = 0, mb = 0, c = 0; for (let i = 0; i < n; i++) { ma += Math.max(fl, Math.min(mx, A[i])); mb += Math.max(fl, Math.min(mx, Bd[i])); c++; } ma /= c; mb /= c;
          let sab = 0, saa = 0, sbb = 0, sq = 0; for (let i = 0; i < n; i++) { const a = Math.max(fl, Math.min(mx, A[i])), b = Math.max(fl, Math.min(mx, Bd[i])); sab += (a - ma) * (b - mb); saa += (a - ma) ** 2; sbb += (b - mb) ** 2; sq += (a - b) ** 2; }
          spectro = clamp(sab / Math.sqrt(saa * sbb + 1e-9)); lsd = Math.sqrt(sq / n);
        }
        return {harmony: clamp(cos(ref.chroma, sim.chroma)), melody: clamp(cos(ref.pcHist, sim.pcHist) || 0), timbre: clamp(Math.exp(-envDiff / 9)), spectro, lsd, peak: sim.peak, rhythm: clamp(Math.min(ref.onsetRate, sim.onsetRate) / Math.max(ref.onsetRate, sim.onsetRate, 1e-6)), brightness: clamp(Math.min(ref.timbre.centroid, sim.timbre.centroid) / Math.max(ref.timbre.centroid, sim.timbre.centroid, 1))}; };
      let sim = await renderSim(this.eq), before = score(sim), after = null;
      if (match && !this.sim.sampler) {
        const env = ref.timbre.env, NB = env.bands.length, CENT = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 12000];
        for (let pass = 0; pass < 3; pass++) {
          const d = diffs(sim), fc = b => env.f0 * (env.f1 / env.f0) ** ((b + .5) / NB);
          const per = CENT.map(F => { const sel = d.filter((_, b) => Math.abs(Math.log2(fc(b) / F)) <= .5); return sel.length ? sel.reduce((a, v) => a + v, 0) / sel.length : 0; });
          const mean = per.reduce((a, v) => a + v, 0) / per.length, old = this.eq || CENT.map(f => [f, 0]);
          this.eq = CENT.map((f, i) => [f, +clamp(old[i][1] + clamp(per[i] - mean, -9, 9) * .8, -15, 15).toFixed(1)]);
          sim = await renderSim(this.eq);
        }
        after = score(sim);
        this.sim.eq = this.eq; APP.arranger?.setGroupEq('ref', this.eq);
      }
      this.similarity = {...(after || before), before: after ? before : null, eq: this.eq, seconds: secs, from: w0, at: new Date().toISOString()};
      this.persist(); if (!quiet) APP.toast(after ? `相似度已评估 · 频谱匹配 EQ 后音色包络 ${Math.round(before.timbre * 100)}% → ${Math.round(after.timbre * 100)}%` : '相似度已评估');
    } catch (err) { console.warn(err); if (!quiet) APP.toast(`相似度评估失败：${err.message || err}`); }
    this.evaluating = false; this.render();
  }
  /* ---------- 界面 ---------- */
  render() {
    const card = $('#refCard'); if (!card) return;
    card.hidden = !this.clip && !this.busy;
    const el = this.audio.mediaElement, ready = this.playerReady(), playing = ready && !el.paused;
    $('#refPlay').textContent = playing ? '❚❚' : '▶'; $('#refPlay').setAttribute('aria-label', playing ? '暂停' : '播放');
    $('#refName').textContent = this.clip ? this.clip.name : '—';
    $('#refMeta').textContent = this.clip ? `${this.clip.duration.toFixed(1)} s · ${this.clip.sampleRate} Hz · ${this.clip.channels === 1 ? '单声道' : '立体声'}${ready ? '' : ' · 点 ▶ 载入播放器'}` : '';
    const r = this.res, box = $('#refResult'); box.hidden = !r;
    $('#refEval').disabled = !r || this.evaluating; $('#refEval').textContent = this.evaluating ? '评估中…' : '评估相似度';
    this.drawWave();
    if (!r) return;
    const T = r.timbre, chordList = r.chords.filter(c => c.root >= 0);
    $('#refKpis').innerHTML = [['速度', `${r.tempo.toFixed(1)}`, `BPM · 置信 ${Math.round(r.tempoConf * 100)}%`], ['调式', `${NAMES[r.key.root]} ${r.key.mode === 'major' ? '大调' : '小调'}`, `r = ${r.key.conf.toFixed(2)}`], ['旋律', `${r.melody.length}`, `音符 · 颤音 ${T.vibCt ? `${T.vibHz.toFixed(1)} Hz / ${Math.round(T.vibCt)}¢` : '无'}`], ['打击', `${r.drums.length}`, `起音 ${r.onsetRate.toFixed(1)} /秒`]].map(([k, v, s]) => `<span><small>${k}</small><b>${v}</b><em>${s}</em></span>`).join('');
    const seq = []; for (const c of chordList) { if (seq.length && seq[seq.length - 1] === chordName(c)) continue; seq.push(chordName(c)); if (seq.length >= 12) break; }
    $('#refChords').innerHTML = seq.map(n => `<b>${escapeHtml(n)}</b>`).join('<em>→</em>') + (chordList.length > 12 ? '<em>…</em>' : '');
    const sh = r.shares, stems = [['旋律', sh.tonal], ['和声', clamp(chordList.length / Math.max(1, r.chords.length))], ['低音', clamp(sh.bass * 2.2)], ['打击', clamp(sh.perc * 1.6)], ['氛围', clamp(sh.texture * 1.8)]];
    $('#refStems').innerHTML = stems.map(([n, v]) => `<div class="recog-row"><span>${n}</span><i style="--v:${Math.round(v * 100)}%"></i><b>${v.toFixed(2)}</b></div>`).join('');
    const harm = T.harm || [];
    $('#refTimbre').innerHTML = `<div class="ref-harm" title="旋律谐波谱：第 1–12 次谐波的相对幅度（模拟音色直接使用）">${harm.map((v, i) => `<i style="--h:${Math.round(v * 100)}%" title="H${i + 1} ${v.toFixed(2)}"></i>`).join('')}</div>
      <div class="ref-tags"><span>亮度 <b>${Math.round(T.centroid)} Hz</b></span><span>起音 <b>${Math.round(T.attack * 1000)} ms</b></span><span>衰减 <b>${T.decay.toFixed(2)} s</b></span><span>噪声度 <b>${T.flatness.toFixed(2)}</b></span><span>空间 <b>${T.reverb.toFixed(2)}</b></span><span>宽度 <b>${r.width.toFixed(2)}</b></span><span>动态 <b>${T.dynamics.toFixed(1)} dB</b></span></div>`;
    const s = this.similarity;
    $('#refSimilarity').innerHTML = s ? [['和声', s.harmony], ['旋律音级', s.melody], ['频谱图', s.spectro ?? s.timbre, s.lsd != null ? `${Math.round((s.spectro ?? 0) * 100)}% · ${s.lsd.toFixed(1)} dB` : null], ['音色包络', s.timbre, s.before ? `${Math.round(s.before.timbre * 100)}→${Math.round(s.timbre * 100)}%` : null], ['节奏密度', s.rhythm], ['亮度', s.brightness]].map(([n, v, t]) => `<div class="recog-row"><span>${n}</span><i style="--v:${Math.round(v * 100)}%"></i><b>${t || `${Math.round(v * 100)}%`}</b></div>`).join('')
      + (s.eq ? `<div class="ref-eq" title="频谱匹配 EQ：按参考与模拟的长时频谱包络差自动求出，已加在每条模拟轨上">${s.eq.map(([f, g]) => `<i><b style="top:${(g >= 0 ? 50 - g * 3 : 50).toFixed(1)}%;height:${(Math.abs(g) * 3 + 2).toFixed(1)}%" title="${f} Hz ${g >= 0 ? '+' : ''}${g} dB"></b><small>${f >= 1000 ? `${f / 1000}k` : f}</small></i>`).join('')}</div>` : '')
      + `<p class="note">模拟分轨 ${Math.round(s.from || 0)}–${Math.round((s.from || 0) + s.seconds)} 秒（原声最响的一段）离线渲染后与原声逐项比较${s.eq ? '；音色已用 9 段频谱匹配 EQ 校正' : ''}。分项独立，不合成总分。</p>` : '<p class="note">识别后自动评估模拟与原声的接近程度。</p>';
    this.renderApplied();
    if (r.truncated) $('#refMeta').textContent += ` · 只分析前 ${MAX_SEC} 秒`;
  }
  renderApplied() {
    const el = $('#refApplied'); if (!el) return;
    const c = this.config; el.textContent = this.prev ? `已应用：根音 ${NAMES[((c.rootMidi % 12) + 12) % 12]} · ${SL.CHORDS[c.chord]?.name || c.chord}${this.opts.tempo ? ` · 生命节拍 ${Math.round(c.bpm)} 拍/分` : ''} · 强度 ${Math.round(this.opts.strength * 100)}%` : '未应用到视觉推导层';
    $('#refRevert').disabled = !this.prev;
  }
  drawWave() {
    const cv = $('#refWave'); if (!cv || !this.clip) return; const f = SL.UI.fit(cv); if (!f) return;
    const {ctx, w, h} = f, pts = SL.Clips.window(this.clip, 0, this.clip.duration, Math.max(40, Math.floor(w / 2))), el = this.audio.mediaElement, pos = this.playerReady() ? (el.currentTime / (el.duration || this.clip.duration)) : 0;
    const col = getComputedStyle(document.documentElement).getPropertyValue('--identity').trim() || '#b48fd8';
    for (let i = 0; i < pts.length; i++) { const x = i / pts.length * w, v = Math.max(1, pts[i] * h * .46); ctx.fillStyle = i / pts.length < pos ? col : 'rgba(35,32,50,.22)'; ctx.fillRect(x, h / 2 - v, Math.max(1, w / pts.length - .5), v * 2); }
    if (this.res) { const bps = this.res.tempo / 60; ctx.fillStyle = 'rgba(35,32,50,.18)'; for (let t = this.res.t0; t < this.clip.duration; t += 4 / bps) ctx.fillRect(t / this.clip.duration * w, h - 4, 1, 4); }
    ctx.fillStyle = '#232032'; ctx.fillRect(pos * w - .5, 0, 1.5, h);
    $('#refTime').textContent = `${fmtT(this.playerReady() ? el.currentTime : 0)} / ${fmtT(this.clip.duration)}`;
  }
  frame(now) { if (!this.clip || $('#refCard')?.hidden) return; const playing = this.playerReady() && !this.audio.mediaElement.paused; if (now - (this._w || 0) > (playing ? 120 : 700)) { this._w = now; this.drawWave(); } }
  /* ---------- 研究报告 / 工程文件 ---------- */
  summary() { return this.res ? {name: this.clip?.name, tempo: this.res.tempo, key: `${NAMES[this.res.key.root]} ${this.res.key.mode === 'major' ? '大调' : '小调'}`, keyConf: this.res.key.conf, duration: this.res.duration, chords: this.res.chords.filter(c => c.root >= 0).map(chordName), melody: this.res.melody.length, drums: this.res.drums.length, timbre: this.res.timbre, shares: this.res.shares, width: this.res.width, onsetRate: this.res.onsetRate, similarity: this.similarity, applied: !!this.prev, strength: this.opts.strength, targets: this.targets(), curve: this.res.curve} : null; }
  async serialize(savedClips = null) { if (!this.clip) return null; const c = this.clip, clip = savedClips?.has(c.id) ? {id: c.id, name: c.name, type: c.type} : await SL.Clips.serialize(c.id); return {clip, result: this.res, similarity: this.similarity, prev: this.prev, eq: this.eq, opts: {...this.opts}, ab: this.ab}; }
  async restore(rec) {
    if (this.audio.activeSource === 'file') this.audio.stopExternal();
    Object.assign(this, {clip: null, file: null, res: null, sim: null, similarity: null, prev: null, eq: null, monitor: null});
    if (!rec?.clip) { this.persist(); this.render(); return; }
    Object.assign(this.opts, rec.opts || {}); this.ab = rec.ab || 'sim'; this.syncControls();
    const clip = await SL.Clips.restore(rec.clip); if (!clip) return;
    this.clip = clip; this.file = new File([clip.bytes], clip.name, {type: clip.type});
    this.res = rec.result || null; this.similarity = rec.similarity || null; this.prev = rec.prev || null; this.eq = rec.eq || null; if (this.res) { this.sim = this.simulate(this.res); this.ensureBanks(); }
    this.persist(); this.render();
  }
}

const boot = () => { try { APP.reference = new Reference(); } catch (e) { console.error('Reference', e); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
