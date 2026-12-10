/* ============================================================
   声音实验室 · 项目综合研究报告（研究 → 实验检查器 → 报告）
   汇总当前项目的数据：视觉对象与材质、色彩、声音基因、跨感官映射相关、节拍与生命过程、分轨编曲、
   背景识别、参考音频识别与模拟相似度、交互事件、试次与体验评价。
   · 生命感设计分析：七个维度（与体验评价同名）各给出「设计指数」——由当前参数按公开公式估计，
     并与参与者的 1–7 评分分开呈现；不合成单一的「生命指数」。
   · 评价与建议：按规则从数据生成，每条建议都写明依据与可操作的调整。
   · 导出：独立的可视化 HTML（内联 SVG 图表与舞台截图，可打印为 PDF）与 JSON 数据。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL, APP = window.SoundLab;
if (!APP) return;
const {clamp, escapeHtml: esc, MATERIALS, SCENES, CONDITIONS, CHORDS} = SL;
const $ = (s, r = document) => r.querySelector(s);
const pct = v => `${Math.round(clamp(v) * 100)}`;
const NOTE = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

const DIMS = [
  {id: 'aliveness', name: '持续存在与生命感', en: 'ALIVENESS'},
  {id: 'causality', name: '因果与回应', en: 'CAUSALITY'},
  {id: 'continuity', name: '状态连续性', en: 'CONTINUITY'},
  {id: 'autonomy', name: '自主而非随机', en: 'AUTONOMY'},
  {id: 'musicality', name: '音乐组织', en: 'MUSICALITY'},
  {id: 'material', name: '声画材料一致', en: 'MATERIAL'},
  {id: 'memory', name: '历史与记忆感', en: 'MEMORY'}
];
const grade = v => v >= .75 ? ['强', 'hi'] : v >= .55 ? ['中', 'mid'] : ['待加强', 'lo'];

/* ---------- 数据汇总 ---------- */
function collect() {
  const A = APP, c = A.config, R = A.engine.renderers(), s = R.sound, dna = R.dna, vd = R.vd, arr = A.arranger, st = A.store, phys = SL.Vision.physOf(c);
  const events = st.events, byTrack = {input: 0, state: 0, visual: 0, sound: 0}; for (const e of events) byTrack[e.track] = (byTrack[e.track] || 0) + 1;
  const touches = events.filter(e => e.track === 'input' && /touch|release|drag_end/.test(e.type)).length;
  const late = events.filter(e => e.track === 'sound' && Number.isFinite(e.payload?.lateMs)).map(e => e.payload.lateMs);
  const t1 = A.engine.time, hist = Array.from({length: 30}, (_, i) => ({t: i, input: 0, sound: 0, visual: 0, state: 0}));
  for (const e of events) { const k = Math.floor((e.engineTime - (t1 - 120)) / 4); if (k >= 0 && k < 30) hist[k][e.track] = (hist[k][e.track] || 0) + 1; }
  const sc = arr?.scale(), pcs = new Set((sc?.degrees || []).map(d => ((Math.round(sc.root + d) % 12) + 12) % 12));
  const tracks = (arr?.p.tracks || []).map(t => {
    const audio = t.kind === 'audio', notes = audio ? [] : t.regions.flatMap(r => r.notes.filter(n => n.t < r.len).map(n => ({...n, b: r.start + n.t})));
    const pitched = notes.filter(() => !SL.Instruments.isDrum(t.inst)), inScale = pitched.length ? pitched.filter(n => pcs.has(((Math.round(n.m) % 12) + 12) % 12)).length / pitched.length : null;
    const span = t.regions.reduce((m, r) => Math.max(m, r.start + r.len), 0), clip = audio ? SL.Clips.get(t.regions[0]?.clip) : null;
    return {id: t.id, name: t.name, kind: audio ? '外部音频' : SL.Instruments.BY_ID[t.inst]?.name || t.inst, role: t.role, group: t.group, mute: t.mute, solo: t.solo, notes, count: notes.length, inScale, drum: !audio && SL.Instruments.isDrum(t.inst),
      range: pitched.length ? [Math.min(...pitched.map(n => n.m)), Math.max(...pitched.map(n => n.m))] : null, density: span ? notes.length / (span / 4) : 0, span, color: t.color, clip: clip ? {name: clip.name, duration: clip.duration} : null, profile: t.profile?.label || null};
  });
  const pitchedAll = tracks.filter(t => t.inScale != null), inScaleAvg = pitchedAll.length ? pitchedAll.reduce((a, t) => a + t.inScale * t.count, 0) / Math.max(1, pitchedAll.reduce((a, t) => a + t.count, 0)) : null;
  const pairs = A.compare?.summary?.() || [], rs = pairs.filter(p => p.r != null), rAvg = rs.length ? rs.reduce((a, p) => a + Math.abs(p.r), 0) / rs.length : null;
  const responses = st.responses, ratingAvg = {}; for (const d of DIMS) { const v = responses.map(r => r.ratings?.[d.id]).filter(Number.isFinite); ratingAvg[d.id] = v.length ? {mean: v.reduce((a, b) => a + b, 0) / v.length, n: v.length} : null; }
  const ref = A.reference?.summary?.() || null, bg = A.backdrop?.active ? {name: A.backdrop.name, kind: A.backdrop.kind, analysis: A.backdrop.analysis, chords: A.backdrop.progression(), opts: {...A.backdrop.opts}} : null;
  const imp = A.importer.active ? {name: A.importer.meta?.name, kind: A.importer.meta?.kind, features: A.engine.imported?.features ? {objectness: A.engine.imported.features.objectness, fieldness: A.engine.imported.features.fieldness, swarm: A.engine.imported.features.swarm, motion: A.engine.imported.features.motion} : null} : null;
  const pal = SL.Vision.palette(c, R.visual);
  /* 七个设计指数：公式公开、可复核 */
  const rhythmBio = {heart: 1, breath: 1, pulse: .95, gait: .85, tide: .8, fire: .85, swarm: .9, kuramoto: .9, oscillator: .45, music: .6}[c.rhythm] ?? .6;
  const noiseFit = c.noiseModel === 'ou' ? clamp(1 - Math.abs(c.noiseLevel - .25) * 1.6) : c.noiseModel === 'white' ? .5 : .25;
  const intensity = {quiet: .7, natural: 1, vivid: .85, static: .2}[c.intensity] ?? .8;
  const cond = {shared: 1, onset: .65, lag: clamp(1 - Math.abs(c.soaMs) / 600) * .8, independent: .2, visual: .3, audio: .3}[c.condition] ?? .5;
  const mapNormal = Object.values(c.mappings).filter(m => m === 'normal').length / Object.keys(c.mappings).length;
  const memMode = {transform: 1, repeat: .7, random: .35, none: 0}[c.memoryMode] ?? .5;
  const dynRhythm = ['swarm', 'kuramoto', 'fire'].includes(c.rhythm) ? 1 : c.rhythm === 'oscillator' ? .3 : .6;
  const autoVoice = c.voice === 'auto' ? 1 : .6, modelMatch = s.model === SL.PHYS[c.material]?.model || c.transparency > .6 ? 1 : .7;
  const hasArr = tracks.some(t => t.count > 0 || t.clip) ? 1 : 0, refSim = ref?.similarity ? (ref.similarity.harmony + ref.similarity.melody + ref.similarity.timbre + ref.similarity.rhythm + ref.similarity.brightness) / 5 : null;
  const idx = {
    aliveness: {v: .45 * rhythmBio + .35 * noiseFit + .2 * intensity, basis: `节拍源「${SL.RHYTHM_SOURCES[c.rhythm]?.name}」生物性 ${rhythmBio.toFixed(2)} × .45 + 扰动 ${c.noiseModel.toUpperCase()} ${c.noiseLevel.toFixed(2)} 适配 ${noiseFit.toFixed(2)} × .35 + 表现强度 ${intensity.toFixed(2)} × .2`},
    causality: {v: .35 * cond + .15 * (c.response === 'immediate' ? 1 : .8) + .25 * mapNormal + .25 * (rAvg ?? .5), basis: `条件 ${CONDITIONS[c.condition].code} ${cond.toFixed(2)} × .35 + 回应 ${c.response === 'immediate' ? '即时' : '对齐下一拍'} × .15 + 一致映射占比 ${mapNormal.toFixed(2)} × .25 + 声画平均 |r| ${rAvg == null ? '未采样（按 .5）' : rAvg.toFixed(2)} × .25`},
    continuity: {v: .5 * c.linkStrength + .25 * (c.synth.lfoSync !== 'free' ? 1 : .55) + .25 * clamp(c.synth.glide * 3), basis: `跟随视觉 ${c.linkStrength.toFixed(2)} × .5 + LFO ${c.synth.lfoSync === 'free' ? '自由' : '与画面同步'} × .25 + 滑音 ${c.synth.glide.toFixed(2)} × .25`},
    autonomy: {v: .4 * (c.noiseModel === 'ou' ? 1 : c.noiseModel === 'white' ? .4 : .2) + .35 * memMode + .25 * dynRhythm, basis: `扰动模型 ${c.noiseModel.toUpperCase()} × .4 + 记忆召回「${c.memoryMode}」${memMode.toFixed(2)} × .35 + 节拍动力学 ${dynRhythm.toFixed(2)} × .25`},
    musicality: {v: .3 * hasArr + .35 * (inScaleAvg ?? .5) + .2 * dna.final.harmony + .15 * (refSim ?? .6), basis: `编曲轨 ${hasArr ? '有' : '无'} × .3 + 调内音比例 ${inScaleAvg == null ? '无音符（按 .5）' : inScaleAvg.toFixed(2)} × .35 + 和声基因 ${dna.final.harmony.toFixed(2)} × .2 + 参考模拟相似 ${refSim == null ? '无（按 .6）' : refSim.toFixed(2)} × .15`},
    material: {v: .4 * autoVoice + .3 * (c.mappings.material === 'normal' ? 1 : .4) + .3 * modelMatch, basis: `音色由材质识别 ${autoVoice === 1 ? '是' : '否（配方覆盖）'} × .4 + 材质映射「${SL.MAPPING_OPTIONS[c.mappings.material]}」× .3 + 声音模型与材质一致 ${modelMatch.toFixed(2)} × .3`},
    memory: {v: .55 * memMode + .25 * clamp(c.traceDecay / 40) + .2 * clamp(A.engine.memories.length / 8), basis: `召回方式 ${memMode.toFixed(2)} × .55 + 痕迹衰减 ${c.traceDecay}s × .25 + 现存痕迹 ${A.engine.memories.length} 个 × .2`}
  };
  for (const k of Object.keys(idx)) idx[k].v = clamp(idx[k].v);
  return {
    title: APP.project?.title || '未命名项目', at: new Date(), configHash: SL.configHash(c), c, s, dna, vd, phys, pal, tracks, inScaleAvg, scale: sc, bpm: arr?.p.bpm, derivation: arr?.p.derivation,
    events: {total: events.length, byTrack, touches, late: late.length ? {mean: late.reduce((a, b) => a + b, 0) / late.length, max: Math.max(...late)} : null, hist}, pairs, rAvg, responses, ratingAvg, trials: st.trials, ref, bg, imp, idx,
    layers: arr?.layers().map(l => ({id: l.id, name: l.name, level: A.audio.stripLevel?.(l.id) || 0, mute: arr.engineOf(l.id).mute})) || []
  };
}

/* ---------- 评价与建议 ---------- */
function evaluate(d) {
  const c = d.c, list = [], add = (dim, text, how) => list.push({dim, text, how});
  if (d.idx.aliveness.v < .6) add('aliveness', '节律偏机械：生命感主要来自有起伏、可变的生物节律。', `把节拍源换成「呼吸」「心跳」或「脉象」，扰动模型选 OU，强度 0.20–0.35（当前 ${c.noiseModel.toUpperCase()} ${c.noiseLevel.toFixed(2)}）。`);
  if (c.noiseLevel < .08) add('aliveness', '几乎没有自主扰动，长时间观看会显得静止。', '在「实验检查器 → 映射 → 时间与自主」把有界自主扰动调到 0.15 以上。');
  if (c.condition !== 'shared') add('causality', `当前实验条件为 ${CONDITIONS[c.condition].code}，不是共享状态。`, '正式设计时切回 AV-shared；其他条件用作对照试次。');
  const off = Object.entries(c.mappings).filter(([, m]) => m !== 'normal');
  if (off.length) add('causality', `有 ${off.length} 条映射不是「一致」：${off.map(([k, m]) => `${k}=${SL.MAPPING_OPTIONS[m]}`).join('、')}。`, '确认这是实验操纵；若是设计稿，恢复为「一致」以保证因果可读。');
  for (const p of d.pairs.filter(p => p.r != null && Math.abs(p.r) < .2 && p.samples > 40).slice(0, 3)) add('causality', `「${p.visual} ⇄ ${p.sound}」近 12 秒相关仅 r = ${p.r.toFixed(2)}。`, `在舞台上专门改变「${p.visual}」，观察「${SL.DNA_RECIPES[p.dna]?.name}」是否跟随；必要时提高「跟随视觉」或检查该映射。`);
  if (c.linkStrength < .6) add('continuity', `「跟随视觉」只有 ${Math.round(c.linkStrength * 100)}%，声音与画面的共享状态被削弱。`, '提高到 80% 以上，再用声音基因的偏移做风格化。');
  if (c.synth.lfoSync === 'free') add('continuity', 'LFO 以自由速率运行，与画面的呼吸 / 弹簧无关。', '在「合成器 → LFO → 同步」选择「画面呼吸」或「画面弹簧」，让颤动与形变同频。');
  if (c.memoryMode === 'none') add('memory', '记忆召回关闭：过去的触达不会回来。', '选择「变形召回」，并把痕迹衰减设在 20–40 秒。');
  else if (c.traceDecay < 12) add('memory', `痕迹衰减 ${c.traceDecay} 秒偏短，记忆很快消失。`, '延长到 20 秒以上，让历史可被察觉。');
  if (!d.tracks.some(t => t.count)) add('musicality', '还没有可编辑的编曲轨。', '在深度制作台点「✦ 视觉推导编曲」，或导入参考音频生成模拟分轨。');
  if (d.inScaleAvg != null && d.inScaleAvg < .8) add('musicality', `${Math.round((1 - d.inScaleAvg) * 100)}% 的音符落在当前音阶之外。`, '在钢琴卷帘里检查调外音；若来自参考音频，可在「和声」中改用参考识别的调式。');
  if (c.voice !== 'auto') add('material', `音色配方「${SL.VOICE_PRESETS[c.voice]?.name}」覆盖了材质识别。`, '若要检验「材料感」假设（H2），对照试次中回到「自动」。');
  if (c.transparency > .5 && ['mineral', 'ink', 'silk', 'glaze'].includes(c.material)) add('material', `不透明材质「${MATERIALS[c.material].name}」叠加了 ${Math.round(c.transparency * 100)}% 透明度，默认音色已转为「${d.s.modelName}」。`, '确认这是想要的「半透明化」，或改选清光玻璃 / 水波等光学透明材质。');
  if (d.ref?.similarity) {
    const sm = d.ref.similarity;
    if (sm.timbre < .6) add('musicality', `模拟音色包络与参考相似度 ${pct(sm.timbre)}%。`, '在「模拟 · 旋律 / 和声」轨上调「亮度」「噪声」「琴体共鸣」，再点「评估相似度」。');
    if (sm.harmony < .6) add('musicality', `模拟和声与参考的音级分布相似度 ${pct(sm.harmony)}%。`, '检查识别出的和弦进行；复音密集的段落可手动在钢琴卷帘修正。');
    if (sm.rhythm < .6) add('musicality', `节奏密度相似度 ${pct(sm.rhythm)}%。`, '调整「模拟 · 打击」的音符或量化；速度识别不稳时可在编曲 LCD 手动修正 BPM。');
  }
  if (d.ref && Math.abs(d.ref.tempo - (d.bpm || 0)) > 4 && d.tracks.some(t => t.group === 'ref')) add('musicality', `编曲速度 ${d.bpm} BPM 与参考识别 ${d.ref.tempo.toFixed(1)} BPM 不一致。`, '外部音频不随速度伸缩；把编曲速度改回参考速度可保持对齐。');
  if (d.bg && d.derivation && !String(d.derivation.rules?.harmony || '').includes('背景')) add('musicality', '背景已识别出和弦进行，但当前推导编曲未使用它。', '重新点「✦ 视觉推导编曲」，和声轨会改用背景和弦。');
  if (d.responses.length < 3) add('research', `只有 ${d.responses.length} 条体验评价。`, '每个条件至少记录 3 个试次并保存评价，才能检验 H1（共享状态）与 H2（视觉推导音色）。');
  if (!d.trials.length) add('research', '还没有保存过试次。', '在「记录」中开始一个试次：参数锁定、种子复现，事件与状态采样会被保存。');
  const strengths = DIMS.map(x => ({...x, v: d.idx[x.id].v})).sort((a, b) => b.v - a.v);
  return {list, top: strengths.slice(0, 2), low: strengths.slice(-2).reverse()};
}

/* ---------- SVG 图表 ---------- */
function radar(d) {
  const W = 360, cx = 180, cy = 170, R = 120, n = DIMS.length, pt = (i, v) => { const a = -Math.PI / 2 + i / n * Math.PI * 2; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  let g = ''; for (const lv of [.25, .5, .75, 1]) g += `<polygon points="${DIMS.map((_, i) => pt(i, lv).join(',')).join(' ')}" fill="none" stroke="#e3dfe9"/>`;
  DIMS.forEach((x, i) => { const [ex, ey] = pt(i, 1), [lx, ly] = pt(i, 1.2); g += `<line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="#ece9f0"/><text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" font-size="11" fill="#5d5870">${x.name}</text>`; });
  g += `<polygon points="${DIMS.map((x, i) => pt(i, d.idx[x.id].v).join(',')).join(' ')}" fill="${d.pal.identity}55" stroke="${d.pal.identity}" stroke-width="2"/>`;
  const rated = DIMS.filter(x => d.ratingAvg[x.id]);
  if (rated.length === DIMS.length) g += `<polygon points="${DIMS.map((x, i) => pt(i, (d.ratingAvg[x.id].mean - 1) / 6).join(',')).join(' ')}" fill="none" stroke="#232032" stroke-dasharray="4 3" stroke-width="1.5"/>`;
  DIMS.forEach((x, i) => { const [px, py] = pt(i, d.idx[x.id].v); g += `<circle cx="${px}" cy="${py}" r="3.5" fill="${d.pal.identity}"/>`; });
  return `<svg viewBox="0 0 ${W} 340" class="chart">${g}</svg>`;
}
function dnaBars(d) {
  const keys = Object.keys(SL.DNA_RECIPES), W = 520, rh = 22;
  return `<svg viewBox="0 0 ${W} ${keys.length * rh + 8}" class="chart">${keys.map((k, i) => {
    const y = i * rh + 4, r = SL.DNA_RECIPES[k], b = d.dna.base[k], f = d.dna.final[k], x0 = 130, w = 300;
    return `<text x="0" y="${y + 13}" font-size="11" fill="#232032">${r.name}</text><text x="40" y="${y + 13}" font-size="9" fill="#9590a3">${r.low} / ${r.high}</text>
      <rect x="${x0}" y="${y + 5}" width="${w}" height="8" rx="4" fill="#efecf3"/><rect x="${x0}" y="${y + 5}" width="${(f * w).toFixed(1)}" height="8" rx="4" fill="${d.pal.identity}"/>
      <rect x="${(x0 + b * w - 1).toFixed(1)}" y="${y + 1}" width="2" height="16" fill="#232032"/><text x="${x0 + w + 10}" y="${y + 13}" font-size="10" font-family="monospace" fill="#232032">${f.toFixed(2)}</text>
      <text x="${x0 + w + 46}" y="${y + 13}" font-size="9" fill="#9590a3">${esc((d.dna.terms[k] || []).slice(0, 2).map(t => SL.VD_META[t.field]?.name || t.field).join(' · '))}</text>`;
  }).join('')}</svg>`;
}
function roll(t, beats) {
  const W = 520, H = 46; if (!t.count) return '';
  const lo = Math.min(...t.notes.map(n => n.m)) - 1, hi = Math.max(...t.notes.map(n => n.m)) + 1, sp = Math.max(6, hi - lo);
  return `<svg viewBox="0 0 ${W} ${H}" class="roll" preserveAspectRatio="none"><rect width="${W}" height="${H}" fill="#f7f5f9"/>${Array.from({length: Math.ceil(beats / 4)}, (_, i) => `<line x1="${i * 4 / beats * W}" y1="0" x2="${i * 4 / beats * W}" y2="${H}" stroke="#ebe7f0"/>`).join('')}${t.notes.slice(0, 1500).map(n => `<rect x="${(n.b / beats * W).toFixed(1)}" y="${((hi - n.m) / sp * (H - 4) + 1).toFixed(1)}" width="${Math.max(1.2, n.d / beats * W).toFixed(1)}" height="${Math.max(2, (H - 4) / sp).toFixed(1)}" rx="1" fill="${t.color}" opacity="${(.45 + n.v * .5).toFixed(2)}"/>`).join('')}</svg>`;
}
function hbars(rows, color) { return `<div class="hb">${rows.map(([n, v, s]) => `<div><span>${esc(n)}</span><i><b style="width:${pct(v)}%;background:${color}"></b></i><em>${s ?? `${pct(v)}%`}</em></div>`).join('')}</div>`; }
function eventChart(d) {
  const W = 520, H = 90, max = Math.max(1, ...d.events.hist.map(h => h.input + h.sound + h.visual + h.state)), cols = {input: '#9E91B9', state: '#D5A37E', visual: '#6C9F98', sound: '#769BB7'};
  return `<svg viewBox="0 0 ${W} ${H + 14}" class="chart">${d.events.hist.map((h, i) => { let y = H; return ['state', 'visual', 'sound', 'input'].map(k => { const hh = h[k] / max * H; y -= hh; return `<rect x="${i * W / 30 + 1}" y="${y.toFixed(1)}" width="${W / 30 - 2}" height="${hh.toFixed(1)}" fill="${cols[k]}"/>`; }).join(''); }).join('')}<text x="0" y="${H + 12}" font-size="9" fill="#9590a3">−120 s</text><text x="${W}" y="${H + 12}" font-size="9" fill="#9590a3" text-anchor="end">现在</text></svg>`;
}
function curveSvg(curve, color) { if (!curve?.length) return ''; const W = 520, H = 60, n = curve.length; return `<svg viewBox="0 0 ${W} ${H}" class="chart" preserveAspectRatio="none"><path d="M0 ${H / 2}${curve.map((v, i) => `L${(i / (n - 1) * W).toFixed(1)} ${(H / 2 - v * H * .46).toFixed(1)}`).join('')}${curve.map((v, i) => `L${((n - 1 - i) / (n - 1) * W).toFixed(1)} ${(H / 2 + curve[n - 1 - i] * H * .46).toFixed(1)}`).join('')}Z" fill="${color}"/></svg>`; }

/* ---------- 报告 HTML ---------- */
function snapshot() {
  try {
    const src = $('#organismCanvas'), pet = $('#petCanvas'), w = 960, h = Math.round(w * src.height / Math.max(1, src.width)), out = document.createElement('canvas'); out.width = w; out.height = h;
    const g = out.getContext('2d'); g.fillStyle = '#F4F2F5'; g.fillRect(0, 0, w, h);
    if (APP.pet?.ok) g.drawImage(pet, 0, 0, w, h);
    if (APP.importer.active && APP.importer.mirror) { const st = $('#importStage').getBoundingClientRect(), cr = src.getBoundingClientRect(), k = w / cr.width; g.drawImage(APP.importer.mirror, (st.left - cr.left) * k, (st.top - cr.top) * k, st.width * k, st.height * k); }
    g.drawImage(src, 0, 0, w, h);
    return out.toDataURL('image/jpeg', .86);
  } catch { return null; }
}
function html(d, ev) {
  const c = d.c, when = d.at.toLocaleString(), img = snapshot();
  const kv = rows => `<table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>`;
  const dimRows = DIMS.map(x => { const v = d.idx[x.id].v, [g, cls] = grade(v), r = d.ratingAvg[x.id]; return `<tr><th>${x.name}<small>${x.en}</small></th><td><div class="bar"><b style="width:${pct(v)}%"></b></div></td><td class="num">${v.toFixed(2)}</td><td><span class="tag ${cls}">${g}</span></td><td class="num">${r ? `${r.mean.toFixed(1)} / 7 <small>n=${r.n}</small>` : '<small>未评价</small>'}</td></tr><tr class="basis"><td colspan="5">依据：${esc(d.idx[x.id].basis)}</td></tr>`; }).join('');
  const sug = ev.list.length ? ev.list.map((s, i) => `<li><b>${String(i + 1).padStart(2, '0')}</b><div><p>${esc(s.text)}</p><small>${esc(s.how)}</small><em>${esc(DIMS.find(x => x.id === s.dim)?.name || '研究流程')}</em></div></li>`).join('') : '<li><div><p>当前设置在各维度均无明显短板。</p><small>建议继续通过试次记录与评价收集证据。</small></div></li>';
  const ref = d.ref, bg = d.bg;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)} · 声音实验室研究报告</title><style>
:root{--id:${d.pal.identity};--ac:${d.pal.accent};--ink:#232032;--ink2:#5d5870;--ink3:#9590a3;--line:#ebe7f0}
*{box-sizing:border-box}body{margin:0;background:linear-gradient(${d.pal.bgTop},${d.pal.bgBot});color:var(--ink);font:13px/1.6 "HarmonyOS Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}
main{max-width:980px;margin:0 auto;padding:40px 32px 60px}header.cover{display:grid;grid-template-columns:1.1fr 1fr;gap:28px;align-items:end;padding-bottom:26px;border-bottom:1px solid var(--line)}
.eyebrow{font:600 10px/1.4 ui-monospace,Consolas,monospace;letter-spacing:.16em;color:var(--ink3);text-transform:uppercase;margin:0 0 6px}h1{font-size:30px;margin:0 0 6px;letter-spacing:.02em}h2{font-size:18px;margin:0 0 14px}h3{font-size:14px;margin:18px 0 8px}
.cover img{width:100%;border-radius:18px;box-shadow:0 20px 50px -24px rgba(60,40,90,.4)}.spectrum{height:10px;border-radius:6px;background:linear-gradient(90deg,${d.pal.stops.map(s => s.hex).join(',')});margin:12px 0}
section{margin-top:30px;padding:24px;border-radius:22px;background:rgba(255,255,255,.78);box-shadow:0 18px 40px -30px rgba(60,40,90,.35)}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px}.kpis div{padding:12px;border-radius:14px;background:#fff;border:1px solid var(--line)}.kpis small{display:block;color:var(--ink3);font-size:10px}.kpis b{font-size:19px}
table{width:100%;border-collapse:collapse}.kv th{text-align:left;font-weight:500;color:var(--ink2);padding:5px 8px 5px 0;width:34%;vertical-align:top}.kv td{padding:5px 0}.kv tr+tr{border-top:1px dashed var(--line)}
.dims th{text-align:left;font-weight:600;padding:8px 8px 2px 0;width:30%}.dims th small{display:block;font:600 8px monospace;letter-spacing:.1em;color:var(--ink3)}.dims td{padding:8px 6px 2px}.dims .basis td{padding:0 0 8px;font-size:10.5px;color:var(--ink3);border-bottom:1px solid var(--line)}
.bar{height:8px;min-width:90px;border-radius:5px;background:#efecf3;overflow:hidden}.dims td:nth-child(2){width:28%}.bar b{display:block;height:100%;background:linear-gradient(90deg,var(--id),var(--ac))}.num{font-family:ui-monospace,Consolas,monospace;white-space:nowrap}
.tag{padding:2px 8px;border-radius:99px;font-size:10.5px}.tag.hi{background:#dff2ea;color:#2f6f57}.tag.mid{background:#f3ecdc;color:#7a5f22}.tag.lo{background:#f6e1e1;color:#8a3a3a}
.chart{width:100%;height:auto}.roll{width:100%;height:46px;border-radius:8px;display:block}.track{display:grid;grid-template-columns:200px 1fr;gap:12px;align-items:center;padding:6px 0;border-top:1px dashed var(--line)}.track b{display:block}.track small{color:var(--ink3)}
.hb div{display:grid;grid-template-columns:96px 1fr 54px;gap:8px;align-items:center;margin:4px 0}.hb i{height:7px;border-radius:5px;background:#efecf3;overflow:hidden}.hb b{display:block;height:100%}.hb em{font:normal 10.5px ui-monospace,monospace;text-align:right}
.sug{list-style:none;padding:0;margin:0;display:grid;gap:10px}.sug li{display:grid;grid-template-columns:36px 1fr;gap:10px;padding:12px 14px;border-radius:14px;background:#fff;border:1px solid var(--line)}.sug li>b{font:600 14px monospace;color:var(--id)}.sug p{margin:0;font-weight:600}.sug small{display:block;color:var(--ink2);margin-top:3px}.sug em{display:inline-block;margin-top:6px;font-style:normal;font-size:10px;padding:1px 8px;border-radius:99px;background:#f3eff8;color:var(--ink2)}
.chips span{display:inline-block;padding:3px 10px;margin:0 6px 6px 0;border-radius:99px;background:#fff;border:1px solid var(--line);font-size:11.5px}.sw{display:flex;height:22px;border-radius:8px;overflow:hidden}.sw i{flex:1}
.note{color:var(--ink3);font-size:11px}.lead{font-size:14px;color:var(--ink2)}.legend span{margin-right:14px;font-size:11px;color:var(--ink2)}.legend i{display:inline-block;width:14px;height:3px;margin-right:4px;vertical-align:middle}
footer{margin-top:30px;color:var(--ink3);font-size:11px}@media print{body{background:#fff}section{box-shadow:none;border:1px solid var(--line);break-inside:avoid}main{padding:0}}@media(max-width:760px){header.cover,.grid2{grid-template-columns:1fr}.kpis{grid-template-columns:1fr 1fr}.track{grid-template-columns:1fr}}
</style></head><body><main>
<header class="cover"><div><p class="eyebrow">LIVING AUDIOVISUAL LAB · PROJECT RESEARCH REPORT</p><h1>${esc(d.title)}</h1><p class="lead">项目综合数据研究报告 · 生命感设计分析、评价与建议</p><div class="spectrum"></div>
${kv([['生成时间', esc(when)], ['生命过程', `${esc(SCENES[c.scene].name)} · ${esc(SCENES[c.scene].label)}`], ['声画条件', `${CONDITIONS[c.condition].code} · ${esc(CONDITIONS[c.condition].name)}`], ['视觉对象', d.imp ? `导入 ${esc(d.imp.kind || '')} · ${esc(d.imp.name || '')}` : `内置光宠 · ${esc(SL.SHAPES[c.form.shape].name)} · 形态 ${c.form.morph.toFixed(2)}`], ['种子 / 配置哈希', `<span class="num">${c.seed} · ${d.configHash}</span>`]])}</div>
${img ? `<img src="${img}" alt="当前舞台截图">` : ''}</header>
<div class="kpis"><div><small>声音模型</small><b>${esc(d.s.modelName)}</b></div><div><small>编曲</small><b>${d.tracks.length} 轨 · ${d.tracks.reduce((a, t) => a + t.count, 0)} 音</b></div><div><small>速度 · 调</small><b>${d.bpm || '—'} BPM · ${esc(d.scale?.label?.split(' · ')[0] || '—')}</b></div><div><small>事件 · 触达 · 评价</small><b>${d.events.total} · ${d.events.touches} · ${d.responses.length}</b></div></div>

<section><p class="eyebrow">01 · LIFE-SENSE DESIGN ANALYSIS</p><h2>生命感设计分析</h2><div class="grid2"><div>${radar(d)}<p class="legend"><span><i style="background:${d.pal.identity}"></i>设计指数（由参数估计）</span><span><i style="background:#232032"></i>体验评分均值（1–7 → 0–1，全部维度有评分时显示）</span></p></div>
<div><table class="dims">${dimRows}</table></div></div>
<p class="note">设计指数是按公开公式从当前参数推算的启发式估计，用于比较不同设计方案，并不代表已验证的心理测量；体验评分来自本机保存的评价记录，两者分开呈现，也不合成单一的「生命指数」。</p></section>

<section><p class="eyebrow">02 · EVALUATION</p><h2>评价</h2><div class="grid2"><div><h3>相对优势</h3>${ev.top.map(x => `<p><b>${x.name}</b> · ${x.v.toFixed(2)}<br><span class="note">${esc(d.idx[x.id].basis)}</span></p>`).join('')}</div><div><h3>相对短板</h3>${ev.low.map(x => `<p><b>${x.name}</b> · ${x.v.toFixed(2)}<br><span class="note">${esc(d.idx[x.id].basis)}</span></p>`).join('')}</div></div>
<p>当前设计以「${esc(MATERIALS[c.material].name)}」为材质、「${esc(SL.RHYTHM_SOURCES[c.rhythm]?.name || c.rhythm)}」为节律，声音由视觉推导为「${esc(d.s.modelName)}」（跟随视觉 ${Math.round(c.linkStrength * 100)}%）。声画平均相关 ${d.rAvg == null ? '尚未采样（在「设计」视图中与主体互动以采集）' : `|r| = ${d.rAvg.toFixed(2)}`}；${d.ref ? `参考音频「${esc(d.ref.name || '')}」识别为 ${d.ref.tempo.toFixed(1)} BPM · ${esc(d.ref.key)}` : '未导入参考音频'}；${d.bg ? `背景「${esc(d.bg.name)}」识别为 ${esc(d.bg.analysis?.modeName || '')}` : '未导入背景'}。</p></section>

<section><p class="eyebrow">03 · RECOMMENDATIONS</p><h2>建议</h2><ol class="sug">${sug}</ol></section>

<section><p class="eyebrow">04 · VISUAL → SOUND DNA</p><h2>视觉对象与声音基因</h2><div class="grid2"><div>
${kv([['材质', `${esc(MATERIALS[c.material].name)} · ${esc(MATERIALS[c.material].family)}`], ['材质光学', `透射 ${d.phys.transmission.toFixed(2)} · 粗糙 ${d.phys.roughness.toFixed(2)} · 折射 n≈${(1.02 + .9 * d.phys.ior).toFixed(2)} · 色散 ${d.phys.dispersion.toFixed(2)} · 散射 ${d.phys.scatter.toFixed(2)}`], ['材质微调', Object.entries(c.matTune).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v.toFixed(2)}`).join(' · ')], ['色彩 OKLCH', `L ${c.lightness.toFixed(2)} · C ${c.chroma.toFixed(3)} · h ${Math.round(c.hue)}° · 透明度 ${Math.round(c.transparency * 100)}%`], ['光源', `方位 ${Math.round(c.light.azimuth)}° · 高度 ${Math.round(c.light.elevation)}° · 强度 ${c.light.intensity.toFixed(2)}`], ['音色配方', c.voice === 'auto' ? '自动（由材质识别）' : esc(SL.VOICE_PRESETS[c.voice]?.name || c.voice)], ['和声', `${esc(d.s.modeName)} · ${esc(CHORDS[c.chord]?.name || c.chord)} · 根音 ${NOTE[((c.rootMidi % 12) + 12) % 12]}${Math.floor(c.rootMidi / 12) - 1}`]])}
<h3>主体色谱</h3><div class="sw">${d.pal.stops.map(s => `<i style="background:${s.hex}"></i>`).join('')}</div></div><div>${dnaBars(d)}<p class="note">彩条 = 最终值，黑线 = 纯视觉推导值；右侧为贡献最大的两个视觉量。</p></div></div></section>

<section><p class="eyebrow">05 · CROSS-MODAL CORRESPONDENCE</p><h2>跨感官映射相关</h2>${d.pairs.some(p => p.r != null) ? hbars(d.pairs.filter(p => p.r != null).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).map(p => [`${p.visual} ⇄ ${p.sound}`, Math.abs(p.r), `r ${p.r >= 0 ? '+' : ''}${p.r.toFixed(2)}`]), d.pal.identity) : '<p class="note">尚无相关数据：在「设计」视图中打开声画对照并与主体互动 10 秒以上即可采集。</p>'}
<h3>映射设置</h3><div class="chips">${Object.entries(c.mappings).map(([k, m]) => `<span>${k} · ${SL.MAPPING_OPTIONS[m]}</span>`).join('')}</div></section>

<section><p class="eyebrow">06 · ARRANGEMENT</p><h2>分轨编曲</h2>${d.tracks.length ? d.tracks.map(t => `<div class="track"><div><b>${esc(t.name)}</b><small>${esc(t.kind)}${t.role ? ` · ${esc(t.role)}` : ''}${t.profile ? ` · ${esc(t.profile)}` : ''}${t.mute ? ' · 静音' : ''}</small><small>${t.clip ? `${esc(t.clip.name)} · ${t.clip.duration.toFixed(1)} s` : `${t.count} 音 · ${t.density.toFixed(1)} 音/小节${t.range ? ` · 音域 ${t.range[0]}–${t.range[1]}` : ''}${t.inScale != null ? ` · 调内 ${pct(t.inScale)}%` : ''}`}</small></div><div>${roll(t, Math.max(16, Math.ceil(t.span / 4) * 4)) || '<span class="note">外部音频 / 无音符</span>'}</div></div>`).join('') : '<p class="note">没有编曲轨。</p>'}
${d.derivation ? `<h3>视觉推导编曲规则</h3>${kv(Object.entries(d.derivation.rules || {}).map(([k, v]) => [k, esc(v)]))}` : ''}
<h3>视觉推导层（实时电平）</h3>${hbars(d.layers.map(l => [l.name, clamp(Math.sqrt(l.level) * 2.2), l.mute ? '静音' : Math.sqrt(l.level).toFixed(3)]), '#8fb7a9')}</section>

${ref ? `<section><p class="eyebrow">07 · REFERENCE AUDIO</p><h2>参考音频识别与模拟</h2><div class="grid2"><div>${kv([['文件', esc(ref.name || '')], ['时长', `${ref.duration.toFixed(1)} s`], ['速度', `${ref.tempo.toFixed(1)} BPM`], ['调式', `${esc(ref.key)} · r=${ref.keyConf.toFixed(2)}`], ['和弦（前 12）', esc([...new Set(ref.chords)].slice(0, 12).join(' → '))], ['旋律 / 打击', `${ref.melody} 音 · ${ref.drums} 击 · 起音 ${ref.onsetRate.toFixed(1)}/s`], ['音色', `亮度 ${Math.round(ref.timbre.centroid)} Hz · 起音 ${Math.round(ref.timbre.attack * 1000)} ms · 噪声度 ${ref.timbre.flatness.toFixed(2)} · 空间 ${ref.timbre.reverb.toFixed(2)} · 宽度 ${ref.width.toFixed(2)}`], ['应用到视觉推导层', ref.applied ? `是 · 强度 ${Math.round(ref.strength * 100)}%` : '否']])}${curveSvg(ref.curve, d.pal.identity + '99')}</div>
<div><h3>模拟与原声相似度</h3>${ref.similarity ? hbars([['和声', ref.similarity.harmony], ['旋律音级', ref.similarity.melody], ['音色包络', ref.similarity.timbre], ['节奏密度', ref.similarity.rhythm], ['亮度', ref.similarity.brightness]], d.pal.accent) + `<p class="note">模拟分轨前 ${Math.round(ref.similarity.seconds)} 秒离线渲染后，与原声用同一套分析逐项比较。</p>` : '<p class="note">尚未评估。</p>'}
<h3>参考 → 声音基因目标</h3>${hbars(Object.entries(ref.targets).map(([k, v]) => [SL.DNA_RECIPES[k]?.name || k, v, v.toFixed(2)]), '#7fa7c9')}</div></div></section>` : ''}

${bg ? `<section><p class="eyebrow">08 · BACKDROP</p><h2>背景识别：氛围与和弦</h2><div class="grid2"><div>${kv([['背景', `${esc(bg.name)} · ${bg.kind === 'video' ? '视频' : '图像'}`], ['调式', esc(bg.analysis?.modeName || '')], ['明度 / 彩度 / 色温', `${(bg.analysis?.L ?? 0).toFixed(2)} / ${(bg.analysis?.C ?? 0).toFixed(3)} / ${(bg.analysis?.warm ?? 0).toFixed(2)}`], ['肌理 / 运动', `${(bg.analysis?.edge ?? 0).toFixed(2)} / ${(bg.analysis?.motion ?? 0).toFixed(2)}`], ['加入编曲', `${bg.opts.ambience ? '背景氛围 ' : ''}${bg.opts.chords ? '背景和弦' : ''}`]])}</div><div><h3>主色</h3><div class="sw">${(bg.analysis?.palette || []).map(p => `<i style="background:${p.hex};flex:${p.share.toFixed(3)}"></i>`).join('')}</div><h3>和弦进行</h3><div class="chips">${bg.chords.map(ch => `<span>${esc(ch.name)} · ${ch.roman}</span>`).join('→ ')}</div></div></div></section>` : ''}

<section><p class="eyebrow">09 · INTERACTION & RESEARCH RECORDS</p><h2>交互事件与体验评价</h2><div class="grid2"><div>${eventChart(d)}<p class="legend"><span><i style="background:#9E91B9"></i>输入</span><span><i style="background:#D5A37E"></i>状态</span><span><i style="background:#6C9F98"></i>视觉</span><span><i style="background:#769BB7"></i>声音</span></p>
${kv([['暂存事件', `${d.events.total}（输入 ${d.events.byTrack.input} · 状态 ${d.events.byTrack.state} · 视觉 ${d.events.byTrack.visual} · 声音 ${d.events.byTrack.sound}）`], ['声音调度延迟', d.events.late ? `均值 ${d.events.late.mean.toFixed(1)} ms · 最大 ${d.events.late.max.toFixed(1)} ms` : '—'], ['已保存试次', `${d.trials.length}`]])}</div>
<div><h3>体验评价均值（1–7）</h3>${DIMS.some(x => d.ratingAvg[x.id]) ? hbars(DIMS.filter(x => d.ratingAvg[x.id]).map(x => [x.name, (d.ratingAvg[x.id].mean - 1) / 6, `${d.ratingAvg[x.id].mean.toFixed(1)} · n${d.ratingAvg[x.id].n}`]), '#232032') : '<p class="note">尚无评价记录。</p>'}
${d.responses.filter(r => r.note).slice(-4).map(r => `<p class="note">“${esc(r.note)}” <small>— ${esc(r.conditionId)}</small></p>`).join('')}</div></div></section>

<section><p class="eyebrow">10 · METHOD & LIMITATIONS</p><h2>方法与局限</h2><p class="note">数据来自浏览器内部：声学量为 2048 点 FFT 描述符，不代表耳旁声压级或真实端到端延迟；参考音频识别为单声道 22.05 kHz 的信号处理估计（速度、调式、和弦、主旋律与打击在复音密集或无明显节拍的音乐中可能出错）；设计指数是可复核的启发式公式，体验评分需在多名参与者、多个条件下收集后才可用于推断。原始音频与图像只在本机处理，本报告不包含个人身份信息。</p></section>
<footer>声音实验室 · Living Audiovisual Lab — 报告由当前项目状态自动生成 · ${esc(when)}</footer></main></body></html>`;
}

/* ---------- 界面 ---------- */
class Report {
  constructor() {
    $('#reportOpen')?.addEventListener('click', () => this.open());
    $('#reportHtml')?.addEventListener('click', () => this.exportHtml());
    $('#reportJson')?.addEventListener('click', () => this.exportJson());
    $('#reportSave')?.addEventListener('click', () => this.exportHtml());
    $('#reportPrint')?.addEventListener('click', () => { const w = $('#reportFrame')?.contentWindow; if (w) { w.focus(); w.print(); } });
    $('#reportClose')?.addEventListener('click', () => $('#reportDialog').close());
    $('#reportDialog')?.addEventListener('click', e => { if (e.target === $('#reportDialog')) $('#reportDialog').close(); });
    setInterval(() => this.renderDims(), 1500); this.renderDims();
  }
  renderDims() {
    const host = $('#reportDims'); if (!host || host.closest('[hidden]')) return;
    let d; try { d = collect(); } catch { return; }
    host.innerHTML = DIMS.map(x => { const v = d.idx[x.id].v, [g, cls] = grade(v); return `<div class="rd" title="${esc(d.idx[x.id].basis)}"><span>${x.name}</span><i style="--v:${pct(v)}%"></i><b>${v.toFixed(2)}</b><em data-g="${cls}">${g}</em></div>`; }).join('');
    const ev = evaluate(d); $('#reportHint').textContent = `${ev.list.length} 条建议 · ${d.tracks.length} 条编曲轨 · ${d.events.total} 个事件 · ${d.responses.length} 条评价${d.ref ? ' · 含参考音频' : ''}${d.bg ? ' · 含背景' : ''}`;
  }
  build() { const d = collect(), ev = evaluate(d); return {d, ev, html: html(d, ev)}; }
  open() {
    const {html: h, d} = this.build();
    $('#reportFrame').srcdoc = h; $('#reportTitleBar').textContent = `${d.title} · 项目综合研究报告`;
    $('#reportDialog').showModal();
    APP.store.log('state', 'report_generated', APP.engine.time, {origin: 'user', payload: {indices: Object.fromEntries(Object.entries(d.idx).map(([k, v]) => [k, +v.v.toFixed(3)]))}});
  }
  exportHtml() { const {d, html: h} = this.build(); APP.download(`声音实验室-研究报告-${SL.Pack.safe(d.title)}-${new Date().toISOString().slice(0, 10)}.html`, h, 'text/html'); APP.toast('可视化研究报告已导出（HTML，可在浏览器中打印为 PDF）'); }
  exportJson() {
    const {d, ev} = this.build();
    const data = {kind: 'living-sound-research-report', generatedAt: d.at.toISOString(), title: d.title, configHash: d.configHash, config: d.c, sound: {model: d.s.modelName, mode: d.s.modeName, rootMidi: d.s.rootMidi}, dna: d.dna, indices: d.idx, ratings: d.ratingAvg, evaluation: ev,
      arrangement: {bpm: d.bpm, scale: d.scale?.label, inScale: d.inScaleAvg, tracks: d.tracks.map(({notes, ...t}) => t)}, correspondence: d.pairs, events: d.events, reference: d.ref, backdrop: d.bg ? {...d.bg, analysis: d.bg.analysis && {...d.bg.analysis, slices: undefined}} : null, importObject: d.imp,
      note: '设计指数为启发式估计；体验评分与之分开呈现，不合成单一生命指数。'};
    APP.download(`声音实验室-研究报告数据-${SL.Pack.safe(d.title)}.json`, JSON.stringify(data, null, 2)); APP.toast('报告数据 JSON 已导出');
  }
}

const boot = () => { try { APP.report = new Report(); } catch (e) { console.error('Report', e); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
