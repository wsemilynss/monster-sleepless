/* ============================================================
   声音实验室 · 钢琴卷帘
   · 单击空白添加音符（拖动设定长度）；拖动音符移动；拖右缘改时值；双击 / 右键删除；Shift 多选
   · 底部力度栏可拖动；滚轮上下 = 音高，Shift + 滚轮 = 时间，Ctrl + 滚轮 = 缩放
   · 由视觉推导的音阶在行上高亮；东方五声以音分保存（三分损益），偏离半音处标注 ¢
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp} = SL;
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const BLACK = [1, 3, 6, 8, 10];
const KEYW = 46, VELH = 42, RULER = 16;

class PianoRoll {
  constructor(canvas, host) {
    this.canvas = canvas; this.host = host; this.ppb = 56; this.offset = 0; this.top = 84; this.rowH = 12; this.grid = .25; this.sel = new Set(); this.drag = null; this.lastLen = .5;
    canvas.tabIndex = 0;
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e)); canvas.addEventListener('pointercancel', e => this.up(e));
    canvas.addEventListener('dblclick', e => { const h = this.hit(e); if (h?.note) { this.remove([h.note]); } });
    canvas.addEventListener('contextmenu', e => { e.preventDefault(); const h = this.hit(e); if (h?.note) this.remove([h.note]); });
    canvas.addEventListener('wheel', e => this.wheel(e), {passive: false});
    canvas.addEventListener('keydown', e => this.key(e));
  }
  get region() { return this.host.getRegion(); }
  get track() { return this.host.getTrack(); }
  get drum() { return this.track && SL.Instruments.isDrum(this.track.inst); }
  focusNotes() {
    const r = this.region; if (!r) return;
    const ms = r.notes.map(n => n.m); if (!ms.length) { this.top = this.drum ? 54 : 79; return; }
    const hi = Math.max(...ms), lo = Math.min(...ms), rows = this.rows();
    this.top = Math.round(Math.min(108, Math.max(hi + 3, lo + rows - 3)));
    this.offset = 0;
  }
  rows() { return Math.floor((this.canvas.clientHeight - VELH - RULER) / this.rowH); }
  xOf(b) { return KEYW + (b - this.offset) * this.ppb; }
  bOf(x) { return (x - KEYW) / this.ppb + this.offset; }
  yOf(m) { return RULER + (this.top - Math.round(m)) * this.rowH; }
  mOf(y) { return this.top - Math.floor((y - RULER) / this.rowH); }
  snap(b, mode = 'round') { const g = this.grid; return Math[mode](b / g) * g; }
  local(e) { const r = this.canvas.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; }
  hit(e) {
    const {x, y} = this.local(e), r = this.region; if (!r) return null;
    if (x < KEYW) return {key: this.mOf(y)};
    if (y > this.canvas.clientHeight - VELH) return {vel: true, x};
    if (y < RULER) return {ruler: true, b: this.bOf(x)};
    for (let i = r.notes.length - 1; i >= 0; i--) {
      const n = r.notes[i], x0 = this.xOf(n.t), x1 = this.xOf(n.t + n.d), y0 = this.yOf(n.m);
      if (x >= x0 && x <= x1 && y >= y0 && y < y0 + this.rowH) return {note: n, edge: x > x1 - Math.min(7, (x1 - x0) / 3)};
    }
    return {empty: true, b: this.bOf(x), m: this.mOf(y)};
  }
  down(e) {
    const r = this.region; if (!r) return; this.canvas.focus({preventScroll: true});
    const h = this.hit(e); if (!h || e.button === 2) return;
    this.canvas.setPointerCapture(e.pointerId);
    if (h.key != null) { this.host.audition(h.key, .85); this.drag = {kind: 'key', last: h.key}; return; }
    if (h.ruler) { this.host.locate?.(r.start + clamp(h.b, 0, r.len)); return; }
    if (h.vel) { this.host.beforeEdit?.(); this.drag = {kind: 'vel'}; this.velAt(this.local(e)); return; }
    const p = this.local(e);
    this.host.beforeEdit?.();
    if (h.note) {
      if (e.shiftKey) { this.sel.has(h.note) ? this.sel.delete(h.note) : this.sel.add(h.note); }
      else if (!this.sel.has(h.note)) { this.sel = new Set([h.note]); }
      if (e.altKey && !h.edge) { const copies = [...this.sel].map(n => ({...n})); r.notes.push(...copies); this.sel = new Set(copies); }
      const notes = [...this.sel];
      this.drag = {kind: h.edge ? 'len' : 'move', x: p.x, y: p.y, notes, orig: notes.map(n => ({t: n.t, d: n.d, m: n.m})), anchor: h.note};
      if (!h.edge) this.host.audition(h.note.m, h.note.v);
    } else {
      const t = clamp(this.snap(h.b, 'floor'), 0, Math.max(0, r.len - this.grid)), n = {t, d: this.drum ? this.grid : this.lastLen, m: h.m, v: .8};
      if (this.drum && !SL.Instruments.pieceName(this.track.inst, h.m)) return;
      r.notes.push(n); this.sel = new Set([n]); this.host.audition(n.m, n.v);
      this.drag = {kind: 'len', x: p.x, y: p.y, notes: [n], orig: [{t: n.t, d: n.d, m: n.m}], anchor: n, fresh: true};
    }
    this.draw(); this.host.onEdit(false);
  }
  move(e) {
    const d = this.drag; if (!d) { const h = this.hit(e); this.canvas.style.cursor = h?.note ? (h.edge ? 'ew-resize' : 'grab') : h?.key != null ? 'pointer' : h?.vel ? 'ns-resize' : 'crosshair'; return; }
    const p = this.local(e), r = this.region;
    d.changed = true;
    if (d.kind === 'key') { const m = this.mOf(p.y); if (m !== d.last) { d.last = m; this.host.audition(m, .7); } return; }
    if (d.kind === 'vel') { this.velAt(p); return; }
    const db = (p.x - d.x) / this.ppb, dm = Math.round((d.y - p.y) / this.rowH);
    if (d.kind === 'move') {
      const shift = e.altKey && !d.fresh ? db : this.snap(db);
      let pitchChanged = false;
      d.notes.forEach((n, i) => { const o = d.orig[i], m = clamp(o.m + (this.drum ? 0 : dm), 12, 120); if (m !== n.m) pitchChanged = true; n.t = clamp(o.t + shift, 0, Math.max(0, r.len - .0625)); n.m = this.drum ? clamp(o.m + dm, 35, 60) : m; });
      if (pitchChanged || (this.drum && dm !== d.lastDm)) { d.lastDm = dm; this.host.audition(d.anchor.m, d.anchor.v); }
    } else {
      d.notes.forEach((n, i) => { const o = d.orig[i], end = this.snap(o.t + o.d + db); n.d = clamp(end - n.t, this.grid / (e.altKey ? 4 : 1), r.len - n.t); });
      if (!this.drum) this.lastLen = d.anchor.d;
    }
    this.draw();
  }
  up(e) { if (!this.drag) return; const was = this.drag; this.drag = null; if (was.kind === 'key') return; if (!was.changed && !was.fresh && (was.kind === 'move' || was.kind === 'len') && !e.altKey) { this.host.cancelEdit?.(); return; } this.host.onEdit(true); }
  velAt(p) {
    const r = this.region, b = this.bOf(p.x), v = clamp(1 - (p.y - (this.canvas.clientHeight - VELH) - 4) / (VELH - 8), .05, 1);
    let best = null, bd = 1e9; for (const n of r.notes) { const dd = Math.abs(n.t - b); if (dd < bd && dd < .5) { bd = dd; best = n; } }
    const targets = best && this.sel.has(best) ? [...this.sel] : best ? [best] : [];
    for (const n of targets) n.v = v;
    this.draw();
  }
  remove(list) { const r = this.region; if (!r) return; this.host.beforeEdit?.(); r.notes = r.notes.filter(n => !list.includes(n)); list.forEach(n => this.sel.delete(n)); this.draw(); this.host.onEdit(true); }
  wheel(e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const {x} = this.local(e), b = this.bOf(x); this.ppb = clamp(this.ppb * (e.deltaY > 0 ? .88 : 1.14), 14, 240); this.offset = Math.max(0, b - (x - KEYW) / this.ppb); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.offset = Math.max(0, this.offset + (e.deltaX || e.deltaY) / this.ppb);
    else this.top = clamp(this.top - Math.sign(e.deltaY) * 2, 24, 120);
    this.draw();
  }
  key(e) {
    const r = this.region; if (!r) return;
    const sel = [...this.sel];
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); e.stopPropagation(); this.remove(sel); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); this.sel = new Set(r.notes); this.draw(); return; }
    const dm = {ArrowUp: e.shiftKey ? 12 : 1, ArrowDown: e.shiftKey ? -12 : -1}[e.key], dt = {ArrowLeft: -this.grid, ArrowRight: this.grid}[e.key];
    if ((dm || dt) && sel.length) {
      e.preventDefault(); e.stopPropagation(); this.host.beforeEdit?.();
      for (const n of sel) { if (dm) n.m = clamp(n.m + dm, 12, 120); if (dt) n.t = clamp(n.t + dt, 0, r.len - .0625); }
      if (dm) this.host.audition(sel[0].m, sel[0].v);
      this.draw(); this.host.onEdit(true);
    }
  }
  /* 量化 / 移调（工具栏调用） */
  quantize() { const r = this.region; if (!r) return; this.host.beforeEdit?.(); const list = this.sel.size ? [...this.sel] : r.notes; for (const n of list) { n.t = this.snap(n.t); n.d = Math.max(this.grid, this.snap(n.d)); } this.draw(); this.host.onEdit(true); }
  transpose(st) { const r = this.region; if (!r || this.drum) return; this.host.beforeEdit?.(); const list = this.sel.size ? [...this.sel] : r.notes; for (const n of list) n.m = clamp(n.m + st, 12, 120); this.draw(); this.host.onEdit(true); }
  draw(pos = null) {
    const f = SL.UI.fit(this.canvas); if (!f) return; const {ctx, w, h} = f, r = this.region, tr = this.track;
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(0, 0, w, h);
    if (!r) { ctx.fillStyle = 'rgba(35,32,50,.45)'; ctx.font = '12px system-ui'; ctx.textAlign = 'center'; ctx.fillText('双击编曲区里的片段（或在乐器轨上双击空白新建片段），在这里编辑音符。', w / 2, h / 2); ctx.textAlign = 'left'; return; }
    const color = tr?.color || '#b48fd8', scale = this.host.scaleInfo(), rows = this.rows() + 1, gh = h - VELH;
    for (let i = 0; i < rows; i++) {
      const m = this.top - i, y = RULER + i * this.rowH, pc = ((m % 12) + 12) % 12;
      const inScale = scale?.pcs?.some(s => { const d = (((s - pc) % 12) + 12) % 12; return d < .5 || d > 11.5; });
      ctx.fillStyle = this.drum ? (SL.Instruments.pieceName(tr.inst, m) ? 'rgba(255,255,255,.5)' : 'rgba(35,32,50,.05)') : BLACK.includes(pc) ? 'rgba(35,32,50,.055)' : 'rgba(255,255,255,.35)';
      ctx.fillRect(KEYW, y, w - KEYW, this.rowH);
      if (inScale && !this.drum) { ctx.fillStyle = SL.rgba(color, .1); ctx.fillRect(KEYW, y, w - KEYW, this.rowH); }
      if (pc === 0) { ctx.fillStyle = 'rgba(35,32,50,.12)'; ctx.fillRect(KEYW, y + this.rowH - 1, w - KEYW, 1); }
    }
    const b0 = Math.floor(this.offset), b1 = Math.ceil(this.bOf(w));
    for (let b = b0; b <= b1; b += this.grid) {
      const x = Math.round(this.xOf(b)) + .5, bar = Math.abs(b % 4) < 1e-6, beat = Math.abs(b % 1) < 1e-6;
      if (this.ppb * this.grid < 6 && !beat) continue;
      ctx.fillStyle = bar ? 'rgba(35,32,50,.22)' : beat ? 'rgba(35,32,50,.1)' : 'rgba(35,32,50,.045)'; ctx.fillRect(x, RULER, 1, gh - RULER);
      if (bar) { ctx.fillStyle = 'rgba(35,32,50,.55)'; ctx.font = '600 9px ui-monospace, monospace'; ctx.fillText(String(Math.floor((r.start + b) / 4) + 1), x + 3, 11); }
    }
    const endX = this.xOf(r.len); if (endX < w) { ctx.fillStyle = 'rgba(35,32,50,.08)'; ctx.fillRect(endX, RULER, w - endX, gh - RULER); ctx.fillStyle = color; ctx.fillRect(endX - 1, RULER, 2, gh - RULER); }
    for (const n of r.notes) {
      const x0 = this.xOf(n.t), x1 = this.xOf(n.t + n.d), y = this.yOf(n.m); if (x1 < KEYW || x0 > w || y < RULER - this.rowH || y > gh) continue;
      const sel = this.sel.has(n);
      ctx.fillStyle = SL.rgba(color, .35 + n.v * .6); ctx.strokeStyle = sel ? '#232032' : SL.rgba(color, 1); ctx.lineWidth = sel ? 1.6 : 1;
      const rx = Math.max(KEYW, x0), rw = Math.max(3, x1 - rx - 1);
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(rx, y + 1, rw, this.rowH - 2, 3) : ctx.rect(rx, y + 1, rw, this.rowH - 2); ctx.fill(); ctx.stroke();
      const cents = Math.round((n.m - Math.round(n.m)) * 100);
      if (Math.abs(cents) >= 2 && rw > 22) { ctx.fillStyle = '#232032'; ctx.font = '8px ui-monospace, monospace'; ctx.fillText(`${cents > 0 ? '+' : ''}${cents}¢`, rx + 3, y + this.rowH - 3); }
    }
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(0, 0, KEYW, gh);
    for (let i = 0; i < rows; i++) {
      const m = this.top - i, y = RULER + i * this.rowH, pc = ((m % 12) + 12) % 12;
      if (this.drum) { const nm = SL.Instruments.pieceName(tr.inst, m); if (nm) { ctx.fillStyle = 'rgba(35,32,50,.75)'; ctx.font = '9.5px system-ui'; ctx.fillText(nm, 4, y + this.rowH - 2.5); } continue; }
      ctx.fillStyle = BLACK.includes(pc) ? '#3a3647' : '#fff'; ctx.fillRect(BLACK.includes(pc) ? 0 : 0, y, BLACK.includes(pc) ? KEYW * .62 : KEYW, this.rowH - .5);
      if (pc === 0) { ctx.fillStyle = 'rgba(35,32,50,.6)'; ctx.font = '600 8.5px ui-monospace, monospace'; ctx.fillText(`C${Math.floor(m / 12) - 1}`, KEYW - 22, y + this.rowH - 2.5); }
    }
    ctx.fillStyle = 'rgba(35,32,50,.12)'; ctx.fillRect(KEYW - 1, 0, 1, h);
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(KEYW, 0, w - KEYW, RULER); ctx.fillRect(0, 0, KEYW, RULER);
    for (let b = Math.ceil(this.offset / 4) * 4; b <= b1; b += 4) { const x = this.xOf(b); ctx.fillStyle = 'rgba(35,32,50,.55)'; ctx.font = '600 9px ui-monospace, monospace'; ctx.fillText(String(Math.floor((r.start + b) / 4) + 1), x + 3, 11); }
    ctx.fillStyle = 'rgba(248,246,250,.95)'; ctx.fillRect(0, gh, w, VELH); ctx.fillStyle = 'rgba(35,32,50,.1)'; ctx.fillRect(0, gh, w, 1);
    ctx.fillStyle = 'rgba(35,32,50,.45)'; ctx.font = '600 8.5px ui-monospace, monospace'; ctx.fillText('VEL', 6, gh + 14); ctx.fillText('力度', 6, gh + 28);
    for (const n of r.notes) { const x = this.xOf(n.t); if (x < KEYW || x > w) continue; const hh = (VELH - 8) * n.v; ctx.fillStyle = this.sel.has(n) ? '#232032' : SL.rgba(color, .85); ctx.fillRect(x, h - 4 - hh, 3, hh); ctx.beginPath(); ctx.arc(x + 1.5, h - 4 - hh, 2.6, 0, Math.PI * 2); ctx.fill(); }
    if (pos != null && pos >= r.start && pos <= r.start + r.len) { const x = this.xOf(pos - r.start); ctx.fillStyle = '#e46a5a'; ctx.fillRect(x, 0, 1.5, h); }
    if (scale?.label) { ctx.fillStyle = SL.rgba(color, .9); ctx.font = '600 9px system-ui'; ctx.textAlign = 'right'; ctx.fillText(scale.label, w - 8, 11); ctx.textAlign = 'left'; }
  }
}
SL.PianoRoll = PianoRoll;
SL.noteName = m => `${NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
})();
