/* ============================================================
   声音实验室 · 理论图解
   把页面背后的设计逻辑画出来，并（可选）接入实时数值：图上的声音基因、识别比例、弹簧频率与模型名，
   与舞台此刻的状态一致。映射矩阵直接由 vision.js 的推导权重生成，因此图与代码不会脱节。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL, APP = window.SoundLab;
if (!APP) return;
const {clamp} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = SL.escapeHtml;

/* ---------- 文献（均已核对 DOI / 官方页面） ---------- */
const THEMES = {1: '跨感官对应', 2: '声画整合与时间绑定', 3: '生命感知觉', 4: '生态聆听与材料之声', 5: '物理建模与合成', 6: '音色空间', 7: '中国乐器声学', 8: '频谱形态与声音对象', 9: '同步与生物节律', 10: '可听化与交互声音设计'};
const REFS = [
  ['Spence2011', 'Spence, C.', 2011, 'Crossmodal correspondences: A tutorial review', 'Attention, Perception, & Psychophysics 73, 971–995', 'https://doi.org/10.3758/s13414-010-0073-7', 1, '系统综述跨感官对应，是视觉特征映射到音色的理论起点。'],
  ['Evans2010', 'Evans, K. K. & Treisman, A.', 2010, 'Natural cross-modal mappings between visual and auditory features', 'Journal of Vision 10(1), 6', 'https://doi.org/10.1167/10.1.6', 1, '音高与视觉高度、大小、明度存在自然映射：越大越低、越亮越高。'],
  ['Adeli2014', 'Adeli, M., Rouat, J. & Molotchnikoff, S.', 2014, 'Audiovisual correspondence between musical timbre and visual shapes', 'Frontiers in Human Neuroscience 8, 352', 'https://doi.org/10.3389/fnhum.2014.00352', 1, '音色与形状稳定对应：尖锐 ↔ 明亮粗糙，圆润 ↔ 柔和。'],
  ['SpenceDiStefano2022', 'Spence, C. & Di Stefano, N.', 2022, 'Coloured hearing, colour music, colour organs, and the search for perceptually meaningful correspondences between colour and sound', 'i-Perception 13(3)', 'https://doi.org/10.1177/20416695221092802', 1, '色彩与声音的对应证据分歧大：本页以明度 / 彩度为主，不做固定色相—音符字典。'],
  ['Chion1994', 'Chion, M. (trans. C. Gorbman)', 1994, 'Audio-Vision: Sound on Screen', 'Columbia University Press', 'https://cup.columbia.edu/book/audio-vision/9780231078993/', 2, '同步增值（synchresis）：同时发生的声与画会被知觉为同一事件。'],
  ['Ernst2002', 'Ernst, M. O. & Banks, M. S.', 2002, 'Humans integrate visual and haptic information in a statistically optimal fashion', 'Nature 415, 429–433', 'https://doi.org/10.1038/415429a', 2, '多感官按可靠性加权整合：声画一致时，两者互相加强。'],
  ['Vroomen2010', 'Vroomen, J. & Keetels, M.', 2010, 'Perception of intersensory synchrony: A tutorial review', 'Attention, Perception, & Psychophysics 72(4), 871–884', 'https://doi.org/10.3758/APP.72.4.871', 2, '时间绑定窗口：决定本页的平滑时间常数与 SOA 研究范围。'],
  ['Stein2008', 'Stein, B. E. & Stanford, T. R.', 2008, 'Multisensory integration: current issues from the perspective of the single neuron', 'Nature Reviews Neuroscience 9, 255–266', 'https://doi.org/10.1038/nrn2331', 2, '时空重合与反比效应：弱信号的多感官叠加收益最大。'],
  ['Heider1944', 'Heider, F. & Simmel, M.', 1944, 'An experimental study of apparent behavior', 'The American Journal of Psychology 57(2), 243–259', 'https://doi.org/10.2307/1416950', 3, '简单几何图形的运动即可被看作有意图的生命体。'],
  ['Tremoulet2000', 'Tremoulet, P. D. & Feldman, J.', 2000, 'Perception of animacy from the motion of a single object', 'Perception 29(8), 943–951', 'https://doi.org/10.1068/p3101', 3, '速度与方向的自发变化触发生命感：本页的自主节律与扰动。'],
  ['Scholl2000', 'Scholl, B. J. & Tremoulet, P. D.', 2000, 'Perceptual causality and animacy', 'Trends in Cognitive Sciences 4(8), 299–309', 'https://doi.org/10.1016/S1364-6613(00)01506-0', 3, '因果与生命感的知觉线索：回应的时间与方向必须可读。'],
  ['Collins2025', 'Collins, T. A., Murad, A. & Manji, A.', 2025, 'Sound effects have only minor contribution to perceptions of anthropomorphism and animacy of simple animated shapes', 'i-Perception', 'https://doi.org/10.1177/20416695251315382', 3, '反证：贴上去的音效对生命感贡献有限——所以本页让声音与画面共享状态，而不是配音。'],
  ['Gaver1993', 'Gaver, W. W.', 1993, 'What in the world do we hear? An ecological approach to auditory event perception', 'Ecological Psychology 5(1), 1–29', 'https://doi.org/10.1207/s15326969eco0501_1', 4, '日常聆听听的是「事件与材料」：交互方式 × 材质决定声音。'],
  ['Klatzky2000', 'Klatzky, R. L., Pai, D. K. & Krotkov, E. P.', 2000, 'Perception of material from contact sounds', 'Presence 9(4), 399–410', 'https://doi.org/10.1162/105474600566907', 4, '衰减速率（阻尼）是材料辨识的主要线索：材质 → 余韵长短。'],
  ['Giordano2006', 'Giordano, B. L. & McAdams, S.', 2006, 'Material identification of real impact sounds: Effects of size variation in steel, glass, wood, and plexiglass plates', 'JASA 119(2), 1171–1181', 'https://doi.org/10.1121/1.2149839', 4, '尺寸变化会混淆材料判断：本页把尺寸单独映射到音高。'],
  ['Lutfi2008', 'Lutfi, R. A.', 2008, 'Human sound source identification', 'Auditory Perception of Sound Sources (SHAR 29), 13–42', 'https://doi.org/10.1007/978-0-387-71305-2_2', 4, '人能从声音推断声源的尺寸、材料与动作。'],
  ['Karplus1983', 'Karplus, K. & Strong, A.', 1983, 'Digital synthesis of plucked-string and drum timbres', 'Computer Music Journal 7(2), 43–55', 'https://doi.org/10.2307/3680062', 5, '延迟线 + 低通环路：本页古筝 / 琵琶 / 古琴 / 扬琴的拨弦模型。'],
  ['Smith1992', 'Smith, J. O.', 1992, 'Physical modeling using digital waveguides', 'Computer Music Journal 16(4), 74–91', 'https://doi.org/10.2307/3680470', 5, '数字波导：弦与管的行波模型，拨弦模型的理论框架。'],
  ['vandenDoel2001', 'van den Doel, K., Kry, P. G. & Pai, D. K.', 2001, 'FoleyAutomatic: Physically-based sound effects for interactive simulation and animation', 'Proc. SIGGRAPH 2001, 537–544', 'https://doi.org/10.1145/383259.383322', 5, '由形状与材料经模态合成接触声——与本页「由视觉推导声音」同构。'],
  ['Cook2002', 'Cook, P. R.', 2002, 'Real Sound Synthesis for Interactive Applications', 'A K Peters / CRC Press', 'https://doi.org/10.1201/b19597', 5, '交互场景的实时合成方法：模态、噪声、粒子、拨弦与吹管模型。'],
  ['Grey1977', 'Grey, J. M.', 1977, 'Multidimensional perceptual scaling of musical timbres', 'JASA 61(5), 1270–1277', 'https://doi.org/10.1121/1.381428', 6, '音色可降维为若干感知轴：声音基因的维度化思路。'],
  ['McAdams1995', 'McAdams, S., Winsberg, S., Donnadieu, S., De Soete, G. & Krimphoff, J.', 1995, 'Perceptual scaling of synthesized musical timbres', 'Psychological Research 58(3), 177–192', 'https://doi.org/10.1007/BF00419633', 6, '谱质心（明亮）、起音时间、谱通量是共同维度：对应「通透」「柔和」「律动」。'],
  ['Marjieh2024', 'Marjieh, R., Harrison, P. M. C., Lee, H., Deligiannaki, F. & Jacoby, N.', 2024, 'Timbral effects on consonance disentangle psychoacoustic mechanisms and suggest perceptual origins for musical scales', 'Nature Communications 15, 1482', 'https://doi.org/10.1038/s41467-024-45812-z', 6, '音色改变协和感：钟、编钟等非谐音色需要与之匹配的音高集合。'],
  ['Shen1987', 'Shen, S.', 1987, 'Acoustics of ancient Chinese bells', 'Scientific American 256(4), 104–110', 'https://doi.org/10.1038/scientificamerican0487-104', 7, '合瓦形钟体「一钟双音」：正鼓音与侧鼓音。'],
  ['Jing2003', 'Jing, M.', 2003, 'A theoretical study of the vibration and acoustics of ancient Chinese bells', 'JASA 114(3), 1622–1628', 'https://doi.org/10.1121/1.1600727', 7, '编钟振动模态的理论模型：模态合成参数的来源。'],
  ['Waltham2018', 'Waltham, C.', 2018, 'A simple model of the Erhu soundbox', 'Proceedings of Meetings on Acoustics 35, 035001', 'https://doi.org/10.1121/2.0000947', 7, '二胡琴筒与蟒皮的共振模型：二胡的共振峰设定。'],
  ['Smalley1997', 'Smalley, D.', 1997, 'Spectromorphology: explaining sound-shapes', 'Organised Sound 2(2), 107–126', 'https://doi.org/10.1017/S1355771897009059', 8, '以「频谱 × 形态」描述声音如何运动与成形——连接视觉形态与声音。'],
  ['Schaeffer1966', 'Schaeffer, P.', 1966, 'Traité des objets musicaux', 'Éditions du Seuil', 'https://www.seuil.com/ouvrage/traite-des-objets-musicaux-pierre-schaeffer/9782020026086', 8, '声音对象与约化聆听：把声音当作可描述的「对象」。'],
  ['Mirollo1990', 'Mirollo, R. E. & Strogatz, S. H.', 1990, 'Synchronization of pulse-coupled biological oscillators', 'SIAM J. Applied Mathematics 50(6), 1645–1662', 'https://doi.org/10.1137/0150098', 9, '脉冲耦合振子的同步：萤火同步节拍源。'],
  ['Strogatz2000', 'Strogatz, S. H.', 2000, 'From Kuramoto to Crawford: exploring the onset of synchronization in populations of coupled oscillators', 'Physica D 143(1–4), 1–20', 'https://doi.org/10.1016/S0167-2789(00)00094-4', 9, 'Kuramoto 模型：群体节律的涌现与区域音的齐奏。'],
  ['Hermann2011', 'Hermann, T., Hunt, A. & Neuhoff, J. G. (Eds.)', 2011, 'The Sonification Handbook', 'Logos Verlag Berlin', 'https://sonification.de/handbook/', 10, '可听化方法论：参数映射、模型化声化与交互声化。'],
  ['Enge2024', 'Enge, K. et al.', 2024, 'Open your ears and take a look: A state-of-the-art report on the integration of sonification and visualization', 'Computer Graphics Forum 43(3), e15114', 'https://doi.org/10.1111/cgf.15114', 10, '声化与可视化联合设计的最新综述。']
];
const cite = (...keys) => keys.map(k => { const r = REFS.find(x => x[0] === k); return r ? `<a class="cite" href="${r[5]}" target="_blank" rel="noopener" title="${esc(r[3])}">${esc(r[1].split(',')[0].split(' &')[0])} ${r[2]}</a>` : ''; }).join(' ');

const TABS = [['core', '核心逻辑'], ['first', '第一轮识别'], ['physics', '物理声学'], ['matrix', '映射要素'], ['life', '生命感要素'], ['east', '东方音色'], ['tracks', '分轨与工作流'], ['refs', '来源']];

/* ---------- 图 1：系统 ---------- */
function coreSvg() {
  const keys = Object.keys(SL.DNA_RECIPES);
  const box = (x, y, w, h, title, sub, cls = '') => `<g class="dg-box ${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16"/><text class="dg-t" x="${x + 14}" y="${y + 24}">${title}</text><text class="dg-s" x="${x + 14}" y="${y + 40}">${sub}</text></g>`;
  const line = (x, y, t, s = '') => `<text class="dg-l" x="${x}" y="${y}">${t}${s ? `<tspan class="dg-ls"> ${s}</tspan>` : ''}</text>`;
  const arrow = (d, cls = '') => `<path class="dg-flow ${cls}" d="${d}" marker-end="url(#dgArrow)"/>`;
  return `<svg class="diagram" viewBox="0 0 1000 540" role="img" aria-label="视觉到声音的系统图">
  <defs><marker id="dgArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" class="dg-head"/></marker></defs>
  ${box(16, 50, 176, 300, '视觉对象', 'VISUAL OBJECT')}
  ${[['形态', '按钮 → 捏捏乐'], ['材质', '透射 · 光泽 · 弹性'], ['色彩', 'OKLCH 明度 · 彩度'], ['光源', '强度 · 色温 · 方位'], ['空间', '位置 · 纵深 · 转动'], ['运动', '速度 · 群体 · 流向']].map(([a, b], i) => line(32, 88 + i * 40, a, b)).join('')}
  ${box(226, 50, 168, 300, '识别', '三层同时存在 · 按比例混合')}
  <g class="dg-sub"><rect x="240" y="96" width="140" height="66" rx="10"/><text class="dg-l" x="252" y="118">物体层</text><text class="dg-ls" x="252" y="136">单一紧凑主体</text><text class="dg-live" x="252" y="152" data-live-text="objectness">—</text></g>
  <g class="dg-sub"><rect x="240" y="172" width="140" height="66" rx="10"/><text class="dg-l" x="252" y="194">场景层</text><text class="dg-ls" x="252" y="212">铺满画面的连续景</text><text class="dg-live" x="252" y="228" data-live-text="field">—</text></g>
  <g class="dg-sub"><rect x="240" y="248" width="140" height="66" rx="10"/><text class="dg-l" x="252" y="270">群体 / 事件层</text><text class="dg-ls" x="252" y="288">8×4 区域 · 光流</text><text class="dg-live" x="252" y="304" data-live-text="swarm">—</text></g>
  ${box(428, 30, 184, 340, '声音基因 DNA', '视觉推导 + 配方 + 设计师')}
  ${keys.map((k, i) => `<g class="dg-dna"><text class="dg-ls" x="442" y="${86 + i * 21}">${SL.DNA_RECIPES[k].name}</text><rect class="dg-track" x="486" y="${78 + i * 21}" width="110" height="7" rx="3.5"/><rect class="dg-bar" data-live-bar="${k}" x="486" y="${78 + i * 21}" width="55" height="7" rx="3.5"/></g>`).join('')}
  ${box(646, 50, 178, 300, '物理声学合成', 'SOURCE · FILTER · SPACE')}
  <g class="dg-sub"><rect x="660" y="96" width="150" height="66" rx="10"/><text class="dg-l" x="672" y="118">激励</text><text class="dg-ls" x="672" y="136">按压 · 敲击 · 拨 · 吹 · 擦</text><text class="dg-live" x="672" y="152" data-live-text="model">—</text></g>
  <g class="dg-sub"><rect x="660" y="172" width="150" height="66" rx="10"/><text class="dg-l" x="672" y="194">共鸣体</text><text class="dg-ls" x="672" y="212">模态比 · 阻尼 · 滤波</text><text class="dg-live" x="672" y="228" data-live-text="cutoff">—</text></g>
  <g class="dg-sub"><rect x="660" y="248" width="150" height="66" rx="10"/><text class="dg-l" x="672" y="270">辐射与空间</text><text class="dg-ls" x="672" y="288">距离 · 空气吸收 · 混响</text><text class="dg-live" x="672" y="304" data-live-text="space">—</text></g>
  ${box(858, 50, 126, 300, '分轨', 'TRACKS')}
  ${['主体音符', '主体声垫', '低频身体', '材料 · 气流', '氛围床', '区域音', '记忆回声', '生命鼓机', '空间返回'].map((t, i) => `<text class="dg-ls" x="872" y="${90 + i * 22}">${t}</text>`).join('')}<text class="dg-l" x="872" y="${90 + 9 * 22 + 4}">+ 乐器轨</text>
  ${arrow('M192 200 H224')}${arrow('M394 200 H426')}${arrow('M612 200 H644')}${arrow('M824 200 H856')}
  <path class="dg-flow dg-in" d="M520 4 V28" marker-end="url(#dgArrow)"/><text class="dg-ls" x="530" y="18">音色配方偏置 + 设计师偏移（可逐项回到视觉推导）</text>
  ${box(226, 410, 586, 84, '共享生命状态 X(t)', '呼吸 · 弹簧 · 张力 · 生长 · 记忆 —— 画面与声音读同一组数')}
  <text class="dg-live big" x="604" y="452" data-live-text="spring">—</text><text class="dg-live" x="604" y="474" data-live-text="breath">—</text>
  ${box(16, 410, 176, 84, '交互输入', '捏 · 移 · 转 · 光 · 滚轮')}
  ${arrow('M192 452 H224', 'dg-in')}
  ${arrow('M300 410 C300 380 120 390 104 352', 'dg-state')}<text class="dg-ls" x="150" y="384">同一帧形变</text>
  ${arrow('M740 410 C740 380 740 370 735 352', 'dg-state')}<text class="dg-ls" x="748" y="392">τ 14–40 ms 跟随</text>
  ${arrow('M920 350 C920 520 990 525 930 525 C600 528 140 530 100 352', 'dg-back')}
  <text class="dg-ls dg-back-t" x="420" y="524">声音 → 画面：频谱光环用主体色谱着色 · 乐器轨音符成为涟漪与弹动</text>
  </svg>`;
}
/* ---------- 图 2：第一轮识别时间线 ---------- */
function firstSvg() {
  const steps = [
    ['0', '载入', 'describe() 读出形态 / 材质 / 色彩 / 光 / 空间；derive() 得到 13 维声音基因；compose() 得到合成参数与弹簧常数。默认静音。'],
    ['用户手势', '开声', '创建 AudioContext，建立 9 个声层与调音台通道；声垫随呼吸以 τ≈120 ms 淡入。'],
    ['按下 0 ms', '触达', '压缩量 ↑：同一帧画面凹陷，音高随形变下弯（τ 14–40 ms），记录输入事件。'],
    ['≤ 1 拍', '回应', '回应音对齐下一拍（或即时）；材质决定模型（啵 / 玻璃 / 瓷 / 琴…），留下记忆痕迹。'],
    ['松开', '回弹', '弹簧释放：画面果冻颤动与声音颤音同频同阻尼（1.7–4.6 Hz，由「Q弹」决定）。'],
    ['数拍后', '召回', '记忆场景中，过去的触达以原样或变形回来；导入画面每帧分析 8×4 区域与光流，持续更新三层比例（4 秒防抖）。']
  ];
  const W = 1000, x = i => 70 + i * 172;
  const damp = (y0, amp, phase = 0) => { let d = ''; for (let i = 0; i <= 120; i++) { const t = i / 120, xx = 560 + t * 400, v = Math.exp(-t * 3.2) * Math.sin(t * 24 + phase); d += `${i ? 'L' : 'M'}${xx.toFixed(1)} ${(y0 - v * amp).toFixed(1)}`; } return d; };
  return `<svg class="diagram" viewBox="0 0 ${W} 470" role="img" aria-label="第一轮识别与回应的时间线">
  <line class="dg-axis" x1="40" y1="70" x2="${W - 30}" y2="70"/>
  ${steps.map(([t, h, s], i) => `<g class="dg-step"><circle cx="${x(i)}" cy="70" r="7"/><text class="dg-ls" x="${x(i)}" y="50" text-anchor="middle">${t}</text><text class="dg-t" x="${x(i)}" y="100" text-anchor="middle">${h}</text><foreignObject x="${x(i) - 80}" y="110" width="160" height="120"><p xmlns="http://www.w3.org/1999/xhtml" class="dg-fo">${s}</p></foreignObject></g>`).join('')}
  <text class="dg-t" x="40" y="262">一次触达，两条通道</text><text class="dg-ls" x="40" y="280">上：画面（形变 / 颤动）· 下：声音（音高弯曲 / 颤音）——读取同一个弹簧</text>
  <line class="dg-axis" x1="40" y1="340" x2="${W - 30}" y2="340"/><line class="dg-axis" x1="40" y1="430" x2="${W - 30}" y2="430"/>
  <text class="dg-ls" x="40" y="328">画面</text><text class="dg-ls" x="40" y="418">声音</text>
  <path class="dg-vis" d="M80 340 L140 340 L160 372 L520 372 L560 340"/><path class="dg-vis" d="${damp(340, 26)}"/>
  <path class="dg-aud" d="M80 430 L140 430 L170 452 L520 452 L560 430"/><path class="dg-aud" d="${damp(430, 22)}"/>
  <rect class="dg-win" x="132" y="300" width="56" height="150" rx="6"/><text class="dg-ls" x="160" y="296" text-anchor="middle">时间绑定窗口</text>
  <text class="dg-ls" x="300" y="364">按住：压缩 · 张力积累</text><text class="dg-ls" x="300" y="470">音高随形变下弯 · 回应音在下一拍</text>
  <text class="dg-live big" x="760" y="300" data-live-text="spring">—</text>
  <text class="dg-ls" x="560" y="470">松开：同频、同阻尼的颤动 / 颤音 ${cite('Vroomen2010', 'Chion1994')}</text>
  </svg>`;
}
/* ---------- 图 3：物理声学三元 ---------- */
function physicsSvg() {
  const node = (cx, cy, t, s, lines) => `<g class="dg-node"><circle cx="${cx}" cy="${cy}" r="92"/><text class="dg-t" x="${cx}" y="${cy - 30}" text-anchor="middle">${t}</text><text class="dg-ls" x="${cx}" y="${cy - 12}" text-anchor="middle">${s}</text>${lines.map((l, i) => `<text class="dg-l" x="${cx}" y="${cy + 12 + i * 18}" text-anchor="middle">${l}</text>`).join('')}</g>`;
  return `<svg class="diagram" viewBox="0 0 1000 470" role="img" aria-label="激励、共鸣体、辐射三者的关系">
  ${node(250, 140, '激励', 'EXCITATION ← 交互手势', ['捏 = 持续压力 → 弯音', '触 = 冲击 → 起音瞬态', '拖 = 摩擦 / 气流 → 噪声'])}
  ${node(750, 140, '共鸣体', 'RESONATOR ← 材质与形态', ['模态频率比 = 材料指纹', '阻尼 = 余韵长短', '尺寸 ↑ → 音高 ↓'])}
  ${node(500, 360, '辐射与空间', 'RADIATION ← 位置与环境', ['距离 → 空气吸收 + 混响', '速度 → 多普勒 + 气流', '转动 → 声像宽度'])}
  <path class="dg-flow" d="M342 140 H656" marker-end="url(#dgArrow2)"/><path class="dg-flow" d="M700 222 L560 290" marker-end="url(#dgArrow2)"/><path class="dg-flow dg-back" d="M440 290 L300 222" marker-end="url(#dgArrow2)"/>
  <defs><marker id="dgArrow2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" class="dg-head"/></marker></defs>
  <text class="dg-ls" x="500" y="128" text-anchor="middle">能量注入共鸣体：力度 × 硬度 → 激发哪些模态</text>
  <text class="dg-ls" x="690" y="270">共鸣体的振动向外辐射</text>
  <text class="dg-ls" x="190" y="270" text-anchor="start">听感回到手：声音反过来</text><text class="dg-ls" x="190" y="286">改变用户下一次怎么触碰</text>
  <text class="dg-live big" x="750" y="268" text-anchor="middle" data-live-text="model">—</text>
  </svg>`;
}
function modesTable() {
  const rows = [['玻璃', '1 : 2.32 : 4.25 : 6.63', '短起音 · 长尾 · 光泽分音'], ['钟铃 / 色散', '1 : 2.76 : 5.40 : 8.93', '非谐 · 拍频'], ['青瓷', '1 : 2.00 : 3.01 : 4.53', '略非谐的叩击'], ['木琴 / 马林巴', '1 : 3.93 : 9.24', '温暖、短（音条调谐）'], ['颤音琴', '1 : 4 : 10', '铝音条 + 旋转叶片颤音'], ['编钟（每个音）', '1 : 2.45 : 3.62 : 5.10', '正鼓 / 侧鼓相差小三度'], ['磬', '1 : 2.43 : 3.92 : 5.60', '石板 · 长尾'], ['弦（钢琴）', 'n·√(1+Bn²)', '非谐性 B 使泛音伸展']];
  return `<table class="th-table"><thead><tr><th>共鸣体</th><th>模态频率比</th><th>听感</th></tr></thead><tbody>${rows.map(r => `<tr><td>${r[0]}</td><td><code>${r[1]}</code></td><td>${r[2]}</td></tr>`).join('')}</tbody></table>`;
}
/* ---------- 图 4：映射矩阵（由推导权重生成） ---------- */
function matrixSvg() {
  const R = SL.DNA_RECIPES, keys = Object.keys(R), fields = [], groups = {形态: ['size', 'inflate', 'softness', 'elastic', 'density', 'turn'], 材质: ['transmission', 'gloss', 'roughness', 'grain', 'dispersion', 'scatter', 'absorb', 'clearcoat', 'aniso'], 色彩: ['L', 'C', 'warm'], 光: ['lightI', 'lightWarm', 'lightEl'], 空间: ['depth', 'room', 'x', 'field', 'texture'], 动态: ['activity', 'pulse', 'velocity', 'swarm', 'growth']};
  const used = new Set(keys.flatMap(k => R[k].terms.filter(t => t[1]).map(t => t[0])));
  const cols = []; for (const [g, list] of Object.entries(groups)) for (const f of list) if (used.has(f)) cols.push([g, f]);
  for (const f of used) if (!cols.some(c => c[1] === f)) cols.push(['其他', f]);
  const cw = 26, rh = 24, x0 = 120, y0 = 92, W = x0 + cols.length * cw + 20, H = y0 + keys.length * rh + 30;
  let s = `<svg class="diagram matrix" viewBox="0 0 ${W} ${H}" role="img" aria-label="视觉要素 × 声音基因 映射权重矩阵">`;
  let lastG = '';
  cols.forEach(([g, f], i) => {
    const x = x0 + i * cw + cw / 2;
    if (g !== lastG) { s += `<text class="dg-l" x="${x0 + i * cw + 2}" y="18">${g}</text><line class="dg-axis" x1="${x0 + i * cw}" y1="24" x2="${x0 + i * cw}" y2="${H - 24}"/>`; lastG = g; }
    s += `<text class="dg-ls" transform="translate(${x + 3} ${y0 - 8}) rotate(-60)">${SL.VD_META[f]?.name || f}</text>`;
  });
  keys.forEach((k, j) => {
    const y = y0 + j * rh;
    s += `<text class="dg-l" x="${x0 - 10}" y="${y + 16}" text-anchor="end">${R[k].name}<tspan class="dg-ls"> ${R[k].en}</tspan></text>`;
    cols.forEach(([, f], i) => {
      const t = R[k].terms.find(tt => tt[0] === f), w = t ? t[1] : 0;
      if (!w) { s += `<rect class="mx-empty" x="${x0 + i * cw + 2}" y="${y + 2}" width="${cw - 4}" height="${rh - 4}" rx="4"/>`; return; }
      s += `<rect class="mx-cell ${w > 0 ? 'pos' : 'neg'}" data-mx="${k}:${f}" x="${x0 + i * cw + 2}" y="${y + 2}" width="${cw - 4}" height="${rh - 4}" rx="4" style="opacity:${(.25 + Math.abs(w) * .9).toFixed(2)}"><title>${R[k].name} ← ${SL.VD_META[f]?.name || f}：权重 ${w > 0 ? '+' : ''}${w}</title></rect>`;
    });
  });
  return s + `<text class="dg-ls" x="${x0}" y="${H - 6}">颜色深浅 = |权重|　暖色 = 正向推动　冷色 = 反向推动　实时模式下描边 = 当前推力最大的项</text></svg>`;
}
/* ---------- 图 6：三分损益 ---------- */
function eastSvg() {
  const names = ['宫', '商', '角', '徵', '羽'], cents = [0, 204, 408, 702, 906], et = [0, 200, 400, 700, 900], order = [0, 3, 1, 4, 2];
  const cx = 170, cy = 170, R = 120, pt = c => { const a = (c / 1200) * Math.PI * 2 - Math.PI / 2; return [cx + Math.cos(a) * R, cy + Math.sin(a) * R]; };
  let s = `<svg class="diagram" viewBox="0 0 1000 360" role="img" aria-label="三分损益生成五声与音分偏差"><circle class="dg-ring" cx="${cx}" cy="${cy}" r="${R}"/>`;
  for (let i = 0; i < 12; i++) { const [x, y] = pt(i * 100); s += `<circle class="dg-tick" cx="${x}" cy="${y}" r="2.4"/>`; }
  let d = ''; order.forEach((k, i) => { const [x, y] = pt(cents[k]); d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; });
  s += `<path class="dg-flow" d="${d}"/>`;
  cents.forEach((c, i) => { const [x, y] = pt(c), [tx, ty] = [cx + (x - cx) * 1.2, cy + (y - cy) * 1.2]; s += `<circle class="dg-pent" cx="${x}" cy="${y}" r="9"/><text class="dg-t" x="${tx}" y="${ty + 5}" text-anchor="middle">${names[i]}</text>`; });
  s += `<text class="dg-ls" x="${cx}" y="${cy - 4}" text-anchor="middle">以 3 : 2 相生</text><text class="dg-ls" x="${cx}" y="${cy + 12}" text-anchor="middle">宫→徵→商→羽→角</text>`;
  s += `<text class="dg-t" x="360" y="40">与十二平均律的偏差（音分）</text>`;
  cents.forEach((c, i) => { const dv = c - et[i], y = 70 + i * 40; s += `<text class="dg-l" x="360" y="${y + 14}">${names[i]}</text><text class="dg-ls" x="392" y="${y + 14}">${c}¢</text><line class="dg-axis" x1="520" y1="${y}" x2="520" y2="${y + 22}"/><rect class="dg-dev" x="${dv >= 0 ? 520 : 520 + dv * 8}" y="${y + 5}" width="${Math.max(1.5, Math.abs(dv) * 8)}" height="12" rx="3"/><text class="dg-ls" x="${560 + Math.abs(dv) * 8}" y="${y + 15}">${dv > 0 ? '+' : ''}${dv}¢</text>`; });
  s += `<text class="dg-ls" x="360" y="290">三分损益：商 +4¢ · 角 +8¢ · 徵 +2¢ · 羽 +6¢；角（408¢）比纯律大三度（386¢）更宽、更明亮</text>`;
  s += `<text class="dg-t" x="740" y="40">腔韵：一个音内部的流动</text>`;
  const curve = (y, d, label, sub) => `<path class="dg-aud" d="${d}" transform="translate(740 ${y})"/><text class="dg-l" x="900" y="${y + 6}">${label}</text><text class="dg-ls" x="900" y="${y + 22}">${sub}</text>`;
  s += curve(80, 'M0 20 C20 20 30 0 60 0 L140 0', '绰', '自下滑入');
  s += curve(140, 'M0 0 C20 0 30 20 60 20 L140 20', '注', '自上滑落');
  s += curve(200, 'M0 10 L40 10 C50 2 58 18 66 10 C74 2 82 18 90 10 C98 4 106 16 114 10 L140 10', '吟', '迟到、渐弱的颤动');
  s += curve(260, 'M0 10 L30 10 C40 -4 52 24 64 -4 C76 24 88 -4 100 18 L140 10', '猱', '幅度更大的揉动');
  s += `<text class="dg-ls" x="740" y="330">本页：古琴 / 古筝的「滑音 · 绰」「揉弦」旋钮即是这些曲线</text></svg>`;
  return s;
}
function banyan() {
  return `<div class="banyan"><div><b>板</b><span>强拍 · 檀板</span></div><div><i>眼</i><span>弱拍 · 木鱼</span></div><div><i>眼</i><span>弱拍</span></div><div><i>眼</i><span>弱拍</span></div><p>一板三眼（4/4）：视觉推导编曲的东方节奏轨把「板」交给檀板，「眼」交给木鱼，密度随「律动」变化；小锣在句中、大锣在段首。</p></div>`;
}
/* ---------- 图 7：分轨工作流 ---------- */
function tracksSvg() {
  return `<svg class="diagram" viewBox="0 0 1000 300" role="img" aria-label="分轨与导出工作流">
  <defs><marker id="dgArrow3" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" class="dg-head"/></marker></defs>
  <g class="dg-box"><rect x="16" y="30" width="200" height="240" rx="16"/><text class="dg-t" x="30" y="56">画面（实时）</text><text class="dg-ls" x="30" y="74">共享状态 X(t) + 声音基因</text><text class="dg-l" x="30" y="120">→ 9 个视觉推导层</text><text class="dg-ls" x="30" y="140">不写音符，随画面生成</text><text class="dg-l" x="30" y="190">→ ✦ 视觉推导编曲</text><text class="dg-ls" x="30" y="210">旋律 / 和声 / 低音 / 节奏</text><text class="dg-ls" x="30" y="228">音阶 · 速度 · 句法 · 音色</text></g>
  <g class="dg-box"><rect x="270" y="30" width="200" height="240" rx="16"/><text class="dg-t" x="284" y="56">分轨编曲</text><text class="dg-ls" x="284" y="74">GarageBand / Logic 式音轨</text><text class="dg-l" x="284" y="112">乐器库 · 音色加载</text><text class="dg-l" x="284" y="138">钢琴卷帘 · 键盘录音</text><text class="dg-l" x="284" y="164">音色编辑（旋钮）</text><text class="dg-l" x="284" y="190">视觉联动 · 视觉回馈</text><text class="dg-ls" x="284" y="214">参数随画面偏移；</text><text class="dg-ls" x="284" y="230">音符回到画面成为涟漪</text></g>
  <g class="dg-box"><rect x="524" y="30" width="200" height="240" rx="16"/><text class="dg-t" x="538" y="56">调音台</text><text class="dg-ls" x="538" y="74">每层 / 每轨一个通道</text><text class="dg-l" x="538" y="112">推子 · 声像 · 静音 · 独奏</text><text class="dg-l" x="538" y="138">空间发送 → 混响 / 延迟</text><text class="dg-l" x="538" y="164">总线：温润 EQ · 驱动 · 限制</text></g>
  <g class="dg-box"><rect x="778" y="30" width="206" height="240" rx="16"/><text class="dg-t" x="792" y="56">分轨包 ZIP</text><text class="dg-ls" x="792" y="74">按真实播放同步录制</text><text class="dg-l" x="792" y="112">00 总混音.wav</text><text class="dg-l" x="792" y="136">NN 各层 / 各轨.wav</text><text class="dg-l" x="792" y="160">arrangement.mid</text><text class="dg-l" x="792" y="184">project.json</text><text class="dg-ls" x="792" y="214">24-bit · 同起点同长度</text><text class="dg-ls" x="792" y="230">可直接拖入 Logic / GarageBand</text></g>
  <path class="dg-flow" d="M216 150 H268" marker-end="url(#dgArrow3)"/><path class="dg-flow" d="M470 150 H522" marker-end="url(#dgArrow3)"/><path class="dg-flow" d="M724 150 H776" marker-end="url(#dgArrow3)"/>
  <path class="dg-flow dg-back" d="M370 270 C370 300 116 300 116 272" marker-end="url(#dgArrow3)"/><text class="dg-ls" x="160" y="296">音符 → 涟漪 · 弹动（视觉回馈）</text>
  </svg>`;
}

/* ---------- 页面 ---------- */
const SECTIONS = {
  core: () => `<section class="th-sec"><p class="th-lead">本页的核心主张：<b>声音不是从音色库挑出来贴在画面上，而是由画面「识别并转化」而来</b>；画面与声音读取同一个共享状态，于是同一次回弹、呼吸、生长在两种感官里同时发生。${cite('Chion1994', 'Collins2025')}</p>${coreSvg()}
    <div class="th-cards">
      <div><b>共享状态 &gt; 机械同步</b><p>同步只保证「同时」；共享状态保证「同源」：果冻颤动的频率、阻尼与声音颤音来自同一个弹簧。${cite('Ernst2002', 'Stein2008')}</p></div>
      <div><b>可追溯的映射</b><p>每个声音品质 = 0.5 + Σ 权重 × (视觉量 − 0.5)，再叠加配方偏置与设计师偏移；所有推力在「声音基因」里可见、可逐项关闭或反向。${cite('Spence2011', 'Hermann2011')}</p></div>
      <div><b>物理一致</b><p>交互方式决定激励，材质决定共鸣体，位置决定辐射与空间——这正是日常聆听判断「什么东西被怎样碰了」的依据。${cite('Gaver1993', 'vandenDoel2001')}</p></div>
      <div><b>研究，而不是答案</b><p>映射是假设：研究模式提供共享 / 机械同步 / 延迟 / 独立 / 无声 / 纯声音六种条件，并记录可复现的事件链。${cite('Collins2025', 'Enge2024')}</p></div>
    </div></section>`,
  first: () => `<section class="th-sec"><p class="th-lead">初始状态下的「第一轮」：页面如何从一张静止的画面，走到第一次「看见—听见—回应」。数值标签为实时值。</p>${firstSvg()}
    <div class="th-cards">
      <div><b>为什么默认静音</b><p>浏览器的自动播放策略要求用户手势；更重要的是，第一声应当由用户发起——这本身就是第一次「因果」。</p></div>
      <div><b>为什么用 τ 14–40 ms 平滑</b><p>远小于声画时间绑定窗口，形变与弯音被知觉为同一事件；又足以去掉参数跳变的「拉链声」。${cite('Vroomen2010')}</p></div>
      <div><b>为什么回应对齐下一拍</b><p>生命体的回应有自己的节律：先「听见」再「应答」，比即时反馈更像对话；研究模式可切换为即时。${cite('Scholl2000')}</p></div>
      <div><b>导入画面如何识别</b><p>每 ~100 ms 分析：覆盖率与圆度（物体感）、整帧色域与边缘肌理（场景感）、8×4 区域能量与块匹配光流（群体感）；候选需持续约 4 秒才切换音色，避免阈值附近来回跳。</p></div>
    </div></section>`,
  physics: () => `<section class="th-sec"><p class="th-lead">把声音拆成三个物理环节——<b>激励</b>（怎么被碰）、<b>共鸣体</b>（什么东西）、<b>辐射与空间</b>（在哪里）——视觉与交互分别对应其中一个环节，三者再互相影响。${cite('Cook2002', 'Smith1992')}</p>${physicsSvg()}
    <div class="th-two"><div>${modesTable()}</div><div class="th-cards one">
      <div><b>材质 → 阻尼 → 余韵</b><p>衰减速率是判断材料的首要线索：玻璃、金属余韵长，木、石短；尺寸变化会干扰材料判断，所以本页把尺寸单独映射到音高。${cite('Klatzky2000', 'Giordano2006', 'Lutfi2008')}</p></div>
      <div><b>拨弦 = 延迟线</b><p>Karplus–Strong：长度 N≈fs/f 的延迟线加两点平均低通；每圈增益 g = 10<sup>−3/(T₆₀·f)</sup> 决定余韵，拨弦位置形成梳状滤波（在中点拨奏，偶次谐波消失）。${cite('Karplus1983')}</p></div>
      <div><b>水与气泡</b><p>水波材质的上扬音高来自气泡的 Minnaert 共振：气泡越小音越高，所以「泡泡」是上扬而不是下滑。</p></div>
    </div></div></section>`,
  matrix: () => `<section class="th-sec"><p class="th-lead">下面的矩阵<b>直接由代码中的推导权重生成</b>：行是 13 维声音基因，列是视觉要素。打开「实时数值」时，描边的格子是此刻推力最大的项。${cite('Grey1977', 'McAdams1995', 'Adeli2014', 'Evans2010')}</p>${matrixSvg()}
    <div class="th-cards">
      <div><b>音高 ← 尺寸（−）· 明度（+）</b><p>越大越低、越亮越高：最稳健的跨感官对应之一。${cite('Evans2010', 'Spence2011')}</p></div>
      <div><b>通透 ← 透射 · 光泽</b><p>高透射与高光对应谱质心更高的「空气感」；暗、吸光则闷。${cite('McAdams1995')}</p></div>
      <div><b>柔和 ← 柔软 · 散射</b><p>平面按钮利落、捏捏乐柔软：圆润的形对应缓起音与少瞬态。${cite('Adeli2014')}</p></div>
      <div><b>色相不做字典</b><p>色彩—声音的对应证据分歧大，本页只用明度、彩度、冷暖，并允许研究中反向或解耦。${cite('SpenceDiStefano2022')}</p></div>
    </div></section>`,
  life: () => `<section class="th-sec"><p class="th-lead">「生命感」不是某个音色，而是一组<b>时间上的性质</b>：自己会动、会回应、会变化、会记得。每一项都同时出现在画面与声音里。${cite('Heider1944', 'Tremoulet2000')}</p>
    <div class="th-grid">
      ${[['自主节律', '没有输入时也在呼吸、心跳', '包络与声垫随呼吸起伏', '十种节拍源（呼吸九态、脉象、步态、潮汐…）', 'Tremoulet2000'],
         ['因果回应', '被触碰处凹陷、涟漪', '回应音在下一拍出现', '输入 → 状态 → 视觉 → 声音事件链可回看', 'Scholl2000'],
         ['弹性与惯性', '果冻颤动', '同频同阻尼的颤音', '一个弹簧两种感官', 'Ernst2002'],
         ['变化而非重复', 'OU 扰动的节律', '起音提前 / 延后、微分音', '白噪声 / OU / 固定 三种对照', 'Strogatz2000'],
         ['记忆与历史', '凹痕与色迹', '变形召回的动机', '原样 / 变形 / 随机历史 对照', 'Smalley1997'],
         ['生长与分化', '细胞与芽体增多', '声部与谐波展开', '和声 ← 彩度 + 生长', 'Grey1977'],
         ['群体同步', '萤火、鸟群', '区域音趋于齐奏', 'Kuramoto / 脉冲耦合振子', 'Mirollo1990'],
         ['留白', '静止时画面安静', '发声有预算，只留持续音与风', '散板：时间由「动静」组织', 'Smalley1997']].map(([a, v, s, impl, r]) => `<div class="th-life"><b>${a}</b><dl><dt>画面</dt><dd>${v}</dd><dt>声音</dt><dd>${s}</dd><dt>实现</dt><dd>${impl}</dd></dl>${cite(r)}</div>`).join('')}
    </div>
    <div class="th-note"><b>反证与边界</b>：对简单动画图形，单独「配上音效」对生命感与拟人感的贡献很小${cite('Collins2025')}。本页因此不把生命感寄托在某个声音上，而寄托在声画共享的状态与时间结构上；评价量表分项记录，不合成「生命指数」。</div></section>`,
  east: () => `<section class="th-sec"><p class="th-lead">东方音色与音乐组织：<b>生律</b>（三分损益）、<b>腔韵</b>（一个音内部的流动）、<b>板眼</b>（节拍的轻重）与<b>乐器声学</b>。</p>${eastSvg()}${banyan()}
    <table class="th-table"><thead><tr><th>乐器</th><th>声学要点</th><th>本页模型</th></tr></thead><tbody>
      <tr><td>编钟</td><td>合瓦形钟体，一钟双音（正鼓 / 侧鼓），双音约小三度；余韵比圆钟短，两个音因此可分辨 ${cite('Shen1987', 'Jing2003')}</td><td>两组非谐模态，「敲击位置」旋钮在正鼓 ↔ 侧鼓间混合</td></tr>
      <tr><td>二胡</td><td>琴码压在蟒皮上，皮膜—琴筒耦合形成鼻音般的共振峰 ${cite('Waltham2018')}</td><td>锯齿激励 + 三个共振峰 + 弓噪声 + 连奏滑音</td></tr>
      <tr><td>古琴 / 古筝 / 琵琶</td><td>弦振动经琴体辐射；古琴暗、长，按音走手；古筝左手按揉；琵琶轮指 ${cite('Karplus1983')}</td><td>Karplus–Strong + 琴体共振 + 绰 / 揉弦 / 轮指 / 丝弦摩擦</td></tr>
      <tr><td>笛子</td><td>笛膜随气柱振动，产生明亮的「沙音」</td><td>谐波谱 + 气息 + 失真高通的笛膜声 + 打音</td></tr>
      <tr><td>笙 / 葫芦丝</td><td>自由簧；笙常奏四、五、八度「和音」，葫芦丝附管持续一个音</td><td>自由簧谱 + 和音 / 附管持续音</td></tr>
      <tr><td>唢呐</td><td>双簧 + 铜碗，强共振峰与大幅颤音</td><td>锯齿 + 软削波 + 三共振峰 + 起音下滑</td></tr>
      <tr><td>大锣 / 小锣</td><td>京剧大锣击后音高下坠，小锣上扬</td><td>模态合成 + 音高包络（下坠 / 上扬）</td></tr>
    </tbody></table>
    <div class="th-note"><b>音色与音高集合要匹配</b>：非谐的钟、磬会改变协和感，所以东方场景用五声与空五度持续，而不是功能和声${cite('Marjieh2024')}。五声以音分保存，导出 MIDI 时取最近半音。</div></section>`,
  tracks: () => `<section class="th-sec"><p class="th-lead">从初步的视觉推导到可编辑的音乐：<b>视觉推导层</b>保留「活」的部分，<b>乐器轨</b>承接可写、可改、可导出的部分，二者在同一个调音台与同一条时间线上对照。</p>${tracksSvg()}<div class="th-derive" id="thDerive"></div>
    <div class="th-cards">
      <div><b>视觉联动</b><p>乐器参数 = 设定值 + (声音基因 − 0.5) × 联动量 × 量程。旋钮外圈的虚线弧就是此刻的实际值，拖动主体时你能看见它在动。</p></div>
      <div><b>视觉回馈</b><p>每个音符在发声的同一时刻回到画面：轨道色的涟漪、表面的波纹与一次弹动，力度越大越明显。</p></div>
      <div><b>交互输入轨</b><p>播放时把指针按压、拖动速度、形变记录在最上方；下面各层的电平与它按时间对齐——「鼠标交互对两者的干扰」一目了然。</p></div>
      <div><b>分轨包</b><p>按真实播放实时录制，每轨为推子后的干声；空间效果单独成轨；另附总混音、MIDI 与工程 JSON。</p></div>
    </div></section>`,
  refs: () => `<section class="th-sec"><p class="th-lead">文献均已核对 DOI 或出版方页面。每条后面一句说明它在本页中支撑了什么。</p>
    ${Object.entries(THEMES).map(([n, name]) => { const list = REFS.filter(r => r[6] === Number(n)); return list.length ? `<h3>${n}. ${name}</h3><ol class="th-refs">${list.map(r => `<li><a href="${r[5]}" target="_blank" rel="noopener"><b>${esc(r[1])} (${r[2]})</b> ${esc(r[3])}. <i>${esc(r[4])}</i>.</a><span>${r[7]}</span></li>`).join('')}</ol>` : ''; }).join('')}
    <p class="boundary-note">节拍、颜色与音高集合均为原型配置，不是生理或审美常数；本页不推断情绪、健康或人格。未能核对的条目（如部分会议摘要）未收录。</p></section>`
};

let built = false, tab = 'core', raf = 0;
function build() {
  if (built) return; built = true;
  $('#theoryTabs').innerHTML = TABS.map(([id, name]) => `<button type="button" role="tab" data-th="${id}" aria-selected="${id === tab}">${name}</button>`).join('');
  $('#theoryTabs').addEventListener('click', e => { const b = e.target.closest('[data-th]'); if (b) show(b.dataset.th); });
  show(tab);
}
function show(id) {
  tab = id; $$('#theoryTabs [data-th]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.th === id)));
  $('#theoryRoot').innerHTML = SECTIONS[id](); $('#theoryRoot').scrollTop = 0;
  if (id === 'tracks') derivation();
  live(true);
}
function derivation() {
  const d = APP.arranger?.p?.derivation, el = $('#thDerive'); if (!el) return;
  el.innerHTML = d ? `<b>最近一次视觉推导编曲</b><ul>${Object.values(d.rules).filter(Boolean).map(r => `<li>${esc(r)}</li>`).join('')}<li>音阶：${esc(d.scale)} · 根音 ${SL.noteName ? SL.noteName(d.root) : d.root}</li></ul>` : '<b>还没有视觉推导编曲</b><p>在「深度制作台 → 分轨编曲」点「✦ 视觉推导编曲」，这里会列出每条推导规则。</p>';
}
function live(force = false) {
  if (!$('#theoryLive')?.checked && !force) return;
  const on = $('#theoryLive')?.checked;
  const r = APP.engine.renderers(), f = r.dna.final, s = r.sound, vd = r.vd || {};
  for (const el of $$('[data-live-bar]')) el.setAttribute('width', String(on ? 110 * clamp(f[el.dataset.liveBar]) : 55));
  const txt = {objectness: `${Math.round((1 - (s.field || 0)) * 100)}%`, field: `${Math.round((s.field || 0) * 100)}%`, swarm: `${Math.round((s.swarm || 0) * 100)}%`, model: s.modelName, cutoff: `截止 ${Math.round(s.cutoffHz)} Hz`, space: `纵深 ${s.distance.toFixed(2)} · 混响 ${s.reverb.toFixed(2)}`, spring: `弹簧 ${s.wobbleHz.toFixed(2)} Hz`, breath: `呼吸 ${APP.engine.state.breath.toFixed(2)} · 张力 ${APP.engine.state.tension.toFixed(2)}`};
  for (const el of $$('[data-live-text]')) el.textContent = on ? txt[el.dataset.liveText] ?? '—' : '—';
  if (tab === 'matrix') {
    $$('.mx-cell.hot').forEach(el => el.classList.remove('hot'));
    if (on) for (const [k, terms] of Object.entries(r.dna.terms || {})) { const top = terms[0]; if (top && Math.abs(top.push) > .02) $(`[data-mx="${k}:${top.field}"]`)?.classList.add('hot'); }
  }
}
function loop() { raf = 0; if ($('#conceptSheet').dataset.open !== 'true') return; live(); raf = setTimeout(() => requestAnimationFrame(loop), 120); }
$('#conceptBtn')?.addEventListener('click', () => { build(); if (tab === 'tracks') derivation(); clearTimeout(raf); loop(); });
$('#theoryLive')?.addEventListener('change', () => live(true));
window.SoundLab.theory = {show, REFS};
})();
