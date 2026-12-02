/* 生境光谱场 · 02 光谱实验：参数化曲面光空间（WebGL2 · SDF 光线步进 + 体积雾 + 辉光） */
(() => {
'use strict';
const LS = window.LS = window.LS || {};
const SH = LS.shaders;

function startProgram(gl, vs, fs) {
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram(), v = make(gl.VERTEX_SHADER, vs), f = make(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
  return {p, v, f, loc: new Map()};
}
function programError(gl, prog) {
  if (gl.getProgramParameter(prog.p, gl.LINK_STATUS)) return null;
  return gl.getShaderInfoLog(prog.f) || gl.getShaderInfoLog(prog.v) || gl.getProgramInfoLog(prog.p) || '未知错误';
}
/* 每种光的形态一个着色器变体：其余形态的分支在编译期被剔除。
   单体全量着色器在 D3D 下首次编译约 8–10 s，拆分后每个 0.4–1.4 s，且并行编译。 */
const MODE_GUARDS = {mirror: 'uW.x > 0.01', anam: 'uW.y > 0.01', halo: 'uW.z > 0.01', pet: 'uW.w > 0.01', abyss: 'uW4 > 0.01'};
function variant(src, mode) {
  for (const [m, guard] of Object.entries(MODE_GUARDS)) if (m !== mode) src = src.split(guard).join('false');
  return src;
}

class Lab {
  constructor(canvas, firstMode = 'mirror') {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', {antialias: false, alpha: false, depth: false, preserveDrawingBuffer: false, powerPreference: 'high-performance'});
    this.ok = !!gl; this.ready = false;
    if (!gl) return;
    this.ext = gl.getExtension('KHR_parallel_shader_compile');
    this.post = startProgram(gl, SH.VERT, SH.POST);
    const order = [firstMode, ...Object.keys(MODE_GUARDS).filter(m => m !== firstMode)];
    this.programs = {};
    for (const m of order) this.programs[m] = startProgram(gl, SH.VERT, variant(SH.SCENE, m));
    this.vao = gl.createVertexArray();
    this.spec = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.spec);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.rt = gl.createTexture(); this.fbo = gl.createFramebuffer(); this.mipFbo = gl.createFramebuffer();
    this.scale = .72; this.rtSize = [0, 0]; this.levels = 1; this.frameMs = 16; this.adaptAt = 0;
  }
  /* 轮询编译状态；返回指定形态（及后期程序）是否可用 */
  isReady(prog) {
    if (!this.ok) return false;
    if (prog.ready) return true;
    const gl = this.gl;
    if (this.ext && !gl.getProgramParameter(prog.p, this.ext.COMPLETION_STATUS_KHR)) return false;
    const err = programError(gl, prog);
    if (err) { console.error(err); this.ok = false; this.error = err; return false; }
    prog.ready = true;
    return true;
  }
  poll(mode) {
    if (!this.ok) return false;
    for (const prog of Object.values(this.programs)) this.isReady(prog);
    this.ready = this.isReady(this.post) && !!this.programs[mode]?.ready;
    return this.ready;
  }
  setSpectrum(lut) {
    if (!this.ok) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.spec);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.length / 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
  }
  resize() {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const rw = Math.max(2, Math.round(w * this.scale)), rh = Math.max(2, Math.round(h * this.scale));
    if (rw !== this.rtSize[0] || rh !== this.rtSize[1]) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.rt);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, rw, rh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.rt, 0);
      this.rtSize = [rw, rh];
      this.levels = Math.floor(Math.log2(Math.max(rw, rh))) + 1;
    }
  }
  uniforms(prog, values) {
    const gl = this.gl;
    for (const [name, v] of Object.entries(values)) {
      if (!prog.loc.has(name)) prog.loc.set(name, gl.getUniformLocation(prog.p, name));
      const l = prog.loc.get(name);
      if (l === null) continue;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.int !== undefined) gl.uniform1i(l, v.int);
      else if (v.mat3) gl.uniformMatrix3fv(l, false, v.mat3);
      else if (v.vec4array) gl.uniform4fv(l, v.vec4array);
      else gl[`uniform${v.length}fv`](l, v);
    }
  }
  adapt(ms) {
    this.frameMs = this.frameMs * .9 + ms * .1;
    const now = performance.now();
    if (now < this.adaptAt) return;
    this.adaptAt = now + 900;
    if (this.frameMs > 26 && this.scale > .38) this.scale = Math.max(.38, this.scale - .06);
    else if (this.frameMs < 15 && this.scale < .9) this.scale = Math.min(.9, this.scale + .04);
  }
  /* layers：[{mode, w}]。形态切换期间两个变体依次绘制到同一目标，用常量 alpha 按权重交叉淡化 */
  render(layers, sceneU, postU) {
    if (!this.ok || !this.post.ready) return false;
    const gl = this.gl;
    const ready = layers.filter(l => this.programs[l.mode]?.ready).sort((a, b) => b.w - a.w);
    if (!ready.length) return false;
    this.resize();
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.rtSize[0], this.rtSize[1]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.spec);
    let acc = 0;
    for (const layer of ready) {
      const prog = this.programs[layer.mode];
      acc += layer.w;
      if (acc === layer.w) gl.disable(gl.BLEND);
      else { gl.enable(gl.BLEND); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); gl.blendColor(0, 0, 0, layer.w / acc); }
      gl.useProgram(prog.p);
      this.uniforms(prog, {...sceneU, uRes: this.rtSize, uOne: {int: 1}});
      gl.uniform1i(gl.getUniformLocation(prog.p, 'uSpec'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.rt);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.post.p);
    this.uniforms(this.post, {...postU, uRes: [this.canvas.width, this.canvas.height]});
    gl.uniform1i(gl.getUniformLocation(this.post.p, 'uScene'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
  /* 屏幕平均色：读取渲染目标最高一级 mipmap（1×1），用于手机 / 平板的屏幕背光 */
  averageColor() {
    if (!this.ready || !this.rtSize[0]) return null;
    const gl = this.gl, out = new Uint8Array(4), level = this.levels - 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mipFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.rt, level);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [out[0] / 255, out[1] / 255, out[2] / 255];
  }
  readPixel(cssX, cssY) {
    if (!this.ready) return null;
    const gl = this.gl, s = this.canvas.width / this.canvas.clientWidth, out = new Uint8Array(4);
    const x = Math.round(cssX * s), y = Math.round(this.canvas.height - cssY * s);
    if (x < 0 || y < 0 || x >= this.canvas.width || y >= this.canvas.height) return null;
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return [out[0] / 255, out[1] / 255, out[2] / 255];
  }
}

/* 与着色器一致的曲面空间 SDF（CPU 版），用于拾取、相机约束与平面图 */
const RC = [0, 3.25, 3.5], RH = [8, 3.25, 10.5];
function roomSDF(p, round, flow) {
  let qx = p[0] - RC[0], qy = p[1] - RC[1], qz = p[2] - RC[2];
  if (flow > .001) {
    const up = smooth(.6, 3.5, p[1]);
    const ox = flow * 1.1 * Math.sin(qz * .27 + .8 * Math.sin(qy * .55 + qz * .12)) * up;
    const oy = flow * .85 * Math.sin(qx * .33 + qz * .21) * smooth(2, 5, p[1]);
    const oz = flow * .6 * Math.sin(qy * .5 + qx * .25) * up;
    qx += ox; qy += oy; qz += oz;
  }
  const r = .35 + (2.9 - .35) * round;
  const dx = Math.abs(qx) - (RH[0] - r), dy = Math.abs(qy) - (RH[1] - r), dz = Math.abs(qz) - (RH[2] - r);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
  return -(outside + Math.min(Math.max(dx, dy, dz), 0) - r);
}
function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function marchRoom(ro, rd, round, flow) {
  let t = .02;
  for (let i = 0; i < 96; i++) {
    const p = [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t];
    const d = roomSDF(p, round, flow);
    if (d < .002) break;
    t += d * .78;
    if (t > 60) break;
  }
  return {t, point: [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t]};
}
function raySphere(ro, rd, c, r) {
  const oc = [ro[0] - c[0], ro[1] - c[1], ro[2] - c[2]];
  const b = oc[0] * rd[0] + oc[1] * rd[1] + oc[2] * rd[2];
  const h = b * b - (oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2) + r * r;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t > 0 ? t : -1;
}
LS.Lab = Lab;
LS.lab = {RC, RH, roomSDF, marchRoom, raySphere};
})();
