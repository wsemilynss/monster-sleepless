(() => {
'use strict';
const SL = window.SL;
const {TAU, clamp, lerp, rgba, oklchToHex, parseHex, RNG, randomEvent, SCENES, formatTime} = SL;

function fitCanvas(canvas, ctx, maxDpr = 1.6) {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1), w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return {w: canvas.clientWidth, h: canvas.clientHeight, dpr};
}
function blob(ctx, x, y, radius, time, seed = 0, tension = 0, squash = 0) {
  ctx.beginPath();
  const points = 150;
  for (let i = 0; i <= points; i++) {
    const a = i / points * TAU;
    const wobble = Math.sin(a * 3 + time * .37 + seed) * .023 + Math.sin(a * 5 - time * .23 + seed * 2.1) * .017 + Math.sin(a * 8 + time * .16) * tension * .028;
    const r = radius * (1 + wobble);
    const px = x + Math.cos(a) * r * (1 - squash * .24), py = y + Math.sin(a) * r * (1 + squash * .32);
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

/* ============================================================
   生命感材质工具：软最大（metaball 融合）、轻量值噪声、放射渐变
   转译自《生境光谱场》光宠着色：smin/smax 融合、fresnel 虹彩、
   体积光晕、网点与颗粒——在这里用 Canvas 2D 重建同一套材质语言。
   ============================================================ */
const smax = (a, b, k = .3) => { const h = clamp(.5 + .5 * (a - b) / k); return lerp(b, a, h) + k * h * (1 - h); };
const hash2 = (i, j) => { let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
function noise2(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v) * 2 - 1;
}
const rgbOf = hex => parseHex(hex).map(v => Math.round(v * 255));
function radial(ctx, x, y, r0, r1, stops) {
  const g = ctx.createRadialGradient(x, y, Math.max(0, r0), x, y, Math.max(.01, r1));
  for (const stop of stops) g.addColorStop(stop[0], stop[1]);
  return g;
}

class OrganismRenderer {
  constructor(canvas, engine, config, pet) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.engine = engine; this.config = config; this.pet = pet || null; this.view = 'experience'; this.motion = true;
    this.ripples = []; this.replay = null; this.frozen = null; this.lastRender = null; this.seed = -1;
    this.body = null; this.ptr = {x: 0, y: 0, down: false, hover: 0, v: 0}; this.ptrScale = 1.32; this.texCache = new Map();
  }
  setMotion(value) { this.motion = value; if (!value && this.lastRender) this.frozen = this.lastRender; }
  addEvent(event) { this.ripples.push({...event, born: this.engine.time}); if (this.ripples.length > 40) this.ripples.shift(); }
  startReplay(events) {
    const relevant = events.filter(e => ['input', 'sound'].includes(e.track) && ['touch', 'touch_response', 'motif_recall', 'voice_onset'].includes(e.type)).slice(-40);
    if (!relevant.length) return 0;
    this.replay = {start: performance.now(), origin: relevant[0].engineTime, events: relevant, cursor: 0, duration: relevant[relevant.length - 1].engineTime - relevant[0].engineTime};
    return this.replay.duration;
  }
  updateReplay() {
    if (!this.replay) return;
    const r = this.replay, elapsed = (performance.now() - r.start) / 1000;
    while (r.cursor < r.events.length && r.events[r.cursor].engineTime - r.origin <= elapsed) {
      const e = r.events[r.cursor++], memory = this.engine.memories.find(m => m.eventId === (e.parentEventId || e.eventId));
      this.ripples.push({born: this.engine.time, kind: e.type === 'motif_recall' ? 'recall' : 'touch', x: memory?.x || 0, y: memory?.y || 0, replay: true});
    }
    if (elapsed > r.duration + 1.8) this.replay = null;
  }
  palette(visual) {
    const h = visual.h, L = visual.L, C = visual.C;
    return {
      identity: oklchToHex({L, C, h}),
      light: oklchToHex({L: Math.min(.95, L + .19), C: C * .6, h: h + 4}),
      deep: oklchToHex({L: Math.max(.33, L - .3), C: C * .9, h: h - 8}),
      accent: oklchToHex({L: .74, C: .1, h: h + 62}),
      trace: oklchToHex({L: .72, C: .06, h: h - 35}),
      // 冷光 / 暖光：取色相环两侧，构成参照图里「青—桃」的棱镜双色
      cool: oklchToHex({L: .87, C: .08, h: h + 6}),
      warm: oklchToHex({L: .89, C: .085, h: h + 168}),
      sheen: [0, 1, 2, 3].map(k => oklchToHex({L: .84, C: .09, h: h + 40 + k * 90}))
    };
  }
  /* 四种声音材料 → 同一套着色参数：材质决定边缘、网点、分层与流动性 */
  material(id, render) {
    const mat = {...(SL.MATERIALS[id]?.visual || SL.MATERIALS.diffused.visual)};
    if (render) {
      mat.flow = clamp(mat.flow * (render.visual.motionRate || 1));
      mat.speckle = clamp(mat.speckle * (.75 + render.visual.roughness * .5) + render.visual.noise * .08);
      mat.dots = clamp(mat.dots * (.7 + render.visual.roughness * .6));
      mat.haze = clamp(mat.haze * (.85 + render.visual.diffusion * .35));
      mat.wobble = clamp(mat.wobble * (.85 + render.visual.deformation * .35), .2, 1.8);
    }
    return mat;
  }
  /* 光宠轮廓：主瓣 + 两侧瓣以软最大融合；捏压与拖拽是在轮廓上做的场形变，
     与 GLSL 版 petWarp / petSDF 的「内部锚点 → 拉出点」同一套逻辑 */
  outline(c, r, time, render, mat) {
    const s = this.engine.state, pl = this.ptr, rhythm = render.rhythm, N = 144;
    const squash = clamp((render.visual.compression ?? s.compression) * 1.2, -.44, .44), imp = clamp(s.impulse), tension = render.visual.tension;
    const lobes = [
      {x: 0, y: 0, r: .9 + .022 * Math.sin(time * .42)},
      {x: Math.sin(time * .31) * .5, y: Math.cos(time * .23) * .32, r: .56 + .02 * Math.sin(time * .5 + 1)},
      {x: -Math.cos(time * .27 + 1) * .48, y: Math.sin(time * .19 + 2) * .4, r: .47 + .02 * Math.cos(time * .43 + 2)}
    ];
    const breath = rhythm.breath - .5, pull = pl.down ? clamp(.3 + pl.v * .09, .2, .58) : 0, hov = this.motion ? pl.hover : 0;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * TAU, dx = Math.cos(a), dy = Math.sin(a);
      let R = 0, first = true;
      for (const l of lobes) {
        const b = dx * l.x + dy * l.y, disc = b * b + l.r * l.r - (l.x * l.x + l.y * l.y);
        if (disc <= 0) continue;
        const hit = b + Math.sqrt(disc);
        if (hit <= 0) continue;
        R = first ? hit : smax(R, hit, .3); first = false;
      }
      if (first) R = .5;
      const wob = 1 + (.028 * Math.sin(a * 3 + time * .37) + .019 * Math.sin(a * 5 - time * .23) + .02 * (.4 + tension) * Math.sin(a * 8 + time * .16) + .03 * imp * Math.sin(a * 12 - time * 2.4) + .022 * noise2(a * 1.7 + 2.4, time * .16)) * mat.wobble;
      R *= wob * (1 + .05 * breath) * (1 + .035 * mat.flow * Math.cos(6 * a + time * .15));
      let x = dx * R, y = dy * R;
      if (pl.down || hov > .04) {
        const ddx = pl.x - x, ddy = pl.y - y, d2 = ddx * ddx + ddy * ddy;
        const wgt = Math.exp(-d2 / .5) * (pl.down ? pull : .06 * hov);
        x += ddx * wgt; y += ddy * wgt;
        if (pl.down) { const dent = Math.exp(-d2 / .16) * .045 * (1 + pl.v * .5); x -= dx * dent; y -= dy * dent; }
      }
      x *= 1 - squash * .22; y *= 1 + squash * .3;
      pts.push({x: c.x + x * r, y: c.y + y * r, ux: dx, uy: dy, ang: a, R});
    }
    return pts;
  }
  bodyPath(ctx, body) {
    if (!body || !body.length) return;
    ctx.beginPath();
    for (let i = 0; i < body.length; i++) { const pt = body[i]; if (i) ctx.lineTo(pt.x, pt.y); else ctx.moveTo(pt.x, pt.y); }
    ctx.closePath();
  }
  /* half-tone 网点贴图（参照「光谱介质肌理」的印刷网点）：只按材质与尺寸缓存一次 */
  halftone(r, deep) {
    const key = `${this.config.seed}-${this.config.material}-${Math.round(r / 8)}`;
    const hit = this.texCache.get('dots');
    if (hit && hit.key === key) return hit.canvas;
    const size = Math.max(96, Math.round(r * 2.3)), cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d'), half = size / 2, step = Math.max(3.4, r * .055), rgb = rgbOf(deep);
    g.translate(half, half); g.rotate(.52);
    for (let y = -half; y < half; y += step) {
      const row = Math.round(y / step);
      for (let x = -half; x < half; x += step) {
        const q = clamp(1 - Math.hypot(x, y) / half) ** 1.3;
        if (q < .07) continue;
        const jitter = .7 + .6 * hash2(Math.round(x * 7), Math.round(y * 7)), rad = step * (.1 + .3 * q) * jitter;
        g.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${.05 + .15 * q})`;
        g.beginPath(); g.arc(x + (row % 2) * step * .5, y, rad, 0, TAU); g.fill();
      }
    }
    this.texCache.set('dots', {key, canvas: cv});
    return cv;
  }
  /* 光感层：体积光晕（回退渲染时）+ 导光丝（参照杨淞《光纤维传导》：丝只在穿过光的截面处发亮） */
  drawAtmosphere(c, r, time, render, p, mat, halo = true) {
    const ctx = this.ctx, hr = r * (1.5 + mat.haze * .42 + .1 * render.rhythm.breath);
    if (halo) {
      ctx.fillStyle = radial(ctx, c.x, c.y, r * .6, hr, [[0, rgba(p.light, .32 * mat.haze)], [.45, rgba(p.identity, .15 * mat.haze)], [.8, rgba(p.identity, .05 * mat.haze)], [1, rgba(p.identity, 0)]]);
      ctx.fillRect(c.x - hr, c.y - hr, hr * 2, hr * 2);
    }
    if (mat.fiber < .03) return;
    const N = 42, span = r * 1.62;
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1) - .5, x = c.x + t * span * 2, edge = (1 - Math.abs(t) * 2) ** 1.7;
      const sway = Math.sin(time * .42 + i * .83) * (1.4 + edge * 2.2);
      const alpha = (.012 + .2 * edge) * mat.fiber * (.5 + .5 * Math.sin(time * .55 + i * 1.7));
      if (alpha < .004) continue;
      const top = c.y - r * (1.06 + .2 * edge), bot = c.y + r * (1.04 + .14 * edge);
      const g = ctx.createLinearGradient(x + sway, top, x - sway, bot);
      g.addColorStop(0, rgba(p.cool, 0)); g.addColorStop(.28, rgba(p.cool, alpha)); g.addColorStop(.68, rgba(p.warm, alpha * .85)); g.addColorStop(1, rgba(p.warm, 0));
      ctx.strokeStyle = g; ctx.lineWidth = .6 + .6 * edge;
      ctx.beginPath(); ctx.moveTo(x + sway, top); ctx.lineTo(x - sway * .6, bot); ctx.stroke();
    }
    ctx.restore();
  }
  center(w, h) {
    const mobile = w <= 900;
    return {x: w * (mobile ? .5 : this.view === 'lab' ? .485 : .57) + this.engine.state.position.x * 28, y: h * (mobile ? .43 : this.view === 'lab' ? .405 : .45) + this.engine.state.position.y * 20};
  }
  render() {
    const {ctx, canvas, engine, config} = this;
    const {w, h} = fitCanvas(canvas, ctx);
    let render = engine.renderers(); this.lastRender = render;
    if (!this.motion && this.frozen) render = this.frozen;
    const v = render.visual, p = this.palette(v), time = this.motion ? engine.time : (this.frozenTime ??= engine.time);
    if (this.motion) this.frozenTime = engine.time;
    const c = this.center(w, h), r = clamp(Math.min(w, h) * (w < 700 ? .185 : .205), 84, 235) * v.radius;
    const mat = this.material(config.material, render), pt = engine.pointer, sc = Math.min(w, h) * .27 / Math.max(r, 1), motionTime = time * (v.motionRate || 1);
    // 指针的「体内坐标」：拖拽与捏压都作用在这个坐标系里，形成太妃糖式形变
    this.ptr = {x: pt.x * sc, y: pt.y * sc, down: pt.down, hover: clamp(pt.hover), v: clamp(pt.velocity)};
    this.ptrScale = sc;
    if (this.seed !== config.seed) {
      this.seed = config.seed; this.rng = new RNG(config.seed + 901); this.texCache.clear();
      this.dust = Array.from({length: 90}, () => ({a: this.rng.next() * TAU, d: this.rng.next(), size: this.rng.range(.45, 1.65), speed: this.rng.range(.025, .11), phase: this.rng.next() * TAU}));
      this.specks = Array.from({length: 54}, () => ({a: this.rng.next() * TAU, d: Math.sqrt(this.rng.next()) * .92, size: this.rng.range(.5, 1.7), alpha: this.rng.range(.05, .26)}));
    }
    // 2D 层只承担叠加元素；背景与主体交给 WebGL 光宠（不可用时回退到 Canvas 绘制）
    const gl = !!(this.pet && this.pet.ok);
    ctx.clearRect(0, 0, w, h);
    this.body = v.visible ? this.outline(c, r, motionTime, render, mat) : null;
    if (this.body && config.material === 'fisheye') for (const pt of this.body) {const dx = pt.x - c.x, dy = pt.y - c.y, d = Math.hypot(dx, dy) / r, k = 1 + .15 * Math.exp(-d * d * 2); pt.x = c.x + dx * k; pt.y = c.y + dy * k;}
    if (gl) {
      this.pet.render({center: c, radius: r, time: motionTime, engineTime: time, engine, render, palette: p, mat, ptr: this.ptr, events: this.ripples, hide: !v.visible, w, h});
    } else {
      const bg = radial(ctx, c.x, c.y, 0, Math.max(w, h) * .78, [[0, rgba(p.light, .34)], [.36, '#F2F4F0'], [.74, '#EFF2EE'], [1, '#E6EAE5']]);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    }
    this.drawAtmosphere(c, r, motionTime, render, p, mat, !gl);
    this.drawSpace(c, r, time, render, p, w, h);
    if (!v.visible) {
      ctx.fillStyle = 'rgba(28,41,41,.38)'; ctx.textAlign = 'center'; ctx.font = '10px "Cascadia Mono", monospace'; ctx.fillText('A–ONLY · LISTENING FIELD', c.x, c.y);
      ctx.font = '11px "PingFang SC", sans-serif'; ctx.fillStyle = 'rgba(28,41,41,.48)'; ctx.fillText('没有可见主体，只有声音的方向、材料与时间。', c.x, c.y + 25);
      return;
    }
    // 生长与记忆的生物态完全交给着色器（分裂芽体 / 年轮光 / 印痕 / 召回光点）
    // 2D 的枝杈只在没有 WebGL 时作为回退——GL 模式下不再挡在光宠前面
    if (config.scene === 'growth' && !gl) this.drawGrowth(c, r, motionTime, render, p);
    if (config.scene === 'memory') this.drawMemories(c, r, time, render, p, gl ? .35 : 1);
    if (!gl) this.drawPet(c, r, motionTime, render, p, mat);
    this.drawRipples(c, r, render, p);
    this.updateReplay();
    if (this.replay) {
      const elapsed = (performance.now() - this.replay.start) / 1000;
      ctx.strokeStyle = rgba(p.accent, .5); ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.arc(c.x, c.y, r * 1.53, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(elapsed / Math.max(.1, this.replay.duration))); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = rgba(p.deep, .65); ctx.textAlign = 'center'; ctx.font = '9px "Cascadia Mono", monospace'; ctx.fillText(`REPLAY · ${elapsed.toFixed(1)} s`, c.x, c.y + r * 1.65);
    }
  }
  /* 空间层：低阈值的光环、尘点与声像刻度——只为「它在何处」提供纵深，不抢主体 */
  drawSpace(c, r, time, render, p, w, h) {
    const ctx = this.ctx, act = render.sound.activity;
    ctx.save(); ctx.translate(c.x, c.y); ctx.lineWidth = 1;
    for (let j = 1; j <= 4; j++) {
      const k = 1.03 + j * .24;
      ctx.setLineDash(j % 2 ? [1, 7] : [2, 11]);
      ctx.strokeStyle = rgba(j % 2 ? p.deep : p.identity, .055 - j * .007);
      ctx.beginPath(); ctx.ellipse(0, 0, r * k, r * (.7 + j * .18), time * .006 * (j % 2 ? 1 : -1), 0, TAU); ctx.stroke();
    }
    ctx.setLineDash([]);
    // 呼吸刻度：光的「息」在空间里被切成细小的截面
    for (let i = 0; i < 60; i++) {
      const a = i / 60 * TAU, active = Math.sin(a * 6 - time * .4) * .5 + .5, inner = r * 1.18, outer = inner + 2 + active * act * 15;
      ctx.strokeStyle = rgba(a > Math.PI ? p.warm : p.cool, .05 + active * .12);
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner); ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer); ctx.stroke();
    }
    ctx.restore();
    ctx.save(); ctx.globalCompositeOperation = 'multiply';
    for (const d of this.dust || []) {
      const a = d.a + time * d.speed * .06, dist = r * (1.15 + d.d * 1.55), x = c.x + Math.cos(a) * dist, y = c.y + Math.sin(a * 1.07) * dist * .72;
      ctx.fillStyle = rgba(d.phase > 3.2 ? p.identity : p.deep, .05 + d.d * .14);
      ctx.beginPath(); ctx.arc(x, y, d.size, 0, TAU); ctx.fill();
    }
    ctx.restore();
    // 声像：从身体底部向左右延伸的一条细光
    const panX = c.x + render.sound.pan * r * 1.45, panY = c.y + r * 1.42;
    const pg = ctx.createLinearGradient(c.x, panY, panX + (panX >= c.x ? .01 : -.01), panY);
    pg.addColorStop(0, rgba(p.deep, .2)); pg.addColorStop(1, rgba(p.accent, .34));
    ctx.strokeStyle = pg; ctx.beginPath(); ctx.moveTo(c.x, panY); ctx.lineTo(panX, panY); ctx.stroke();
    ctx.fillStyle = rgba(p.accent, .55); ctx.beginPath(); ctx.arc(panX, panY, 2.4, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(p.deep, .25); ctx.beginPath(); ctx.arc(c.x, panY, 1.3, 0, TAU); ctx.fill();
  }
  /* 光宠主体：smin 融合的双瓣体 + 冷暖棱镜 + fresnel 虹彩 + 网点颗粒
     交互即形变——靠近时预顺从、按住时太妃糖式拉扯与捏压、释放后弹性回位 */
  drawPet(c, r, time, render, p, mat) {
    const ctx = this.ctx, s = this.engine.state, body = this.body, pl = this.ptr, rhythm = render.rhythm;
    const box = [c.x - r * 1.8, c.y - r * 1.8, r * 3.6, r * 3.6];
    // 01 接触阴影：光不再悬空，它有一点点重量
    ctx.fillStyle = radial(ctx, c.x + r * .04, c.y + r * .96, r * .04, r * .95, [[0, rgba(p.deep, .18)], [.45, rgba(p.deep, .07)], [1, rgba(p.deep, 0)]]);
    ctx.beginPath(); ctx.ellipse(c.x + r * .04, c.y + r * .96, r * .95, r * .3, 0, 0, TAU); ctx.fill();
    // 02 两层薄膜外壳：折射体在空气里留下的一圈厚度
    for (let i = 2; i >= 1; i--) {
      const k = 1 + i * .03;
      ctx.save(); ctx.translate(c.x, c.y); ctx.scale(k, k); ctx.translate(-c.x, -c.y); this.bodyPath(ctx, body);
      ctx.fillStyle = radial(ctx, c.x - r * .3, c.y - r * .34, r * .1, r * 1.36, [[0, rgba(p.light, .1)], [.62, rgba(p.cool, .07)], [.88, rgba(p.warm, .1 * mat.rim)], [1, rgba(p.warm, 0)]]);
      ctx.fill(); ctx.restore();
    }
    ctx.save(); this.bodyPath(ctx, body); ctx.clip();
    // 03 底色：冷光在上、暖光在下，中间是身份色（参照光宠的「青—桃」渐变）
    ctx.fillStyle = radial(ctx, c.x - r * .36, c.y - r * .42, r * .04, r * 1.36, [[0, rgba(p.light, .97)], [.32, rgba(p.identity, .8)], [.7, rgba(p.deep, .56)], [1, rgba(p.deep, .34)]]);
    ctx.fillRect(box[0], box[1], box[2], box[3]);
    ctx.fillStyle = radial(ctx, c.x - r * .5, c.y - r * .56, r * .02, r * 1.24, [[0, rgba(p.cool, .68)], [.5, rgba(p.cool, .2)], [1, rgba(p.cool, 0)]]);
    ctx.fillRect(box[0], box[1], box[2], box[3]);
    ctx.fillStyle = radial(ctx, c.x + r * .46, c.y + r * .52, r * .02, r * 1.26, [[0, rgba(p.warm, .66)], [.5, rgba(p.warm, .22)], [1, rgba(p.warm, 0)]]);
    ctx.fillRect(box[0], box[1], box[2], box[3]);
    // 04 脉：一拍一闪，闪光从体内泛出来
    const flash = clamp(s.pulse) * .2 * (.6 + .8 * mat.rim);
    if (flash > .01) { ctx.fillStyle = radial(ctx, c.x, c.y - r * .08, 0, r * 1.1, [[0, `rgba(255,255,255,${flash})`], [.62, `rgba(255,255,255,${flash * .35})`], [1, 'rgba(255,255,255,0)']]); ctx.fillRect(box[0], box[1], box[2], box[3]); }
    // 05 息：光穿过半透明材料时被切出的一道亮带
    const bp = clamp(rhythm.breath), by = c.y + (bp - .5) * r * 1.9, bh = r * (.3 + .12 * mat.band);
    const band = ctx.createLinearGradient(0, by - bh, 0, by + bh);
    band.addColorStop(0, 'rgba(255,255,255,0)'); band.addColorStop(.5, `rgba(255,255,255,${.1 + .13 * mat.band})`); band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band; ctx.fillRect(c.x - r * 1.3, by - bh, r * 2.6, bh * 2);
    this.petDetail(ctx, c, r, time, render, p, mat, box);
    this.drawOptics(c, r, time, render, p, mat, box);
    ctx.restore();
    // 06 轮廓：一层棱镜色散边 + 一层暗边 + 一层内衬亮边，做出玻璃厚度
    this.bodyPath(ctx, body);
    ctx.strokeStyle = radial(ctx, c.x + r * .34, c.y + r * .38, r * .2, r * 1.9, [[0, rgba(p.cool, 0)], [.7, rgba(p.cool, .12 * mat.rim)], [1, rgba(p.cool, .44 * mat.rim)]]);
    ctx.lineWidth = 1.7; ctx.stroke();
    const prism = ctx.createLinearGradient(c.x - r, c.y - r, c.x + r, c.y + r);
    prism.addColorStop(0, rgba(p.sheen[0], .34 * mat.rim)); prism.addColorStop(.38, rgba(p.sheen[1], .18 * mat.rim));
    prism.addColorStop(.72, rgba(p.sheen[2], .22 * mat.rim)); prism.addColorStop(1, rgba(p.sheen[3], .34 * mat.rim));
    this.bodyPath(ctx, body); ctx.strokeStyle = prism; ctx.lineWidth = 1.4; ctx.stroke();
    this.bodyPath(ctx, body); ctx.strokeStyle = rgba(p.deep, .15); ctx.lineWidth = .9; ctx.stroke();
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(.982, .982); ctx.translate(-c.x, -c.y);
    this.bodyPath(ctx, body); ctx.strokeStyle = 'rgba(255,255,255,.46)'; ctx.lineWidth = 1.3; ctx.stroke(); ctx.restore();
    // 07 高光：一枚柔光 + 一枚锐光 + 底部暖反光（裁在体内，才不会漏出轮廓）
    ctx.save(); this.bodyPath(ctx, body); ctx.clip();
    const hx = c.x - r * .34, hy = c.y - r * .42;
    ctx.fillStyle = radial(ctx, hx, hy, 0, r * .46, [[0, `rgba(255,255,255,${.46 + .2 * mat.sheen})`], [.5, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']]);
    ctx.beginPath(); ctx.arc(hx, hy, r * .46, 0, TAU); ctx.fill();
    ctx.fillStyle = radial(ctx, c.x - r * .13, c.y - r * .55, 0, r * .1, [[0, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]);
    ctx.beginPath(); ctx.arc(c.x - r * .13, c.y - r * .55, r * .1, 0, TAU); ctx.fill();
    ctx.fillStyle = radial(ctx, c.x + r * .3, c.y + r * .52, 0, r * .3, [[0, rgba(p.warm, .3 * mat.rim)], [1, rgba(p.warm, 0)]]);
    ctx.beginPath(); ctx.arc(c.x + r * .3, c.y + r * .52, r * .3, 0, TAU); ctx.fill();
    ctx.restore();
    // 08 预响应：靠近时，最靠近指针的一侧先亮起来（减少动效时不响应悬停）
    const hov = this.motion ? pl.hover : 0;
    if (hov > .02 && !pl.down && body.length) {
      const a = Math.atan2(pl.y, pl.x), near = body.reduce((best, pt) => Math.abs(pt.ang - a) < Math.abs(best.ang - a) ? pt : best, body[0]);
      ctx.fillStyle = radial(ctx, near.x, near.y, 0, r * .26 * hov + .01, [[0, rgba(p.light, .5 * hov)], [1, rgba(p.light, 0)]]);
      ctx.beginPath(); ctx.arc(near.x, near.y, r * .26 * hov + .01, 0, TAU); ctx.fill();
    }
  }
  /* 材料内部：沉积分层 / 内部流纹 / 网点与斑点 / 边缘虹彩 / 捏压的凹陷与挤压光 */
  petDetail(ctx, c, r, time, render, p, mat, box) {
    const pl = this.ptr, px = c.x + pl.x * r, py = c.y + pl.y * r;
    // 沉积：一层层堆起来的半透明材料
    if (mat.strata > .04) {
      for (let i = 5; i >= 0; i--) {
        const k = (i + 1) / 6;
        ctx.strokeStyle = rgba(p.deep, (.04 + .04 * (1 - k)) * mat.strata); ctx.lineWidth = r * (.018 + .022 * k);
        ctx.beginPath(); ctx.ellipse(c.x + Math.sin(time * .18 + i) * r * .05, c.y - r * .08, r * (1 - k * .8), r * (.92 - k * .74), .2, 0, TAU); ctx.stroke();
      }
    }
    // 流动：被噪声揉弯的内部纤维
    if (mat.flow > .05) {
      const n = 26;
      for (let i = 0; i < n; i++) {
        const x = c.x - r + (i + .5) / n * r * 2, ph = i * .43 + time * .32;
        ctx.strokeStyle = rgba(i % 3 ? p.light : p.deep, (.045 + (i % 5) * .013) * mat.flow);
        ctx.lineWidth = i % 4 === 0 ? 1 : .55;
        ctx.beginPath(); ctx.moveTo(x, c.y - r * 1.2);
        ctx.bezierCurveTo(x + Math.sin(ph) * r * .15, c.y - r * .42, x - Math.cos(ph * .7) * r * .19, c.y + r * .34, x + Math.sin(ph * .5) * r * .11, c.y + r * 1.2);
        ctx.stroke();
      }
    }
    // 网点：印刷感材料（参照光谱介质肌理）
    if (mat.dots > .04) {
      const tex = this.halftone(r, p.deep), half = tex.width / 2;
      ctx.globalAlpha = clamp(.3 + .6 * mat.dots); ctx.drawImage(tex, c.x - half, c.y - half); ctx.globalAlpha = 1;
    }
    // 斑点：悬浮在材料里的微粒
    for (const d of this.specks || []) {
      if (d.alpha * mat.speckle < .008) continue;
      const a = d.a + time * .012, x = c.x + Math.cos(a) * d.d * r, y = c.y + Math.sin(a * 1.06) * d.d * r * .96;
      ctx.fillStyle = rgba(d.size > 1.2 ? p.light : p.deep, d.alpha * (.4 + mat.speckle));
      ctx.beginPath(); ctx.arc(x, y, d.size, 0, TAU); ctx.fill();
    }
    // 捏压：指针之下向内凹，凹口周围亮起被挤出体外的光
    if (pl.down) {
      ctx.fillStyle = radial(ctx, px, py, 0, r * (.34 + .18 * mat.dent), [[0, rgba(p.deep, .26 * mat.dent)], [.55, rgba(p.deep, .08 * mat.dent)], [1, rgba(p.deep, 0)]]);
      ctx.fillRect(box[0], box[1], box[2], box[3]);
      ctx.fillStyle = radial(ctx, px, py, r * (.16 + .1 * mat.dent), r * .5, [[0, 'rgba(255,255,255,0)'], [.72, rgba(p.light, .32 * mat.dent)], [1, 'rgba(255,255,255,0)']]);
      ctx.fillRect(box[0], box[1], box[2], box[3]);
    }
    // 边缘虹彩：冷光与暖光各占一侧，一圈 fresnel 让材料「有厚度」
    // 渐变半径取到 1.9r，峰值压在轮廓内侧，避免在体内出现可见的圆环边界
    ctx.fillStyle = radial(ctx, c.x - r * .3, c.y - r * .34, r * .2, r * 1.9, [[0, rgba(p.cool, 0)], [.42, rgba(p.cool, .02 * mat.rim)], [.7, rgba(p.cool, .12 * mat.rim)], [.88, rgba(p.cool, .34 * mat.rim)], [1, rgba(p.cool, .38 * mat.rim)]]);
    ctx.fillRect(box[0], box[1], box[2], box[3]);
    ctx.fillStyle = radial(ctx, c.x + r * .34, c.y + r * .38, r * .2, r * 1.9, [[0, rgba(p.warm, 0)], [.42, rgba(p.warm, .03 * mat.rim)], [.7, rgba(p.warm, .14 * mat.rim)], [.88, rgba(p.warm, .36 * mat.rim)], [1, rgba(p.warm, .4 * mat.rim)]]);
    ctx.fillRect(box[0], box[1], box[2], box[3]);
    // 釉光：一道极慢掠过体表的棱镜反光（潮）
    const sweep = .5 + .5 * Math.sin(time * .09 + 1.2), gx = c.x - r + sweep * r * 2;
    const sg = ctx.createLinearGradient(gx - r * .5, c.y - r, gx + r * .5, c.y + r);
    sg.addColorStop(0, rgba(p.sheen[0], 0)); sg.addColorStop(.3, rgba(p.sheen[1], .1 * mat.sheen)); sg.addColorStop(.55, rgba(p.sheen[2], .16 * mat.sheen)); sg.addColorStop(1, rgba(p.sheen[3], 0));
    ctx.fillStyle = sg; ctx.fillRect(box[0], box[1], box[2], box[3]);
  }
  drawOptics(c, r, time, render, p, mat, box) {
    const ctx = this.ctx, id = this.config.material;
    ctx.save(); this.bodyPath(ctx, this.body); ctx.clip();
    if (id === 'glass') {
      ctx.fillStyle = radial(ctx, c.x, c.y, r * .08, r * 1.2, [[0, 'rgba(248,252,249,.38)'], [.58, 'rgba(248,252,249,.12)'], [.86, rgba(p.cool, .04)], [1, rgba(p.deep, .22)]]); ctx.fillRect(box[0], box[1], box[2], box[3]);
      ctx.fillStyle = radial(ctx, c.x - r * .32, c.y - r * .42, 0, r * .2, [[0, 'rgba(255,255,255,.88)'], [.25, 'rgba(255,255,255,.22)'], [1, 'rgba(255,255,255,0)']]); ctx.beginPath(); ctx.ellipse(c.x - r * .32, c.y - r * .42, r * .13, r * .3, -.45, 0, TAU); ctx.fill();
    } else if (id === 'frost') {
      ctx.fillStyle = radial(ctx, c.x, c.y, r * .15, r * 1.3, [[0, 'rgba(247,250,246,.18)'], [.7, 'rgba(237,244,239,.2)'], [1, 'rgba(255,255,255,.08)']]); ctx.fillRect(box[0], box[1], box[2], box[3]);
      for (let i = 0; i < 60; i++) {const a = randomEvent(this.config.seed, i, 'frost-a') * TAU, d = Math.sqrt(randomEvent(this.config.seed, i, 'frost-d')) * r;ctx.fillStyle = `rgba(255,255,255,${.06 + randomEvent(this.config.seed, i, 'frost-o') * .16})`;ctx.beginPath();ctx.arc(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, .5 + randomEvent(this.config.seed, i, 'frost-s') * 1.2, 0, TAU);ctx.fill();}
    } else if (id === 'prism') {
      const spectrum = ctx.createLinearGradient(c.x - r, c.y - r * .4, c.x + r, c.y + r * .4);
      ['#E9A79A', '#E6D18B', '#9FC7A9', '#8FB9D0', '#B49AC6'].forEach((color, i) => spectrum.addColorStop(i / 4, color)); ctx.globalAlpha = .24; ctx.fillStyle = spectrum; ctx.fillRect(box[0], box[1], box[2], box[3]); ctx.globalAlpha = 1;
      for (let i = 0; i < 7; i++) {const x = c.x - r + i / 6 * r * 2;ctx.strokeStyle = rgba(p.sheen[i % 4], .18);ctx.lineWidth = 1;ctx.beginPath();ctx.moveTo(x, c.y - r);ctx.lineTo(x + r * .18, c.y + r);ctx.stroke();}
    } else if (id === 'fisheye') {
      ctx.strokeStyle = rgba(p.deep, .18); ctx.lineWidth = r * .035;ctx.beginPath();ctx.ellipse(c.x, c.y, r * .98, r * .92, 0, 0, TAU);ctx.stroke();
      ctx.fillStyle = radial(ctx, c.x - r * .12, c.y - r * .18, r * .04, r * .82, [[0, 'rgba(255,255,255,.38)'], [.55, rgba(p.light, .14)], [1, rgba(p.deep, .16)]]);ctx.beginPath();ctx.ellipse(c.x - r * .12, c.y - r * .18, r * .75, r * .68, 0, 0, TAU);ctx.fill();
    } else if (id === 'water') {
      for (let i = 0; i < 13; i++) {const y = c.y - r + i / 12 * r * 2;ctx.strokeStyle = rgba(i % 2 ? p.cool : p.light, .1);ctx.lineWidth = .8;ctx.beginPath();for (let x = c.x - r; x <= c.x + r; x += 8) {const yy = y + Math.sin(x * .035 + time * .8 + i) * r * .025; x === c.x - r ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);}ctx.stroke();}
    } else if (id === 'glaze') {
      ctx.fillStyle = radial(ctx, c.x - r * .34, c.y - r * .42, 0, r * .62, [[0, 'rgba(255,255,255,.34)'], [.35, rgba(p.light, .13)], [1, rgba(p.deep, .08)]]);ctx.beginPath();ctx.ellipse(c.x - r * .34, c.y - r * .42, r * .24, r * .58, -.48, 0, TAU);ctx.fill();
    } else if (id === 'ink') {
      for (let i = 0; i < 5; i++) {const a = i * 2.4, x = c.x + Math.cos(a) * r * .3, y = c.y + Math.sin(a) * r * .25;ctx.fillStyle = radial(ctx, x, y, 0, r * .85, [[0, rgba(p.deep, .1 + i * .018)], [1, rgba(p.deep, 0)]]);ctx.fillRect(box[0], box[1], box[2], box[3]);}
    } else if (id === 'silk') {
      for (let i = 0; i < 32; i++) {const x = c.x - r + i / 31 * r * 2;ctx.strokeStyle = rgba(i % 2 ? p.light : p.deep, .08);ctx.lineWidth = .55;ctx.beginPath();ctx.moveTo(x, c.y - r);ctx.lineTo(x + r * .4, c.y + r);ctx.stroke();}
    } else if (id === 'jelly') {
      ctx.fillStyle = radial(ctx, c.x - r * .2, c.y - r * .25, 0, r * .9, [[0, 'rgba(255,255,255,.3)'], [.5, rgba(p.light, .1)], [1, rgba(p.deep, .1)]]);ctx.fillRect(box[0], box[1], box[2], box[3]);
      ctx.fillStyle = radial(ctx, c.x - r * .3, c.y - r * .36, 0, r * .18, [[0, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]);ctx.beginPath();ctx.ellipse(c.x - r * .3, c.y - r * .36, r * .12, r * .2, -.5, 0, TAU);ctx.fill();
    }
    ctx.restore();
  }
  drawGrowth(c, r, time, render, p, dim = 1) {
    const ctx = this.ctx, growth = render.visual.growth;
    ctx.save(); ctx.lineCap = 'round';
    const branch = (x, y, angle, length, depth, index) => {
      const birth = index / 38, local = clamp((growth * 1.35 - birth) * 4);
      if (local <= 0) return;
      const bend = Math.sin(time * .17 + index) * .1, ex = x + Math.cos(angle + bend) * length * local, ey = y + Math.sin(angle + bend) * length * local;
      ctx.strokeStyle = rgba(depth % 2 ? p.identity : p.deep, (.12 + local * .22) * dim); ctx.lineWidth = Math.max(.45, 2.2 - depth * .55);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(angle - .18) * length * .55, y + Math.sin(angle - .18) * length * .55, ex, ey); ctx.stroke();
      if (local > .7) { ctx.fillStyle = rgba(p.light, .45 * dim); ctx.beginPath(); ctx.arc(ex, ey, Math.max(.8, 2.5 - depth * .55), 0, TAU); ctx.fill(); }
      if (depth < 3 && local > .45) {
        branch(ex, ey, angle - .34 - randomEvent(this.config.seed, index, 'branch') * .18, length * .67, depth + 1, index * 2 + 1);
        branch(ex, ey, angle + .38 + randomEvent(this.config.seed, index, 'branch2') * .18, length * .64, depth + 1, index * 2 + 2);
      }
    };
    for (let i = 0; i < 7; i++) branch(c.x, c.y, i / 7 * TAU - Math.PI / 2, r * .88, 0, i + 1);
    ctx.restore();
  }
  drawMemories(c, r, time, render, p, dim = 1) {
    const ctx = this.ctx, memories = this.engine.memories, k = this.ptrScale || 1.32;
    ctx.save();
    memories.forEach((m, i) => {
      const age = this.engine.time - m.at, decay = this.config.memoryMode === 'none' ? 0 : clamp(Math.exp(-age / this.config.traceDecay));
      if (decay <= .01) return;
      const x = c.x + m.x * r * k, y = c.y + m.y * r * k;
      if (i > 0) {
        const prev = memories[i - 1], px = c.x + prev.x * r * k, py = c.y + prev.y * r * k;
        ctx.strokeStyle = rgba(p.trace, decay * .22 * dim); ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(c.x, c.y, x, y); ctx.stroke();
      }
      ctx.strokeStyle = rgba(m.recalled ? p.accent : p.deep, decay * .42 * dim); ctx.lineWidth = m.recalled ? 1.2 : .7;
      ctx.beginPath(); ctx.arc(x, y, 4 + (i % 4) * 2 + Math.sin(time * .5 + i) * 1.2, 0, TAU); ctx.stroke();
      ctx.fillStyle = rgba(p.identity, decay * .3 * dim); ctx.beginPath(); ctx.arc(x, y, 1.4, 0, TAU); ctx.fill();
    });
    ctx.restore();
  }
  /* 痕迹层：触达在材料里留下会褪去的印，以及一圈由内向外穿出的光波 */
  drawRipples(c, r, render, p) {
    const ctx = this.ctx, k = this.ptrScale || 1.32;
    this.ripples = this.ripples.filter(e => this.engine.time - e.born < 3.2);
    if (!this.ripples.length) return;
    for (const e of this.ripples) {
      const age = this.engine.time - e.born, x = c.x + (e.x || 0) * r * k, y = c.y + (e.y || 0) * r * k;
      const color = e.kind === 'recall' ? p.accent : e.replay ? p.trace : p.deep;
      if (this.body && !(this.pet && this.pet.ok)) {
        ctx.save(); this.bodyPath(ctx, this.body); ctx.clip();
        const stain = clamp(1 - age / 3.2) ** 2;
        ctx.fillStyle = radial(ctx, x, y, 0, r * .62, [[0, rgba(color, .15 * stain)], [.6, rgba(color, .05 * stain)], [1, rgba(color, 0)]]);
        ctx.fillRect(x - r * .62, y - r * .62, r * 1.24, r * 1.24);
        for (let j = 0; j < (e.kind === 'pulse' ? 1 : 2); j++) {
          const local = age - j * .17; if (local < 0) continue;
          const rad = r * (.05 + local * .55);
          ctx.strokeStyle = rgba(e.kind === 'recall' ? p.accent : p.light, clamp((1 - local / 2.6) * .5));
          ctx.lineWidth = (e.kind === 'touch' ? 1.4 : .7) * (1 - j * .3);
          ctx.beginPath(); ctx.ellipse(x, y, rad, rad * .84, 0, 0, TAU); ctx.stroke();
        }
        ctx.restore();
      }
      // 体外回声：光穿过材料后排出去的一点点
      const echo = clamp(1 - age / 2.2);
      if (echo <= .02) continue;
      ctx.strokeStyle = rgba(color, echo * .12); ctx.lineWidth = .6;
      ctx.beginPath(); ctx.ellipse(x, y, r * (.12 + age * .7), r * (.1 + age * .58), 0, 0, TAU); ctx.stroke();
    }
  }
}

class ScopeRenderer {
  constructor(canvas, engine, config) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.engine = engine; this.config = config; this.mode = 'wave'; this.history = document.createElement('canvas'); this.lastColumn = 0; }
  render(features) {
    const {ctx, canvas} = this, {w, h} = fitCanvas(canvas, ctx, 1.4);
    ctx.fillStyle = '#142321'; ctx.fillRect(0, 0, w, h);
    if (this.mode === 'spectrogram') this.drawSpectrogram(features, w, h);
    else if (this.mode === 'spectrum') this.drawSpectrum(features, w, h);
    else this.drawWave(features, w, h);
  }
  drawWave(features, w, h) {
    const ctx = this.ctx, sound = this.engine.renderers().sound, data = features?.waveform;
    ctx.strokeStyle = 'rgba(183,220,205,.1)'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {ctx.beginPath();ctx.moveTo(0, i * h / 4);ctx.lineTo(w, i * h / 4);ctx.stroke();}
    const gradient = ctx.createLinearGradient(0, 0, w, 0); gradient.addColorStop(0, '#7FA99D'); gradient.addColorStop(.5, '#C8E5D7'); gradient.addColorStop(1, '#D5B88D');
    ctx.strokeStyle = gradient; ctx.lineWidth = 1.2; ctx.beginPath();
    const n = 512;
    for (let i = 0; i < n; i++) {
      let value;
      if (data) value = data[Math.floor(i / n * data.length)] * 2.4;
      else value = Math.sin(i / n * TAU * 5 + this.engine.phase) * .22 + Math.sin(i / n * TAU * 13 + this.engine.time) * sound.noise * .12;
      const x = i / (n - 1) * w, y = h / 2 - clamp(value, -1, 1) * h * .44;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke(); ctx.fillStyle = 'rgba(215,233,224,.45)'; ctx.font = '7px monospace'; ctx.fillText(data ? '+1 / 0 / −1' : 'MODEL · SYNTHETIC PREVIEW', 7, 11);
  }
  drawSpectrum(features, w, h) {
    const ctx = this.ctx, data = features?.spectrum, sound = this.engine.renderers().sound, bars = 64;
    ctx.strokeStyle = 'rgba(183,220,205,.09)';
    for (let i = 1; i < 4; i++) {ctx.beginPath();ctx.moveTo(0, i * h / 4);ctx.lineTo(w, i * h / 4);ctx.stroke();}
    for (let i = 0; i < bars; i++) {
      let value;
      if (data) {const index = Math.floor((2 ** (i / bars * Math.log2(data.length)) - 1)); value = data[clamp(index, 0, data.length - 1)];}
      else value = Math.max(0, Math.sin(i * .24 + sound.centroidNorm * 3) * .35 + Math.exp(-((i - sound.centroidNorm * 55) ** 2) / 90) * .75);
      const bh = clamp(value) * h * .84, x = i / bars * w;
      ctx.fillStyle = `rgba(164,211,193,${.3 + value * .6})`; ctx.fillRect(x + 1, h - bh, w / bars - 2, bh);
    }
    ctx.fillStyle = 'rgba(215,233,224,.48)'; ctx.font = '7px monospace'; ctx.fillText('100 Hz', 5, h - 5); ctx.fillText('1 kHz', w * .45, h - 5); ctx.fillText('10 kHz', w - 34, h - 5);
  }
  drawSpectrogram(features, w, h) {
    const ctx = this.ctx, now = this.engine.time;
    if (this.history.width !== Math.max(2, Math.floor(w)) || this.history.height !== Math.max(2, Math.floor(h))) {this.history.width = Math.max(2, Math.floor(w)); this.history.height = Math.max(2, Math.floor(h)); this.lastColumn = now;}
    const hc = this.history.getContext('2d'), data = features?.spectrum, sound = this.engine.renderers().sound;
    if (now - this.lastColumn > .09) {
      this.lastColumn = now;
      hc.drawImage(this.history, -1, 0);
      for (let y = 0; y < this.history.height; y++) {
        let value;
        if (data) {const f = y / this.history.height, index = Math.floor((2 ** (f * Math.log2(data.length)) - 1)); value = data[clamp(index, 0, data.length - 1)];}
        else value = clamp(Math.exp(-((y / this.history.height - sound.centroidNorm) ** 2) / .02) + Math.sin(y * .7 + now) * sound.noise * .15);
        const hue = 168 + value * 38; hc.fillStyle = `hsl(${hue} ${20 + value * 40}% ${7 + value * 67}%)`; hc.fillRect(this.history.width - 1, this.history.height - 1 - y, 1, 1);
      }
    }
    ctx.drawImage(this.history, 0, 0, w, h);
    ctx.fillStyle = 'rgba(226,239,231,.62)'; ctx.font = '7px monospace'; ctx.fillText('8k', 3, 9); ctx.fillText('1k', 3, h * .55); ctx.fillText('100', 3, h - 5); ctx.fillText('−10 s', w * .42, h - 5); ctx.fillText('现在', w - 25, h - 5);
  }
}

class TimelineRenderer {
  constructor(canvas, store, engine) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.store = store; this.engine = engine; }
  render() {
    const {ctx, canvas} = this, {w, h} = fitCanvas(canvas, ctx, 1.4), events = this.store.events.filter(e => e.engineTime >= this.engine.time - 20 && e.engineTime <= this.engine.time + .2);
    ctx.clearRect(0, 0, w, h);
    const tracks = [{id: 'input', name: '输入', color: '#9E91B9'}, {id: 'state', name: '状态', color: '#D5A37E'}, {id: 'visual', name: '视觉', color: '#6C9F98'}, {id: 'sound', name: '声音', color: '#769BB7'}];
    const left = 36, right = 8, width = w - left - right, row = h / 4;
    ctx.font = '8px "PingFang SC", sans-serif';
    tracks.forEach((track, i) => {
      const y = row * (i + .5); ctx.strokeStyle = 'rgba(28,41,41,.075)'; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(w - right, y); ctx.stroke();
      ctx.fillStyle = 'rgba(28,41,41,.48)'; ctx.textAlign = 'left'; ctx.fillText(track.name, 0, y + 3);
    });
    const xAt = time => left + clamp((time - (this.engine.time - 20)) / 20) * width;
    const yAt = track => row * (tracks.findIndex(t => t.id === track) + .5);
    ctx.strokeStyle = 'rgba(28,41,41,.08)'; ctx.beginPath(); ctx.moveTo(xAt(this.engine.time), 0); ctx.lineTo(xAt(this.engine.time), h); ctx.stroke();
    const visible = new Map(events.map(e => [e.eventId, e]));
    for (const e of events) {
      if (!e.parentEventId || !visible.has(e.parentEventId)) continue;
      const parent = visible.get(e.parentEventId), x1 = xAt(parent.engineTime), x2 = xAt(e.engineTime);
      ctx.strokeStyle = 'rgba(82,98,97,.12)'; ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(x1, yAt(parent.track)); ctx.bezierCurveTo(x1 + 8, yAt(parent.track), x2 - 8, yAt(e.track), x2, yAt(e.track)); ctx.stroke();
    }
    for (const e of events) {
      const track = tracks.find(t => t.id === e.track); if (!track) continue;
      const x = xAt(e.engineTime), y = yAt(e.track), emphasis = ['touch', 'touch_response', 'motif_recall'].includes(e.type);
      ctx.fillStyle = track.color; ctx.globalAlpha = e.audible === false && e.track === 'sound' ? .32 : .85;
      ctx.beginPath(); ctx.arc(x, y, emphasis ? 3.4 : 2.2, 0, TAU); ctx.fill();
      if (emphasis) {ctx.globalAlpha = .2;ctx.beginPath();ctx.arc(x, y, 6, 0, TAU);ctx.fill();}
    }
    ctx.globalAlpha = 1;
    return events.length;
  }
}

class RhythmRenderer {
  constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.history = []; }
  render(rhythm, motion = true) {
    if (motion) {this.history.push([rhythm.pulse, rhythm.breath, rhythm.tide]); if (this.history.length > 240) this.history.shift();}
    const {ctx, canvas} = this, {w, h} = fitCanvas(canvas, ctx, 1.4); ctx.clearRect(0, 0, w, h);
    const colors = ['#D5A37E', 'rgba(82,98,97,.45)', '#6C9F98'];
    for (let channel = 0; channel < 3; channel++) {
      ctx.strokeStyle = colors[channel]; ctx.lineWidth = channel === 0 ? 1.2 : .8; ctx.beginPath();
      this.history.forEach((values, i) => {const x = i / 239 * w, y = h * .85 - values[channel] * h * .68; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);}); ctx.stroke();
    }
  }
}

Object.assign(SL, {fitCanvas, blob, OrganismRenderer, ScopeRenderer, TimelineRenderer, RhythmRenderer});
})();
