/* ============================================================
   声音实验室 · 声画对照
   每一行是一条「视觉量 ⇄ 听觉量」：同一时间轴上的两条归一化曲线（实线 = 视觉，虚线 = 声音）
   与滑动相关系数 r。颜色取主体色谱：视觉的色彩进入听觉视图，听觉的能量进入舞台光环。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp, rgba, fitCanvas} = SL;
const $ = (s, r = document) => r.querySelector(s);

const PAIRS = [
  {id: 'light', v: ['L', '明度', x => x.toFixed(2)], a: ['谱质心', (s, f) => f?.centroid ? f.centroid : 380 + s.centroidNorm * 2400, x => `${Math.round(x)} Hz`, x => clamp(Math.log(Math.max(70, x) / 70) / Math.log(8000 / 70))], dna: 'air'},
  {id: 'chroma', v: ['C', '彩度', x => x.toFixed(3)], a: ['谐波 · 声部', s => s.harmonics + s.voiceCount, x => `${Math.round(x)}`, x => clamp((x - 2) / 12)], dna: 'harmony'},
  {id: 'size', v: ['size', '尺寸', x => x.toFixed(2)], a: ['基频', s => s.rootHz, x => `${Math.round(x)} Hz`, x => clamp(1 - Math.log2(x / 110) / 3)], dna: 'pitch'},
  {id: 'inflate', v: ['inflate', '立体膨胀', x => x.toFixed(2)], a: ['饱满低频', s => s.bodyDb, x => `${x.toFixed(1)} dB`, x => clamp((x + 3) / 8)], dna: 'body'},
  {id: 'jelly', v: ['jelly', '果冻颤动', x => x.toFixed(2)], a: ['音高颤动', s => Math.abs(s.pitchBendCents), x => `${x.toFixed(0)} ct`, x => clamp(x / 60)], dna: 'bounce'},
  {id: 'x', v: ['x', '水平位置', x => x.toFixed(2)], a: ['声像', s => s.pan, x => x.toFixed(2), x => clamp(x * .5 + .5)], dna: 'space'},
  {id: 'depth', v: ['depth', '纵深距离', x => x.toFixed(2)], a: ['空气吸收', s => 18 * (1 - s.distance * .78), x => `${x.toFixed(1)} kHz`, x => clamp(1 - (x - 4) / 14)], dna: 'space'},
  {id: 'transmission', v: ['transmission', '透射', x => x.toFixed(2)], a: ['空气感', s => s.airDb, x => `${x.toFixed(1)} dB`, x => clamp((x + 7) / 12)], dna: 'air'},
  {id: 'roughness', v: ['roughness', '粗糙 / 颗粒', x => x.toFixed(2)], a: ['噪声纹理', s => s.noise, x => x.toFixed(2), x => clamp(x)], dna: 'grain'},
  {id: 'lightI', v: ['lightI', '光强', x => x.toFixed(2)], a: ['光泽分音', s => s.dna.sparkle, x => x.toFixed(2), x => clamp(x)], dna: 'sparkle'},
  {id: 'lightAz', v: ['lightAz', '光源方位', x => `${Math.round(x)}°`], a: ['高光声像', s => s.sparklePan, x => x.toFixed(2), x => clamp(x * .5 + .5)], dna: 'sparkle'},
  {id: 'breath', v: ['breath', '呼吸体量', x => x.toFixed(2)], a: ['RMS 包络', (s, f) => f ? f.rms : 0, x => x.toFixed(3), x => clamp(x * 7)], dna: 'body'},
  {id: 'turn', v: ['turn', '转动', x => x.toFixed(2)], a: ['立体宽度', s => s.dna.width, x => x.toFixed(2), x => clamp(x)], dna: 'width'},
  {id: 'memory', v: ['memory', '痕迹', x => x.toFixed(2)], a: ['回声', s => s.layers.Memory, x => x.toFixed(2), x => clamp(x)], dna: 'space'},
  {id: 'field', v: ['field', '场景感', x => x.toFixed(2)], a: ['氛围电平', s => s.ambience, x => x.toFixed(2), x => clamp(x)], dna: 'ambience'},
  {id: 'swarm', v: ['swarm', '群体运动', x => x.toFixed(2)], a: ['区域音密度', (s, f, e) => e.transport?.fieldRate() || 0, x => `${x.toFixed(1)}/s`, x => clamp(x / 3)], dna: 'motion'},
  {id: 'flowX', v: ['flowX', '画面流向', x => x.toFixed(2)], a: ['风声声像', s => s.flowX * .8, x => x.toFixed(2), x => clamp(x * .5 + .5)], dna: 'width'}
];
const N = 120;

function correlation(a, b) {
  const n = Math.min(a.length, b.length); if (n < 8) return null;
  let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; }
  if (saa < 1e-5 || sbb < 1e-5) return null;
  return sab / Math.sqrt(saa * sbb);
}

class CompareUI {
  constructor({engine, config, getFeatures, root}) {
    this.engine = engine; this.config = config; this.getFeatures = getFeatures; this.root = root; this.hist = new Map(PAIRS.map(p => [p.id, {v: [], a: []}]));
    this.last = 0; this.focus = null; this.build();
    this.scope = new SL.ScopeRenderer($('#compareScope'), engine, config);
  }
  build() {
    $('#pairGrid', this.root).innerHTML = PAIRS.map(p => `<div class="pair" data-pair="${p.id}" tabindex="0" title="${SL.VD_META[p.v[0]]?.en || ''} ⇄ ${p.a[0]} · 影响声音品质「${SL.DNA_RECIPES[p.dna].name}」">
      <div class="pair-head"><span class="pair-v"><i data-pv-chip></i>${p.v[1]}<b data-pv>—</b></span><em>⇄</em><span class="pair-a">${p.a[0]}<b data-pa>—</b></span></div>
      <canvas data-spark aria-hidden="true"></canvas><small data-pr>r —</small></div>`).join('');
    this.rows = PAIRS.map(p => {const el = $(`[data-pair="${p.id}"]`, this.root); return {p, el, chip: $('[data-pv-chip]', el), pv: $('[data-pv]', el), pa: $('[data-pa]', el), pr: $('[data-pr]', el), canvas: $('[data-spark]', el)};});
    for (const row of this.rows) {
      row.el.addEventListener('mouseenter', () => this.setFocus(row.p.id)); row.el.addEventListener('focus', () => this.setFocus(row.p.id));
      row.el.addEventListener('mouseleave', () => this.setFocus(null)); row.el.addEventListener('blur', () => this.setFocus(null));
    }
  }
  setFocus(id) { this.focus = id; document.body.dataset.pairFocus = id ? PAIRS.find(p => p.id === id).dna : ''; window.dispatchEvent(new CustomEvent('pair-focus', {detail: id ? PAIRS.find(p => p.id === id) : null})); }
  /* 研究报告用：每对映射最近 12 秒的相关系数（静止时为 null） */
  summary() { return this.rows.map(({p}) => { const h = this.hist.get(p.id); return {id: p.id, visual: p.v[1], sound: p.a[0], dna: p.dna, r: correlation(h.v, h.a), samples: h.v.length}; }); }
  update(now) {
    if (now - this.last < 100) return; this.last = now;
    const render = this.engine.renderers(), vd = render.vd, s = render.sound, f = this.getFeatures(), pal = SL.Vision.palette(this.config, render.visual);
    for (const row of this.rows) {
      const {p} = row, vRaw = vd[p.v[0]], vN = SL.Vision.vdNorm(p.v[0], vRaw), aRaw = p.a[1](s, f, this.engine), aN = p.a[3](aRaw), h = this.hist.get(p.id);
      h.v.push(vN); h.a.push(aN); if (h.v.length > N) { h.v.shift(); h.a.shift(); }
      row.pv.textContent = p.v[2](vRaw); row.pa.textContent = p.a[2](aRaw);
      row.chip.style.background = SL.Vision.lutColorAt(pal, vN);
      const r = correlation(h.v, h.a); row.pr.textContent = r === null ? 'r — 静止' : `r ${r >= 0 ? '+' : ''}${r.toFixed(2)}`;
      row.el.dataset.sync = r === null ? 'idle' : Math.abs(r) > .6 ? 'high' : Math.abs(r) > .3 ? 'mid' : 'low';
      this.spark(row, h, pal);
    }
    this.scope.render(f);
    this.drawSpace(render, pal);
  }
  spark(row, h, pal) {
    const ctx = row.canvas.getContext('2d'), {w, ht} = (() => { const r = fitCanvas(row.canvas, ctx, 1.5); return {w: r.w, ht: r.h}; })();
    ctx.clearRect(0, 0, w, ht);
    const line = (arr, color, dash) => { ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.setLineDash(dash); ctx.beginPath(); arr.forEach((v, i) => { const x = (i + N - arr.length) / (N - 1) * w, y = ht - 2 - v * (ht - 4); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.setLineDash([]); };
    line(h.v, rgba(pal.identity, .95), []); line(h.a, rgba(pal.deep, .75), [3, 2]);
  }
  /* 俯视空间图：听者在下方，主体的左右 / 纵深 / 高度，房间尺度与混响半径 */
  drawSpace(render, pal) {
    const canvas = $('#spaceMap', this.root); if (!canvas || !canvas.offsetParent) return;
    const ctx = canvas.getContext('2d'), {w, h} = fitCanvas(canvas, ctx, 1.5), c = this.config, s = render.sound, vd = render.vd;
    ctx.clearRect(0, 0, w, h);
    const room = .55 + c.space.roomSize * .45, rw = w * .86 * room, rh = h * .82 * room, rx = (w - rw) / 2, ry = h - 14 - rh;
    ctx.strokeStyle = 'rgba(28,41,41,.14)'; ctx.setLineDash([2, 3]); ctx.strokeRect(rx, ry, rw, rh); ctx.setLineDash([]);
    const lx = w / 2, ly = h - 10;
    const ox = lx + s.pan * rw * .42, oy = ly - 14 - vd.depth * (rh - 22), size = 5 + vd.size * 7;
    const rev = s.reverb;
    ctx.fillStyle = rgba(pal.identity, .08 + rev * .12); ctx.beginPath(); ctx.arc(ox, oy, size + rev * 34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(pal.deep, .25); ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(ox, oy); ctx.stroke();
    const g = ctx.createRadialGradient(ox - size * .3, oy - size * .3, 1, ox, oy, size); g.addColorStop(0, pal.light); g.addColorStop(1, pal.identity);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ox, oy, size, 0, Math.PI * 2); ctx.fill();
    const la = c.light.azimuth * Math.PI / 180; ctx.strokeStyle = 'rgba(213,163,126,.8)'; ctx.beginPath(); ctx.moveTo(ox + Math.sin(la) * 24, oy - Math.cos(la) * 24 * .6); ctx.lineTo(ox + Math.sin(la) * 12, oy - Math.cos(la) * 12 * .6); ctx.stroke();
    ctx.fillStyle = '#1c2929'; ctx.beginPath(); ctx.arc(lx, ly, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(lx - 7, ly - 1, 3, 3); ctx.fillRect(lx + 4, ly - 1, 3, 3);
    ctx.fillStyle = 'rgba(28,41,41,.55)'; ctx.font = '8px monospace'; ctx.textAlign = 'left';
    ctx.fillText(`距离 ${(1.05 + s.distance * 6.5).toFixed(1)} m · 混响 ${Math.round(rev * 100)}%`, 6, 10);
    ctx.fillText(`高度 ${(-s.elevation).toFixed(2)} · 声像 ${s.pan.toFixed(2)}`, 6, 20);
    ctx.textAlign = 'center'; ctx.fillText('听者', lx, h - 1);
  }
}

Object.assign(SL, {CompareUI, COMPARE_PAIRS: PAIRS});
})();
