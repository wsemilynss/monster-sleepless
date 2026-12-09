/* ============================================================
   声音实验室 · 光宠渲染层（WebGL2）
   直接移植《生境光谱场》shaders.js 的 petSDF / petWarp / petN / petColor：
   · metaball 软融合的三瓣体（smin）
   · 太妃糖式拖拽、按压凹陷、Squash 弹性回位
   · 体内流纹、斑点、虹彩、清漆高光、菲涅尔白边
   · 分层（strata）+ 网点 + 颗粒 + 暗角后期
   光谱来源换成本页的身份色 LUT；时间与事件来自共享状态 X(t)。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp} = SL;

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 fragColor;

uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uTanF;
uniform float uTime;
uniform sampler2D uSpec;
uniform float uGain;
uniform vec3 uCool, uWarm, uAccent;
uniform vec3 uBgTop, uBgBot, uBgGlow, uShadow;
uniform vec4 uLife;   // 脉, 息, 张力, 事件相位
uniform vec4 uAmt;    // 脉 / 息 / 潮 / 痕迹 强度
uniform vec4 uPetM;   // 虹彩, 斑点, 流纹, 瓣数
uniform vec4 uMat;    // 分层, 层数, 釉光, 边缘柔度
uniform vec4 uEv[8];
uniform float uTraceT;
uniform float uHaze, uGrain, uDot, uMood, uPetK;
uniform vec3 uSquash;
uniform vec4 uPetA[4];
uniform vec4 uPetD[4];
uniform float uEvK[8];   // 0 = 触达, 1 = 记忆召回
uniform vec4 uGrow;      // [生长量, 分裂, 场景权重, 相位]
uniform vec4 uMem;       // [记忆量, 召回脉冲, 场景权重, 痕迹时长]
uniform float uJelly;    // 松手后的果冻回弹
uniform vec4 uOptic;
uniform vec4 uResponse;

const float CAMZ = 6.4;
const float PETK = 0.6;   // 局部坐标 → 世界坐标的缩放：让光体的可见外径约为 1

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec3 sat(vec3 c){ float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return max(vec3(l) + (c - l) * uGain, 0.0); }
vec3 specRaw(float u){ return pow(textureLod(uSpec, vec2(0.002 + 0.996 * clamp(u, 0.0, 1.0), 0.5), 0.0).rgb, vec3(2.2)); }
vec3 specS(float u){ return sat(specRaw(u)); }
float strata(float f){ float L = max(uMat.y, 1.0); float x = f * L; float q = (floor(x) + smoothstep(0.84, 1.0, fract(x))) / L; return mix(f, q, uMat.x); }
vec3 field(float f){ return specS(strata(clamp(f, 0.0, 1.0))); }
vec3 fieldN(float f){ return specS(clamp(f, 0.0, 1.0)); }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float SZ(){ return 1.0 + 0.1 * uAmt.y; }
float BR(){ return (uLife.y - 0.5) * uAmt.y; }
float PU(){ return uLife.x * uAmt.x; }
vec2 sph(vec3 ro, vec3 rd, vec3 c, float r){
  vec3 oc = ro - c; float b = dot(oc, rd); float h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) return vec2(-1.0); h = sqrt(h); return vec2(-b - h, -b + h);
}
/* ---------- 光宠：可揉捏、会回弹的光体 ---------- */
vec3 petWarp(vec3 p){
  vec3 q = p;
  for (int i = 0; i < 4; i++) {
    vec4 A = uPetA[i];
    if (A.w <= 0.0) continue;
    vec3 nA = normalize(A.xyz), D = uPetD[i].xyz;
    // 拉扯：沿「内部锚点 → 拉出点」线段的太妃糖式形变
    float dd = dot(D, D);
    if (dd > 1e-5) {
      vec3 dq = q - (A.xyz - nA * A.w * 0.5);
      float t = clamp(dot(dq, D) / dd, 0.0, 1.0);
      vec3 e = dq - D * t;
      q -= D * t * exp(-dot(e, e) / (A.w * A.w));
    }
    // 按压：表面局部凹陷
    if (uPetD[i].w > 0.0) { vec3 dq = q - A.xyz; q += nA * uPetD[i].w * exp(-dot(dq, dq) / (A.w * A.w * 0.7)); }
  }
  return q / uSquash;
}
/* 分裂：(xyz = 芽心, w = 半径)。三个芽体按生长值依次登场——
   先隆起、再拉出细颈、最后分离，形成「一个细胞 → 两个 → 一簇」的过程 */
vec4 bud(int i, float s, float g) {
  float fi = float(i);
  float th = clamp((g - (0.05 + 0.24 * (fi - 1.0))) * 3.0, 0.0, 1.0);
  if (th <= 0.001) return vec4(0.0);
  float ang = fi * 2.39996 + 0.55 + 0.16 * sin(uTime * 0.19 + fi * 1.3);
  float el = sin(fi * 1.9 + 1.1) * 0.58;
  vec3 dir = normalize(vec3(cos(ang) * cos(el), sin(el) * 0.85 + 0.1, sin(ang) * cos(el)));
  float reach = mix(0.6, 1.75, th) * s;
  float rad = mix(0.26, 0.54, th) * s;
  return vec4(dir * reach, rad);
}
float petSDF(vec3 pw){
  vec3 q = petWarp(pw / PETK);
  float s = SZ(), b = 1.0 + 0.16 * BR(), t = uTime;
  float gk = clamp(uGrow.x, 0.0, 1.0) * clamp(uGrow.z, 0.0, 1.0);
  float R = 1.1 * s * b * (1.0 - 0.16 * gk);   // 分裂时母体收缩：质量守恒
  if (uPetM.w > 0.5) {
    float a = atan(q.z, q.x), yy = clamp(q.y / (R * 1.3), -1.0, 1.0);
    R *= 1.0 + 0.22 * cos(uPetM.w * a + t * 0.15) * (1.0 - yy * yy);
  }
  vec3 c1 = vec3(sin(t * 0.31) * 0.95, cos(t * 0.23) * 0.55, sin(t * 0.17) * 0.45) * s;
  vec3 c2 = vec3(-cos(t * 0.27 + 1.0) * 0.85, sin(t * 0.19 + 2.0) * 0.7, cos(t * 0.21) * 0.5) * s;
  float d = smin(smin(length(q) - R, length(q - c1) - 0.74 * s * b, 0.9 * s), length(q - c2) - 0.64 * s * b, 0.9 * s);
  if (gk > 0.01) {
    for (int i = 1; i <= 3; i++) {
      vec4 bd = bud(i, s, gk);
      if (bd.w <= 0.0) continue;
      // 颈：芽体越成熟、融合系数越小，颈部越细，最后分开
      float k = mix(0.75, 0.1, clamp(bd.w / (0.54 * s), 0.0, 1.0)) * s * b;
      d = smin(d, length(q - bd.xyz) - bd.w, k);
    }
  }
  d += 0.035 * s * sin(length(q) * 7.0 - uLife.w * 9.0) * exp(-uLife.w * 2.5) * PU();
  // 张力：被捏住时体内的细微颤抖
  d += 0.03 * s * uLife.z * sin(length(q) * 9.0 - uTime * 2.4);
  // 果冻回弹：松手后整个身体的一次低阶振荡
  d += 0.05 * s * uJelly * (1.0 + uResponse.y * 0.7) * sin(length(q) * 5.5 - uTime * 8.0) * exp(-length(q) * 0.45);
  return d * PETK * min(uSquash.x, min(uSquash.y, uSquash.z)) * uPetK;
}
vec3 petN(vec3 p){
  vec3 n = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0);
    n += e * petSDF(p + e * 0.012);
  }
  return normalize(n);
}
vec3 petColor(vec3 p, vec3 n, vec3 rd){
  vec3 q = petWarp(p / PETK);
  float ndv = clamp(dot(n, -rd), 0.0, 1.0), t = uTime;
  float w = vnoise(q * 0.9 + vec3(0.0, t * 0.12, t * 0.05));
  float u = 0.5 - 0.3 * n.y + 0.34 * (w - 0.5) + 0.14 * sin(q.x * 1.3 + t * 0.2);
  // 色彩变化：生长把体色推向暖端并提高彩度；记忆把体色压深、留住过去
  float gW = clamp(uGrow.x, 0.0, 1.0) * clamp(uGrow.z, 0.0, 1.0);
  u += 0.2 * gW * (0.55 + 0.45 * sin(q.y * 1.6 + t * 0.35));
  u -= 0.14 * clamp(uMem.x, 0.0, 1.0) * clamp(uMem.z, 0.0, 1.0);
  // 光扫：一道宽大而极柔的颜色带穿过身体（参照「光谱介质肌理 02」）
  vec3 qn = normalize(q + vec3(0.0001));
  u += 0.09 * smoothstep(-0.35, 0.85, dot(qn, normalize(vec3(0.75, 0.5, 0.25))));
  // 分裂：每个芽体各自占一段色相，分开后就是几个不同颜色的独立光体
  if (gW > 0.01) {
    for (int i = 1; i <= 3; i++) {
      vec4 bd = bud(i, SZ(), gW);
      if (bd.w <= 0.0) continue;
      vec3 dq = q - bd.xyz;
      u += (float(i) * 0.13 - 0.2) * exp(-dot(dq, dq) / (bd.w * bd.w * 2.6));
    }
  }
  vec3 body = fieldN(u) * (0.9 + 0.22 * BR() + 0.3 * PU() * exp(-uLife.w * 2.0)) * (0.84 + 0.26 * uMood);
  if (uPetM.z > 0.01) {
    float f = vnoise(q * 1.05 + vec3(t * 0.07, -t * 0.05, t * 0.04)) * 5.0 + vnoise(q * 2.2 - t * 0.05) * 1.4;
    float line = 1.0 - smoothstep(0.0, 0.09, abs(fract(f) - 0.5));
    body = mix(body, fieldN(0.02) * 0.6, line * uPetM.z * (0.35 + 0.65 * ndv));
  }
  vec3 col = mix(body, vec3(1.0), pow(1.0 - ndv, 2.2) * 0.5);
  float fr = pow(1.0 - ndv, 1.5);
  // 棱镜细边：色相沿轮廓一圈连续旋转（参照「光谱介质肌理 04」的彩虹细环）
  float ang = atan(n.y, n.x) * 0.15915 + 0.5;
  vec3 irid = 0.5 + 0.5 * cos(6.2832 * (ang + q.y * 0.05 + t * 0.02 + vec3(0.0, 0.33, 0.67)));
  float rimW = pow(1.0 - ndv, 2.8);
  col = mix(col, col * 0.45 + irid * 0.85, uPetM.x * rimW * 0.9);
  // 极细的轮廓亮线：让材料有一层「玻璃壁」的厚度感
  col += mix(vec3(1.0), irid, 0.45) * pow(1.0 - ndv, 9.0) * 0.55 * uPetM.x;
  // 息：一道随呼吸上下扫过的柔光带——光穿过半透明材料时被切出的亮带
  float bandY = (uLife.y - 0.5) * 2.9, bandD = (q.y - bandY) / (0.5 + 0.15 * uAmt.y);
  col += fieldN(0.82) * exp(-bandD * bandD) * 0.18 * uAmt.y;
  if (uPetM.y > 0.01) {
    vec3 g = q * 6.5, id = floor(g);
    vec3 o = fract(g) - 0.5 - (vec3(h13(id + 1.3), h13(id + 2.7), h13(id + 4.1)) - 0.5) * 0.5;
    float dotM = smoothstep(0.13, 0.07, length(o)) * step(1.0 - uPetM.y * 0.6, h13(id));
    col = mix(col, fieldN(0.98) * 0.5, dotM * 0.8);
  }
  float sp = pow(max(dot(reflect(rd, n), normalize(vec3(-0.45, 0.8, 0.45))), 0.0), 42.0);
  col += vec3(sp * (0.2 + 1.1 * uMat.z));
  col += specS(fr * 1.4) * 0.2 * uMat.z * (1.0 - ndv);
  // 生长：年轮光向外扩散；颈部变细时聚光——分裂处最亮
  if (gW > 0.01) {
    float ring = 0.5 + 0.5 * sin(length(q) * 7.0 - t * 1.2 - uGrow.w);
    col += fieldN(0.42) * pow(ring, 14.0) * 0.22 * gW;
    for (int i = 1; i <= 3; i++) {
      vec4 bd = bud(i, SZ(), gW);
      if (bd.w <= 0.0) continue;
      float mature = clamp(bd.w / (0.54 * SZ()), 0.0, 1.0);
      // 聚光点落在「母体与芽体之间的颈部」
      vec3 mid = bd.xyz - normalize(bd.xyz) * bd.w * 0.9;
      float dd = length(q - mid);
      col += fieldN(0.55) * exp(-dd * dd / 0.09) * mature * 0.5;
    }
  }
  // 记忆：体表的印痕，以及被召回时向核心回流的光点
  if (uMem.z > 0.01) {
    float mw = clamp(uMem.z, 0.0, 1.0);
    for (int i = 0; i < 8; i++) {
      vec4 e = uEv[i];
      if (e.w < 0.0) continue;
      float age = t - abs(e.w);
      if (age < 0.0) continue;
      vec3 ep = e.xyz / PETK, d3 = q - ep;
      float sd = length(d3);
      float stain = exp(-sd * sd / 0.24) * exp(-age / max(uTraceT, 1.0)) * mw;
      col = mix(col, fieldN(0.94), stain * 0.34);
      col += uAccent * exp(-sd * sd / 0.06) * stain * 0.45;
      if (uEvK[i] > 0.5) {
        float s01 = clamp(age * 1.05, 0.0, 1.0);
        float dd = length(q - ep * (1.0 - 0.9 * s01));
        col += mix(uAccent, vec3(1.0), 0.25) * exp(-dd * dd / 0.035) * (1.0 - s01) * 0.85;
      }
    }
  }
  // 顶光透射：材料薄处透出亮光
  col += fieldN(0.72) * pow(clamp(dot(n, vec3(0.15, 0.9, 0.35)), 0.0, 1.0), 2.0) * 0.14 * uAmt.y;
  return col;
}
void main(){
  vec2 p = (gl_FragCoord.xy - uCenter) / (0.5 * uRes.y);
  vec3 ro = vec3(0.0, 0.0, CAMZ);
  vec3 rd = normalize(vec3(p * uTanF, -1.0));
  float lensMask = exp(-dot(p, p) / 1.2);
  if (uOptic.x > 3.5 && uOptic.x < 5.5) rd = normalize(vec3(rd.xy * (1.0 - uOptic.w * 0.28 * lensMask), rd.z));
  float rl = length(p);
  // 背景：浅纸 + 由声画状态带来的中心光晕
  vec3 col = mix(uBgBot, uBgTop, clamp(0.54 - 0.4 * p.y, 0.0, 1.0));
  col += uBgGlow * exp(-rl * rl * 1.3) * (0.5 + 0.22 * uAmt.y);
  // 接触阴影：光宠不悬空（ps 是光体在 p 单位下的可见半径）
  float gkM = clamp(uGrow.x, 0.0, 1.0) * clamp(uGrow.z, 0.0, 1.0);
  float ps = 1.02 / (6.4 * uTanF);
  vec2 sp = p - vec2(0.0, -ps * (1.18 + 0.1 * gkM) - 0.05 * BR());
  float shw = ps * (1.0 + 0.45 * gkM);
  float sh = exp(-(sp.x * sp.x / (shw * shw * 0.5) + sp.y * sp.y / (shw * shw * 0.016)));
  col = mix(col, uShadow, clamp(sh, 0.0, 1.0) * 0.34);
  // 体积光晕（射线到光体的最近距离）：分裂后范围随之张开
  vec3 oc = ro;
  float dcl = length(oc - rd * dot(oc, rd));
  float aura = exp(-max(dcl - mix(1.02, 1.45, gkM), 0.0) / (0.3 + 0.16 * uHaze));
  col += mix(uCool, uWarm, clamp(0.5 + 0.42 * p.x, 0.0, 1.0)) * aura * (0.14 + 0.2 * uHaze) * (0.62 + 0.5 * uAmt.y) * (1.0 + 0.75 * gkM);
  float ringD = (dcl - mix(1.26, 1.7, gkM) - 0.05 * sin(uTime * 0.55)) / (0.05 + 0.03 * uHaze);
  float ring = exp(-ringD * ringD);
  col += uAccent * ring * 0.12 * uAmt.z;
  // 主体：包围球内 raymarch
  vec2 bs = sph(ro, rd, vec3(0.0), 1.95);
  float hit = 0.0, tt = 0.0;
  if (uPetK > 0.5 && bs.y > 0.0) {
    tt = max(bs.x, 0.0);
    for (int i = 0; i < 56; i++) {
      float d = petSDF(ro + rd * tt);
      if (d < 0.0016) { hit = 1.0; break; }
      tt += d * 0.8;
      if (tt > bs.y) break;
    }
  }
  if (hit > 0.5) {
    vec3 q = ro + rd * tt;
    vec3 n = petN(q);
    vec3 pc = petColor(q, n, rd);
    if (uOptic.y > 0.01) {
      vec3 blur = pc;
      blur += petColor(q + vec3(0.014, 0.0, 0.0), n, rd);
      blur += petColor(q - vec3(0.014, 0.0, 0.0), n, rd);
      blur += petColor(q + vec3(0.0, 0.014, 0.0), n, rd);
      blur += petColor(q - vec3(0.0, 0.014, 0.0), n, rd);
      blur /= 5.0;
      pc = mix(pc, blur, uOptic.y * 0.78);
      pc = mix(pc, vec3(0.93, 0.96, 0.95), uOptic.y * 0.055);
    }
    if (uOptic.z > 0.08) {
      vec3 splitRay = vec3(0.012 * uOptic.z, 0.0, 0.0);
      vec3 left = petColor(q + splitRay, n, rd), right = petColor(q - splitRay, n, rd);
      pc = mix(pc, vec3(left.r, pc.g, right.b), uOptic.z * 0.42);
      float rim = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 3.0);
      pc += vec3(left.r - pc.r, 0.0, right.b - pc.b) * rim * uOptic.z * 0.3;
    }
    if (uOptic.x > 5.5 && uOptic.x < 6.5) {
      float glazeSpec = pow(max(dot(reflect(rd, n), normalize(vec3(-0.3, 0.8, 0.4))), 0.0), 18.0);
      pc += fieldN(0.86) * glazeSpec * 0.22;
    }
    if (uOptic.x > 7.5 && uOptic.x < 8.5) pc += (vnoise(q * 16.0) - 0.5) * 0.07;
    if (uOptic.x > 8.5 && uOptic.x < 9.5) {
      float aniso = pow(0.5 + 0.5 * sin(atan(n.y, n.x) * 18.0 + q.y * 4.0), 12.0);
      pc += fieldN(0.8) * aniso * (1.0 - clamp(dot(n, -rd), 0.0, 1.0)) * 0.08;
    }
    if (uOptic.x > 9.5) pc += fieldN(0.78) * pow(clamp(dot(n, -rd), 0.0, 1.0), 2.0) * 0.05;
    float facing = clamp(dot(n, -rd), 0.0, 1.0);
    vec3 behind = mix(uBgBot, uBgTop, clamp(0.55 - 0.35 * p.y, 0.0, 1.0)) + uBgGlow * 0.35;
    pc = mix(pc, behind, uResponse.x * pow(facing, 1.4) * 0.55);
    float gray = dot(pc, vec3(0.2126, 0.7152, 0.0722));
    pc = mix(pc, vec3(gray), uResponse.w);
    pc *= 1.0 - uResponse.z * 0.45;
    // 事件：沿表面扩散的光环 + 逐渐褪去的痕迹；记忆召回的光环更慢、更偏暖白
    for (int i = 0; i < 8; i++) {
      vec4 e = uEv[i];
      if (e.w < 0.0) continue;
      float age = uTime - e.w;
      if (age < 0.0) continue;
      float kind = uEvK[i];
      vec3 d3 = q - e.xyz;
      float d = length(d3 - n * dot(d3, n));
      float speed = mix(0.85, 0.5, kind);
      float width = mix(0.1, 0.17, kind) + age * 0.05;
      float erD = (d - age * speed) / width;
      float rr = exp(-erD * erD) * exp(-age * mix(0.75, 0.5, kind));
      float res = exp(-dot(d3, d3) / 0.34) * exp(-age / max(uTraceT, 0.5));
      pc += mix(vec3(1.0), uAccent, kind) * rr * mix(0.5, 0.85, kind);
      pc = mix(pc, mix(uAccent, vec3(1.0), 0.3), res * 0.2);
    }
    col = pc;
  }
  // 网点（沉积材料的印刷感）
  if (uDot > 0.01) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float a = 0.52; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec2 cell = fract(R * gl_FragCoord.xy / 4.5) - 0.5;
    float rad = sqrt(clamp((0.98 - lum) / 0.98, 0.0, 1.0)) * 0.66;
    float m = 1.0 - smoothstep(rad - 0.1, rad + 0.1, length(cell));
    col = mix(col, mix(vec3(0.93, 0.925, 0.915), clamp(col + (col - lum) * 0.5, 0.0, 1.0) * mix(1.0, 0.88, rad), m), uDot * 0.5);
  }
  float g = h12(gl_FragCoord.xy + fract(uTime * 7.3) * 311.0) - 0.5;
  col += g * uGrain;
  vec2 vq = p * 0.5;
  col *= 1.0 - 0.075 * dot(vq, vq) * 2.0;
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const NAMES = ['uRes', 'uCenter', 'uTanF', 'uTime', 'uSpec', 'uGain', 'uCool', 'uWarm', 'uAccent',
  'uBgTop', 'uBgBot', 'uBgGlow', 'uShadow', 'uLife', 'uAmt', 'uPetM', 'uMat', 'uEv', 'uEvK', 'uTraceT',
  'uHaze', 'uGrain', 'uDot', 'uMood', 'uPetK', 'uSquash', 'uPetA', 'uPetD', 'uGrow', 'uMem', 'uJelly', 'uOptic', 'uResponse'];

const rgbOf = hex => SL.parseHex(hex).map(v => Math.round(v * 255));
const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const lin = hex => SL.parseHex(hex).map(v => Math.pow(v, 2.2));

class PetRenderer {
  constructor(canvas, config) {
    this.canvas = canvas; this.config = config; this.ok = false; this.pixelRatio = 1;
    let gl = null;
    try {
      gl = canvas.getContext('webgl2', {alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
    } catch (error) { gl = null; }
    if (!gl) return;
    this.gl = gl;
    const vs = this.compile(gl.VERTEX_SHADER, VERT), fs = this.compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('[pet] link failed:', gl.getProgramInfoLog(prog)); return; }
    gl.deleteShader(vs); gl.deleteShader(fs);
    this.prog = prog; gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    this.loc = {};
    for (const name of NAMES) this.loc[name] = gl.getUniformLocation(prog, name);
    // 光谱 LUT：把身份色派生的五段光谱传进着色器，替代原作的取样照片
    this.lut = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 128, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(512));
    gl.uniform1i(this.loc.uSpec, 0);
    this.lutKey = '';
    this.ev = new Float32Array(32); this.evK = new Float32Array(8);
    this.anchorBuf = new Float32Array(16); this.dragBuf = new Float32Array(16);
    // 捏点：最多 4 个同时存在的凹陷/拉扯，各自带欠阻尼弹簧
    this.squeezes = []; this.prevDown = false; this.lastT = 0; this.jelly = 0; this.jellyV = 0;
    this.ok = true;
  }
  compile(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn('[pet] shader error:', gl.getShaderInfoLog(s)); gl.deleteShader(s); return null;
    }
    return s;
  }
  resize(w, h) {
    const budget = 620000, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = clamp(Math.sqrt(budget / Math.max(w * h, 1)), .32, Math.min(dpr, 1.5));
    const cw = Math.max(2, Math.round(w * scale)), ch = Math.max(2, Math.round(h * scale));
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.pixelRatio = scale;
    return scale;
  }
  buildLut(p) {
    const key = `${p.cool}|${p.identity}|${p.warm}|${p.deep}`;
    if (key === this.lutKey) return;
    this.lutKey = key;
    const cool = rgbOf(p.cool), warm = rgbOf(p.warm), identity = rgbOf(p.identity), deep = rgbOf(p.deep), white = [255, 255, 255];
    const stops = [[0, mixRgb(cool, identity, .48)], [.3, mixRgb(cool, identity, .22)], [.55, identity], [.8, warm], [1, mixRgb(warm, deep, .42)]];
    const data = new Uint8Array(128 * 4);
    for (let i = 0; i < 128; i++) {
      const f = i / 127;
      let s = 0;
      while (s < stops.length - 2 && f > stops[s + 1][0]) s++;
      const a = stops[s], b = stops[s + 1] || stops[s];
      const t = clamp((f - a[0]) / Math.max(1e-4, b[0] - a[0]));
      const c = mixRgb(a[1], b[1], t);
      data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255;
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 128, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  /* 指针 → 光体表面：先在世界空间做真正的射线—球求交，再换算成局部坐标（世界 = 局部 × 0.6） */
  toLocal(p, radius) {
    const v = [p[0] / .6, p[1] / .6, p[2] / .6], l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l * radius, v[1] / l * radius, v[2] / l * radius];
  }
  rayHit(bx, by, k = 1) {
    const ro = 6.4, d = [bx, -by, -6.4], l = Math.hypot(d[0], d[1], d[2]) || 1;
    d[0] /= l; d[1] /= l; d[2] /= l;
    const bb = ro * d[2], cc = ro * ro - 1.05 * 1.05, disc = bb * bb - cc;
    const t = disc > 0 ? -bb - Math.sqrt(disc) : -bb;
    return this.toLocal([d[0] * t, d[1] * t, ro + d[2] * t], 1.55 * k);
  }
  /* 过捏点、垂直于视线的平面上求指针落点：拖多远就拉多远 */
  planePoint(bx, by, pLocal) {
    const zw = pLocal[2] * .6, d = [bx, -by, -6.4], l = Math.hypot(d[0], d[1], d[2]) || 1;
    d[0] /= l; d[1] /= l; d[2] /= l;
    const t = (zw - 6.4) / (d[2] || -1e-6);
    return [d[0] * t / .6, d[1] * t / .6, pLocal[2]];
  }
  /* 每帧：把共享状态 X(t) 写进 uniform，然后一次全屏三角形画完光宠 */
  render(o) {
    if (!this.ok) return false;
    const gl = this.gl, canvas = this.canvas, s = o.engine.state, rhythm = o.render.rhythm;
    this.resize(o.w, o.h);
    const W = canvas.width, H = canvas.height;
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.prog);
    this.buildLut(o.palette);
    const sx = W / Math.max(o.w, 1), sy = H / Math.max(o.h, 1);
    const cx = o.center.x * sx, cy = (o.h - o.center.y) * sy;
    const rp = Math.max(o.radius * (sx + sy) * .5, 8);
    // 让世界半径 1.0 的光体，正好投影成 2D 层算出的 body 半径
    const tanF = (1.02 / 6.4) * (H * .5) / rp;
    const amt = ({quiet: .5, natural: 1, vivid: 1.45, static: .35})[this.config.intensity] ?? 1;
    // 事件：最近 8 次触达投到光体表面
    const events = (o.events || []).slice(-8);
    this.ev.fill(0); this.evK.fill(0);
    for (let i = 0; i < 8; i++) {
      const e = events[i];
      if (!e) { this.ev[i * 4 + 3] = -1; continue; }
      const q = this.rayHit(e.x || 0, e.y || 0);
      this.ev[i * 4] = q[0] * .6; this.ev[i * 4 + 1] = q[1] * .6; this.ev[i * 4 + 2] = q[2] * .6;
      this.ev[i * 4 + 3] = e.born;
      this.evK[i] = e.kind === 'recall' ? 1 : 0;
    }
    const last = events.length ? events[events.length - 1] : null;
    const now = o.time ?? o.engine.time;
    const eventNow = o.engineTime ?? o.engine.time, phase = last ? clamp((eventNow - last.born) / 2.4) : 1;
    // 记忆召回：最近一次 recall 之后的一小段脉冲
    let recallPulse = 0;
    for (const e of events) if (e.kind === 'recall') recallPulse = Math.max(recallPulse, clamp(1 - (eventNow - e.born) / 1.6));
    // ——— 光宠的交互：捏压、拉扯、果冻回弹（与 GLSL 的 petWarp 一一对应）———
    const pt = o.ptr || {x: 0, y: 0, down: false, hover: 0, v: 0};
    const tNow = performance.now() / 1000;
    const dt = Math.min(.05, Math.max(.004, tNow - (this.lastT || tNow - .016)));
    this.lastT = tNow;
    // 按下：在真实的表面命中点上新建一个捏点（最多 4 个，最旧的被顶掉）
    if (pt.down && !this.prevDown) {
      this.squeezes.push({p: this.rayHit(pt.x, pt.y), drag: [0, 0, 0], dragV: [0, 0, 0], depth: 0, depthV: 0, held: 0, target: [0, 0, 0]});
      if (this.squeezes.length > 4) this.squeezes.shift();
    }
    // 松手：整只光体弹一下（果冻），凹陷由弹簧带回并略有过冲
    if (!pt.down && this.prevDown) {
      const last = this.squeezes[this.squeezes.length - 1];
      this.jelly = Math.min(1.3, this.jelly + .5 + Math.min(.45, (last ? last.held : 0) * .55) + (s.releaseImpulse || 0) * .25);
    }
    this.prevDown = pt.down;
    const active = this.squeezes[this.squeezes.length - 1] || null;
    if (active && pt.down) {
      const hit = this.planePoint(pt.x, pt.y, active.p);
      const dx = hit[0] - active.p[0], dy = hit[1] - active.p[1], dz = hit[2] - active.p[2];
      const len = Math.hypot(dx, dy, dz) || 1, k = Math.tanh(len / 1.1) * 1.1 / len;   // 软限制：越拉越难拉
      active.target = [dx * k, dy * k, dz * k];
      active.held += dt;
    }
    for (const a of this.squeezes) {
      const pulling = pt.down && a === active;
      const tgt = pulling ? a.target : [0, 0, 0];
      const tgtD = pulling ? Math.min(.1, .05 + Math.min(.05, a.held * .12) + (pt.v || 0) * .03) : 0;
      // 拖拽：欠阻尼弹簧 —— 拉出时有轻微滞后与回摆，像真的橡皮
      for (let i = 0; i < 3; i++) {
        a.dragV[i] += (-58 * (a.drag[i] - tgt[i]) - 9.5 * a.dragV[i]) * dt;
        a.drag[i] += a.dragV[i] * dt;
      }
      a.depthV += (-130 * (a.depth - tgtD) - 15 * a.depthV) * dt;
      a.depth += a.depthV * dt;
    }
    this.squeezes = this.squeezes.filter(a => pt.down && a === active || Math.hypot(a.drag[0], a.drag[1], a.drag[2]) > .004 || Math.abs(a.depth) > .002);
    // 果冻回弹：欠阻尼振荡，两三次之后停下
    this.jellyV += (-52 * this.jelly - 7.5 * this.jellyV) * dt;
    this.jelly += this.jellyV * dt;
    this.anchorBuf.fill(0); this.dragBuf.fill(0);
    let slot = 0;
    for (const a of this.squeezes) {
      if (slot >= 4) break;
      this.anchorBuf.set([a.p[0], a.p[1], a.p[2], .62], slot * 4);
      this.dragBuf.set([a.drag[0], a.drag[1], a.drag[2], Math.max(0, a.depth)], slot * 4);
      slot++;
    }
    // 悬停预响应：还没有捏点时，表面在指针下先轻轻陷一点
    if (!pt.down && pt.hover > .05 && slot < 4) {
      const h = this.rayHit(pt.x, pt.y, .97);
      this.anchorBuf.set([h[0], h[1], h[2], .5], slot * 4);
      this.dragBuf.set([0, 0, 0, .018 * pt.hover], slot * 4);
    }
    const mat = o.mat || {}, vis = o.render.visual || {}, sceneName = this.config.scene;
    const squash = clamp((vis.compression ?? s.compression) * 1.2, -.42, .42);
    const growAmt = clamp(vis.growth ?? 0), memAmt = clamp(vis.memory ?? 0);
    const iris = clamp(.26 + .6 * (mat.sheen ?? .5), 0, 1);
    // 生长时芽体越多，材料里的微粒越明显（参照「光谱介质肌理及形态 06」的斑点）
    const speck = clamp(.18 + .8 * (mat.speckle ?? .2) + (sceneName === 'growth' ? .3 * growAmt : 0), 0, 1);
    const flow = clamp(mat.flow ?? .2, 0, 1);
    gl.uniform2f(this.loc.uRes, W, H);
    gl.uniform2f(this.loc.uCenter, cx, cy);
    gl.uniform1f(this.loc.uTanF, tanF);
    gl.uniform1f(this.loc.uTime, now);
    gl.uniform1f(this.loc.uGain, 1.06);
    gl.uniform3fv(this.loc.uCool, lin(o.palette.cool));
    gl.uniform3fv(this.loc.uWarm, lin(o.palette.warm));
    gl.uniform3fv(this.loc.uAccent, lin(o.palette.accent));
    gl.uniform3fv(this.loc.uBgTop, lin('#F7F8F4'));
    gl.uniform3fv(this.loc.uBgBot, lin('#E6EAE4'));
    gl.uniform3fv(this.loc.uBgGlow, lin(o.palette.light).map(v => v * .14));
    gl.uniform3fv(this.loc.uShadow, lin(o.palette.deep));
    gl.uniform4f(this.loc.uLife, clamp(s.pulse), clamp(rhythm.breath), clamp(s.tension), phase);
    gl.uniform4f(this.loc.uAmt, amt, amt, amt, amt);
    gl.uniform4f(this.loc.uPetM, iris, speck, flow, flow > .8 ? 6 : 0);
    gl.uniform4f(this.loc.uMat, clamp(mat.strata ?? 0), 6, clamp(mat.sheen ?? .5), .5);
    gl.uniform4fv(this.loc.uEv, this.ev);
    gl.uniform1f(this.loc.uTraceT, this.config.traceDecay || 24);
    gl.uniform1f(this.loc.uHaze, clamp(mat.haze ?? .5));
    gl.uniform1f(this.loc.uGrain, .006 + clamp(vis.grain ?? .15) * .022);
    gl.uniform1f(this.loc.uDot, clamp(mat.dots ?? 0) * .9);
    gl.uniform1f(this.loc.uMood, clamp(s.stability));
    gl.uniform1f(this.loc.uPetK, o.hide ? 0 : 1);
    gl.uniform3f(this.loc.uSquash, 1 - squash * .22, 1 + squash * .3, 1 - squash * .22);
    gl.uniform4fv(this.loc.uPetA, this.anchorBuf);
    gl.uniform4fv(this.loc.uPetD, this.dragBuf);
    // 生物态：生长的分裂芽体 / 记忆的印痕与召回
    gl.uniform4f(this.loc.uGrow, growAmt, growAmt, sceneName === 'growth' ? 1 : 0, now * .55);
    gl.uniform4f(this.loc.uMem, memAmt, recallPulse, sceneName === 'memory' ? 1 : .45, 0);
    gl.uniform1fv(this.loc.uEvK, this.evK);
    gl.uniform1f(this.loc.uJelly, clamp(this.jelly, -1.2, 1.2));
    const modes = {glass: 1, frost: 2, prism: 3, fisheye: 4, water: 5, glaze: 6, ink: 7, mineral: 8, silk: 9, jelly: 10}, frost = {glass: .03, frost: .9, prism: .06, fisheye: .02, water: .12, glaze: .06, ink: .02, mineral: 0, silk: .03, jelly: .04};
    gl.uniform4f(this.loc.uOptic, modes[this.config.material] || 2, frost[this.config.material] || 0, clamp(vis.dispersion ?? 0), clamp(vis.lens ?? 0));
    gl.uniform4f(this.loc.uResponse, clamp(vis.transmission ?? 0), clamp(vis.elasticity ?? 0), clamp(vis.absorption ?? 0), clamp(vis.desaturate ?? 0));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}

Object.assign(SL, {PetRenderer});
})();
