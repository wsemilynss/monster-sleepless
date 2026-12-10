/* ============================================================
   声音实验室 · 乐器库（全部实时合成，不加载采样）
   · 拨弦：Karplus–Strong 延迟线（古筝 / 琵琶 / 古琴 / 扬琴 / 中阮 / 吉他 / 竖琴）
   · 金石与敲击：模态合成（编钟一钟双音 / 磬 / 云锣 / 钢片琴 / 颤音琴 / 马林巴 / 钢琴近似）
   · 拉弦：锯齿激励 + 琴筒共振峰 + 弓噪声 + 滑音（二胡 / 京胡 / 大提琴 / 弦乐）
   · 吹管：谐波谱 + 气息噪声 + 笛膜（笛子 / 箫 / 埙 / 唢呐 / 笙 / 葫芦丝 / 长笛 / 单簧管）
   · FM：电钢琴 / FM 钟；减法合成：生命合成器；打击：电子鼓组 / 民族打击乐
   同一套代码可在实时 AudioContext 与离线 OfflineAudioContext 中运行（用于音色指纹与分轨）。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp, lerp, midiHz} = SL;

const CATEGORIES = [
  {id: 'east-pluck', name: '东方 · 弹拨', en: 'CHINESE PLUCKED'},
  {id: 'east-wind', name: '东方 · 吹管', en: 'CHINESE WIND'},
  {id: 'east-bow', name: '东方 · 拉弦', en: 'CHINESE BOWED'},
  {id: 'east-perc', name: '东方 · 金石打击', en: 'CHINESE PERCUSSION'},
  {id: 'life', name: '生命感 · 视觉推导', en: 'LIVING'},
  {id: 'keys', name: '键盘', en: 'KEYS'},
  {id: 'mallet', name: '钟琴 · 敲击', en: 'MALLETS'},
  {id: 'strings', name: '弦乐 · 拨弦', en: 'STRINGS'},
  {id: 'wind', name: '木管', en: 'WOODWIND'},
  {id: 'synth', name: '合成器', en: 'SYNTH'},
  {id: 'bass', name: '贝斯', en: 'BASS'},
  {id: 'drums', name: '鼓组', en: 'DRUMS'}
];

/* 参数目录：vis = [声音基因, 方向]——「视觉联动」开启时，该参数随视觉推导值偏移 */
const SPEC = {
  level: {name: '音量', en: 'LEVEL', min: 0, max: 1, unit: '%'},
  bright: {name: '亮度', en: 'BRIGHT', min: 0, max: 1, unit: '%', vis: ['sparkle', 1]},
  decay: {name: '余韵', en: 'SUSTAIN', min: 0, max: 1, unit: '%', vis: ['space', 1]},
  pos: {name: '拨弦位置', en: 'PLUCK POS', min: .04, max: .5, unit: 'pos'},
  body: {name: '琴体共鸣', en: 'BODY', min: 0, max: 1, unit: '%', vis: ['body', 1]},
  vibrato: {name: '揉弦 · 颤音', en: 'VIBRATO', min: 0, max: 1, unit: '%', vis: ['bounce', 1]},
  slide: {name: '滑音 · 绰', en: 'SLIDE', min: 0, max: 1, unit: '%', vis: ['motion', 1]},
  tremolo: {name: '轮指', en: 'TREMOLO', min: 0, max: 1, unit: '%'},
  hard: {name: '槌硬度', en: 'HARDNESS', min: 0, max: 1, unit: '%', vis: ['attack', -1]},
  tone: {name: '明亮', en: 'TONE', min: 0, max: 1, unit: '%', vis: ['sparkle', 1]},
  beat: {name: '拍频', en: 'BEATING', min: 0, max: 1, unit: '%', vis: ['width', 1]},
  strike: {name: '敲击位置', en: 'STRIKE', min: 0, max: 1, unit: 'strike'},
  trem: {name: '颤音马达', en: 'TREMOLO', min: 0, max: 1, unit: '%', vis: ['motion', 1]},
  bark: {name: '击弦感', en: 'BARK', min: 0, max: 1, unit: '%', vis: ['attack', -1]},
  pressure: {name: '弓压', en: 'BOW PRESSURE', min: 0, max: 1, unit: '%', vis: ['grain', 1]},
  attack: {name: '起音', en: 'ATTACK', min: 0, max: 1, unit: '%', vis: ['attack', 1]},
  breath: {name: '气息', en: 'BREATH', min: 0, max: 1, unit: '%', vis: ['air', 1]},
  membrane: {name: '笛膜', en: 'MEMBRANE', min: 0, max: 1, unit: '%', vis: ['grain', 1]},
  ornament: {name: '倚音 · 打音', en: 'ORNAMENT', min: 0, max: 1, unit: '%'},
  harmony: {name: '和音', en: 'CHORD', min: 0, max: 1, unit: '%', vis: ['harmony', 1]},
  drone: {name: '附管持续音', en: 'DRONE', min: 0, max: 1, unit: '%', vis: ['ambience', 1]},
  tune: {name: '音高', en: 'TUNE', min: -12, max: 12, unit: 'st'},
  wave: {name: '波形', en: 'WAVE', min: 0, max: 3, unit: 'step', steps: ['正弦', '三角', '锯齿', '方波']},
  detune: {name: '失谐', en: 'DETUNE', min: 0, max: 50, unit: 'ct', vis: ['width', 1]},
  unison: {name: '齐奏声部', en: 'UNISON', min: 1, max: 5, unit: 'step', steps: ['1', '2', '3', '4', '5']},
  sub: {name: '次低音', en: 'SUB OSC', min: 0, max: 1, unit: '%', vis: ['body', 1]},
  noise: {name: '噪声', en: 'NOISE', min: 0, max: 1, unit: '%', vis: ['grain', 1]},
  cutoff: {name: '截止', en: 'CUTOFF', min: 0, max: 1, unit: 'hz', vis: ['air', 1]},
  reso: {name: '共振', en: 'RESO', min: 0, max: 1, unit: '%'},
  envAmt: {name: '滤波包络', en: 'ENV AMT', min: 0, max: 1, unit: '%'},
  atk: {name: 'Attack', en: 'A', min: 0, max: 1, unit: 'time', vis: ['attack', 1]},
  dec: {name: 'Decay', en: 'D', min: 0, max: 1, unit: 'time'},
  sus: {name: 'Sustain', en: 'S', min: 0, max: 1, unit: '%'},
  rel: {name: 'Release', en: 'R', min: 0, max: 1, unit: 'time', vis: ['space', 1]},
  lfoRate: {name: 'LFO 速率', en: 'LFO RATE', min: 0, max: 1, unit: 'lfo'},
  lfoDepth: {name: 'LFO 深度', en: 'LFO DEPTH', min: 0, max: 1, unit: '%', vis: ['bounce', 1]},
  drive: {name: '驱动', en: 'DRIVE', min: 0, max: 1, unit: '%', vis: ['warmth', 1]},
  glide: {name: '滑音', en: 'GLIDE', min: 0, max: 1, unit: '%'},
  drift: {name: '模拟漂移', en: 'DRIFT', min: 0, max: 1, unit: '%'},
  bounce: {name: 'Q弹下滑', en: 'BOUNCE', min: 0, max: 1, unit: '%', vis: ['bounce', 1]}
};
const VIS_RANGE = .9;

/* 共振峰 / 琴体：[频率, Q, 增益 dB] */
const I = [];
const def = (o) => { I.push(o); return o; };
/* ---------- 东方弹拨 ---------- */
def({id: 'guzheng', name: '古筝', en: 'Guzheng', cat: 'east-pluck', engine: 'pluck', color: '#d79a5b', range: [43, 96],
  p: {level: .8, bright: .72, decay: .78, pos: .16, body: .6, vibrato: .35, slide: .12, tremolo: 0},
  body: [[180, 1.2, 6], [420, 1.5, 4], [2500, .9, 2.5]], t60: [1.6, 7], ring: .35,
  note: '二十一弦 · 雁柱。右手拨弦、左手按音「揉」出上扬的颤动；Karplus–Strong 延迟线 + 桐木面板共振。'});
def({id: 'pipa', name: '琵琶', en: 'Pipa', cat: 'east-pluck', engine: 'pluck', color: '#c97c5d', range: [45, 93],
  p: {level: .8, bright: .86, decay: .45, pos: .08, body: .55, vibrato: .2, slide: .1, tremolo: .35},
  body: [[300, 1.4, 5], [1100, 1.2, 4], [3200, 1, 3]], t60: [.6, 3.2], ring: .12,
  note: '近琴马处弹挑，音头清脆；「轮指」以 12–16 Hz 连续弹奏把短音连成长线。'});
def({id: 'guqin', name: '古琴', en: 'Guqin', cat: 'east-pluck', engine: 'pluck', color: '#8f7356', range: [36, 79],
  p: {level: .85, bright: .32, decay: .82, pos: .12, body: .7, vibrato: .45, slide: .45, tremolo: 0},
  body: [[110, 1.3, 6], [260, 1.2, 4], [900, 1, -3]], t60: [2, 8], ring: .5, friction: 1,
  note: '七弦 · 桐木。暗、长、空：绰（下方滑入）、注（上方滑落）、吟猱（迟到的颤动），走手时的丝弦摩擦声。'});
def({id: 'yangqin', name: '扬琴', en: 'Yangqin', cat: 'east-pluck', engine: 'pluck', color: '#c9a25f', range: [45, 96],
  p: {level: .72, bright: .8, decay: .6, pos: .2, body: .45, vibrato: 0, slide: 0, tremolo: 0},
  body: [[350, 1, 3], [1800, 1, 5], [5000, .8, 3]], t60: [1.2, 5], ring: .4, hammer: 1, double: 4,
  note: '竹槌击弦，同音两弦略有失谐，产生金属般的「拍频」光泽。'});
def({id: 'ruan', name: '中阮', en: 'Zhongruan', cat: 'east-pluck', engine: 'pluck', color: '#b8875e', range: [40, 84],
  p: {level: .82, bright: .5, decay: .55, pos: .24, body: .65, vibrato: .15, slide: .05, tremolo: 0},
  body: [[200, 1.2, 6], [700, 1.2, 3]], t60: [1, 4], ring: .2,
  note: '圆形音箱，音色圆润温和，常作中音声部。'});
/* ---------- 东方吹管 ---------- */
def({id: 'dizi', name: '笛子', en: 'Dizi', cat: 'east-wind', engine: 'wind', color: '#7fb08c', range: [60, 96],
  p: {level: .7, breath: .35, bright: .65, vibrato: .4, membrane: .55, ornament: .35, attack: .25},
  harm: [1, .55, .28, .14, .07, .03], noiseQ: 3, buzz: 1,
  note: '竹笛贴「笛膜」，膜片随气柱共振产生明亮的沙音；打音、倚音是北派笛的灵魂。'});
def({id: 'xiao', name: '箫', en: 'Xiao', cat: 'east-wind', engine: 'wind', color: '#7f9b8f', range: [55, 86],
  p: {level: .75, breath: .6, bright: .25, vibrato: .3, ornament: .1, attack: .55},
  harm: [1, .18, .06, .02], noiseQ: 1.4,
  note: '竖吹，无膜，气声多、起收缓，幽远而近人声。'});
def({id: 'xun', name: '埙', en: 'Xun', cat: 'east-wind', engine: 'wind', color: '#a57b5c', range: [52, 79],
  p: {level: .75, breath: .55, bright: .12, vibrato: .2, ornament: 0, attack: .5},
  harm: [1, .05, .015], noiseQ: 1,
  note: '陶土闭管（亥姆霍兹共鸣），近乎纯音，低沉空洞。'});
def({id: 'suona', name: '唢呐', en: 'Suona', cat: 'east-wind', engine: 'wind', color: '#d4744e', range: [60, 93],
  p: {level: .55, breath: .2, bright: .9, vibrato: .55, ornament: .3, attack: .15},
  harm: 'saw', reed: 1, formants: [[1250, 1.5, 10], [2700, 2, 7], [3600, 2, 5]],
  note: '双簧 + 铜碗喇叭口，强烈的共振峰与大幅度颤音，穿透力极强。'});
def({id: 'sheng', name: '笙', en: 'Sheng', cat: 'east-wind', engine: 'wind', color: '#b5a06a', range: [55, 91],
  p: {level: .6, breath: .2, bright: .55, vibrato: .1, harmony: .6, attack: .3},
  harm: [1, .7, .5, .36, .26, .18, .12, .08], freeReed: 1, chord: [0, 7, 12],
  note: '自由簧多管同奏：一个音常带四度 / 五度 / 八度「和音」，是最古老的和声乐器。'});
def({id: 'hulusi', name: '葫芦丝', en: 'Hulusi', cat: 'east-wind', engine: 'wind', color: '#9fb07a', range: [57, 81],
  p: {level: .65, breath: .25, bright: .45, vibrato: .45, drone: .45, attack: .3},
  harm: [1, .5, .34, .2, .1], freeReed: 1, droneNote: 7,
  note: '葫芦为气室，自由簧发声；附管持续一个不变的音，主管在其上歌唱。'});
/* ---------- 东方拉弦 ---------- */
def({id: 'erhu', name: '二胡', en: 'Erhu', cat: 'east-bow', engine: 'bowed', color: '#b05e5e', range: [55, 91],
  p: {level: .7, pressure: .5, bright: .6, vibrato: .55, slide: .5, attack: .35},
  formants: [[850, 2, 9], [1600, 3, 6], [3200, 2, 4]], hp: 220,
  note: '蟒皮琴筒，琴码压在皮膜上：鼻音般的共振峰与连续滑音，近似人声的哭腔。'});
def({id: 'jinghu', name: '京胡', en: 'Jinghu', cat: 'east-bow', engine: 'bowed', color: '#c06b4a', range: [62, 96],
  p: {level: .55, pressure: .65, bright: .85, vibrato: .4, slide: .35, attack: .2},
  formants: [[1500, 2, 9], [3000, 2, 7]], hp: 450,
  note: '竹筒小琴，音高、亮、硬，京剧伴奏的主奏乐器。'});
def({id: 'matouqin', name: '马头琴', en: 'Morin khuur', cat: 'east-bow', engine: 'bowed', color: '#93715a', range: [43, 79],
  p: {level: .72, pressure: .4, bright: .35, vibrato: .35, slide: .3, attack: .45},
  formants: [[300, 1.5, 6], [900, 1.5, 5], [2200, 1, 2]], hp: 90,
  note: '梯形木箱与马尾弦，低沉宽厚，带草原的辽远气息。'});
/* ---------- 东方金石 ---------- */
def({id: 'bianzhong', name: '编钟', en: 'Bianzhong', cat: 'east-perc', engine: 'modal', color: '#8aa38f', range: [48, 88],
  p: {level: .75, hard: .55, decay: .55, tone: .55, beat: .35, strike: 0},
  modes: [[1, 1, 1], [2.45, .42, .55], [3.62, .26, .4], [5.1, .14, .28], [6.9, .07, .2]], twoTone: 2 ** (3 / 12), t60: [1.2, 4.5],
  note: '合瓦形钟体，一钟双音：敲「正鼓」得基音，敲「侧鼓」得高小三度的第二音（曾侯乙编钟）。'});
def({id: 'qing', name: '磬', en: 'Qing', cat: 'east-perc', engine: 'modal', color: '#8a8f9a', range: [48, 84],
  p: {level: .75, hard: .6, decay: .6, tone: .5, beat: .45},
  modes: [[1, 1, 1], [2.43, .5, .6], [3.92, .3, .42], [5.6, .16, .3]], t60: [1.5, 5],
  note: '石板曲尺形，非谐分音与拍频长尾，「金声玉振」中的「玉振」。'});
def({id: 'yunluo', name: '云锣', en: 'Yunluo', cat: 'east-perc', engine: 'modal', color: '#a0947a', range: [60, 93],
  p: {level: .7, hard: .7, decay: .45, tone: .6, beat: .3},
  modes: [[1, 1, 1], [1.52, .35, .7], [2.03, .3, .5], [2.6, .15, .35]], t60: [.8, 3], glide: .03,
  note: '架上十面小锣，各有定音，敲击后音高微微上扬。'});
def({id: 'cn-perc', name: '民族打击乐', en: 'Chinese Percussion', cat: 'east-perc', engine: 'perc', kit: 'cn', color: '#b3684f', range: [36, 53],
  p: {level: .8, tune: 0, decay: .55, tone: .55},
  note: '堂鼓 · 板鼓 · 檀板 · 木鱼 · 梆子 · 铙钹 · 大锣（音高下坠）· 小锣（音高上扬）· 碰铃。'});
/* ---------- 生命感 ---------- */
def({id: 'life', name: '光宠 · 视觉推导音色', en: 'Living Voice', cat: 'life', engine: 'life', color: '#b48fd8', range: [36, 96],
  p: {level: .85},
  note: '直接演奏由视觉识别得到的主体音色：形态、材质、色彩、光一变，这条轨的音色就跟着变。'});
def({id: 'q-bounce', name: 'Q弹合成', en: 'Bouncy Synth', cat: 'life', engine: 'synth', color: '#e3a1c8', range: [40, 96],
  p: {level: .7, wave: 0, detune: 6, unison: 1, sub: .5, noise: .02, cutoff: .55, reso: .3, envAmt: .5, atk: .05, dec: .35, sus: .25, rel: .3, lfoRate: .45, lfoDepth: .15, drive: .1, glide: .05, drift: .2, bounce: .7},
  note: '起音音高下滑 + 与画面弹簧同频的颤动：把「啵」做成可以演奏的旋律乐器。'});
def({id: 'frost-pad', name: '磨砂铺底', en: 'Frost Pad', cat: 'life', engine: 'synth', color: '#b9c7d8', range: [36, 88],
  p: {level: .55, wave: 2, detune: 18, unison: 3, sub: .2, noise: .25, cutoff: .38, reso: .15, envAmt: .2, atk: .7, dec: .6, sus: .8, rel: .75, lfoRate: .25, lfoDepth: .2, drive: .05, glide: 0, drift: .45, bounce: 0},
  note: '半透明散射的声音版本：宽齐奏、柔低通与细颗粒气息。'});
/* ---------- 键盘 ---------- */
def({id: 'piano', name: '原声钢琴（加法近似）', en: 'Piano', cat: 'keys', engine: 'modal', color: '#3c3a46', range: [21, 108],
  p: {level: .75, hard: .55, decay: .55, tone: .55, beat: .3},
  piano: 1, t60: [2, 9], damp: .1,
  note: '弦的非谐性（伸展的泛音）+ 双弦拍频 + 制音器；不是采样，是近似模型。'});
def({id: 'epiano', name: '电钢琴', en: 'Electric Piano', cat: 'keys', engine: 'fm', color: '#d0866b', range: [28, 103],
  p: {level: .7, tone: .45, decay: .55, bark: .45, trem: .3},
  ops: [{ratio: 1, index: 1.6, decay: 1.2}, {ratio: 14, index: 2.2, decay: .05}], t60: [1.5, 5],
  note: '两算子 FM（Chowning 1973）：音叉式的「击弦」瞬态与柔和的本体。'});
def({id: 'musicbox', name: '八音盒', en: 'Music Box', cat: 'keys', engine: 'modal', color: '#e0b8a8', range: [60, 108],
  p: {level: .6, hard: .85, decay: .4, tone: .8, beat: .15},
  modes: [[1, 1, 1], [2.97, .22, .35], [5.85, .1, .18]], t60: [.8, 3],
  note: '钢片簧舌被拨动，高、亮、短，带一点不稳定的拍频。'});
/* ---------- 敲击 ---------- */
def({id: 'celesta', name: '钢片琴', en: 'Celesta', cat: 'mallet', engine: 'modal', color: '#c8b6e8', range: [60, 108],
  p: {level: .7, hard: .5, decay: .45, tone: .55, beat: .1},
  modes: [[1, 1, 1], [2, .15, .5], [3, .06, .3], [4.1, .05, .2]], t60: [.9, 3],
  note: '琴槌击打钢片 + 木质共鸣箱，清透如玻璃。'});
def({id: 'glock', name: '钟琴', en: 'Glockenspiel', cat: 'mallet', engine: 'modal', color: '#d8c7f0', range: [72, 108],
  p: {level: .6, hard: .75, decay: .55, tone: .7, beat: .1},
  modes: [[1, 1, 1], [2.71, .32, .5], [5.15, .16, .3]], t60: [1, 3.5],
  note: '金属音条的非谐分音 1 : 2.71 : 5.15。'});
def({id: 'vibes', name: '颤音琴', en: 'Vibraphone', cat: 'mallet', engine: 'modal', color: '#9fb8d8', range: [53, 89],
  p: {level: .7, hard: .4, decay: .65, tone: .45, beat: .05, trem: .45},
  modes: [[1, 1, 1], [4, .35, .45], [10, .1, .2]], t60: [1.5, 6], damp: .35,
  note: '铝音条调谐到 1 : 4 : 10，共鸣管里的旋转叶片带来颤音。'});
def({id: 'marimba', name: '马林巴', en: 'Marimba', cat: 'mallet', engine: 'modal', color: '#b98a64', range: [45, 96],
  p: {level: .8, hard: .45, decay: .35, tone: .4, beat: 0},
  modes: [[1, 1, 1], [3.93, .3, .35], [9.24, .08, .15]], t60: [.35, 1.8],
  note: '红木音条调谐到 1 : 3.93 : 9.24，温暖而短。'});
/* ---------- 弦乐 ---------- */
def({id: 'guitar', name: '尼龙吉他', en: 'Nylon Guitar', cat: 'strings', engine: 'pluck', color: '#c49a6c', range: [40, 88],
  p: {level: .8, bright: .48, decay: .55, pos: .2, body: .65, vibrato: .1, slide: 0, tremolo: 0},
  body: [[100, 1.5, 6], [220, 1.2, 4], [2500, 1, 2]], t60: [1, 4.5], ring: .2,
  note: '尼龙弦 + 云杉面板，柔和温暖。'});
def({id: 'harp', name: '竖琴', en: 'Harp', cat: 'strings', engine: 'pluck', color: '#d6b88a', range: [24, 103],
  p: {level: .75, bright: .42, decay: .7, pos: .48, body: .45, vibrato: 0, slide: 0, tremolo: 0},
  body: [[180, 1, 4], [900, 1, 2]], t60: [1.5, 6], ring: .6,
  note: '在弦中点拨奏，偶次谐波被抵消，音色圆润。'});
def({id: 'strings', name: '弦乐合奏', en: 'String Ensemble', cat: 'strings', engine: 'bowed', color: '#a07f6a', range: [28, 96],
  p: {level: .6, pressure: .35, bright: .45, vibrato: .4, slide: .1, attack: .65},
  formants: [[400, 1, 4], [1200, 1, 3]], hp: 60, ensemble: 3,
  note: '多把琴的微小失谐叠加成宽阔的弦乐群。'});
def({id: 'cello', name: '大提琴', en: 'Cello', cat: 'strings', engine: 'bowed', color: '#8b5e4c', range: [36, 79],
  p: {level: .7, pressure: .45, bright: .4, vibrato: .45, slide: .15, attack: .45},
  formants: [[220, 1.2, 6], [600, 1.2, 4], [2000, 1, 2]], hp: 50,
  note: '低音区温厚的弓弦乐器。'});
/* ---------- 木管 ---------- */
def({id: 'flute', name: '长笛', en: 'Flute', cat: 'wind', engine: 'wind', color: '#a8c4cf', range: [60, 96],
  p: {level: .65, breath: .3, bright: .4, vibrato: .4, ornament: 0, attack: .3},
  harm: [1, .3, .1, .04], noiseQ: 2,
  note: '边棱音，气息柔和，泛音稀少。'});
def({id: 'clarinet', name: '单簧管', en: 'Clarinet', cat: 'wind', engine: 'wind', color: '#6f7b8f', range: [50, 91],
  p: {level: .65, breath: .12, bright: .45, vibrato: .1, ornament: 0, attack: .25},
  harm: [1, .02, .6, .02, .35, .02, .2, .01, .1], noiseQ: 2,
  note: '圆柱形闭管：以奇次谐波为主，木质的空心感。'});
/* ---------- 合成器 ---------- */
def({id: 'warm-pad', name: '温暖铺底', en: 'Warm Pad', cat: 'synth', engine: 'synth', color: '#e3b69a', range: [36, 88],
  p: {level: .55, wave: 2, detune: 12, unison: 3, sub: .25, noise: .03, cutoff: .42, reso: .1, envAmt: .25, atk: .62, dec: .6, sus: .8, rel: .7, lfoRate: .2, lfoDepth: .12, drive: .15, glide: 0, drift: .35, bounce: 0},
  note: '三声部锯齿齐奏 + 缓慢开启的低通，模拟复音合成器的厚度。'});
def({id: 'square-lead', name: '方波主音', en: 'Square Lead', cat: 'synth', engine: 'synth', color: '#9fc3e0', range: [48, 96],
  p: {level: .55, wave: 3, detune: 8, unison: 2, sub: .3, noise: 0, cutoff: .62, reso: .35, envAmt: .4, atk: .04, dec: .3, sus: .7, rel: .25, lfoRate: .55, lfoDepth: .1, drive: .25, glide: .25, drift: .2, bounce: 0},
  note: '单音主奏，滑音与延迟颤音。'});
def({id: 'pluck-synth', name: '合成拨奏', en: 'Synth Pluck', cat: 'synth', engine: 'synth', color: '#f0c38a', range: [40, 96],
  p: {level: .6, wave: 2, detune: 6, unison: 2, sub: .1, noise: .05, cutoff: .3, reso: .45, envAmt: .8, atk: .01, dec: .28, sus: 0, rel: .25, lfoRate: .3, lfoDepth: 0, drive: .1, glide: 0, drift: .15, bounce: 0},
  note: '滤波包络快速关闭，形成拨弦般的音头。'});
def({id: 'syn-strings', name: '合成弦乐', en: 'Synth Strings', cat: 'synth', engine: 'synth', color: '#d7a6a6', range: [36, 91],
  p: {level: .5, wave: 2, detune: 22, unison: 5, sub: 0, noise: .02, cutoff: .5, reso: .05, envAmt: .1, atk: .55, dec: .5, sus: .85, rel: .55, lfoRate: .4, lfoDepth: .08, drive: 0, glide: 0, drift: .5, bounce: 0},
  note: '五声部失谐齐奏，七十年代弦乐机的质感。'});
/* ---------- 贝斯 ---------- */
def({id: 'analog-bass', name: '模拟贝斯', en: 'Analog Bass', cat: 'bass', engine: 'synth', color: '#6c5a8c', range: [24, 60],
  p: {level: .7, wave: 2, detune: 4, unison: 1, sub: .7, noise: 0, cutoff: .3, reso: .4, envAmt: .55, atk: .01, dec: .35, sus: .5, rel: .15, lfoRate: .3, lfoDepth: 0, drive: .35, glide: .15, drift: .2, bounce: 0},
  note: '锯齿 + 次低音方波，24 dB 低通与驱动饱和。'});
def({id: 'sub-bass', name: '正弦低音', en: 'Sub Bass', cat: 'bass', engine: 'synth', color: '#56507a', range: [24, 55],
  p: {level: .75, wave: 0, detune: 0, unison: 1, sub: .3, noise: 0, cutoff: .2, reso: 0, envAmt: .1, atk: .03, dec: .4, sus: .85, rel: .2, lfoRate: .3, lfoDepth: 0, drive: .2, glide: .1, drift: .05, bounce: 0},
  note: '几乎纯正弦的身体感低频。'});
def({id: 'fm-bell', name: 'FM 钟', en: 'FM Bell', cat: 'mallet', engine: 'fm', color: '#a9c9c0', range: [48, 100],
  p: {level: .6, tone: .6, decay: .7, bark: .2, trem: 0},
  ops: [{ratio: 3.5, index: 4, decay: 2.4}, {ratio: 7.1, index: .8, decay: .3}], t60: [2, 7],
  note: '非整数频率比的 FM 产生钟一样的非谐分音。'});
/* ---------- 参考采样：从参考音频里分离出的真实音符 / 击点 ---------- */
def({id: 'ref-sampler', hidden: true, name: '参考采样音色', en: 'Reference Sampler', cat: 'life', engine: 'sampler', color: '#7fa7c9', range: [24, 108],
  p: {level: 1, tune: 0, bright: .5, body: .5, rel: .3},
  note: '由参考音频分离出的真实音符采样（谐波掩模提取）：未编辑的音符原样还原，改音高时按采样移调，改力度时按比例增益。'});
def({id: 'ref-drums', hidden: true, name: '参考采样鼓组', en: 'Reference Drums', cat: 'drums', engine: 'sampler', kit: 'kit', drum: true, color: '#8a7f99', range: [35, 51],
  p: {level: 1, tune: 0, bright: .5, body: .5, rel: .2},
  note: '参考音频里最干净的击点（HPSS 分出瞬态）按力度分层，每一次击点使用真实的鼓声采样。'});
/* ---------- 参考模拟（加法重合成，分离失败时的回退） ---------- */
def({id: 'resynth', name: '参考模拟音色', en: 'Reference Resynth', cat: 'life', engine: 'resynth', color: '#7fa7c9', range: [24, 108],
  p: {level: .8, bright: .5, atk: .12, dec: .45, sus: .6, rel: .4, noise: .15, vibrato: .15, body: .5},
  note: '加法重合成：谐波幅度、频谱包络、起音 / 衰减、颤音与气息噪声都取自导入的参考音频。旋钮在识别值上微调。'});
/* ---------- 鼓 ---------- */
def({id: 'drum-kit', name: '电子鼓组', en: 'Electronic Kit', cat: 'drums', engine: 'perc', kit: 'kit', color: '#7a7488', range: [35, 51],
  p: {level: .8, tune: 0, decay: .5, tone: .55},
  note: 'Kick · Snare · Clap · Hat · Tom · Crash，全部由振荡器与噪声合成。'});

const BY_ID = Object.fromEntries(I.map(d => [d.id, d]));
const PIECES = {
  kit: {35: ['Kick 2', 'kick2'], 36: ['Kick', 'kick'], 37: ['Rim', 'rim'], 38: ['Snare', 'snare'], 39: ['Clap', 'clap'], 42: ['Hat 闭', 'hat'], 45: ['Tom 低', 'tomL'], 46: ['Hat 开', 'ohat'], 48: ['Tom 高', 'tomH'], 49: ['Crash', 'crash'], 51: ['Ride', 'ride']},
  cn: {36: ['堂鼓', 'tanggu'], 38: ['板鼓', 'bangu'], 39: ['檀板', 'ban'], 41: ['木鱼', 'muyu'], 42: ['梆子', 'bangzi'], 46: ['铙钹', 'naobo'], 49: ['大锣', 'daluo'], 51: ['小锣', 'xiaoluo'], 53: ['碰铃', 'pengling']}
};
/* GM 音色号，仅用于导出 MIDI 时让其他软件选到相近的音色 */
const GM = {guzheng: 107, pipa: 106, guqin: 107, yangqin: 15, ruan: 105, dizi: 73, xiao: 77, xun: 79, suona: 111, sheng: 22, hulusi: 109, erhu: 110, jinghu: 110, matouqin: 110, bianzhong: 14, qing: 14, yunluo: 112, life: 88, 'q-bounce': 81, 'frost-pad': 89, piano: 0, epiano: 4, musicbox: 10, celesta: 8, glock: 9, vibes: 11, marimba: 12, guitar: 24, harp: 46, strings: 48, cello: 42, flute: 73, clarinet: 71, 'warm-pad': 89, 'square-lead': 80, 'pluck-synth': 84, 'syn-strings': 50, 'analog-bass': 38, 'sub-bass': 38, 'fm-bell': 14};

/* ---------- 工具 ---------- */
const caches = {noise: new WeakMap(), wave: new WeakMap(), curve: new Map(), ks: new Map()};
function noiseBuf(ctx) {
  let b = caches.noise.get(ctx); if (b) return b;
  const n = ctx.sampleRate * 2; b = ctx.createBuffer(1, n, ctx.sampleRate); const d = b.getChannelData(0); let s = 1234567;
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s / 0x3fffffff - 1; }
  caches.noise.set(ctx, b); return b;
}
function wave(ctx, harm) {
  let m = caches.wave.get(ctx); if (!m) caches.wave.set(ctx, m = new Map());
  const key = harm.join(','); if (m.has(key)) return m.get(key);
  const real = new Float32Array(harm.length + 1), imag = new Float32Array(harm.length + 1);
  harm.forEach((a, i) => { imag[i + 1] = a; });
  const w = ctx.createPeriodicWave(real, imag); m.set(key, w); return w;
}
function curve(amount) {
  const k = Math.round(amount * 20) / 20; if (caches.curve.has(k)) return caches.curve.get(k);
  const n = 1024, c = new Float32Array(n), g = 1 + k * 8;
  for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1; c[i] = Math.tanh(x * g) / Math.tanh(g); }
  caches.curve.set(k, c); return c;
}
const nyq = ctx => ctx.sampleRate * .45;
const env = (param, when, peak, a, d, s, r, end) => {
  param.setValueAtTime(0, when); param.linearRampToValueAtTime(peak, when + a);
  param.setTargetAtTime(peak * s, when + a, Math.max(.005, d / 3));
  param.setTargetAtTime(0, Math.max(when + a + .001, end), Math.max(.008, r / 4));
};
const peaking = (ctx, list, amount, src) => {
  let node = src;
  for (const [f, q, g] of list || []) { const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = q; b.gain.value = g * amount; node.connect(b); node = b; }
  return node;
};
/* 节点回收：全部声源结束后才断开整条链（各分音结束时间不同） */
const reclaim = (sources, nodes) => {
  let left = sources.length;
  const done = () => { if (--left > 0) return; for (const n of [...sources, ...nodes]) { try { n.disconnect(); } catch {} } };
  for (const s of sources) s.onended = done;
};

/* ---------- Karplus–Strong ---------- */
function ksRender(sr, freq, o) {
  const a = .5 + o.bright * .46, N = Math.max(4, Math.round(sr / freq + (1 - a))), period = N - (1 - a), rate = freq * period / sr;
  const g = Math.pow(10, -3 / (o.t60 * freq)), len = Math.floor(sr * Math.min(o.t60 * 1.05 + .1, 9));
  const out = new Float32Array(len), d = new Float32Array(N);
  let seed = (Math.floor(freq * 977) ^ 0x5bd1e995) >>> 0 || 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  if (o.hammer) { const w = Math.max(2, Math.round(N * lerp(.4, .08, o.bright))); for (let i = 0; i < N; i++) d[i] = i < w ? Math.sin(Math.PI * i / w) * (1 + rnd() * .15) : rnd() * .04; }
  else { let lp = 0; const k = .12 + o.bright * .85; for (let i = 0; i < N; i++) { lp += k * (rnd() - lp); d[i] = lp; } }
  const P = Math.max(1, Math.round(o.pos * N)), src = d.slice();
  for (let i = 0; i < N; i++) d[i] = src[i] - (i >= P ? src[i - P] : src[i - P + N]) * .92;
  let mean = 0; for (let i = 0; i < N; i++) mean += d[i]; mean /= N;
  let peak = 1e-6; for (let i = 0; i < N; i++) { d[i] -= mean; peak = Math.max(peak, Math.abs(d[i])); }
  for (let i = 0; i < N; i++) d[i] /= peak;
  let idx = 0;
  for (let i = 0; i < len; i++) { const cur = d[idx], nx = d[idx + 1 === N ? 0 : idx + 1]; out[i] = cur; d[idx] = g * (a * cur + (1 - a) * nx); idx = idx + 1 === N ? 0 : idx + 1; }
  const fade = Math.min(len, Math.floor(sr * .05)); for (let i = 0; i < fade; i++) out[len - 1 - i] *= i / fade;
  return {data: out, rate};
}
function ksBuffer(ctx, inst, freq, o) {
  const key = `${inst.id}|${freq.toFixed(1)}|${o.bright.toFixed(2)}|${o.t60.toFixed(2)}|${o.pos.toFixed(2)}|${ctx.sampleRate}`;
  let hit = caches.ks.get(key);
  if (!hit) {
    const r = ksRender(ctx.sampleRate, freq, {...o, hammer: inst.hammer}), buf = ctx.createBuffer(1, r.data.length, ctx.sampleRate);
    buf.copyToChannel ? buf.copyToChannel(r.data, 0) : buf.getChannelData(0).set(r.data);
    hit = {buf, rate: r.rate}; caches.ks.set(key, hit);
    if (caches.ks.size > 180) caches.ks.delete(caches.ks.keys().next().value);
  } else { caches.ks.delete(key); caches.ks.set(key, hit); }
  return hit;
}

/* ---------- 各引擎 ---------- */
function playPluck(ctx, out, inst, p, n) {
  const f = midiHz(n.m), [t0, t1] = inst.t60, t60 = lerp(t0, t1, p.decay) * clamp((220 / f) ** .32, .35, 1.8);
  const end = n.when + n.dur, ring = inst.ring * (.4 + p.decay), stop = end + ring * 4 + .1;
  const voice = ctx.createGain(), tone = ctx.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = clamp(lerp(1400, 14000, p.bright) * (.55 + n.vel * .5), 600, nyq(ctx)); tone.Q.value = .4;
  const bodyOut = peaking(ctx, inst.body, .3 + p.body * .9, tone);
  bodyOut.connect(voice); voice.connect(out);
  voice.gain.setValueAtTime(p.level * (.25 + n.vel * .75) * .72, n.when);
  voice.gain.setTargetAtTime(0, end, Math.max(.02, ring));
  const sources = [], nodes = [voice, tone, bodyOut];
  const hits = p.tremolo > .05 && n.dur > .22 ? Math.min(48, Math.floor(n.dur * (10 + p.tremolo * 7))) : 1;
  for (let h = 0; h < hits; h++) {
    const at = n.when + h / (10 + p.tremolo * 7);
    for (const det of inst.double ? [-inst.double, inst.double] : [0]) {
      const {buf, rate} = ksBuffer(ctx, inst, f, {bright: clamp(p.bright * (.7 + n.vel * .4) - (h ? .1 : 0)), t60, pos: p.pos});
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf; s.playbackRate.value = rate; s.detune.value = det;
      g.gain.value = (h ? .55 + (h % 2) * .15 : 1) * (inst.double ? .62 : 1);
      if (h === 0 && p.slide > .02) { s.detune.setValueAtTime(det - p.slide * (inst.friction ? 260 : 140), at); s.detune.linearRampToValueAtTime(det, at + .05 + p.slide * .22); }
      if (h === 0 && p.vibrato > .02 && n.dur > .25) {
        const l = ctx.createOscillator(), lg = ctx.createGain(), on = at + .16 + (1 - p.vibrato) * .2;
        l.frequency.value = 4.6 + p.vibrato * 1.6; lg.gain.setValueAtTime(0, at); lg.gain.setValueAtTime(0, on); lg.gain.linearRampToValueAtTime(10 + p.vibrato * 34, on + .3);
        const bias = ctx.createConstantSource ? ctx.createConstantSource() : null;
        if (bias) { const bg = ctx.createGain(); bias.offset.value = 1; bg.gain.setValueAtTime(0, on); bg.gain.linearRampToValueAtTime(p.vibrato * 14, on + .3); bias.connect(bg); bg.connect(s.detune); bias.start(at); bias.stop(stop); sources.unshift(bias); nodes.push(bg); }
        l.connect(lg); lg.connect(s.detune); l.start(at); l.stop(stop); sources.unshift(l); nodes.push(lg);
      }
      s.connect(g); g.connect(tone); s.start(at); s.stop(Math.min(stop, at + buf.duration)); sources.push(s); nodes.push(g);
    }
  }
  if (inst.friction && p.slide > .1) {
    const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
    ns.buffer = noiseBuf(ctx); nf.type = 'bandpass'; nf.frequency.value = clamp(f * 5, 800, 5000); nf.Q.value = 2;
    ng.gain.setValueAtTime(0, n.when); ng.gain.linearRampToValueAtTime(.05 * p.slide * n.vel, n.when + .03); ng.gain.setTargetAtTime(0, n.when + .05 + p.slide * .2, .05);
    ns.connect(nf); nf.connect(ng); ng.connect(voice); ns.start(n.when, (f * 13) % 1.5); ns.stop(n.when + .6); sources.unshift(ns); nodes.push(nf, ng);
  }
  reclaim(sources, nodes); return stop;
}

function pianoModes(f) {
  const B = .00012 * (f / 130) ** 1.2, modes = [];
  for (let k = 1; k <= 8; k++) { const r = k * Math.sqrt(1 + B * k * k); if (f * r > 16000) break; modes.push([r, 1 / k ** 1.05, 1 / (1 + (k - 1) * .45)]); }
  return modes;
}
function playModal(ctx, out, inst, p, n) {
  const f = midiHz(n.m), [t0, t1] = inst.t60, T = lerp(t0, t1, p.decay) * clamp((261 / f) ** .3, .4, 2);
  const voice = ctx.createGain(), tone = ctx.createBiquadFilter(), sources = [], nodes = [voice, tone];
  tone.type = 'lowpass'; tone.frequency.value = clamp(lerp(2000, 16000, p.tone) * (.6 + n.vel * .5), 800, nyq(ctx));
  tone.connect(voice); voice.connect(out);
  voice.gain.value = p.level * (.2 + n.vel * .8) * .5;
  let modes = inst.piano ? pianoModes(f) : inst.modes;
  const groups = inst.twoTone ? [[1, 1 - (p.strike ?? 0) * .85], [inst.twoTone, .15 + (p.strike ?? 0) * .85]] : [[1, 1]];
  let maxEnd = n.when, tremLfo = null;
  const trem = (inst.id === 'vibes' && p.trem > .03) ? (() => { const tg = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain(); tg.gain.value = 1 - p.trem * .35; l.frequency.value = 3 + p.trem * 4; lg.gain.value = p.trem * .35; l.connect(lg); lg.connect(tg.gain); l.start(n.when); tremLfo = l; sources.unshift(l); nodes.push(tg, lg); return tg; })() : null;
  const dest = trem ? (trem.connect(tone), trem) : tone;
  for (const [gr, gw] of groups) {
    modes.forEach(([ratio, amp, dmul], k) => {
      const pf = f * ratio * gr; if (pf > 17000 || gw < .02) return;
      const hard = clamp(p.hard * (.6 + n.vel * .5)), a = amp * gw * (k ? hard ** (.4 + k * .25) * 1.3 + .05 : 1);
      const dur = T * dmul * (inst.piano ? 1 : 1 - k * .04), att = lerp(.012, .0015, hard);
      const pair = p.beat > .02 && (inst.piano ? k < 3 : true) ? [-1, 1] : [0];
      for (const side of pair) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = pf + side * p.beat * (inst.piano ? .9 : 2.4) * (1 + k * .3);
        if (inst.glide) { o.frequency.setValueAtTime(pf * (1 - inst.glide), n.when); o.frequency.exponentialRampToValueAtTime(pf, n.when + .12); }
        g.gain.setValueAtTime(0, n.when); g.gain.linearRampToValueAtTime(a / pair.length, n.when + att);
        g.gain.setTargetAtTime(0, n.when + att, Math.max(.02, dur / 6.9));
        if (inst.damp) g.gain.setTargetAtTime(0, n.when + n.dur, inst.damp);
        const e = n.when + Math.min(dur * 1.1, inst.damp ? n.dur + inst.damp * 6 : 12) + .05;
        o.connect(g); g.connect(dest); o.start(n.when); o.stop(e); sources.push(o); nodes.push(g); maxEnd = Math.max(maxEnd, e);
      }
    });
  }
  /* 槌头瞬态：硬槌更亮更响 */
  const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
  ns.buffer = noiseBuf(ctx); nf.type = 'bandpass'; nf.frequency.value = clamp(f * (2 + p.hard * 4), 600, 9000); nf.Q.value = 1.2;
  ng.gain.setValueAtTime(.18 * p.hard * n.vel, n.when); ng.gain.exponentialRampToValueAtTime(.0001, n.when + .012 + (1 - p.hard) * .02);
  ns.connect(nf); nf.connect(ng); ng.connect(tone); ns.start(n.when, (f * 7) % 1.5); ns.stop(n.when + .06); sources.unshift(ns); nodes.push(nf, ng);
  tremLfo?.stop(maxEnd);
  reclaim(sources, nodes); return maxEnd;
}

function playFM(ctx, out, inst, p, n) {
  const f = midiHz(n.m), [t0, t1] = inst.t60, T = lerp(t0, t1, p.decay) * clamp((261 / f) ** .25, .5, 1.6), end = n.when + n.dur, stop = Math.min(n.when + T + .1, end + .6);
  const car = ctx.createOscillator(), amp = ctx.createGain(), pan = ctx.createStereoPanner(), sources = [car], nodes = [amp, pan];
  car.frequency.value = f;
  inst.ops.forEach((op, i) => {
    const m = ctx.createOscillator(), mg = ctx.createGain(), idx = op.index * (i ? .4 + p.bark * 1.4 : .5 + p.tone * 1.2) * (.5 + n.vel * .7);
    m.frequency.value = f * op.ratio; mg.gain.setValueAtTime(f * idx, n.when); mg.gain.setTargetAtTime(f * idx * .08, n.when, Math.max(.01, op.decay * (i ? 1 : .4 + p.decay)));
    m.connect(mg); mg.connect(car.frequency); m.start(n.when); m.stop(stop); sources.unshift(m); nodes.push(mg);
  });
  amp.gain.setValueAtTime(0, n.when); amp.gain.linearRampToValueAtTime(p.level * (.25 + n.vel * .7) * .32, n.when + .003);
  amp.gain.setTargetAtTime(0, n.when + .003, T / 6.9); amp.gain.setTargetAtTime(0, end, .09);
  if (p.trem > .03) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 2.5 + p.trem * 4; lg.gain.value = p.trem * .7; l.connect(lg); lg.connect(pan.pan); l.start(n.when); l.stop(stop); sources.unshift(l); nodes.push(lg); }
  car.connect(amp); amp.connect(pan); pan.connect(out); car.start(n.when); car.stop(stop);
  reclaim(sources, nodes); return stop;
}

function playBowed(ctx, out, inst, p, n, x) {
  const f = midiHz(n.m), end = n.when + n.dur, rel = .12 + (1 - p.pressure) * .25, stop = end + rel * 5;
  const voice = ctx.createGain(), hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), sources = [], nodes = [voice, hp, lp];
  hp.type = 'highpass'; hp.frequency.value = inst.hp || 80; lp.type = 'lowpass'; lp.frequency.value = Math.min(nyq(ctx), lerp(1800, 9000, p.bright) * (.8 + p.pressure * .4)); lp.Q.value = .5;
  const form = peaking(ctx, inst.formants, .6 + p.pressure * .5, hp); form.connect(lp); lp.connect(voice); voice.connect(out); nodes.push(form);
  const att = lerp(.02, .45, p.attack) * (1.2 - p.pressure * .4);
  env(voice.gain, n.when, p.level * (.3 + n.vel * .7) * .34, att, .3, .85, rel, end);
  const prev = x.prev != null && x.prevEnd != null && n.when - x.prevEnd < .25 ? x.prev : null;
  const count = inst.ensemble || 1;
  for (let v = 0; v < count; v++) {
    const o = ctx.createOscillator(), g = ctx.createGain(), pn = ctx.createStereoPanner();
    o.type = 'sawtooth'; o.detune.value = count > 1 ? (v - (count - 1) / 2) * 9 : 0; pn.pan.value = count > 1 ? (v - (count - 1) / 2) * .5 : 0; g.gain.value = 1 / Math.sqrt(count);
    if (prev != null && p.slide > .02) { o.frequency.setValueAtTime(midiHz(prev), n.when); o.frequency.exponentialRampToValueAtTime(f, n.when + .04 + p.slide * .22); }
    else { o.frequency.setValueAtTime(f * (1 - p.slide * .03), n.when); o.frequency.exponentialRampToValueAtTime(f, n.when + .06 + p.slide * .1); }
    if (p.vibrato > .02) {
      const l = ctx.createOscillator(), lg = ctx.createGain(), on = n.when + .2 + (1 - p.vibrato) * .25;
      l.frequency.value = 5.2 + p.vibrato * 1.3 + v * .17; lg.gain.setValueAtTime(0, n.when); lg.gain.setValueAtTime(0, on); lg.gain.linearRampToValueAtTime(8 + p.vibrato * 30, on + .4);
      l.connect(lg); lg.connect(o.detune); l.start(n.when); l.stop(stop); sources.push(l); nodes.push(lg);
    }
    o.connect(g); g.connect(pn); pn.connect(hp); o.start(n.when); o.stop(stop); sources.push(o); nodes.push(g, pn);
  }
  const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
  ns.buffer = noiseBuf(ctx); ns.loop = true; nf.type = 'bandpass'; nf.frequency.value = clamp(f * 3.5, 900, 7000); nf.Q.value = .9;
  ng.gain.value = .25 + p.pressure * .9;
  ns.connect(nf); nf.connect(ng); ng.connect(hp); ns.start(n.when, (f * 3) % 1.7); ns.stop(stop); sources.unshift(ns); nodes.push(nf, ng);
  reclaim(sources, nodes); return stop;
}

function playWind(ctx, out, inst, p, n, x) {
  const f = midiHz(n.m), end = n.when + n.dur, rel = .08 + p.attack * .25, stop = end + rel * 5;
  const voice = ctx.createGain(), lp = ctx.createBiquadFilter(), sources = [], nodes = [voice, lp];
  lp.type = 'lowpass'; lp.frequency.value = clamp(f * lerp(3, 14, p.bright), 600, nyq(ctx)); lp.Q.value = .4;
  let post = lp;
  if (inst.formants) { post = peaking(ctx, inst.formants, 1, lp); nodes.push(post); }
  post.connect(voice); voice.connect(out);
  const att = lerp(.015, .25, p.attack);
  env(voice.gain, n.when, p.level * (.3 + n.vel * .7) * (inst.reed ? .2 : .55), att, .2, .9, rel, end);
  const pitches = [[0, 1]];
  if (inst.chord && p.harmony > .05) inst.chord.slice(1).forEach((iv, i) => pitches.push([iv, p.harmony * (i ? .45 : .7)]));
  for (const [iv, w] of pitches) {
    const o = ctx.createOscillator(), g = ctx.createGain(), fo = f * 2 ** (iv / 12);
    if (inst.harm === 'saw') o.type = 'sawtooth'; else o.setPeriodicWave(wave(ctx, inst.harm));
    o.frequency.value = fo; g.gain.value = w / Math.sqrt(pitches.length);
    if (inst.freeReed) o.detune.value = iv ? (iv % 2 ? 3 : -3) : 0;
    if (inst.reed) { o.detune.setValueAtTime(-80, n.when); o.detune.linearRampToValueAtTime(0, n.when + .08); }
    if (iv === 0 && p.ornament > .25) { o.detune.setValueAtTime(200, n.when); o.detune.setValueAtTime(200, n.when + .03 + p.ornament * .03); o.detune.linearRampToValueAtTime(0, n.when + .05 + p.ornament * .04); }
    if (p.vibrato > .02) {
      const l = ctx.createOscillator(), lg = ctx.createGain(), on = n.when + .15 + (1 - p.vibrato) * .3, depth = (inst.reed ? 22 : 8) + p.vibrato * (inst.reed ? 30 : 18);
      l.frequency.value = (inst.reed ? 5.8 : 4.8) + p.vibrato; lg.gain.setValueAtTime(0, n.when); lg.gain.setValueAtTime(0, on); lg.gain.linearRampToValueAtTime(depth, on + .35);
      l.connect(lg); lg.connect(o.detune); l.start(n.when); l.stop(stop); sources.push(l); nodes.push(lg);
    }
    let src = o;
    if (inst.reed) { const ws = ctx.createWaveShaper(); ws.curve = curve(.55); o.connect(ws); src = ws; nodes.push(ws); }
    src.connect(g); g.connect(lp); o.start(n.when); o.stop(stop); sources.push(o); nodes.push(g);
    /* 笛膜：气柱振动带动膜片，失真的高频「沙音」 */
    if (iv === 0 && inst.buzz && p.membrane > .03) {
      const ws = ctx.createWaveShaper(), hp = ctx.createBiquadFilter(), bg = ctx.createGain();
      ws.curve = curve(.9); hp.type = 'highpass'; hp.frequency.value = 2400; bg.gain.value = p.membrane * .32;
      o.connect(ws); ws.connect(hp); hp.connect(bg); bg.connect(voice); nodes.push(ws, hp, bg);
    }
  }
  if (inst.droneNote != null && p.drone > .03) {
    const dm = (x.key ?? 60) + inst.droneNote, o = ctx.createOscillator(), g = ctx.createGain();
    let m = dm; while (m > n.m - 3) m -= 12; while (m < n.m - 15) m += 12;
    o.setPeriodicWave(wave(ctx, inst.harm)); o.frequency.value = midiHz(m); g.gain.value = p.drone * .45;
    o.connect(g); g.connect(lp); o.start(n.when); o.stop(stop); sources.push(o); nodes.push(g);
  }
  const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
  ns.buffer = noiseBuf(ctx); ns.loop = true; nf.type = 'bandpass'; nf.frequency.value = clamp(f * (inst.noiseQ > 2 ? 2 : 1.3), 300, 9000); nf.Q.value = inst.noiseQ || 1.5;
  ng.gain.setValueAtTime(0, n.when); ng.gain.linearRampToValueAtTime(p.breath * .9 + .05, n.when + att * .6 + .01); ng.gain.setTargetAtTime(p.breath * .45, n.when + att, .1);
  ns.connect(nf); nf.connect(ng); ng.connect(voice); ns.start(n.when, (f * 11) % 1.7); ns.stop(stop); sources.unshift(ns); nodes.push(nf, ng);
  reclaim(sources, nodes); return stop;
}

const WAVES = ['sine', 'triangle', 'sawtooth', 'square'];
function playSynth(ctx, out, inst, p, n, x) {
  const f = midiHz(n.m), end = n.when + n.dur;
  const A = .001 + p.atk ** 2 * 2.2, D = .02 + p.dec ** 2 * 2, S = p.sus, R = .02 + p.rel ** 2 * 4, stop = end + R * 1.2 + .05;
  const amp = ctx.createGain(), f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), drv = ctx.createWaveShaper(), sources = [], nodes = [amp, f1, f2, drv];
  const cut = Math.min(nyq(ctx), 80 * 2 ** (p.cutoff * 7.6)), peak = clamp(cut * (1 + p.envAmt * 10), 60, nyq(ctx));
  for (const fl of [f1, f2]) { fl.type = 'lowpass'; fl.Q.value = fl === f1 ? .5 + p.reso * 14 : .7; fl.frequency.setValueAtTime(cut, n.when); fl.frequency.linearRampToValueAtTime(peak, n.when + Math.max(.004, A)); fl.frequency.setTargetAtTime(cut + (peak - cut) * S, n.when + A, Math.max(.01, D / 3)); fl.frequency.setTargetAtTime(cut, end, Math.max(.01, R / 4)); }
  drv.curve = curve(p.drive); drv.oversample = '2x';
  f1.connect(f2); f2.connect(drv); drv.connect(amp); amp.connect(out);
  env(amp.gain, n.when, p.level * (.3 + n.vel * .7) * .32, A, D, S, R, end);
  const prev = x.prev != null && p.glide > .02 && x.prevEnd != null && n.when - x.prevEnd < .3 ? midiHz(x.prev) : null;
  const glideT = .01 + p.glide * .35, uni = Math.round(clamp(p.unison, 1, 5)), type = WAVES[Math.round(clamp(p.wave, 0, 3))];
  const drift = (seed) => ((Math.sin(seed * 12.9898 + n.m * 78.233) * 43758.5453) % 1) * p.drift * 14;
  const lfo = p.lfoDepth > .01 ? ctx.createOscillator() : null, lg = lfo ? ctx.createGain() : null;
  if (lfo) { lfo.frequency.value = .2 + p.lfoRate ** 2 * 11; lg.gain.setValueAtTime(0, n.when); lg.gain.linearRampToValueAtTime(p.lfoDepth * 45, n.when + .35); lfo.connect(lg); lfo.start(n.when); lfo.stop(stop); sources.push(lfo); nodes.push(lg); }
  const add = (freq, typ, det, pan, gain) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), pn = ctx.createStereoPanner(); o.type = typ; o.detune.value = det; pn.pan.value = pan; g.gain.value = gain;
    if (prev) { o.frequency.setValueAtTime(prev * freq / f, n.when); o.frequency.exponentialRampToValueAtTime(freq, n.when + glideT); } else o.frequency.value = freq;
    if (p.bounce > .02) { const drop = 2 ** (p.bounce * 7 / 12); o.frequency.setValueAtTime(freq * drop, n.when); o.frequency.exponentialRampToValueAtTime(freq, n.when + .04 + p.bounce * .07); }
    if (lg) lg.connect(o.detune);
    o.connect(g); g.connect(pn); pn.connect(f1); o.start(n.when); o.stop(stop); sources.push(o); nodes.push(g, pn);
  };
  for (let u = 0; u < uni; u++) { const spread = uni > 1 ? u / (uni - 1) - .5 : 0; add(f, type, spread * p.detune * 2 + drift(u + 1), spread * 1.2, 1 / Math.sqrt(uni)); }
  if (p.sub > .02) add(f / 2, 'square', drift(9) * .5, 0, p.sub * .5);
  if (p.bounce > .02) { const wob = ctx.createOscillator(), wg = ctx.createGain(); wob.frequency.value = lerp(1.7, 4.6, p.bounce) * 2; wg.gain.setValueAtTime(p.bounce * .35, n.when); wg.gain.setTargetAtTime(0, n.when + .05, .25); wob.connect(wg); wg.connect(amp.gain); wob.start(n.when); wob.stop(stop); sources.unshift(wob); nodes.push(wg); }
  if (p.noise > .01) { const ns = ctx.createBufferSource(), ng = ctx.createGain(); ns.buffer = noiseBuf(ctx); ns.loop = true; ng.gain.value = p.noise * .35; ns.connect(ng); ng.connect(f1); ns.start(n.when, (f * 5) % 1.5); ns.stop(stop); sources.unshift(ns); nodes.push(ng); }
  reclaim(sources, nodes); return stop;
}

/* ---------- 参考模拟（加法重合成） ---------- */
const DEFAULT_PROFILE = {harm: [1, .5, .33, .25, .2, .16, .13, .1, .08, .06, .05, .04], noiseHz: 3000, noiseQ: .8, vibHz: 5.2, vibCt: 14};
function envAt(env, hz) {
  const b = env.bands, n = b.length, u = Math.log(Math.max(hz, 1) / env.f0) / Math.log(env.f1 / env.f0) * (n - 1);
  if (u <= 0) return b[0]; if (u >= n - 1) return b[n - 1];
  const i = Math.floor(u), t = u - i; return b[i] * (1 - t) + b[i + 1] * t;
}
function playResynth(ctx, out, inst, p, n, x) {
  const pr = x.profile || DEFAULT_PROFILE, f = midiHz(n.m), end = n.when + n.dur;
  const A = .001 + p.atk ** 2 * 2.2, D = .02 + p.dec ** 2 * 2, S = p.sus, R = .02 + p.rel ** 2 * 4, stop = end + R * 1.2 + .05;
  const tilt = (p.bright - .5) * 1.6, amps = [];
  for (let k = 1; k <= 24 && f * k < nyq(ctx); k++) {
    let a = pr.harm ? (pr.harm[k - 1] ?? pr.harm[pr.harm.length - 1] * .5 ** (k - pr.harm.length)) : pr.env ? 10 ** ((envAt(pr.env, f * k) - envAt(pr.env, f)) / 20) : 1 / k;
    amps.push(Math.max(0, a) * k ** tilt);
  }
  const top = Math.max(...amps, 1e-6), harm = amps.map(a => Math.round(a / top * 200) / 200);
  const amp = ctx.createGain(), shelf = ctx.createBiquadFilter(), sources = [], nodes = [amp, shelf];
  shelf.type = 'lowshelf'; shelf.frequency.value = 260; shelf.gain.value = (p.body - .5) * 14;
  shelf.connect(amp); amp.connect(out);
  env(amp.gain, n.when, p.level * (.3 + n.vel * .7) * .3, A, D, S, R, end);
  const voices = pr.ensemble ? [-pr.ensemble, pr.ensemble] : [0];
  const vib = p.vibrato > .01 ? ctx.createOscillator() : null, vg = vib ? ctx.createGain() : null;
  if (vib) { vib.frequency.value = pr.vibHz || 5.2; vg.gain.setValueAtTime(0, n.when); vg.gain.linearRampToValueAtTime(p.vibrato * (pr.vibCt || 14), n.when + .18 + A); vib.connect(vg); vib.start(n.when); vib.stop(stop); sources.push(vib); nodes.push(vg); }
  for (const det of voices) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.setPeriodicWave(wave(ctx, harm)); o.frequency.value = f; o.detune.value = det; g.gain.value = 1 / Math.sqrt(voices.length);
    if (vg) vg.connect(o.detune);
    o.connect(g); g.connect(shelf); o.start(n.when); o.stop(stop); sources.push(o); nodes.push(g);
  }
  if (p.noise > .01) {
    const ns = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
    ns.buffer = noiseBuf(ctx); ns.loop = true; bp.type = 'bandpass'; bp.frequency.value = clamp(pr.noiseHz || f * 3, 120, nyq(ctx) * .9); bp.Q.value = pr.noiseQ || .8;
    ng.gain.setValueAtTime(0, n.when); ng.gain.linearRampToValueAtTime(p.noise * .6, n.when + Math.max(.004, A * .6)); ng.gain.setTargetAtTime(p.noise * .6 * (.3 + S * .7), n.when + A, Math.max(.01, D / 3));
    ns.connect(bp); bp.connect(ng); ng.connect(shelf); ns.start(n.when, (f * 7) % 1.7); ns.stop(stop); sources.unshift(ns); nodes.push(bp, ng);
  }
  reclaim(sources, nodes); return stop;
}

/* ---------- 参考采样回放 ---------- */
const drumClass = m => m <= 37 ? 0 : m <= 41 ? 1 : 2;
function playSampler(ctx, out, inst, p, n, x) {
  const bank = SL.Banks?.get(x.profile?.bank); if (!bank) return n.when;
  const drum = bank.kind === 'drums', items = bank.items;
  let ix = Number.isInteger(n.k) && items[n.k] && (!drum || items[n.k].cls === drumClass(n.m)) ? n.k : -1;
  if (ix < 0) {
    let bd = Infinity;
    items.forEach((c, i) => { const d = drum ? (c.cls === drumClass(n.m) ? Math.abs(c.v - n.vel) : 9) : Math.abs(c.mi - n.m) + Math.abs(Math.log2(Math.max(.05, c.dur) / Math.max(.05, n.dur))) * .6; if (d < bd) { bd = d; ix = i; } });
  }
  const it = items[ix], buf = ix >= 0 ? bank.buffer(ix) : null; if (!it || !buf) return n.when;
  const rate = drum ? 2 ** (p.tune / 12) : 2 ** ((n.m - it.mi + p.tune) / 12), when0 = n.when - it.pre / rate, startAt = Math.max(when0, ctx.currentTime), off = Math.max(0, startAt - when0) * rate;
  if (off >= buf.duration - .01) return n.when;
  const src = ctx.createBufferSource(), g = ctx.createGain(), sources = [src], nodes = [g];
  src.buffer = buf; src.playbackRate.value = rate;
  const lvl = p.level * clamp(n.vel / Math.max(.12, it.v), .35, 2.2) ** .8, natEnd = startAt + (buf.duration - off) / rate;
  let end = natEnd;
  g.gain.setValueAtTime(off > 0 ? 0 : lvl, startAt); if (off > 0) g.gain.linearRampToValueAtTime(lvl, startAt + .004);
  const noteEnd = n.when + n.dur;
  if (!drum && n.dur < it.dur * .7 && noteEnd < natEnd - .05) { const rel = .03 + p.rel * .5; g.gain.setValueAtTime(lvl, noteEnd); g.gain.setTargetAtTime(0, noteEnd, rel / 3); end = noteEnd + rel * 1.4; }
  let head = g;
  if (Math.abs(p.bright - .5) > .02) { const f = ctx.createBiquadFilter(); f.type = 'highshelf'; f.frequency.value = 4000; f.gain.value = (p.bright - .5) * 16; head.connect(f); head = f; nodes.push(f); }
  if (Math.abs(p.body - .5) > .02) { const f = ctx.createBiquadFilter(); f.type = 'lowshelf'; f.frequency.value = 220; f.gain.value = (p.body - .5) * 12; head.connect(f); head = f; nodes.push(f); }
  src.connect(g); head.connect(out); src.start(startAt, off); src.stop(end + .02);
  reclaim(sources, nodes); return end;
}

/* ---------- 打击乐 ---------- */
function playPerc(ctx, out, inst, p, n) {
  const piece = PIECES[inst.kit][Math.round(n.m)]; if (!piece) return n.when;
  const kind = piece[1], tu = 2 ** (p.tune / 12), dk = lerp(.45, 1.8, p.decay), when = n.when, vel = (.25 + n.vel * .75) * p.level;
  const g = ctx.createGain(), sources = [], nodes = [g]; g.gain.value = vel * .55; g.connect(out);
  const osc = (type, f0, f1, t, dur, amp = 1, dest = g) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0 * tu, when); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1 * tu, when + t); og.gain.setValueAtTime(amp, when); og.gain.exponentialRampToValueAtTime(.0001, when + dur * dk); o.connect(og); og.connect(dest); o.start(when); o.stop(when + dur * dk + .05); sources.push(o); nodes.push(og); };
  const noise = (type, freq, q, dur, amp = 1, at = when, dest = g) => { const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), ng = ctx.createGain(); s.buffer = noiseBuf(ctx); fl.type = type; fl.frequency.value = freq * tu; fl.Q.value = q; ng.gain.setValueAtTime(amp, at); ng.gain.exponentialRampToValueAtTime(.0001, at + dur * dk); s.connect(fl); fl.connect(ng); ng.connect(dest); s.start(at, (freq % 1.3)); s.stop(at + dur * dk + .05); sources.unshift(s); nodes.push(fl, ng); };
  const modal = (f0, ratios, dur, amp = 1, bend = 1, bendT = .3) => ratios.forEach(([r, a, d], i) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(f0 * r * tu, when); if (bend !== 1) o.frequency.exponentialRampToValueAtTime(f0 * r * tu * bend, when + bendT); og.gain.setValueAtTime(0, when); og.gain.linearRampToValueAtTime(amp * a * (i ? .5 + p.tone : 1), when + .003); og.gain.setTargetAtTime(0, when + .004, dur * d * dk / 5); o.connect(og); og.connect(g); o.start(when); o.stop(when + dur * d * dk + .1); sources.push(o); nodes.push(og); });
  const bright = lerp(.6, 1.6, p.tone);
  switch (kind) {
    case 'kick': osc('sine', 150, 48, .07, .5, 1.1); noise('highpass', 3000, .7, .012, .3); break;
    case 'kick2': osc('sine', 120, 42, .1, .8, 1); osc('triangle', 220, 60, .03, .08, .3); break;
    case 'snare': osc('triangle', 190, 160, .05, .14, .45); noise('bandpass', 1800 * bright, .8, .2, .9); break;
    case 'clap': for (let i = 0; i < 3; i++) noise('bandpass', 1200 * bright, 1.4, .03, .8, when + i * .011); noise('bandpass', 1200 * bright, 1.2, .2, .5, when + .033); break;
    case 'rim': osc('triangle', 820, 800, .01, .03, .6); noise('bandpass', 2600, 3, .02, .5); break;
    case 'hat': noise('highpass', 7200 * bright, .8, .05, .7); break;
    case 'ohat': noise('highpass', 7000 * bright, .8, .38, .6); break;
    case 'tomL': osc('sine', 120, 82, .12, .4, 1); break;
    case 'tomH': osc('sine', 190, 140, .1, .32, 1); break;
    case 'crash': noise('highpass', 4200 * bright, .6, 1.4, .55); [287, 431, 535, 683, 812].forEach(fq => osc('square', fq * 4, fq * 4, 1, .9, .035)); break;
    case 'ride': noise('bandpass', 6500 * bright, 1, .8, .25); modal(520, [[1, 1, 1], [2.42, .6, .8], [3.9, .4, .6]], 1.8, .15); break;
    case 'tanggu': osc('sine', 105, 68, .18, .9, 1); modal(68, [[1.59, .35, .4], [2.14, .2, .3]], .9, .4); noise('lowpass', 500, .7, .08, .6); break;
    case 'bangu': osc('sine', 950, 720, .03, .07, .8); noise('bandpass', 2600 * bright, 3, .06, .9); break;
    case 'ban': noise('bandpass', 1900 * bright, 4, .05, 1); modal(1100, [[1, 1, 1], [2.4, .5, .6]], .09, .5); break;
    case 'muyu': modal(640, [[1, 1, 1], [2.81, .35, .45]], .22, 1); noise('bandpass', 640, 6, .03, .3); break;
    case 'bangzi': modal(1750, [[1, 1, 1], [2.6, .3, .4]], .12, 1); break;
    case 'naobo': noise('highpass', 4800 * bright, .5, 1.1, .5); [349, 417, 561, 703, 879, 1033].forEach(fq => osc('square', fq * 3, fq * 3 * .99, .6, .8, .03)); break;
    case 'daluo': modal(185, [[1, 1, 1], [1.47, .6, .9], [2.1, .5, .7], [2.8, .3, .5], [3.6, .2, .4]], 4.2, .7, .9, .7); noise('lowpass', 900, .6, .25, .2); break;
    case 'xiaoluo': modal(520, [[1, 1, 1], [1.6, .45, .6], [2.3, .25, .4]], 1.4, .7, 1.13, .22); break;
    case 'pengling': for (const fq of [2600, 2613]) modal(fq, [[1, 1, 1], [2.76, .35, .6], [5.4, .15, .4]], 2.6, .35); break;
  }
  reclaim(sources, nodes); return when + 4 * dk;
}

/* ---------- 对外 ---------- */
function params(inst, values = {}) { const out = {...inst.p}; for (const k of Object.keys(inst.p)) if (Number.isFinite(values[k])) out[k] = values[k]; return out; }
/* 视觉联动：参数 = 设定值 + (视觉推导值 − 0.5) × 联动量 × 量程 */
function modulate(inst, p, dna, link) {
  if (!dna || !link) return {...p};
  const out = {...p};
  for (const k of Object.keys(p)) {
    const s = SPEC[k]; if (!s?.vis) continue;
    const [key, sign] = s.vis, v = dna[key]; if (!Number.isFinite(v)) continue;
    out[k] = clamp(p[k] + (v - .5) * sign * link * VIS_RANGE * (s.max - s.min), s.min, s.max);
  }
  return out;
}
let active = 0;
function play(ctx, out, id, values, n, x = {}) {
  const inst = BY_ID[id] || BY_ID.guzheng;
  if (active > 160) return n.when;
  const p = x.modulated || modulate(inst, params(inst, values), x.dna, x.link || 0);
  const note = {m: n.m, when: Math.max(n.when, ctx.currentTime), dur: Math.max(.03, n.dur), vel: clamp(n.vel ?? .8), k: n.k};
  if (inst.engine === 'life') { x.life?.(note, p); return note.when + note.dur + 1; }
  active++;
  const fn = {pluck: playPluck, modal: playModal, fm: playFM, bowed: playBowed, wind: playWind, synth: playSynth, perc: playPerc, resynth: playResynth, sampler: playSampler}[inst.engine];
  let end = note.when + note.dur;
  try { end = fn(ctx, out, inst, p, note, x); } catch (e) { console.warn('instrument', id, e); }
  const offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
  if (offline) active = Math.max(0, active - 1);
  else setTimeout(() => { active = Math.max(0, active - 1); }, Math.max(50, (end - ctx.currentTime) * 1000));
  return end;
}
/* 音色指纹：离线渲染一个音，得到波形与频谱（用于音色编辑区的可视化） */
async function fingerprint(id, values, m = 60, seconds = 1.6, extra = {}) {
  const inst = BY_ID[id]; if (!inst || inst.engine === 'life') return null;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return null;
  const sr = 22050, ctx = new OAC(1, Math.floor(sr * seconds), sr), out = ctx.createGain(); out.connect(ctx.destination);
  const notes = inst.engine === 'perc' ? Object.keys(PIECES[inst.kit]).slice(0, 4).map((k, i) => ({m: Number(k), when: i * .32, dur: .2, vel: .9})) : [{m, when: .01, dur: seconds * .6, vel: .85}];
  for (const n of notes) play(ctx, out, id, values, n, {key: 60, ...extra});
  const buf = await ctx.startRendering();
  return {data: buf.getChannelData(0), sr, seconds};
}
const isDrum = id => BY_ID[id]?.engine === 'perc' || !!BY_ID[id]?.drum;
const pieceName = (id, m) => PIECES[BY_ID[id]?.kit]?.[m]?.[0] || null;
SL.Instruments = {CATEGORIES, SPEC, LIST: I, BY_ID, PIECES, GM, play, params, modulate, fingerprint, isDrum, pieceName, envAt};
})();
