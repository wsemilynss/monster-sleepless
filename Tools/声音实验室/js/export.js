/* ============================================================
   声音实验室 · 打包导出
   · ZIP（存储模式，UTF-8 文件名）· 24-bit WAV · 标准 MIDI 文件（Type 1, 480 PPQ）
   分轨包可直接拖入 Logic Pro / GarageBand / Ableton 等软件，所有分轨从同一时刻开始、长度一致。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const enc = new TextEncoder();

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function dosTime(d = new Date()) {
  return {time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()};
}
/* files: [{name, data: Uint8Array | string}] */
function zip(files) {
  const parts = [], central = [], {time, date} = dosTime();
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], {type: 'application/zip'});
}

/* chunks: [[L, R], …] Float32；24-bit PCM 立体声 */
function wav24(chunks, frames, sampleRate) {
  const bytes = new Uint8Array(44 + frames * 6), v = new DataView(bytes.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + frames * 6, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 6, true); v.setUint16(32, 6, true); v.setUint16(34, 24, true); str(36, 'data'); v.setUint32(40, frames * 6, true);
  let o = 44, written = 0;
  const put = x => { const s = Math.max(-8388608, Math.min(8388607, Math.round(Math.max(-1, Math.min(1, x)) * 8388607))); bytes[o] = s & 255; bytes[o + 1] = (s >> 8) & 255; bytes[o + 2] = (s >> 16) & 255; o += 3; };
  for (const [l, r] of chunks) for (let i = 0; i < l.length && written < frames; i++, written++) { put(l[i]); put(r[i]); }
  return bytes;
}
function peakOf(chunks) { let p = 0; for (const [l, r] of chunks) for (let i = 0; i < l.length; i++) { const a = Math.abs(l[i]), b = Math.abs(r[i]); if (a > p) p = a; if (b > p) p = b; } return p; }

/* ---------- MIDI ---------- */
const vlq = n => { n = Math.max(0, Math.round(n)); const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
const chunk = (id, data) => { const len = data.length; return [...id].map(c => c.charCodeAt(0)).concat([(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255], data); };
const meta = (type, bytes) => [0xff, type, ...vlq(bytes.length), ...bytes];
/* tracks: [{name, program, drum, notes: [{beat, len, m, v}]}] */
function midi({bpm, sig = 4, name = '声音实验室', tracks}) {
  const PPQ = 480, us = Math.round(60000000 / bpm);
  const head = chunk('MThd', [0, 1, 0, tracks.length + 1, (PPQ >> 8) & 255, PPQ & 255]);
  const tempo = chunk('MTrk', [0, ...meta(3, [...enc.encode(name)]), 0, ...meta(0x51, [(us >> 16) & 255, (us >> 8) & 255, us & 255]), 0, ...meta(0x58, [sig, 2, 24, 8]), 0, 0xff, 0x2f, 0]);
  let ch = 0;
  const body = tracks.map(t => {
    const c = t.drum ? 9 : (ch === 9 ? ++ch : ch) % 16; if (!t.drum) ch++;
    const ev = [];
    for (const n of t.notes) {
      const note = Math.max(0, Math.min(127, Math.round(n.m))), vel = Math.max(1, Math.min(127, Math.round((n.v ?? .8) * 127)));
      const on = Math.round(n.beat * PPQ), off = Math.max(on + 1, Math.round((n.beat + n.len) * PPQ));
      ev.push([on, 1, [0x90 | c, note, vel]], [off, 0, [0x80 | c, note, 0]]);
    }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const data = [0, ...meta(3, [...enc.encode(t.name)])];
    if (!t.drum) data.push(0, 0xc0 | c, Math.max(0, Math.min(127, t.program || 0)));
    let last = 0;
    for (const [tick, , bytes] of ev) { data.push(...vlq(tick - last), ...bytes); last = tick; }
    data.push(0, 0xff, 0x2f, 0);
    return chunk('MTrk', data);
  });
  return new Uint8Array([...head, ...tempo, ...body.flat()]);
}
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const safe = s => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 60);
SL.Pack = {zip, wav24, peakOf, midi, crc32, download, safe};
})();
