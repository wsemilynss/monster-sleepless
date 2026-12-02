/* 生境光谱场 · GLSL：参数化曲面空间 / 太空镜 / 视点 / 月晕 / 光宠 / 天之渊 / 体积雾 */
(() => {
'use strict';
const LS = window.LS = window.LS || {};

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const HEAD = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec2 uRes; uniform float uTime; uniform vec3 uCam; uniform mat3 uRot; uniform float uTanF;
uniform sampler2D uSpec;
uniform vec4 uW; uniform float uW4;
uniform vec4 uLife; uniform vec4 uAmt;
uniform vec4 uSpace;   // 雾浓度, 地面反射, 空间纵深, 光体尺度
uniform vec4 uRoom;    // 曲率, 流体形变, 参数化流线, 雾的流动肌理
uniform vec4 uMat;     // 层叠, 层数, 釉光, 边缘柔度
uniform vec4 uPetM;    // 虹彩, 斑点, 内部流纹, 瓣数
uniform vec3 uU; uniform float uShift; uniform float uUEnd;
uniform vec3 uAccent; uniform vec3 uTraceC;
uniform vec4 uAttn; uniform vec4 uEv[8]; uniform float uTraceT;
uniform vec3 uPP; uniform mat3 uPR; uniform vec2 uPS;
uniform vec3 uBlob; uniform float uPetB; uniform vec4 uPetA[4]; uniform vec4 uPetD[4]; uniform vec3 uSquash; uniform float uMood; uniform float uPetK;
uniform vec4 uLamp; uniform vec3 uLampC;
uniform vec4 uAp;      // 洞口形状, 开合, 层数, 里外反差
uniform vec4 uAp2;     // 层叠偏移 x, y, 层间距, 边缘光
uniform vec4 uAby;     // 开合, 层数, 层间距, 光柱
uniform vec2 uGain;
uniform vec4 uFib;     // 开关, 层数, 丝间距, 层面朝向（弧度）
uniform vec4 uFib2;    // 垂坠飘动, 闪烁锐度, 丝的可见度, 环境压暗
uniform vec4 uFib3;    // 走向, 导光强度
uniform int uOne;   // 恒为 1：让循环上界成为运行时值，阻止 D3D 编译器展开循环（首次编译从 ~8s 降到 ~1s）

const vec3 RC = vec3(0.0, 3.25, 3.5);
const vec3 RH = vec3(8.0, 3.25, 10.5);
const float BACKZ = -7.0;
const float CEILY = 6.5;
const vec2 AP = vec2(0.0, 3.1);
const vec3 HALO = vec3(0.0, 3.1, -6.0);
const vec2 ABY = vec2(0.0, -0.6);
float gGlow = 0.0;

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float tri(float u){ return 1.0 - abs(1.0 - mod(u, 2.0)); }
vec3 sat(vec3 c){ float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return max(vec3(l) + (c - l) * uGain.x, 0.0); }
vec3 specRaw(float u){ return pow(textureLod(uSpec, vec2(0.002 + 0.996 * tri(u + uShift), 0.5), 0.0).rgb, vec3(2.2)); }
vec3 specS(float u){ return sat(specRaw(u)); }
float strata(float f){ float L = uMat.y; float x = f * L; float q = (floor(x) + smoothstep(0.84, 1.0, fract(x))) / L; return mix(f, q, uMat.x); }
vec3 field(float f){ return specS(mix(uU.x, uU.y, strata(clamp(f, 0.0, 1.0)))); }
vec3 fieldN(float f){ return specS(mix(uU.z, uU.y, strata(clamp(f, 0.0, 1.0)))); }
vec3 inner(float k){ return specS(mix(uU.x, uUEnd, uAp.w * clamp(k, 0.0, 1.0))); }
float sdRBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float SZ(){ return uSpace.w * (1.0 + 0.22 * uAmt.w); }
float BR(){ return (uLife.y - 0.5) * uAmt.y; }
float PU(){ return uLife.x * uAmt.x; }
vec2 sph(vec3 ro, vec3 rd, vec3 c, float r){ vec3 oc = ro - c; float b = dot(oc, rd); float h = b * b - dot(oc, oc) + r * r; if (h < 0.0) return vec2(-1.0); h = sqrt(h); return vec2(-b - h, -b + h); }

/* ---------- 参数化曲面空间：圆角体 + 扎哈式流体形变（无绝对直角） ---------- */
float roomSDF(vec3 p){
  vec3 q = p - RC;
  float f = uRoom.y;
  if (f > 0.001) {
    float up = smoothstep(0.6, 3.5, p.y);
    q.x += f * 1.1 * sin(q.z * 0.27 + 0.8 * sin(q.y * 0.55 + q.z * 0.12)) * up;
    q.y += f * 0.85 * sin(q.x * 0.33 + q.z * 0.21) * smoothstep(2.0, 5.0, p.y);
    q.z += f * 0.6 * sin(q.y * 0.5 + q.x * 0.25) * up;
  }
  float r = mix(0.35, 2.9, uRoom.x);
  vec3 d = abs(q) - (RH - r);
  return -(length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0) - r);
}
float march(vec3 ro, vec3 rd, int N){
  float t = 0.02;
  for (int i = 0; i < 96 * uOne; i++) {
    if (i >= N) break;
    float d = roomSDF(ro + rd * t);
    if (d < 0.0012 * t + 0.0015) break;
    t += d * 0.78;
    if (t > 60.0) break;
  }
  return t;
}
// 法线与 AO 写成循环：避免 D3D 编译器把 SDF 内联多份，显著缩短首次编译时间
vec3 tetra(int i){ return 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0); }
vec3 roomN(vec3 p){
  vec3 n = vec3(0.0);
  for (int i = 0; i < 4 * uOne; i++) { vec3 e = tetra(i); n += e * roomSDF(p + e * 0.004); }
  return normalize(n);
}
float flowLines(vec3 p, float px){
  if (uRoom.z < 0.01 || p.y < 0.04) return 0.0;
  float f = p.y * 0.9 + 0.9 * sin(p.z * 0.23 + p.x * 0.11) + 0.55 * sin(p.x * 0.31 - p.z * 0.07 + 1.3) + 0.5 * uRoom.y * sin(p.z * 0.41 + p.y * 0.3);
  float g = abs(fract(f * 1.6) - 0.5);
  float w = 0.03 + px * 2.5;
  return (1.0 - smoothstep(w * 0.35, w, g)) * clamp(1.0 - px * 10.0, 0.0, 1.0) * uRoom.z;
}
`;

const FORMS = `
/* ---------- 01 太空镜：结构固定，光色在层叠空间与墙面上缓慢流动 ---------- */
float apShape(vec2 q, vec2 hb, float s){
  int k = int(s + 0.5);
  if (k == 0) return length(q) - hb.y;
  if (k == 1) { vec2 r = vec2(hb.x * 0.72, hb.y * 1.08); return (length(q / r) - 1.0) * min(r.x, r.y); }
  if (k == 2) {
    float w = hb.x * 0.62, top = hb.y - w;
    float dRect = sdRBox(q - vec2(0.0, (top - hb.y) * 0.5), vec2(w, (top + hb.y) * 0.5), 0.0);
    return min(dRect, length(q - vec2(0.0, top)) - w);
  }
  if (k == 3) return sdRBox(q, hb, min(hb.x, hb.y) * 0.3);
  return sdRBox(q, hb * vec2(1.2, 0.62), hb.y * 0.62);
}
vec2 apHalf(){ return vec2(2.35, 1.75) * uSpace.w * uAp.y * smoothstep(0.0, 1.0, uW.x); }
float apSDF(vec2 xy){ return apShape(xy - AP, apHalf(), uAp.x); }
vec3 mirrorLight(vec2 xy, vec2 ck, vec2 hb, float k){
  vec2 q = (xy - ck) / max(hb, vec2(0.05));
  float wave = 0.5 + 0.5 * sin(q.x * 1.2 + q.y * 0.75 - uTime * 0.2 + k * 1.4);
  float drift = 0.13 * sin(q.y * 0.9 + uTime * 0.14 - k * 0.8);
  return mix(inner(k), field(clamp(k * 0.58 + drift + 0.16 * wave, 0.0, 1.0)), 0.34);
}
vec3 mirrorInside(vec3 p, vec3 rd){
  if (rd.z > -1e-4) return inner(1.0);
  int N = int(uAp.z + 0.5);
  float sp = uAp2.z * uSpace.w, z0 = min(p.z, BACKZ);
  vec2 hb = apHalf();
  for (int k = 1; k <= 7 * uOne; k++) {
    if (k > N) break;
    float fk = float(k);
    float t = (z0 - fk * sp - p.z) / rd.z;
    vec3 q = p + rd * t;
    float gk = pow(0.84, fk);
    vec2 ck = AP + fk * uAp2.xy * 0.32 * uSpace.w;
    float d = apShape(q.xy - ck, hb * gk, uAp.x);
    if (d > 0.0) {
      float kk = fk / float(N + 1);
      float edge = exp(-d / (0.16 + 0.6 * uMat.w));
      float flash = PU() * exp(-pow(uLife.w * 4.0 - fk, 2.0));
      float breathe = 0.94 + 0.08 * sin(uTime * 0.35 - fk * 0.65);
      gGlow = max(gGlow, 0.35 + 0.5 * edge);
      return mirrorLight(q.xy, ck, hb * gk, kk) * uGain.y * (0.36 + 0.3 * edge + 0.4 * flash + 0.12 * kk) * breathe * (1.0 + 0.2 * BR());
    }
  }
  vec2 ck = AP + float(N + 1) * uAp2.xy * 0.32 * uSpace.w;
  vec3 q = p + rd * ((z0 - float(N + 1) * sp - p.z) / rd.z);
  vec2 hk = hb * pow(0.84, float(N));
  float r = length((q.xy - ck) / hk);
  vec3 light = mirrorLight(q.xy, ck, hk, 1.0);
  gGlow = 1.0;
  return mix(light * 0.62, mix(vec3(1.0), light, 0.6) * 0.98, exp(-r * r * 2.4)) * uGain.y * (1.0 + 0.25 * BR() + 0.3 * PU());
}

/* ---------- 02 视点：正面闭合；离轴后显出发射点、导光纤维与空间传导 ---------- */
float projShape(vec2 q){
  float s = uPS.x * SZ() * (1.0 + 0.04 * BR());
  int k = int(uPS.y + 0.5);
  if (k == 0) return length(q) - s;
  if (k == 1) return sdRBox(q, vec2(s * 0.55, s), s * 0.55);
  if (k == 2) return sdRBox(q, vec2(s * 0.85), s * 0.06);
  return abs(length(q) - s * 0.8) - s * 0.16;
}
float anamOff(){ return smoothstep(0.15, 2.4, length(uCam - uPP)); }
vec2 projQ(vec3 l){
  vec2 q = l.xy / max(l.z, 0.001);
  float amp = anamOff() * (0.008 + 0.018 * (BR() + 0.5) + 0.014 * PU());
  return q + vec2(sin(l.z * 0.48 - uTime * 0.32), sin(l.z * 0.39 + uTime * 0.26 + 1.3)) * amp;
}
float projGradient(vec2 q, float z){
  float size = max(uPS.x * SZ(), 0.001), r = length(q) / size;
  float flow = 0.5 + 0.5 * sin(q.x / size * 1.1 + q.y / size * 0.7 + z * 0.05 - uTime * 0.18);
  return clamp(r * 0.48 + flow * 0.48 + 0.04 * sin(z * 0.3 - uTime * 0.22) + 0.1 * (uLife.z - 0.5) * uAmt.z, 0.0, 1.0);
}
vec3 projColor(vec2 q, float z){
  float u = projGradient(q, z), size = max(uPS.x * SZ(), 0.001), r = length(q) / size;
  float wave = exp(-pow((r - uLife.w * 1.8) / 0.22, 2.0)) * PU();
  vec3 spectrum = specS(mix(uU.y, uU.z, u));
  return spectrum * (0.72 + 0.14 * BR() + 0.2 * wave) * uGain.y;
}


/* ---------- 03 月晕 ---------- */
float haloR(){ return 1.75 * SZ() * smoothstep(0.0, 1.0, uW.z) * (1.0 + 0.02 * BR()); }
vec2 haloOff(){ return vec2(0.2, 0.07) * SZ() + (uAttn.xy - HALO.xy) * 0.05 * uAttn.w; }
vec3 discColor(vec3 q){
  float R = max(haloR(), 0.001), r = length(q.xy - HALO.xy) / R;
  float f = clamp(0.5 - 0.5 * (q.y - HALO.y) / R, 0.0, 1.0);
  vec3 moon = field(0.15 + 0.55 * f * (1.0 - 0.2 * BR()));
  vec3 base = vec3(0.8, 0.8, 0.82) * (0.92 + 0.08 * (q.y - HALO.y) / R);
  return (mix(base, moon * 0.95, 0.55) + vec3(smoothstep(0.9, 1.0, r) * 0.18)) * (1.0 + 0.15 * PU());
}

/* ---------- 04 光宠：可揉捏、会回弹的光体 ---------- */
vec3 petWarp(vec3 p){
  vec3 q = p - uBlob;
  for (int i = 0; i < 4 * uOne; i++) {
    vec4 A = uPetA[i];
    if (A.w <= 0.0) continue;
    vec3 nA = normalize(A.xyz), D = uPetD[i].xyz;
    // 拉扯：沿「内部锚点 → 拉出点」线段的太妃糖式形变，被拉出的部分映射回体内，形成连续的光丝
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
float petSDF(vec3 p){
  vec3 q = petWarp(p);
  float s = SZ() * smoothstep(0.0, 1.0, uW.w), b = 1.0 + 0.16 * BR(), t = uTime;
  float R = 1.1 * s * b;
  if (uPetM.w > 0.5) {
    float a = atan(q.z, q.x), yy = clamp(q.y / (R * 1.3), -1.0, 1.0);
    R *= 1.0 + 0.22 * cos(uPetM.w * a + t * 0.15) * (1.0 - yy * yy);
  }
  vec3 c1 = vec3(sin(t * 0.31) * 0.95, cos(t * 0.23) * 0.55, sin(t * 0.17) * 0.45) * s;
  vec3 c2 = vec3(-cos(t * 0.27 + 1.0) * 0.85, sin(t * 0.19 + 2.0) * 0.7, cos(t * 0.21) * 0.5) * s;
  float d = smin(smin(length(q) - R, length(q - c1) - 0.74 * s * b, 0.9 * s), length(q - c2) - 0.64 * s * b, 0.9 * s);
  d += 0.035 * s * sin(length(q) * 7.0 - uLife.w * 9.0) * exp(-uLife.w * 2.5) * PU();
  return d * min(uSquash.x, min(uSquash.y, uSquash.z)) * uPetK;
}
vec3 petN(vec3 p){ vec3 n = vec3(0.0); for (int i = 0; i < 4 * uOne; i++) { vec3 e = tetra(i); n += e * petSDF(p + e * 0.01); } return normalize(n); }
vec3 petColor(vec3 p, vec3 n, vec3 rd){
  vec3 q = petWarp(p);
  float ndv = clamp(dot(n, -rd), 0.0, 1.0), t = uTime;
  float w = vnoise(q * 0.9 + vec3(0.0, t * 0.12, t * 0.05));
  float u = 0.5 - 0.32 * n.y + 0.35 * (w - 0.5) + 0.15 * sin(q.x * 1.3 + t * 0.2);
  vec3 body = fieldN(u) * uGain.y * (0.88 + 0.25 * BR() + 0.35 * PU() * exp(-uLife.w * 2.0)) * (0.82 + 0.28 * uMood);
  if (uPetM.z > 0.01) {
    float f = vnoise(q * 1.05 + vec3(t * 0.07, -t * 0.05, t * 0.04)) * 5.0 + vnoise(q * 2.2 - t * 0.05) * 1.4;
    float line = 1.0 - smoothstep(0.0, 0.09, abs(fract(f) - 0.5));
    body = mix(body, fieldN(0.02) * 0.5, line * uPetM.z * (0.35 + 0.65 * ndv));
  }
  vec3 col = mix(body, vec3(1.0), pow(1.0 - ndv, 2.2) * 0.58);
  float fr = pow(1.0 - ndv, 1.5);
  vec3 irid = 0.5 + 0.5 * cos(6.2832 * (fr * 1.25 + q.y * 0.12 + t * 0.03 + vec3(0.0, 0.33, 0.67)));
  col = mix(col, col * 0.45 + irid * 0.85, uPetM.x * fr * 0.9);
  if (uPetM.y > 0.01) {
    vec3 g = q * 6.5, id = floor(g);
    vec3 o = fract(g) - 0.5 - (vec3(h13(id + 1.3), h13(id + 2.7), h13(id + 4.1)) - 0.5) * 0.5;
    float dotM = smoothstep(0.13, 0.07, length(o)) * step(1.0 - uPetM.y * 0.6, h13(id));
    col = mix(col, fieldN(0.98) * 0.4, dotM * 0.85);
  }
  float sp = pow(max(dot(reflect(rd, n), normalize(vec3(-0.45, 0.8, 0.45))), 0.0), 48.0);
  col += vec3(sp * (0.25 + 1.2 * uMat.z));
  col += specS(fr * 1.4) * 0.22 * uMat.z * (1.0 - ndv);
  return col;
}

/* ---------- 05 天之渊：天花板上层层收窄的椭圆光井 ---------- */
vec2 abyHalf(){ return vec2(2.9, 2.2) * SZ() * uAby.x * smoothstep(0.0, 1.0, uW4) * (1.0 + 0.03 * BR()); }
float abySDF(vec2 xz){ vec2 hb = abyHalf(); return (length((xz - ABY) / hb) - 1.0) * min(hb.x, hb.y); }
vec3 abyssCol(float k){ return specS(mix(uU.z, uU.y, clamp(k, 0.0, 1.0))); }
vec3 abyssInside(vec3 p, vec3 rd){
  if (rd.y < 1e-4) return abyssCol(0.5);
  int N = int(uAby.y + 0.5);
  float sp = uAby.z * SZ(), y0 = max(p.y, CEILY);
  vec2 hb = abyHalf();
  for (int k = 1; k <= 9 * uOne; k++) {
    if (k > N) break;
    float fk = float(k);
    vec3 q = p + rd * ((y0 + fk * sp - p.y) / rd.y);
    float gk = pow(0.8, fk) * (1.0 + 0.035 * sin(uTime * 0.5 - fk * 0.9) * uAmt.y);
    vec2 ck = ABY + vec2(0.0, fk * 0.1 * SZ());
    vec2 hk = hb * gk;
    float d = (length((q.xz - ck) / hk) - 1.0) * min(hk.x, hk.y);
    if (d > 0.0) {
      float kk = fk / float(N + 1);
      float edge = exp(-d / (0.14 + 0.5 * uMat.w));
      float flash = PU() * exp(-pow(uLife.w * 5.0 - fk, 2.0));
      gGlow = max(gGlow, 0.3 + 0.6 * edge);
      return abyssCol(kk) * uGain.y * (0.45 + 0.6 * edge + 0.45 * flash) * (0.8 + 0.3 * kk);
    }
  }
  vec3 q = p + rd * ((y0 + float(N + 1) * sp - p.y) / rd.y);
  float r = length((q.xz - ABY) / (hb * pow(0.8, float(N))));
  gGlow = 1.0;
  return mix(abyssCol(1.0) * 1.2, vec3(1.08), exp(-r * r * 1.4)) * uGain.y * (1.05 + 0.25 * BR() + 0.25 * PU());
}
`;

const MAIN = `
vec3 tint(vec3 c){ return c / max(max(c.r, c.g), max(c.b, 1e-3)); }
float mirrorBeam(vec3 p){
  vec3 vs = vec3(AP, BACKZ - 26.0), dir = p - vs;
  if (dir.z <= 0.0) return 0.0;
  vec2 w = vs.xy + dir.xy * ((BACKZ - vs.z) / dir.z);
  return 1.0 - smoothstep(-0.15, 0.45 + 0.4 * uMat.w, apSDF(w));
}
float abyBeam(vec3 p){
  vec3 vs = vec3(ABY.x, CEILY + 12.0, ABY.y), dir = p - vs;
  if (dir.y > -1e-3) return 0.0;
  vec2 w = vs.xz + dir.xz * ((CEILY - vs.y) / dir.y);
  return 1.0 - smoothstep(-0.25, 0.35 + 0.5 * uMat.w, abySDF(w));
}

/* ---------- 导光丝（参照杨淞《光纤维传导》）----------
   透明纤维本身几乎不可见，只在穿过光的截面处发亮；
   细圆柱只把光反射进以自身为轴的圆锥里（dot(T,L) + dot(T,V) ≈ 0），
   因此视角一变，亮点沿丝滑动，光形被切成不同纵深的切片，在空间里游离漂浮。 */
float fibBRDF(vec3 T, vec3 V, vec3 L){
  float a = dot(T, L) + dot(T, V);
  float sig = mix(0.34, 0.035, uFib2.y);
  float cone = exp(-a * a / (2.0 * sig * sig)) * mix(1.0, 2.6, uFib2.y);
  float fwd = pow(max(dot(-V, L), 0.0), 6.0);
  return mix(0.3, 0.05, uFib2.y) + cone * (1.0 + 1.6 * fwd);
}
float travel(float dist){ return 1.0 + 1.6 * PU() * exp(-pow(dist - uLife.w * 5.0, 2.0) / 0.6); }
vec3 fiberLight(vec3 p, vec3 T, vec3 V){
  vec3 acc = vec3(0.0);
  if (uW.x > 0.01) {
    float b = mirrorBeam(p);
    if (b > 0.002) {
      vec3 vs = vec3(AP, BACKZ - 26.0), dir = p - vs;
      vec2 w = vs.xy + dir.xy * ((BACKZ - vs.z) / dir.z), hb = apHalf();
      int N = int(uAp.z + 0.5);
      float level = 0.0, rims = exp(-abs(apSDF(w)) / 0.035);
      for (int k = 1; k <= 7 * uOne; k++) {
        if (k > N) break;
        float fk = float(k);
        float d = apShape(w - AP - fk * uAp2.xy * 0.32 * uSpace.w, hb * pow(0.84, fk), uAp.x);
        level += step(d, 0.0); rims += 0.8 * exp(-abs(d) / 0.03);
      }
      float kk = level / float(N + 1);
      float slice = pow(0.5 + 0.5 * cos((p.z - BACKZ) * 2.1 - uTime * 0.5), 6.0);
      vec3 c = mirrorLight(w, AP, hb, kk) * (0.02 + 0.12 * kk * slice + 1.1 * rims);
      acc += c * b * exp(-(p.z - BACKZ) * 0.16) * fibBRDF(T, V, vec3(0.0, 0.0, -1.0)) * travel(p.z - BACKZ) * uW.x;
    }
  }
  if (uW.y > 0.01) {
    vec3 l = transpose(uPR) * (p - uPP);
    if (l.z > 0.2) {
      vec2 q = projQ(l); float d = projShape(q);
      if (d < 0.03) {
        float size = max(uPS.x * SZ(), 0.001), r = length(q) / size;
        float inside = 1.0 - smoothstep(-0.003, 0.01, d);
        float bands = pow(0.5 + 0.5 * cos(r * 18.85 - uTime * 0.6 - l.z * 0.35), 8.0);
        float rim = exp(-abs(d) / 0.0035);
        vec3 c = projColor(q, l.z) * (inside * (0.02 + 0.55 * bands) + rim * 2.6);
        acc += c * 1.6 * fibBRDF(T, V, normalize(uPP - p)) * travel(l.z) / (1.0 + l.z * 0.04) * uW.y;
      }
    }
  }
  if (uW.z > 0.01) {
    vec3 hc = vec3(HALO.xy + haloOff(), HALO.z - 0.15);
    float dz = p.z - hc.z;
    if (dz > 0.0) {
      float rr = length(p.xy - hc.xy) - haloR() * (1.0 + 0.06 * dz);
      vec3 c = mix(vec3(1.0), field(clamp(rr / 2.0 + 0.4, 0.0, 1.0)), 0.7);
      float ring = exp(-rr * rr / (0.012 + 0.008 * dz)), glow = 0.06 * exp(-abs(rr) / 0.9);
      acc += c * (ring * 1.6 + glow) * exp(-dz * 0.1) * fibBRDF(T, V, normalize(hc - p)) * travel(dz) * uW.z;
    }
  }
  if (uW.w > 0.01) {
    float d = length(p - uBlob) - 1.2 * SZ();
    if (d < 7.0) {
      float shell = exp(-pow(d - 0.15, 2.0) / 0.03) * 0.9 + 0.12 * exp(-max(d, 0.0) * 1.4), wave = 2.0 * PU() * exp(-pow(d - uLife.w * 2.5, 2.0) / 0.08);
      acc += fieldN(clamp(0.35 + 0.08 * d, 0.0, 1.0)) * (shell + wave) * fibBRDF(T, V, normalize(uBlob - p)) * (0.7 + 0.4 * uMood) * 1.4 * uW.w;
    }
  }
  if (uW4 > 0.01 && p.y < CEILY) {
    float b = abyBeam(p);
    if (b > 0.002) {
      vec3 vs = vec3(ABY.x, CEILY + 12.0, ABY.y), dir = p - vs;
      vec2 w = vs.xz + dir.xz * ((CEILY - vs.y) / dir.y), hb = abyHalf();
      int N = int(uAby.y + 0.5);
      float level = 0.0, rims = exp(-abs(abySDF(w)) / 0.035);
      for (int k = 1; k <= 9 * uOne; k++) {
        if (k > N) break;
        float fk = float(k);
        vec2 hk = hb * pow(0.8, fk);
        float d = (length((w - ABY - vec2(0.0, fk * 0.1 * SZ())) / hk) - 1.0) * min(hk.x, hk.y);
        level += step(d, 0.0); rims += 0.8 * exp(-abs(d) / 0.03);
      }
      float kk = level / float(N + 1), h = CEILY - p.y;
      acc += abyssCol(0.3 + 0.6 * kk) * (0.02 + 0.1 * kk + 1.1 * rims) * b * exp(-h * 0.2) * 1.4 * max(uAby.w, 0.4) * fibBRDF(T, V, vec3(0.0, 1.0, 0.0)) * travel(h) * uW4;
    }
  }
  if (uLamp.w > 0.01) {
    vec3 dl = uLamp.xyz - p; float d2 = dot(dl, dl);
    acc += uLampC * uLamp.w * 0.7 / (1.0 + d2 * 2.5) * fibBRDF(T, V, dl * inversesqrt(d2));
  }
  return acc;
}
/* 层层悬挂的透明丝：每层是一张轻微起伏的帘，丝有各自的垂坠、飘动与微小扭折 */
vec4 fiberField(vec3 ro, vec3 rd, float tmax, float pxk){
  if (uFib.x < 0.01) return vec4(0.0);
  int NL = int(uFib.y + 0.5), dm = int(uFib3.x + 0.5);
  float sp = uFib.z, cy = cos(uFib.w), sy = sin(uFib.w);
  vec3 Nn = vec3(sy, 0.0, cy), side = vec3(cy, 0.0, -sy), up = vec3(0.0, 1.0, 0.0);
  const vec3 BMIN = vec3(-7.2, 0.15, -6.6), BMAX = vec3(7.2, 6.35, 4.6);
  vec3 C0 = (BMIN + BMAX) * 0.5, Hh = (BMAX - BMIN) * 0.5;
  float dc = dot(C0, Nn), dh = dot(abs(Nn), Hh), ndr = dot(rd, Nn);
  if (abs(ndr) < 0.015) return vec4(0.0);
  vec3 V = -rd, acc = vec3(0.0);
  float body = 0.0, rf = 0.0032 + 0.003 * uFib2.z;
  float sway = uFib2.x * (0.05 + 0.07 * (BR() + 0.5));
  for (int k = 0; k < 16 * uOne; k++) {
    if (k >= NL) break;
    float fk = float(k);
    float lay = dc - dh * 0.92 + (fk + 0.5 + 0.35 * (h12(vec2(fk, 3.7)) - 0.5)) / float(NL) * dh * 1.84;
    float t = (lay - dot(ro, Nn)) / ndr;
    for (int it = 0; it < 2 * uOne; it++) {
      vec3 q = ro + rd * t;
      float bow = 0.25 * uFib2.x * sin(dot(q, side) * 0.33 + q.y * 0.28 + fk * 1.7 + uTime * 0.22);
      t = (lay + bow - dot(ro, Nn)) / ndr;
    }
    if (t < 0.05 || t > tmax) continue;
    vec3 p = ro + rd * t;
    if (any(lessThan(p, BMIN)) || any(greaterThan(p, BMAX)) || roomSDF(p) < 0.08) continue;
    vec3 T = up;
    if (dm == 2) T = side;
    else if (dm == 3) { float ang = mod(fk, 2.0) < 1.0 ? 0.62 : -0.62; T = normalize(side * sin(ang) + up * cos(ang)); }
    vec3 A = normalize(cross(Nn, T));
    float s = dot(p, T), a = dot(p, A);
    // 横拉的丝两端固定，中间自然下垂（悬链）
    float span = clamp(s / 7.2, -1.0, 1.0);
    float sag = dm == 2 ? (1.0 - span * span) * 0.6 * uFib2.x : 0.0, dsag = dm == 2 ? -2.0 * span / 7.2 * 0.6 * uFib2.x : 0.0;
    float u0 = (a + sag) / sp, best = 1e9, bi = 0.0, slope = 0.0;
    for (int j = 0; j < 3 * uOne; j++) {
      float i = floor(u0 + 0.5) + float(j - 1), hi = h12(vec2(i, fk + 11.0));
      float ph = s * (0.45 + 0.3 * hi) + uTime * (0.5 + 0.4 * hi) + hi * 6.28;
      float sgi = 1.0 + 0.3 * (hi - 0.5);
      float center = i * sp + (hi - 0.5) * 0.5 * sp - sag * sgi - sway * sin(ph);
      float dist = abs(a - center);
      if (dist < best) { best = dist; bi = i; slope = -dsag * sgi - sway * (0.45 + 0.3 * hi) * cos(ph); }
    }
    float fp = t * pxk / max(abs(ndr), 0.2);
    float w = max(rf, fp * 0.6);
    float line = (rf / w) * exp(-best * best / (w * w)) * smoothstep(0.25, 1.0, t);
    float alias = smoothstep(0.25, 0.7, fp / sp);
    float cov = mix(line, 1.2 * rf / sp, alias);
    if (cov < 0.002) continue;
    float k1 = vnoise(vec3(s * 2.6, bi * 1.37, fk * 2.1)) - 0.5, k2 = vnoise(vec3(s * 3.1 + 7.0, bi * 0.71, fk)) - 0.5;
    vec3 Tk = normalize(T + A * (slope + k1 * 0.22) + Nn * k2 * 0.22);
    vec3 Lf = fiberLight(p, Tk, V);
    float lum = dot(Lf, vec3(0.3333));
    // 透明聚合物的轻微色散：亮点带一点光谱虹彩
    vec3 iri = specS(fract(dot(Tk, V) * 1.7 + bi * 0.13 + fk * 0.21));
    acc += mix(Lf, iri * lum, 0.22) * min(1.0, cov * 2.5);
    acc += vec3(0.95) * fibBRDF(Tk, V, normalize(vec3(0.25, 1.0, 0.3))) * 0.05 * uFib2.z * min(1.0, cov * 2.5);
    body += cov;
  }
  return vec4(acc * uFib3.y * uFib.x * uGain.y, body * uFib.x);
}
vec3 lights(vec3 p, vec3 n){
  float s = SZ();
  vec3 E = vec3(0.62 + 0.10 * n.y + 0.06 * p.y / 6.5);
  float ao = 0.42;
  for (int i = 0; i < 2 * uOne; i++) { float h = i == 0 ? 0.7 : 2.0; ao += 0.29 * roomSDF(p + n * h) / h; }
  ao = clamp(ao, 0.0, 1.0);
  E *= mix(1.0, ao, 0.85);
  E *= mix(vec3(1.0), tint(field(0.08)), 0.2 * uW.x) * mix(vec3(1.0), tint(abyssCol(0.1)), 0.42 * uW4);
  if (uW.x > 0.01) {
    vec3 L = vec3(AP, BACKZ - 0.4) - p; float d2 = dot(L, L); L *= inversesqrt(d2);
    float A = 10.0 * s * s * uAp.y;
    E += mirrorLight(p.xy, AP, apHalf(), 0.7) * 2.3 * uGain.y * (1.0 + 0.25 * BR()) * A * max(dot(n, L), 0.0) * max(-L.z, 0.0) / (d2 + A) * uW.x;
  }
  if (uW.z > 0.01) {
    vec3 L = HALO + vec3(haloOff(), -0.5) - p; float d2 = dot(L, L); L *= inversesqrt(d2);
    E += mix(vec3(1.0), field(0.4), 0.6) * uW.z * 4.0 * max(dot(n, L), 0.0) / (1.0 + d2 * 0.35) * (1.0 + 0.4 * PU());
  }
  if (uW.w > 0.01) {
    vec3 L = uBlob - p; float d2 = dot(L, L); L *= inversesqrt(d2);
    E += fieldN(0.45) * uW.w * 3.0 * s * max(dot(n, L), 0.0) / (1.0 + d2 * 0.35) * (1.0 + 0.3 * BR() + 0.4 * PU()) * (0.7 + 0.4 * uMood);
    if (n.y > 0.5) { vec2 dq = p.xz - uBlob.xz; E *= 1.0 - 0.3 * uW.w * exp(-dot(dq, dq) / (2.0 * s * s)); }
  }
  if (uW4 > 0.01) {
    vec3 L = vec3(ABY.x, CEILY + 0.5, ABY.y) - p; float d2 = dot(L, L); L *= inversesqrt(d2);
    float A = 12.0 * s * s * uAby.x;
    E += abyssCol(0.6) * 2.4 * uGain.y * A * max(dot(n, L), 0.0) * max(L.y, 0.0) / (d2 + A) * uW4 * (1.0 + 0.3 * PU());
  }
  if (uLamp.w > 0.01) {
    vec3 L = uLamp.xyz - p; float d2 = dot(L, L); L *= inversesqrt(d2);
    E += uLampC * uLamp.w * 4.0 * max(dot(n, L), 0.0) / (1.0 + d2 * 0.22);
  }
  if (uAttn.w > 0.01) { vec3 d = p - uAttn.xyz; E += field(0.15) * uAttn.w * 0.3 * exp(-dot(d, d) / 1.4); }
  return E;
}
vec3 surface(vec3 p, vec3 n, float evts, float px){
  vec3 E = lights(p, n), col = 0.93 * E;
  col *= 1.0 - 0.11 * flowLines(p, px);
  float s = SZ();
  if (uW.y > 0.01) {
    vec3 l = transpose(uPR) * (p - uPP);
    if (l.z > 0.1) {
      vec2 q = projQ(l); float d = projShape(q);
      float soft = 0.0012 + 0.018 * uMat.w;
      float m = (1.0 - smoothstep(-soft, soft, d)) * smoothstep(0.0, 1.0, uW.y);
      vec3 pc = projColor(q, l.z);
      float aura = exp(-max(d, 0.0) / (0.004 + 0.014 * uMat.w + 0.016 * PU() + 0.006 * (BR() + 0.5))) * smoothstep(-soft, soft, d);
      col = mix(col, pc * (0.6 + 0.45 * dot(E, vec3(0.3333))), m * mix(1.0, 0.035, anamOff()));
      col += pc * aura * (0.08 + 0.16 * PU() + 0.05 * (BR() + 0.5)) * mix(1.0, 0.2, anamOff()) * uW.y;
      col += uAccent * exp(-abs(d) / 0.0035) * PU() * 0.9 * uW.y;
      gGlow = max(gGlow, m * (0.32 + 0.18 * PU()) * mix(1.0, 0.25, anamOff()) + aura * 0.15);
    }
  }
  if (uW.z > 0.01 && n.z > 0.35) {
    float R = haloR(), r = length(p.xy - HALO.xy - haloOff());
    float w = 0.09 + 0.35 * uMat.w + 0.04 * BR();
    float ring = exp(-pow((r - R * 1.02) / w, 2.0));
    float glow = exp(-max(r - R, 0.0) / (1.1 + 0.6 * uLife.y * uAmt.y));
    vec3 rc = mix(vec3(1.0, 0.97, 0.93), field((r - R) / 3.2), 0.72);
    col += rc * (ring * (1.5 + 0.9 * PU()) + glow * 0.6) * uW.z * uGain.y;
    gGlow = max(gGlow, ring * uW.z);
  }
  if (uW.x > 0.01) {
    vec2 hb = apHalf();
    vec3 wash = mirrorLight(p.xy, AP, hb, 0.6);
    if (n.z > 0.3 && p.z < -2.0) {
      float d0 = apSDF(p.xy);
      if (d0 > 0.0) {
        float flow = 0.92 + 0.1 * sin(p.x * 0.5 + p.y * 0.35 - uTime * 0.24);
        float spill = exp(-d0 / (0.55 + 1.6 * uMat.w)) * 0.62 * flow;
        float rim = exp(-pow(d0 / (0.045 + 0.08 * uMat.w), 2.0)) * uAp2.w;
        col += wash * spill * 0.7 * uW.x * uGain.y;
        col += mix(vec3(1.0), wash, 0.68) * rim * 1.4 * uW.x * (1.0 + 0.5 * PU());
        gGlow = max(gGlow, rim * uW.x);
      }
    }
    if (n.y > 0.5) col += wash * mirrorBeam(p) * 0.45 * uW.x * uGain.y;
  }
  if (uW4 > 0.01) {
    if (n.y < -0.3 && p.y > 4.0) {
      float d0 = abySDF(p.xz);
      if (d0 > 0.0) {
        col += abyssCol(0.4) * exp(-d0 / (0.5 + 1.2 * uMat.w)) * 0.6 * uW4 * uGain.y;
        float rim = exp(-pow(d0 / 0.05, 2.0));
        col += vec3(1.0) * rim * uW4 * 0.8; gGlow = max(gGlow, rim * uW4);
      }
    }
    if (n.y > 0.5) col += abyssCol(0.85) * abyBeam(p) * 0.9 * uW4 * uAby.w * uGain.y * (1.0 + 0.4 * PU());
  }
  if (evts > 0.5) {
    for (int i = 0; i < 8 * uOne; i++) {
      vec4 e = uEv[i];
      float age = uTime - e.w;
      if (e.w < 0.0 || age < 0.0) continue;
      float d = length(p - e.xyz);
      float ring = exp(-pow((d - age * 1.9) / (0.16 + age * 0.06), 2.0)) * exp(-age * 0.5);
      float res = exp(-d * d / (0.9 + age * 0.03)) * exp(-age / uTraceT);
      col += uAccent * ring * 0.95;
      col = mix(col, uTraceC * 1.02, res * 0.42);
      gGlow = max(gGlow, ring * 0.6);
    }
  }
  return col;
}
vec4 haze(vec3 ro, vec3 rd, float tmax, float jit){
  float dens = uSpace.x;
  if (dens < 0.002) return vec4(0.0, 0.0, 0.0, 1.0);
  const int N = 22;
  float dt = min(tmax, 30.0) / float(N), s = SZ(), od = 0.0;
  vec3 acc = vec3(0.0);
  // 散射相函数：顺着光束看时压低、侧看时提亮，让光束在转角视角下显出立体体积
  float phM = mix(1.6, 0.22, pow(abs(rd.z), 1.5));
  float phA = mix(1.5, 0.3, pow(abs(rd.y), 1.5));
  for (int i = 0; i < N * uOne; i++) {
    vec3 p = ro + rd * ((float(i) + jit) * dt), L = vec3(0.0);
    float nz = mix(1.0, 0.3 + 1.4 * vnoise(p * 0.33 + vec3(uTime * 0.06, uTime * 0.012, -uTime * 0.04)), uRoom.w);
    float local = nz * (0.7 + 0.6 * exp(-p.y * 0.3));
    if (uW.x > 0.01) L += mirrorLight(p.xy, AP, apHalf(), 0.6) * mirrorBeam(p) * exp(-(p.z - BACKZ) * 0.14) * 3.2 * phM * uW.x;
    if (uW.y > 0.01) {
      vec3 l = transpose(uPR) * (p - uPP);
      if (l.z > 0.2) {
        vec2 q = projQ(l); float d = projShape(q);
        vec3 pc = projColor(q, l.z);
        float beam = 1.0 - smoothstep(-0.004, 0.02, d);
        float phase = mix(1.0, 0.3, pow(max(dot(rd, uPR[2]), 0.0), 4.0));
        float aura = exp(-max(d, 0.0) / (0.008 + 0.018 * uMat.w + 0.02 * PU()));
        L += pc * (beam * mix(2.4, 0.04, anamOff()) * phase + aura * (0.03 + 0.08 * PU())) * uW.y;
      }
    }
    if (uW.z > 0.01) {
      vec3 hc = vec3(HALO.xy + haloOff(), HALO.z - 0.15);
      float rr = length(p.xy - hc.xy) - haloR(), dz = p.z - hc.z;
      L += mix(vec3(1.0), field(0.4), 0.6) * (exp(-(rr * rr + dz * dz) / 0.18) * 1.4 + exp(-length(p - hc) / 1.6) * 0.25) * uW.z;
    }
    if (uW.w > 0.01) { float d = length(p - uBlob) - 1.25 * s; L += fieldN(0.45) * exp(-max(d, 0.0) * 1.5) * 0.9 * uW.w * (0.7 + 0.4 * uMood); }
    if (uW4 > 0.01 && p.y < CEILY) {
      float h = CEILY - p.y, pk = 1.0 + 1.8 * PU() * exp(-pow(h - uLife.w * 4.0, 2.0) / 0.5);
      L += abyssCol(0.7 + 0.2 * h / 6.5) * abyBeam(p) * (0.4 + 0.6 * exp(-h * 0.2)) * 3.6 * phA * pk * uW4 * uAby.w;
    }
    if (uLamp.w > 0.01) { vec3 d = p - uLamp.xyz; float d2 = dot(d, d); L += uLampC * uLamp.w * (0.9 / (1.0 + d2 * 0.8) + 0.25 / (1.0 + d2 * 0.05)); }
    acc += L * local; od += local;
  }
  float k = dens * dt;
  return vec4(acc * k * 0.11 * uGain.y, exp(-od * k * 0.016));
}
vec3 tone(vec3 x){ float k = 0.78; return mix(x, k + (1.0 - k) * (1.0 - exp(-(x - k) / (1.0 - k))), step(k, x)); }

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd0 = normalize(uRot * vec3(uv * 2.0 * uTanF, 1.0)), ro0 = uCam;
  float jit = h12(gl_FragCoord.xy + fract(uTime * 13.0) * 97.0);
  float pxk = 2.0 * uTanF / uRes.y;
  vec3 ro = ro0, rd = rd0, c0 = vec3(0.0), c1 = vec3(0.0);
  float w0 = 0.0, tHit0 = 0.0, emissive0 = 0.0;
  // 两趟：0 = 主视线，1 = 地坪反射。所有重型着色函数在循环体里只出现一次
  for (int bounce = 0; bounce < 2 * uOne; bounce++) {
    bool primary = bounce == 0;
    if (!primary && w0 < 0.005) break;
    float t = march(ro, rd, primary ? 88 : 40);
    vec3 p = ro + rd * t, n = roomN(p);
    float px = primary ? t * pxk / max(abs(dot(rd, n)), 0.15) : 0.03;
    vec3 col = surface(p, n, primary ? 1.0 : 0.0, px);
    float gloss = 0.0, emissive = 0.0, tHit = t;
    if (primary && n.y > 0.9 && p.y < 0.08 && uSpace.y > 0.01) gloss = clamp(uSpace.y * (0.3 + 0.7 * (0.04 + 0.96 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0))), 0.0, 0.9);
    if (uW.x > 0.01 && n.z > 0.3 && p.z < -2.0) {
      float a = smoothstep(px, -px, apSDF(p.xy));
      if (a > 0.0) { col = mix(col, mirrorInside(p, rd), a); emissive = a; }
    }
    if (uW4 > 0.01 && n.y < -0.3 && p.y > 4.0) {
      float a = smoothstep(px, -px, abySDF(p.xz));
      if (a > 0.0) { col = mix(col, abyssInside(p, rd), a); emissive = max(emissive, a); }
    }
    if (uW.z > 0.01 && abs(rd.z) > 1e-4) {
      float td = (HALO.z - ro.z) / rd.z;
      if (td > 0.0 && td < tHit) {
        vec3 q = ro + rd * td; float pd = primary ? td * pxk / max(abs(rd.z), 0.15) : 0.02;
        float a = smoothstep(haloR() + pd, haloR() - pd, length(q.xy - HALO.xy));
        if (a > 0.0) { col = mix(col, discColor(q), a); gloss *= 1.0 - a; if (a > 0.5) tHit = td; }
      }
    }
    if (uW.w > 0.01) {
      vec2 bs = sph(ro, rd, uBlob, primary ? uPetB : 1.3 * SZ() * smoothstep(0.0, 1.0, uW.w));
      if (bs.y > 0.0) {
        float tt = max(bs.x, 0.0); bool hit = !primary && bs.x > 0.0;
        if (primary) for (int i = 0; i < 64 * uOne; i++) { float d = petSDF(ro + rd * tt); if (d < 0.003) { hit = true; break; } tt += d * 0.72; if (tt > bs.y || tt > tHit) break; }
        if (hit && tt < tHit) {
          vec3 q = ro + rd * tt, bn = primary ? petN(q) : normalize(q - uBlob);
          float ndv = clamp(dot(bn, -rd), 0.0, 1.0);
          col = mix(col, petColor(q, bn, rd), 0.74 + 0.22 * ndv); tHit = tt; emissive = max(emissive, 0.55); gloss = 0.0;
        }
      }
    }
    if (uLamp.w > 0.01) {
      vec2 h = sph(ro, rd, uLamp.xyz, 0.16);
      if (h.x > 0.0 && h.x < tHit) { col = mix(vec3(1.0), uLampC, 0.45) * (1.6 + uLamp.w); tHit = h.x; emissive = 1.0; gloss = 0.0; }
      float tc = dot(uLamp.xyz - ro, rd);
      if (tc > 0.0 && tc < tHit) { float dd = length(ro + rd * tc - uLamp.xyz); col += uLampC * uLamp.w * 0.35 * exp(-dd * dd * 6.0); }
    }
    if (primary) {
      c0 = col; w0 = gloss; tHit0 = tHit; emissive0 = emissive;
      ro = p + n * 0.02;
      rd = normalize(reflect(rd, n) + (vec3(h12(p.xz * 41.3), 0.0, h12(p.zx * 17.9)) - 0.5) * 0.05 * (1.0 - 0.7 * uMat.z));
    } else c1 = col;
  }
  vec3 col = mix(c0, c1, w0);
  // 导光模式：环境光压暗（只压暗非发光表面），让光只在丝上显形
  col *= mix(1.0, 1.0 - 0.5 * uFib2.w * uFib.x, 1.0 - emissive0);
  float aer = 1.0 - exp(-tHit0 * uSpace.z * 0.035);
  col = mix(col, mix(vec3(0.94), field(1.0), 0.35), aer * 0.7 * (1.0 - 0.75 * emissive0));
  vec4 hz = haze(ro0, rd0, tHit0, jit);
  col = col * hz.w + mix(vec3(0.9), field(0.9), 0.3) * (1.0 - hz.w) + hz.rgb;
  vec4 fb = fiberField(ro0, rd0, tHit0, pxk);
  col = col * (1.0 - min(0.45, fb.w * 0.3 * uFib2.z)) + fb.rgb;
  float glow = max(max(gGlow, emissive0), clamp(dot(hz.rgb, vec3(0.3333)), 0.0, 1.0) * 0.6);
  glow = max(glow, clamp(dot(fb.rgb, vec3(0.3333)) * 0.7, 0.0, 1.0));
  fragColor = vec4(pow(clamp(tone(max(col, 0.0)), 0.0, 1.0), vec3(1.0 / 2.2)), clamp(glow, 0.0, 1.0));
}`;

const POST = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform sampler2D uScene; uniform vec2 uRes; uniform float uTime;
uniform float uGrain; uniform float uHalftone; uniform float uDot; uniform float uBloom;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = textureLod(uScene, uv, 0.0).rgb;
  vec4 b1 = textureLod(uScene, uv, 2.5), b2 = textureLod(uScene, uv, 4.0), b3 = textureLod(uScene, uv, 5.5);
  vec3 bloom = b1.rgb * b1.a * 0.45 + b2.rgb * b2.a * 0.35 + b3.rgb * b3.a * 0.3;
  c += bloom * uBloom * (1.0 - 0.7 * c);
  if (uHalftone > 0.001) {
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    float a = 0.52; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec2 cell = fract(R * gl_FragCoord.xy / uDot) - 0.5;
    float rad = sqrt(clamp((0.98 - lum) / 0.98, 0.0, 1.0)) * 0.72;
    float m = 1.0 - smoothstep(rad - 0.09, rad + 0.09, length(cell));
    vec3 ink = clamp(c + (c - lum) * 0.6, 0.0, 1.0) * mix(1.0, 0.82, rad);
    c = mix(c, mix(vec3(0.975, 0.972, 0.962), ink, m), uHalftone);
  }
  float g = h12(gl_FragCoord.xy + fract(uTime * 7.3) * 311.0) - 0.5;
  float lum = dot(c, vec3(0.3333));
  c += g * uGrain * (0.35 + 0.65 * (1.0 - abs(lum * 2.0 - 1.0)));
  vec2 q = uv - 0.5; c *= 1.0 - 0.07 * dot(q, q) * 2.0;
  fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

LS.shaders = {VERT, SCENE: HEAD + FORMS + MAIN, POST};
})();
