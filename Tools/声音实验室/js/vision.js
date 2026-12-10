/* ============================================================
   声音实验室 · 视觉识别 → 声音基因（Sound DNA）
   1) describe(): 读取视觉对象 —— 形态（按钮 → 立体 → 软枕 → 捏捏乐）、材质光学、色彩、光源、空间、交互动态；
      导入的网页 / 算法 / 图像对象由 importer 的像素分析替换相应字段。
   2) derive():  每个声音品质 = 视觉推导值（可追溯来源）+ 音色配方偏置 + 设计师偏移。
   3) compose(): 声音品质 → 合成参数（Q弹下滑、果冻颤音、温润滤波、通透空气感、光泽分音、空间距离…）。
   映射是设计假设，可在研究模式中逐项反向 / 固定 / 解耦。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp, lerp, CHORDS, SHAPES, oklchToHex, hexToOklch, mod} = SL;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/* 材质的光学 / 物理通道：同一组数同时驱动着色器与声音（pattern 为着色器内部肌理编号） */
const PHYS = {
  glass:   {transmission: .94, roughness: .03, ior: .62, dispersion: .14, scatter: .04, clearcoat: .95, aniso: 0, grain: .02, absorb: 0, glow: .08, elastic: .08, density: .42, pattern: 1, model: 'glass'},
  frost:   {transmission: .6, roughness: .74, ior: .22, dispersion: .03, scatter: .92, clearcoat: .15, aniso: 0, grain: .62, absorb: .04, glow: .3, elastic: .14, density: .4, pattern: 2, model: 'muted'},
  prism:   {transmission: .84, roughness: .05, ior: .55, dispersion: 1, scatter: .08, clearcoat: .9, aniso: .1, grain: .03, absorb: 0, glow: .12, elastic: .12, density: .45, pattern: 3, model: 'bell'},
  fisheye: {transmission: .9, roughness: .04, ior: 1, dispersion: .32, scatter: .05, clearcoat: 1, aniso: 0, grain: .02, absorb: 0, glow: .1, elastic: .62, density: .3, pattern: 4, model: 'bloop'},
  water:   {transmission: .8, roughness: .1, ior: .42, dispersion: .2, scatter: .18, clearcoat: .7, aniso: 0, grain: .08, absorb: .02, glow: .15, elastic: .42, density: .25, pattern: 5, model: 'bubble'},
  glaze:   {transmission: .26, roughness: .14, ior: .2, dispersion: .08, scatter: .62, clearcoat: 1, aniso: 0, grain: .1, absorb: .08, glow: .18, elastic: .15, density: .82, pattern: 6, model: 'ceramic'},
  ink:     {transmission: .36, roughness: .52, ior: .12, dispersion: .03, scatter: .6, clearcoat: .22, aniso: 0, grain: .3, absorb: .72, glow: .05, elastic: .12, density: .55, pattern: 7, model: 'felt'},
  mineral: {transmission: .03, roughness: .88, ior: 0, dispersion: .04, scatter: .22, clearcoat: .05, aniso: 0, grain: .95, absorb: .3, glow: 0, elastic: .05, density: .95, pattern: 8, model: 'stone'},
  silk:    {transmission: .14, roughness: .32, ior: .05, dispersion: .18, scatter: .45, clearcoat: .3, aniso: 1, grain: .15, absorb: .05, glow: .1, elastic: .26, density: .3, pattern: 9, model: 'silk'},
  jelly:   {transmission: .62, roughness: .08, ior: .35, dispersion: .12, scatter: .78, clearcoat: .85, aniso: 0, grain: .05, absorb: .1, glow: .58, elastic: 1, density: .35, pattern: 10, model: 'bloop'}
};
/* 实际材质 = 基础光学 + 材质微调 + 色彩透明度。透明度把材质推向「清透」：透射↑，散射 / 吸光 / 颗粒↓ */
function physOf(c) {
  const base = PHYS[c.material] || PHYS.jelly, t = c.matTune || {}, T = clamp(c.transparency || 0), p = {...base};
  p.roughness = clamp(base.roughness + (t.roughness || 0) * .5, .005, 1);
  p.ior = clamp(base.ior + (t.ior || 0) * .45, 0, 1);
  p.dispersion = clamp(base.dispersion + (t.dispersion || 0) * .6, 0, 1);
  p.absorb = clamp(base.absorb + (t.absorb || 0) * .6, 0, 1);
  p.transmission = lerp(p.transmission, .985, T);
  p.scatter *= 1 - T * .75; p.absorb *= 1 - T * .7; p.grain *= 1 - T * .5; p.glow *= 1 - T * .4;
  p.clarity = T;
  return p;
}
/* 透明度足够高时，不透明材质的默认音色换成它的「透明对应」 */
const CLEAR_OF = {stone: 'muted', felt: 'muted', ceramic: 'glass', silk: 'glass', marimba: 'glass', purr: 'bubble'};

/* 声音模型：[频率比, 增益, 衰减倍率]。参照 macOS 提示音的「短、干净、有音高、带一点弹性」 */
const MODELS = {
  bloop:   {name: '啵 · 果冻', partials: [[1, 1, 1], [2, .16, .55], [3, .05, .3]], drop: 1, click: .18, sub: 1, noise: .04, tail: .1, wave: 'sine'},
  glass:   {name: '玻璃', partials: [[1, 1, 1], [2.32, .36, .75], [4.25, .2, .5], [6.63, .09, .32]], drop: .08, click: .42, sub: .25, noise: .02, tail: .7, wave: 'sine'},
  bell:    {name: '钟铃', partials: [[1, 1, 1], [2.76, .4, .7], [5.4, .2, .45], [8.93, .08, .28]], drop: .05, click: .35, sub: .2, noise: .02, tail: .9, wave: 'sine'},
  muted:   {name: '闷玻璃', partials: [[1, 1, 1], [2.32, .18, .45], [4.25, .05, .25]], drop: .2, click: .12, sub: .45, noise: .16, tail: .3, wave: 'sine'},
  bubble:  {name: '气泡', partials: [[1, 1, 1], [2, .1, .4]], drop: -.6, click: .05, sub: .4, noise: .05, tail: .15, wave: 'sine'},
  ceramic: {name: '瓷叩', partials: [[1, 1, 1], [2.0, .3, .55], [3.01, .19, .38], [4.53, .08, .25]], drop: .06, click: .45, sub: .35, noise: .04, tail: .45, wave: 'triangle'},
  felt:    {name: '毛毡', partials: [[1, 1, 1], [2, .14, .45]], drop: .25, click: .05, sub: .6, noise: .12, tail: .35, wave: 'triangle'},
  stone:   {name: '石叩', partials: [[1, 1, .55], [2.57, .3, .3], [4.8, .12, .18]], drop: .1, click: .8, sub: .5, noise: .24, tail: 0, wave: 'triangle', decay: .45},
  silk:    {name: '丝拨', partials: [[1, 1, 1], [2, .34, .62], [3, .15, .42], [4, .07, .3]], drop: .12, click: .08, sub: .3, noise: .14, tail: .35, wave: 'triangle', vibrato: .3},
  marimba: {name: '木琴', partials: [[1, 1, 1], [3.93, .26, .34], [9.24, .06, .14]], drop: .04, click: .34, sub: .45, noise: .03, tail: .2, wave: 'sine'},
  bottle:  {name: '瓶鸣', partials: [[1, 1, 1]], drop: -.08, click: .02, sub: .3, noise: .55, tail: .4, wave: 'sine', blow: 1},
  purr:    {name: '呼噜', partials: [[1, 1, 1], [2, .28, .8]], drop: .15, click: .05, sub: 1, noise: .2, tail: .2, wave: 'triangle', am: 26},
  pad:     {name: '光晕', partials: [[1, 1, 1], [2, .24, 1], [3, .1, 1]], drop: 0, click: 0, sub: .5, noise: .06, tail: 1.2, wave: 'sine', swell: 1},
  /* 东方：古琴的「绰」（滑入）与「吟」（迟到的颤音）、箫的气息、磬 / 颂钵的拍频长尾 */
  qin:     {name: '琴 · 拨弦', partials: [[1, 1, 1], [2.003, .34, .55], [3.006, .16, .32], [4.01, .07, .2]], drop: 0, click: .14, sub: .3, noise: .03, tail: 1.6, wave: 'triangle', slide: -140, vib: {hz: 4.6, depth: 16, delay: .35}, decay: 1.6},
  xiao:    {name: '箫 · 气息', partials: [[1, 1, 1], [2, .12, .8], [3, .05, .6]], drop: 0, click: 0, sub: .15, noise: .38, tail: 1.1, wave: 'sine', breath: 1, slide: -60, vib: {hz: 4.2, depth: 11, delay: .45}, swell: 1},
  bowl:    {name: '磬 · 颂钵', partials: [[1, 1, 1], [2.71, .48, .9], [5.15, .26, .7], [8.4, .12, .5]], drop: 0, click: .3, sub: .25, noise: .02, tail: 3.2, wave: 'sine', beat: 1.6, decay: 2.4}
};
/* 三分损益（以 3 : 2 相生）的五声：宫 商 角 徵 羽（音分）；五种调式只换起点，不设功能和声与解决 */
const PENTA = [0, 204, 408, 702, 906];
const EAST_MODES = [{id: 'gong', name: '宫调', feel: '明亮开阔'}, {id: 'shang', name: '商调', feel: '清朗'}, {id: 'jue', name: '角调', feel: '青润'}, {id: 'zhi', name: '徵调', feel: '温和'}, {id: 'yu', name: '羽调', feel: '幽远'}];
const easternScale = k => PENTA.map(c => (c - PENTA[k] + 1200) % 1200).sort((a, b) => a - b);
function easternMode(vd) {
  const hue = vd.h;
  if (vd.L < .52) return 4;
  if (vd.warm > .3) return vd.L > .74 ? 0 : 3;
  if (hue > 95 && hue < 200) return 2;
  return vd.L > .7 ? 1 : 4;
}

/* 音色配方：只给声音基因加一层可见的偏置；底层仍由视觉推导，设计师偏移独立保存 */
const PRESETS = {
  pop: {name: '啵', en: 'POP', model: 'bloop', note: '下滑音高 + 饱满低频，像按下一颗软按钮', bias: {bounce: .35, body: .15, attack: -.3, sparkle: -.1}},
  jelly: {name: '果冻', en: 'JELLY', model: 'bloop', note: '更深的果冻颤音，颤动频率与画面弹簧一致', bias: {bounce: .55, body: .3, warmth: .2}},
  bubble: {name: '泡泡', en: 'BUBBLE', model: 'bubble', note: '上扬的气泡共振，轻、湿、亮', bias: {bounce: .2, air: .2, pitch: .15}},
  glass: {name: '玻璃', en: 'GLASS', model: 'glass', note: '清透的玻璃分音与长尾，参考系统提示音的透明感', bias: {air: .3, sparkle: .35, bounce: -.35, attack: -.35}},
  tink: {name: '轻叩', en: 'TINK', model: 'bell', note: '高、短、干净的金属轻叩', bias: {pitch: .35, sparkle: .2, body: -.35, attack: -.45, space: -.2}},
  marimba: {name: '木琴', en: 'MARIMBA', model: 'marimba', note: '温暖的木质音条，圆润不刺', bias: {warmth: .35, attack: -.3, sparkle: -.1}},
  bottle: {name: '瓶鸣', en: 'BOTTLE', model: 'bottle', note: '吹过瓶口的空腔共鸣，带气息', bias: {warmth: .2, air: .25, attack: .25}},
  purr: {name: '呼噜', en: 'PURR', model: 'purr', note: '低沉、毛绒、带轻微颤动的陪伴感', bias: {pitch: -.4, body: .35, grain: .25, warmth: .3}},
  halo: {name: '光晕', en: 'HALO', model: 'pad', note: '缓起的柔光和声，适合静息与生长', bias: {attack: .55, space: .35, air: .2, bounce: -.3}},
  qin: {name: '琴', en: 'GUQIN', model: 'qin', note: '古琴式拨弦：滑入（绰）、迟到的颤音（吟）与长余韵，配东方散板', bias: {bounce: -.4, warmth: .3, space: .2, attack: -.1}, mode: 'eastern'},
  xiao: {name: '箫', en: 'XIAO', model: 'xiao', note: '带气息的长音，缓起缓收，适合风、水、远景', bias: {bounce: -.45, air: .25, attack: .35, space: .3, ambience: .2}, mode: 'eastern'},
  bowl: {name: '磬', en: 'BOWL', model: 'bowl', note: '磬 / 颂钵：非谐分音的拍频长尾，标记时间与转场', bias: {bounce: -.5, sparkle: .3, space: .35, body: .1}, mode: 'eastern'},
  mist: {name: '山岚', en: 'MIST', model: 'xiao', note: '以氛围为主：低持续音、风与远处零星的声音', bias: {bounce: -.5, attack: .5, space: .45, ambience: .5, motion: -.25}, mode: 'eastern'}
};

/* 视觉描述字段：中文名、单位、0–1 归一化与研究映射组（mappings） */
const VD_META = {
  roundness: {name: '圆润度', en: 'ROUNDNESS', group: 'deformation'}, inflate: {name: '立体膨胀', en: 'INFLATE', group: 'deformation'}, softness: {name: '柔软度', en: 'SOFTNESS', group: 'deformation'},
  size: {name: '尺寸', en: 'SIZE'}, aspect: {name: '长宽比', en: 'ASPECT', norm: v => clamp((v - .5) / 1.5)},
  transmission: {name: '透射', en: 'TRANSMISSION', group: 'material'}, gloss: {name: '光泽', en: 'GLOSS', group: 'material'}, roughness: {name: '粗糙', en: 'ROUGHNESS', group: 'material'},
  dispersion: {name: '色散', en: 'DISPERSION', group: 'material'}, scatter: {name: '散射', en: 'SCATTER', group: 'material'}, grain: {name: '颗粒', en: 'GRAIN', group: 'material'},
  clarity: {name: '透明度', en: 'CLARITY', group: 'material', norm: v => clamp(.5 + v * .5)},
  elastic: {name: '弹性', en: 'ELASTIC', group: 'deformation'}, density: {name: '密度', en: 'DENSITY', group: 'material'}, absorb: {name: '吸光', en: 'ABSORB', group: 'material'}, clearcoat: {name: '清漆', en: 'CLEARCOAT', group: 'material'}, aniso: {name: '各向异性', en: 'ANISO', group: 'material'},
  L: {name: '明度', en: 'OKLCH L', group: 'centroid', norm: v => clamp((v - .35) / .6)}, C: {name: '彩度', en: 'OKLCH C', group: 'chromatic', norm: v => clamp(v / .22)}, h: {name: '色相', en: 'HUE', unit: '°', norm: v => v / 360},
  warm: {name: '色温', en: 'WARMTH', norm: v => clamp(v * .5 + .5)},
  lightI: {name: '光强', en: 'LIGHT', norm: v => clamp(v / 1.6)}, lightWarm: {name: '光色温', en: 'LIGHT TEMP', norm: v => clamp(v * .5 + .5)}, lightEl: {name: '光高度', en: 'LIGHT ELEV', norm: v => clamp(v / 90)}, lightAz: {name: '光方位', en: 'LIGHT AZ', norm: v => clamp((v + 180) / 360)},
  x: {name: '水平位置', en: 'POS X', group: 'space', norm: v => clamp(v * .5 + .5)}, y: {name: '垂直位置', en: 'POS Y', group: 'space', norm: v => clamp(v * .5 + .5)},
  depth: {name: '纵深距离', en: 'DEPTH', group: 'space'}, room: {name: '空间尺度', en: 'ROOM', group: 'space'}, turn: {name: '转动', en: 'ROTATION', norm: v => clamp(Math.abs(v))},
  squash: {name: '挤压', en: 'SQUASH', group: 'deformation'}, jelly: {name: '果冻颤动', en: 'JIGGLE', group: 'deformation'}, stretch: {name: '拉伸', en: 'STRETCH', group: 'deformation'},
  velocity: {name: '移动速度', en: 'VELOCITY', group: 'activity', norm: v => clamp(v / 2.5)}, pressure: {name: '按压时长', en: 'PRESS', group: 'deformation'},
  breath: {name: '呼吸', en: 'BREATH'}, growth: {name: '生长', en: 'GROWTH'}, memory: {name: '痕迹', en: 'MEMORY', group: 'memory'}, activity: {name: '活跃', en: 'ACTIVITY', group: 'activity'}, pulse: {name: '脉', en: 'PULSE', group: 'activity'},
  field: {name: '场景感', en: 'FIELD', group: 'space'}, swarm: {name: '群体运动', en: 'SWARM', group: 'activity'}, flow: {name: '流向一致', en: 'COHERENCE', group: 'activity'}, texture: {name: '画面肌理', en: 'TEXTURE', group: 'material'}, flowX: {name: '画面流向', en: 'FLOW X', norm: v => clamp(v * .5 + .5)}
};
const vdNorm = (key, value) => VD_META[key]?.norm ? VD_META[key].norm(value) : clamp(value);

/* 声音基因：推导项以「从 0.5 出发的推力」表达，权重即可读的设计说明 */
const RECIPES = {
  pitch:   {name: '音高', en: 'PITCH', low: '低沉', high: '明亮', terms: [['size', -.62], ['L', .5], ['inflate', -.18]], hint: '越大越低、越亮越高'},
  bounce:  {name: 'Q弹', en: 'BOUNCE', low: '硬挺', high: 'Q弹', terms: [['elastic', .62], ['softness', .5], ['density', -.2]], hint: '弹性 × 柔软 → 下滑音高与果冻颤音'},
  body:    {name: '饱满', en: 'BODY', low: '轻薄', high: '饱满', terms: [['inflate', .52], ['size', .38], ['scatter', .26], ['absorb', .14], ['clarity', -.24]], hint: '体积与次表面散射 → 低中频与 Sub；越透明越轻'},
  warmth:  {name: '温润', en: 'WARMTH', low: '清冷', high: '温润', terms: [['warm', .46], ['lightWarm', .3], ['scatter', .22], ['gloss', -.22], ['clarity', -.12]], hint: '暖色、暖光、柔散射 → 低通与偶次谐波'},
  air:     {name: '通透', en: 'AIR', low: '闷', high: '通透', terms: [['transmission', .56], ['gloss', .3], ['L', .26], ['absorb', -.24]], hint: '透射（含色彩透明度）与光泽 → 高频空气感'},
  sparkle: {name: '光泽', en: 'SPARKLE', low: '哑光', high: '闪亮', terms: [['gloss', .4], ['lightI', .36], ['dispersion', .34], ['clearcoat', .18], ['lightEl', .14], ['clarity', .16]], hint: '高光、光强、色散、透明度与光源高度 → 铃音分音；光源方位 → 高光声像'},
  grain:   {name: '颗粒', en: 'GRAIN', low: '顺滑', high: '颗粒', terms: [['roughness', .5], ['grain', .56], ['velocity', .14]], hint: '粗糙与颗粒 → 噪声纹理'},
  attack:  {name: '柔和', en: 'SOFT ATTACK', low: '利落', high: '柔和', terms: [['softness', .46], ['scatter', .26], ['gloss', -.2], ['density', -.16]], hint: '平面按钮 = 利落点击；捏捏乐 = 柔软起音'},
  space:   {name: '空间', en: 'SPACE', low: '贴耳', high: '辽远', terms: [['depth', .72], ['room', .46], ['scatter', .08]], hint: '纵深与空间尺度 → 混响与距离'},
  harmony: {name: '和声', en: 'HARMONY', low: '单纯', high: '丰富', terms: [['C', .6], ['growth', .42], ['activity', .1]], hint: '彩度与生长 → 声部与扩展音'},
  width:   {name: '宽度', en: 'WIDTH', low: '集中', high: '宽阔', terms: [['dispersion', .46], ['turn', .34], ['aniso', .24], ['x', .0]], hint: '色散与转动 → 立体声宽度'},
  motion:  {name: '律动', en: 'MOTION', low: '静', high: '动', terms: [['activity', .5], ['pulse', .3], ['velocity', .32], ['swarm', .25]], hint: '活跃、速度与群体运动 → 事件密度'},
  ambience: {name: '氛围', en: 'AMBIENCE', low: '单体', high: '环境', terms: [['field', .85], ['texture', .25], ['room', .2], ['depth', .15]], hint: '场景感与画面肌理 → 持续音床、风声与远景空间'}
};

function identityColor(config) {
  return {L: config.lightness, C: config.chroma, h: config.hue};
}
function describe(engine) {
  const c = engine.config, s = engine.state, phys = physOf(c), shape = SHAPES[c.form.shape] || SHAPES.squircle;
  const morph = clamp(c.form.morph), r = engine.clock ? engine.clock.signals() : {pulse: 0, breath: .5};
  const id = identityColor(c), hueWarm = Math.cos((id.h - 55) * Math.PI / 180) * clamp(id.C / .12, .2, 1.4);
  const inflate = smoothstep(.12, .9, morph), softness = clamp(morph * .72 + phys.elastic * .32 - .04);
  const vd = {
    roundness: lerp(shape.corner, 1, morph * .78), inflate, softness, morph,
    size: clamp((c.form.size - .55) / .9 * (1 + (s.breath - .5) * .08)), aspect: shape.half[0] / shape.half[1],
    transmission: phys.transmission, gloss: 1 - phys.roughness, roughness: phys.roughness, dispersion: phys.dispersion, scatter: phys.scatter, grain: phys.grain,
    elastic: phys.elastic, density: phys.density, absorb: phys.absorb, clearcoat: phys.clearcoat, aniso: phys.aniso, clarity: phys.clarity,
    L: id.L, C: id.C, h: id.h, warm: clamp(hueWarm, -1, 1),
    lightI: c.light.intensity, lightWarm: c.light.warmth, lightEl: c.light.elevation, lightAz: c.light.azimuth,
    x: s.position.x, y: s.position.y, depth: clamp((s.depth + .6) / 1.6), room: c.space.roomSize,
    turn: clamp((Math.abs(s.rot.y) + Math.abs(s.rot.z) * .6 + Math.abs(s.rot.x) * .4) / 120 + Math.abs(engine.motion.spin) / 240, -1, 1),
    squash: clamp(Math.abs(s.compression) * 2.4), jelly: clamp(Math.abs(s.jelly)), stretch: s.stretch, velocity: engine.motion.speed, pressure: s.pressure,
    breath: s.breath, growth: s.growth, memory: s.memory, activity: s.activity, pulse: clamp(r.pulse),
    field: 0, swarm: 0, flow: 0, texture: 0, flowX: 0,
    source: 'pet'
  };
  const imp = engine.imported;
  if (imp?.active && imp.features) {
    const f = imp.features, k = clamp(imp.blend ?? 1), fld = clamp(f.fieldness ?? 0);
    const mix = (key, v) => { if (Number.isFinite(v)) vd[key] = lerp(vd[key], v, k); };
    /* 场景感越强，越以整帧色彩与运动场为准；单体的「软 / 弹 / 颗粒」只属于物体，不属于风景 */
    const L = lerp(f.L, f.gL ?? f.L, fld), Cc = lerp(f.C, f.gC ?? f.C, fld), hh = fld > .5 && Number.isFinite(f.gH) ? f.gH : f.h;
    mix('L', clamp(L, .35, .95)); mix('C', Cc); if (Number.isFinite(hh) && Cc > .015) vd.h = hh;
    mix('warm', Math.cos(((hh ?? 0) - 55) * Math.PI / 180) * clamp(Cc / .12, .2, 1.4));
    mix('roughness', clamp(f.edge * 1.6) * (1 - fld * .85)); mix('grain', clamp(f.edge * 1.2 + f.noise * .8) * (1 - fld * .85)); mix('gloss', clamp(f.highlight * 3 + (1 - f.edge) * .3));
    mix('size', lerp(clamp(f.coverage * 1.3), .78, fld)); mix('roundness', lerp(f.circularity, .5, fld)); mix('dispersion', clamp(f.colorSpread * 1.6));
    mix('activity', clamp(f.motion * 2.2 + .15)); mix('velocity', f.motion * 3);
    vd.elastic *= 1 - fld * .85 * k; vd.softness *= 1 - fld * .7 * k; vd.inflate *= 1 - fld * .6 * k;
    vd.room = lerp(vd.room, .9, fld * k);
    vd.field = fld * k; vd.swarm = clamp(f.swarm ?? 0) * k; vd.flow = clamp(f.coherence ?? 0) * k; vd.flowX = clamp((f.flowX ?? 0) * 2, -1, 1) * k;
    vd.texture = clamp(f.edge * 1.3 + f.noise * .5) * fld * k;
    if (Number.isFinite(f.cx)) { vd.x = lerp(vd.x, lerp(f.cx * 2 - 1, vd.flowX * .6, fld), k); vd.y = lerp(vd.y, lerp(f.cy * 2 - 1, 0, fld), k); }
    vd.source = imp.kind;
  }
  return vd;
}
function derive(engine, vd) {
  const c = engine.config, independent = engine.independentValue(), preset = PRESETS[c.voice];
  const out = {base: {}, bias: {}, offset: {}, final: {}, terms: {}};
  for (const [key, recipe] of Object.entries(RECIPES)) {
    let v = .5; const terms = [];
    for (const [field, w] of recipe.terms) {
      if (!w) continue;
      const raw = vdNorm(field, vd[field]), group = VD_META[field]?.group, val = group ? engine.map(group, raw, independent) : raw;
      const push = w * (val - .5); v += push; terms.push({field, weight: w, value: raw, mapped: val, push});
    }
    if (c.condition === 'onset' && key !== 'motion') v = .5;
    const base = clamp(lerp(.5, v, c.linkStrength));
    const bias = preset?.bias?.[key] || 0, offset = c.design?.[key] || 0;
    out.base[key] = base; out.bias[key] = bias; out.offset[key] = offset; out.final[key] = clamp(base + bias + offset);
    out.terms[key] = terms.sort((a, b) => Math.abs(b.push) - Math.abs(a.push));
  }
  const autoField = c.autoScore !== false && (vd.field || 0) > .5;
  out.auto = autoField;
  /* 自动选择需要稳定：候选须持续约 4 秒才切换，避免画面在阈值附近时音色来回跳 */
  const hold = (slot, candidate, sec) => { const st = engine._hold ||= {}, h = st[slot] ||= {value: candidate, cand: candidate, since: engine.time}; if (candidate === h.value) h.cand = candidate; else if (candidate !== h.cand) { h.cand = candidate; h.since = engine.time; } else if (engine.time - h.since > sec || engine.time < h.since) h.value = candidate; return h.value; };
  const fieldModel = hold('model', vd.swarm > .35 || vd.flow > .5 ? 'qin' : vd.L < .5 || vd.warm < -.25 ? 'xiao' : 'qin', 4);
  let model = preset ? preset.model : autoField ? fieldModel : (PHYS[c.material] || PHYS.jelly).model;
  if (!preset && !autoField && (c.transparency || 0) > .6 && CLEAR_OF[model]) model = CLEAR_OF[model];
  out.model = model;
  out.mode = preset?.mode === 'eastern' || c.musicMode === 'eastern' || autoField ? 'eastern' : c.musicMode;
  out.modeIdx = hold('mode', easternMode(vd), vd.source === 'pet' ? 0 : 3);
  return out;
}
const SNAP = [-12, -7, -5, 0, 5, 7, 12];
function compose(engine, vd, dna) {
  const c = engine.config, s = engine.state, p = c.synth, f = dna.final, independent = engine.independentValue();
  let model = MODELS[dna.model] || MODELS.bloop;
  /* 色彩透明度：默认音色逐渐长出玻璃分音、尾音更长、气息更少（与画面变透明同一个量） */
  const T = clamp(c.transparency || 0);
  if (T > .03 && !['glass', 'bell', 'muted'].includes(dna.model)) {
    const rest = [...model.partials.slice(1), ...MODELS.glass.partials.slice(1).map(([r, g, d]) => [r, g * T * .85, d])].sort((a, b) => b[1] - a[1]);
    model = {...model, name: T > .45 ? `${model.name} · 通透` : model.name, partials: [model.partials[0], ...rest], tail: model.tail + T * .5, click: model.click + T * .12, noise: model.noise * (1 - T * .6)};
  }
  const shift = SNAP.reduce((best, n) => Math.abs(n - (f.pitch - .5) * 26) < Math.abs(best - (f.pitch - .5) * 26) ? n : best, 0);
  const root = clamp(c.rootMidi + shift, 36, 84);
  /* Q弹：一个弹簧，两种感官。频率与阻尼由「Q弹」决定，写回共享引擎 */
  const bounceHz = lerp(1.7, 4.6, f.bounce), zeta = lerp(.42, .1, f.bounce), k = (2 * Math.PI * bounceHz) ** 2;
  engine.spring = {k, c: 2 * zeta * Math.sqrt(k)};
  const chord = CHORDS[c.chord], eastern = dna.mode === 'eastern';
  const modeIdx = dna.modeIdx ?? easternMode(vd), scale = easternScale(modeIdx);
  const growthVoices = clamp(1 + Math.floor(s.growth * chord.notes.length), 1, chord.notes.length);
  const harmonyVoices = clamp(2 + Math.round(f.harmony * (chord.notes.length - 2)), 1, chord.notes.length);
  let voices = p.fullChord ? chord.notes.length : c.scene === 'growth' ? Math.max(growthVoices, Math.min(harmonyVoices, 2)) : harmonyVoices;
  let intervals;
  if (eastern) {
    /* 东方：空五度 + 八度的持续音，再按「和声」加入调式音；音高用音分，不落入十二平均律 */
    const drone = [0, 702, 1200, 1200 + scale[1], 1200 + scale[3], 1902];
    voices = clamp(2 + Math.round(f.harmony * 4), 2, 6);
    intervals = drone.slice(0, voices).map(cents => root - 12 + cents / 100);
  } else intervals = chord.notes.slice(0, voices).map(n => root + n);
  if (p.voicing === 'open') for (let i = 1; i < intervals.length; i += 2) intervals[i] += 12;
  if (p.voicing === 'invert' && intervals.length > 1) intervals[0] += 12;
  if (p.voicing === 'drop2' && intervals.length > 2) intervals[intervals.length - 2] -= 12;
  const memory = engine.map('memory', s.memory, independent), depthN = vd.depth;
  const deformation = clamp(Math.abs(s.compression) * 1.8 + s.tension * .3 + Math.abs(s.jelly) * .5 + s.stretch * .6);
  const wobbleCents = lerp(5, 48, f.bounce);
  const deformMode = c.mappings.deformation;
  const doppler = clamp(-engine.motion.vz * 60 - engine.motion.vx * Math.sign(s.position.x || 1) * 8, -60, 60);
  const pitchBendCents = ['off', 'fixed'].includes(deformMode) ? 0 : clamp((deformMode === 'reverse' ? -1 : 1) * (s.jelly * wobbleCents - s.compression * 36 + s.stretch * 70 * (.4 + f.bounce) - s.pressure * 22) + doppler, -160, 160);
  const link = c.linkStrength, blend = (manual, linked) => lerp(manual, linked, link);
  const cutoffLinked = 520 * 2 ** (f.air * 3.3 + (1 - f.warmth) * 1.7) * (1 - depthN * .5) * (.9 + s.breath * .2);
  const cutoffHz = clamp(blend(p.cutoff, cutoffLinked * (p.cutoff / 2400) ** .5), 160, 12000);
  const attackMul = p.attack / .02, decayMul = p.decay / .28, releaseMul = p.release / .9;
  const attack = clamp(lerp(.002, .16, f.attack ** 1.3) * clamp(attackMul, .2, 6) * (model.swell ? 4 : 1), .002, 2);
  const decay = clamp(lerp(.07, .42, f.body) * (model.decay || 1) * clamp(decayMul, .2, 6), .02, 2);
  const release = clamp((lerp(.16, .85, f.body * .45 + f.space * .55) + model.tail * (.5 + f.sparkle * .5)) * clamp(releaseMul, .2, 6) * (1 + memory * .4 + s.releaseImpulse * .25), .05, 6);
  const noise = clamp(c.noise * .35 + f.grain * .42 + model.noise * .32 + s.tension * .08);
  const reverb = clamp(c.reverb * .45 + f.space * .55 + memory * .14 + depthN * .12, 0, .95);
  const pan = clamp(engine.map('space', (s.position.x + 1) / 2, independent)) * 2 - 1;
  const roughness = vd.roughness;
  const sound = {
    model: dna.model, modelName: model.name, modelDef: model,
    rootMidi: root, rootHz: SL.midiHz(root), chord: intervals.map(n => SL.midiHz(n)), intervals, voiceCount: voices,
    centroidNorm: clamp(f.air * .6 + (1 - f.warmth) * .4), cutoffHz, pan, elevation: s.position.y, distance: depthN, depth: s.depth,
    reverb, roomSize: clamp(c.space.roomSize * .6 + f.space * .4), noise, noiseCenter: lerp(650, 5200, f.air * .7 + f.grain * .3),
    fmIndex: clamp(p.fmIndex * (.35 + f.grain * 1.1), 0, 4), harmonics: clamp(Math.round(1 + f.sparkle * 4 + f.harmony * 2), 1, 8),
    attack, decay, release, sustain: p.sustain, resonance: clamp(p.resonance * (1 + f.bounce * .5), .1, 16),
    pitchBendCents, doppler, wobbleHz: bounceHz, wobbleCents, wobbleDecay: 1 / Math.max(.2, zeta * 2 * Math.PI * bounceHz),
    dropSemis: model.drop * lerp(.5, 10, f.bounce), dropTime: lerp(.03, .12, f.body),
    click: clamp(model.click * (1.15 - f.attack) * (1.1 - vd.inflate * .6)),
    sub: model.sub * f.body * p.sub, drive: clamp(p.drive + f.warmth * .16), airDb: lerp(-7, 5, f.air), bodyDb: lerp(-3, 5, f.body),
    sparkle: f.sparkle, sparklePan: clamp(Math.sin(c.light.azimuth * Math.PI / 180) * Math.cos(c.light.elevation * Math.PI / 180) * .8 + pan * .4, -1, 1), width: f.width, motionRate: blend(1, lerp(.6, 1.5, f.motion)), pulseDensity: .3 + f.motion * .7,
    deformation, memory, roughness, activity: s.activity,
    dispersion: vd.dispersion, elasticity: vd.elastic, partialSkew: 1 + vd.dispersion * .012 + vd.roughness * .02, air: lerp(.75, 1.25, f.air), body: lerp(.85, 1.2, f.body),
    wave: model.wave, transmission: vd.transmission, clarity: T, desaturate: 0, lens: physOf(c).ior,
    gain: c.condition === 'onset' ? .42 : 1, dna: f,
    eastern, mode: dna.mode, modeName: eastern ? EAST_MODES[modeIdx].name : c.musicMode === 'atonal' ? '非调性音集' : '调性和弦', modeFeel: eastern ? EAST_MODES[modeIdx].feel : '',
    scale, field: vd.field || 0, swarm: vd.swarm || 0, coherence: vd.flow || 0, flowX: vd.flowX || 0, texture: vd.texture || 0, ambience: f.ambience, autoScore: dna.auto
  };
  sound.pulseDensity *= 1 - sound.field * .7;
  sound.layers = {
    Sub: clamp(.25 + f.body * .5 + (1 - s.tension) * .1), Pulse: clamp(s.activity * (c.condition === 'onset' ? 1 : .7) * (.5 + f.motion * .5)),
    Breath: clamp(.18 + s.breath * .5 + noise * .3), Harmonic: clamp(voices / chord.notes.length * .7 + f.harmony * .2),
    Texture: clamp(noise + s.tension * .2), Memory: clamp(memory * .9)
  };
  return sound;
}
function visualOut(engine, vd, dna, sound) {
  const c = engine.config, s = engine.state, independent = engine.independentValue(), phys = physOf(c);
  const mappedL = engine.map('centroid', vd.L, independent), mappedC = engine.map('chromatic', vd.C / .3, independent) * .3;
  return {
    L: clamp(vd.L + (mappedL - vd.L) * .28 * c.linkStrength + (s.breath - .5) * .03, .35, .95),
    C: clamp(vd.C + (mappedC - vd.C) * .35 * c.linkStrength + s.activity * .015, .005, .3), h: vd.h,
    radius: clamp(1 + (s.breath - .5) * .12 + s.activity * .04 + s.compression * .3, .7, 1.25),
    grain: clamp(sound.noise * .7 + sound.deformation * .15), diffusion: clamp(vd.depth * .5 + sound.memory * .2),
    tension: s.tension, growth: s.growth, memory: sound.memory, position: {...s.position}, pulse: s.pulse,
    compression: c.condition === 'independent' ? (independent - .5) * .5 : s.compression, jelly: s.jelly, stretch: s.stretch,
    motionRate: sound.motionRate, roughness: vd.roughness, noise: sound.noise, deformation: sound.deformation, pitchBendCents: sound.pitchBendCents,
    transmission: phys.transmission, dispersion: phys.dispersion, lens: phys.ior, elasticity: phys.elastic, absorption: phys.absorb, desaturate: 0,
    independent: c.condition === 'independent', visible: c.condition !== 'audio', phys
  };
}

/* 色系：导入 JSON 的色谱优先；否则由身份色派生。滑块对导入色谱做相对旋转 / 明度 / 彩度偏移 */
function palette(config, visual) {
  const h = visual?.h ?? config.hue, L = visual?.L ?? config.lightness, C = visual?.C ?? config.chroma, p = config.palette;
  let stops, identity, bgTop, bgBot, deep, accent, trace;
  if (p && p.stops?.length >= 2) {
    const idHex = p.roles.identity || p.stops.reduce((best, st) => hexToOklch(st.hex).C > hexToOklch(best.hex).C ? st : best, p.stops[0]).hex;
    const id0 = hexToOklch(idHex), dh = h - id0.h, dL = L - id0.L, kC = id0.C > .005 ? C / id0.C : 1;
    const adjust = hex => { const o = hexToOklch(hex); return oklchToHex({L: clamp(o.L + dL * .8, .2, .98), C: clamp(o.C * kC, 0, .32), h: mod(o.h + dh, 360)}); };
    stops = p.stops.map(st => ({u: st.u, hex: adjust(st.hex)}));
    identity = adjust(idHex);
    const lightest = p.stops.reduce((a, b) => hexToOklch(a.hex).L > hexToOklch(b.hex).L ? a : b).hex, darkest = p.stops.reduce((a, b) => hexToOklch(a.hex).L < hexToOklch(b.hex).L ? a : b).hex;
    const bgSrc = hexToOklch(p.roles.background || p.roles.space || lightest);
    bgTop = oklchToHex({L: clamp(Math.max(.95, bgSrc.L), 0, .985), C: Math.min(.025, bgSrc.C * .35), h: bgSrc.h});
    bgBot = oklchToHex({L: clamp(Math.max(.88, bgSrc.L - .05), 0, .95), C: Math.min(.035, bgSrc.C * .5), h: bgSrc.h});
    deep = p.roles.trace ? adjust(p.roles.trace) : adjust(darkest);
    accent = p.roles.accent ? adjust(p.roles.accent) : p.roles.rhythm ? adjust(p.roles.rhythm) : oklchToHex({L: .74, C: .11, h: h + 62});
    trace = p.roles.trace ? adjust(p.roles.trace) : oklchToHex({L: .72, C: .06, h: h - 35});
  } else {
    identity = oklchToHex({L, C, h});
    stops = [
      {u: 0, hex: oklchToHex({L: Math.min(.95, L + .12), C: C * 1.15, h: h - 58})},
      {u: .28, hex: oklchToHex({L: Math.min(.93, L + .05), C: C * 1.35, h: h - 24})},
      {u: .55, hex: oklchToHex({L, C: C * 1.2, h})},
      {u: .8, hex: oklchToHex({L: Math.min(.92, L + .02), C: C * 1.4, h: h + 46})},
      {u: 1, hex: oklchToHex({L: Math.max(.5, L - .08), C: C * 1.45, h: h + 98})}
    ];
    bgTop = oklchToHex({L: .975, C: .008, h: h + 20}); bgBot = oklchToHex({L: .915, C: .016, h: h - 10});
    deep = oklchToHex({L: Math.max(.33, L - .32), C: C * .9, h: h - 8});
    accent = oklchToHex({L: .74, C: .11, h: h + 62}); trace = oklchToHex({L: .72, C: .06, h: h - 35});
  }
  const idc = hexToOklch(identity);
  return {
    identity, stops, bgTop, bgBot, deep, accent, trace,
    light: oklchToHex({L: Math.min(.96, idc.L + .16), C: idc.C * .55, h: idc.h + 4}),
    glow: oklchToHex({L: .9, C: Math.min(.09, idc.C * .8), h: idc.h}),
    cool: oklchToHex({L: .88, C: .075, h: idc.h - 40}),
    warm: oklchToHex({L: .89, C: .08, h: idc.h + 150}),
    sheen: [0, 1, 2, 3].map(k => oklchToHex({L: .84, C: .09, h: idc.h + 40 + k * 90})),
    imported: !!(p && p.stops?.length >= 2), name: p?.name || null
  };
}
const lutColorAt = (pal, u) => {
  const st = pal.stops; if (!st.length) return pal.identity;
  if (u <= st[0].u) return st[0].hex; if (u >= st[st.length - 1].u) return st[st.length - 1].hex;
  for (let i = 0; i < st.length - 1; i++) if (u >= st[i].u && u <= st[i + 1].u) {
    const t = (u - st[i].u) / Math.max(1e-4, st[i + 1].u - st[i].u), a = SL.parseHex(st[i].hex), b = SL.parseHex(st[i + 1].hex);
    return SL.toHex(a.map((v, j) => lerp(v, b[j], t)));
  }
  return pal.identity;
};

SL.Vision = {describe, derive, compose, visualOut, palette, lutColorAt, vdNorm, physOf};
Object.assign(SL, {PHYS, VOICE_MODELS: MODELS, VOICE_PRESETS: PRESETS, VD_META, DNA_RECIPES: RECIPES, EAST_MODES, easternScale, easternMode, PENTA});
})();
