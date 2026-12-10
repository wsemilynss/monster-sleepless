/* ============================================================
   声音实验室 · 本地素材库
   · Assets：IndexedDB 保存导入的原始文件（外部音频轨 / 参考音频 / 背景图与视频），刷新页面后仍可复原；
     只存在本机浏览器，不上传。
   · Clips：音频片段 = 原始字节 + 解码后的 AudioBuffer + 波形峰值（100 点 / 秒，用于片段缩略波形）。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const DB = 'living-sound-assets', STORE = 'assets';
let dbp = null;
const open = () => dbp ||= new Promise((resolve, reject) => {
  if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE, {keyPath: 'id'});
  req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
});
const tx = async (mode, fn) => { const db = await open(); return new Promise((resolve, reject) => { const t = db.transaction(STORE, mode), r = fn(t.objectStore(STORE)); t.oncomplete = () => resolve(r?.result); t.onerror = () => reject(t.error); }); };
const Assets = {
  put: rec => tx('readwrite', s => s.put({...rec, savedAt: Date.now()})).catch(() => null),
  get: id => tx('readonly', s => s.get(id)).catch(() => null),
  del: id => tx('readwrite', s => s.delete(id)).catch(() => null)
};
const uid = p => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
function toDataUrl(bytes, type = 'application/octet-stream') {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(new Blob([bytes], {type})); });
}
async function fromDataUrl(url) { const res = await fetch(url); return res.arrayBuffer(); }

/* ---------- 音频片段 ---------- */
const clips = new Map(), pending = new Map();
let decoder = null;
function decodeCtx() {
  const live = window.SoundLab?.audio?.ctx; if (live) return live;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  return decoder ||= new OAC(2, 1, 48000);
}
function peaksOf(buffer, perSecond = 100) {
  const n = Math.max(1, Math.ceil(buffer.duration * perSecond)), out = new Float32Array(n), chs = [...Array(buffer.numberOfChannels)].map((_, i) => buffer.getChannelData(i)), step = buffer.length / n;
  for (let i = 0; i < n; i++) { let m = 0; const a = Math.floor(i * step), b = Math.min(buffer.length, Math.floor((i + 1) * step)); for (const d of chs) for (let j = a; j < b; j += 4) { const v = Math.abs(d[j]); if (v > m) m = v; } out[i] = m; }
  return out;
}
async function register({id = uid('clip'), name = '音频', type = 'audio/*', bytes}, persist = true) {
  const buffer = await decodeCtx().decodeAudioData(bytes.slice(0));
  const clip = {id, name, type, bytes, buffer, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, peaks: peaksOf(buffer)};
  clips.set(id, clip);
  if (persist) Assets.put({id, kind: 'clip', name, type, bytes});
  window.dispatchEvent(new CustomEvent('clip-ready', {detail: {id}}));
  return clip;
}
const Clips = {
  get: id => clips.get(id) || null,
  async add(file, name = file.name) { return register({name: name || '音频', type: file.type || 'audio/*', bytes: await file.arrayBuffer()}); },
  /* 按 id 取回：内存 → IndexedDB；并发请求共享同一次解码 */
  ensure(id) {
    if (!id) return Promise.resolve(null);
    if (clips.has(id)) return Promise.resolve(clips.get(id));
    if (pending.has(id)) return pending.get(id);
    const p = Assets.get(id).then(rec => rec?.bytes ? register({id, name: rec.name, type: rec.type, bytes: rec.bytes}, false) : null).catch(() => null).finally(() => pending.delete(id));
    pending.set(id, p); return p;
  },
  async serialize(id) { const c = clips.get(id) || await Clips.ensure(id); return c ? {id: c.id, name: c.name, type: c.type, data: await toDataUrl(c.bytes, c.type)} : null; },
  async restore(rec) { if (!rec) return null; if (clips.has(rec.id)) return clips.get(rec.id); if (!rec.data) return Clips.ensure(rec.id); return register({id: rec.id, name: rec.name, type: rec.type, bytes: await fromDataUrl(rec.data)}); },
  /* 片段可见部分的波形（0–1，n 个点） */
  window(clip, offset, seconds, n = 120) {
    const out = new Float32Array(n); if (!clip) return out;
    const pk = clip.peaks, ps = pk.length / clip.duration;
    for (let i = 0; i < n; i++) {
      const a = Math.floor((offset + seconds * i / n) * ps), b = Math.max(a + 1, Math.floor((offset + seconds * (i + 1) / n) * ps));
      let m = 0; for (let j = Math.max(0, a); j < Math.min(pk.length, b); j++) if (pk[j] > m) m = pk[j];
      out[i] = m;
    }
    return out;
  },
  peaksOf
};

SL.Assets = Assets; SL.Clips = Clips; SL.uid = uid; SL.toDataUrl = toDataUrl; SL.fromDataUrl = fromDataUrl;
})();
