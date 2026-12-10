/* ============================================================
   声音实验室 · 光宠渲染层（WebGL2）
   一个 SDF 连续完成「按钮 → 立体按钮 → 软枕 → 捏捏乐」：
   · 基础造型：方形 / 圆角方 / 圆 / 椭圆 / 长方 / 胶囊（手机常规标识的基本形）
   · 形态进化 morph：平面厚度 → 圆角挤出 → 穹顶膨胀 → metaball 软体（光宠 / 史莱姆）
   · 材质：真实背景折射、色散、磨砂模糊、次表面辉光、清漆、各向异性丝光与十种内部肌理
   · 场景：呼吸（发光内核 + 息带 + 外扩呼吸环）/ 生长（细胞膜 + 芽体分裂 + 生长前沿）/ 记忆（凹痕 + 色迹 + 召回回流）
   · 空间：可移动光源、透视地面、接触阴影、纵深雾化
   时间与形变全部来自共享状态 X(t)，果冻颤动与声音颤音读取同一个弹簧。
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
uniform vec2 uRes, uCenter;
uniform float uTanF, uTime;
uniform sampler2D uSpec;
uniform vec3 uBgTop, uBgBot, uBgGlow, uShadow, uAccent, uLightCol;
uniform vec4 uLife;    // 脉, 息, 张力, 事件相位
uniform vec4 uAmt;     // 表现强度
uniform vec4 uShape;   // 半宽, 半高, 圆角(2 = 椭圆), morph
uniform vec4 uForm;    // 尺寸, 膨胀, 软体权重, —
uniform vec4 uOpt1;    // 透射, 粗糙, 折射, 色散
uniform vec4 uOpt2;    // 散射, 清漆, 各向异性, 颗粒
uniform vec4 uOpt3;    // 肌理编号, 内部辉光, 吸光, —
uniform vec4 uLight;   // 方向 xyz, 强度
uniform vec4 uScene;   // 呼吸, 生长, 记忆 权重
uniform vec4 uGrow;    // 生长量, —, —, 相位
uniform vec4 uMem;     // 记忆量, 召回脉冲, —, 痕迹时长
uniform vec4 uRoom;    // 地平线 y, 空间尺度, 地面强度, 纵深雾
uniform vec4 uShadowP; // 阴影中心 x, y, 宽, 浓度
uniform mat3 uRot;
uniform vec3 uSquash;
uniform vec4 uPetA[4];
uniform vec4 uPetD[4];
uniform vec4 uEv[8];
uniform float uEvK[8];
uniform vec4 uMemP[8];
uniform float uJelly, uPetK, uGrain, uHaze, uDepth, uTraceT, uBreathRing;
uniform sampler2D uBgTex;
uniform vec4 uBgUV;    // 背景图：缩放 xy, 偏移 zw（覆盖式铺满）
uniform vec4 uBgP;     // 开关, 混合, 虚化 LOD, 淡化
uniform vec4 uOpt4;    // 透明度, 焦散强度, 阴影减淡, —

const float CAMZ = 6.4;
const float PETK = 0.6;

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
vec2 voronoi(vec3 p){
  vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)), r = g + h33(i + g) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
}
vec3 field(float u){ return pow(textureLod(uSpec, vec2(0.002 + 0.996 * clamp(u, 0.0, 1.0), 0.5), 0.0).rgb, vec3(2.2)); }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float BR(){ return (uLife.y - 0.5) * uAmt.y; }
float PU(){ return uLife.x * uAmt.x; }
float SZ(){ return uForm.x * (1.0 + 0.09 * BR()); }
vec2 sph(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd); float h = b * b - dot(ro, ro) + r * r; if (h < 0.0) return vec2(-1.0); h = sqrt(h); return vec2(-b - h, -b + h); }

/* 空间：浅色天幕 + 透视地面（空间尺度决定网格疏密）+ 细点阵，让折射与纵深可见 */
vec3 bgProc(vec2 s){
  vec3 col = mix(uBgBot, uBgTop, clamp(0.56 - 0.42 * s.y, 0.0, 1.0));
  col += uBgGlow * exp(-dot(s, s) * 1.1) * (0.55 + 0.2 * uAmt.y);
  float hz = uRoom.x;
  if (s.y < hz) {
    float z = 0.42 / max(hz - s.y, 0.004), fade = exp(-z * (0.12 + 0.2 * uRoom.w)) * uRoom.z;
    vec2 g = vec2(s.x * z, z) * mix(1.6, 0.7, uRoom.y);
    vec2 gl = abs(fract(g + 0.5) - 0.5);
    float line = 1.0 - smoothstep(0.0, 0.012 + 0.02 * z, min(gl.x, gl.y));
    col = mix(col, col * 0.9 + uShadow * 0.05, line * fade * 0.55);
    col = mix(col, uBgBot * 0.97, (1.0 - fade) * 0.12);
  } else {
    vec2 d = abs(fract(s * 11.0) - 0.5);
    col -= 0.012 * smoothstep(0.07, 0.0, length(d)) * (0.5 + 0.5 * uRoom.z);
  }
  float hl = exp(-pow((s.y - hz) * 60.0, 2.0)) * uRoom.z;
  col += vec3(1.0) * hl * 0.05;
  return col;
}
/* 导入的背景图 / 视频：镜像延拓，折射到画面外时依然连续；lod = 虚化 */
vec3 bgImg(vec2 s, float lod){
  vec2 uv = s * uBgUV.xy + uBgUV.zw;
  uv = 1.0 - abs(mod(uv, 2.0) - 1.0);
  return pow(textureLod(uBgTex, uv, lod).rgb, vec3(2.2));
}
vec3 bgAtL(vec2 s, float lod){
  if (uBgP.x > 0.5) {
    vec3 im = bgImg(s, lod + uBgP.z);
    im = mix(im, mix(uBgBot, uBgTop, 0.5), uBgP.w);
    return mix(bgProc(s), im, uBgP.y);
  }
  return bgProc(s);
}
vec3 bgAt(vec2 s){ return bgAtL(s, 0.0); }

/* 影棚环境：主光柔光箱 + 轮廓光 + 顶光条 + 地面反弹。反射与漫射都从这里取光——玻璃需要「看见」环境才不卡通 */
vec3 envMap(vec3 d, float rough){
  vec3 L = normalize(uLight.xyz);
  float w = rough * rough;
  vec3 col = mix(uBgBot * 0.78, uBgTop * 1.06, smoothstep(-0.4, 0.65, d.y));
  if (uBgP.x > 0.5) col = mix(col, bgImg(d.xy * 0.85, 2.0 + rough * 6.0), uBgP.y * 0.7);
  vec3 ax = normalize(cross(vec3(0.0, 1.0, 0.0), L) + vec3(1e-4, 0.0, 0.0)), ay = normalize(cross(L, ax));
  float kz = dot(d, L);
  vec2 kp = vec2(dot(d, ax), dot(d, ay)) / max(kz, 0.05);
  float soft = 0.05 + w * 1.1;
  float key = (1.0 - smoothstep(0.3, 0.3 + soft, abs(kp.x))) * (1.0 - smoothstep(0.22, 0.22 + soft, abs(kp.y))) * smoothstep(0.0, 0.2, kz);
  vec3 R2 = normalize(vec3(-L.x * 0.9 - 0.3, 0.2, -0.7));
  float rim = smoothstep(0.93 - w * 0.6, 0.995 - w * 0.5, dot(d, R2));
  float top = smoothstep(0.84 - w * 0.5, 0.97 - w * 0.35, d.y) * (1.0 - smoothstep(0.22, 0.6 + w, abs(d.x)));
  float energy = mix(1.0, 0.3, w);
  col += uLightCol * uLight.w * energy * (key * 3.4 + rim * 1.4 + top * 0.9);
  return col;
}
float D_GGX(float NoH, float a){ float a2 = a * a, d = NoH * NoH * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d + 1e-5); }

/* ---------- 捏：表面凹陷与太妃糖式拉扯 ---------- */
vec3 petWarp(vec3 p){
  vec3 q = p;
  for (int i = 0; i < 4; i++) {
    vec4 A = uPetA[i];
    if (A.w <= 0.0) continue;
    vec3 nA = normalize(A.xyz), D = uPetD[i].xyz;
    float dd = dot(D, D);
    if (dd > 1e-5) {
      vec3 dq = q - (A.xyz - nA * A.w * 0.5);
      float t = clamp(dot(dq, D) / dd, 0.0, 1.0);
      vec3 e = dq - D * t;
      q -= D * t * exp(-dot(e, e) / (A.w * A.w));
    }
    if (uPetD[i].w > 0.0) { vec3 dq = q - A.xyz; q += nA * uPetD[i].w * exp(-dot(dq, dq) / (A.w * A.w * 0.7)); }
  }
  return q / uSquash;
}
vec4 bud(int i, float s, float g){
  float fi = float(i);
  float th = clamp((g - (0.05 + 0.24 * (fi - 1.0))) * 3.0, 0.0, 1.0);
  if (th <= 0.001) return vec4(0.0);
  float ang = fi * 2.39996 + 0.55 + 0.16 * sin(uTime * 0.19 + fi * 1.3);
  float el = sin(fi * 1.9 + 1.1) * 0.58;
  vec3 dir = normalize(vec3(cos(ang) * cos(el), sin(el) * 0.85 + 0.1, sin(ang) * cos(el)));
  return vec4(dir * mix(0.7, 1.8, th) * s, mix(0.26, 0.54, th) * s);
}
float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float sdEll(vec2 p, vec2 r){ float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
float formSDF(vec3 q){
  float s = SZ(), m = uShape.w, inf = uForm.y, slime = uForm.z;
  vec2 hb = uShape.xy * 1.16 * s;
  float mn = min(hb.x, hb.y);
  float d2 = uShape.z > 1.5 ? sdEll(q.xy, hb) : sdRR(q.xy, hb, min(mix(uShape.z, 1.0, m * 0.7) * mn, mn));
  float interior = clamp(-d2 / (mn * 0.95), 0.0, 1.0);
  float th = mix(0.1, 0.66, inf) * s;
  float dome = mix(1.0, 0.1 + 1.0 * interior * (2.0 - interior), inf);
  float er = min(mix(0.035, 0.52, inf) * s, th * 0.96);
  vec2 w = vec2(d2 + er, abs(q.z) - th * dome + er);
  float d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - er;
  if (slime > 0.001) {
    float t = uTime, b = 1.0 + 0.16 * BR();
    vec3 rr = vec3(hb * mix(0.98, 0.8, slime), mn * 0.86) * b;
    float dm = (length(q / rr) - 1.0) * min(min(rr.x, rr.y), rr.z);
    vec3 c1 = vec3(sin(t * 0.31) * 0.95 + 0.35, cos(t * 0.23) * 0.5 + 0.3, sin(t * 0.17) * 0.4) * s;
    vec3 c2 = vec3(-cos(t * 0.27 + 1.0) * 0.85 - 0.3, sin(t * 0.19 + 2.0) * 0.55 - 0.25, cos(t * 0.21) * 0.4) * s;
    float db = smin(smin(dm, length(q - c1) - 0.72 * s * b, 0.62 * s), length(q - c2) - 0.66 * s * b, 0.62 * s);
    d = mix(d, db, slime);
  }
  float gk = clamp(uGrow.x, 0.0, 1.0) * uScene.y;
  if (gk > 0.01) {
    for (int i = 1; i <= 3; i++) {
      vec4 bd = bud(i, s, gk);
      if (bd.w <= 0.0) continue;
      float k = mix(0.75, 0.1, clamp(bd.w / (0.54 * s), 0.0, 1.0)) * s;
      d = smin(d, length(q - bd.xyz) - bd.w, k);
    }
  }
  return d;
}
float petSDF(vec3 pw){
  vec3 q = uRot * petWarp(pw / PETK);
  float d = formSDF(q), s = SZ();
  if (uScene.z > 0.01) for (int i = 0; i < 8; i++) {
    vec4 mp = uMemP[i];
    if (mp.w <= 0.0) continue;
    vec3 dq = q - mp.xyz;
    d += 0.1 * mp.w * uScene.z * exp(-dot(dq, dq) / 0.1);
  }
  float org = uForm.z * uForm.z;
  d += 0.035 * s * sin(length(q) * 7.0 - uLife.w * 9.0) * exp(-uLife.w * 2.5) * PU() * org;
  d += 0.03 * s * uLife.z * sin(length(q) * 9.0 - uTime * 2.4) * org * org;
  d += 0.05 * s * uJelly * sin(length(q) * 3.2 - uTime * 6.0) * exp(-length(q) * 0.45) * org;
  return d * PETK * min(uSquash.x, min(uSquash.y, uSquash.z)) * uPetK;
}
vec3 petN(vec3 p){
  vec3 n = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0);
    n += e * petSDF(p + e * 0.01);
  }
  return normalize(n);
}

float petAO(vec3 p, vec3 n){
  float a = max(0.0, 0.07 - petSDF(p + n * 0.07)) + max(0.0, 0.2 - petSDF(p + n * 0.2)) * 0.5;
  return clamp(1.0 - a * 3.2, 0.4, 1.0);
}
/* 出射光线打到主体后方的背景平面，换算回屏幕坐标（D 越大透镜感越强；玻璃球会把背景倒过来——这是真的） */
vec2 bgProj(vec3 e, vec3 o, vec2 sp, vec2 pp){
  float D = 2.6 + 2.2 * uRoom.y;
  o.z = min(o.z, -0.12);
  vec3 X = e + o * ((-D - e.z) / o.z);
  return sp + (X.xy / ((CAMZ + D) * uTanF) - pp);
}

vec3 shade(vec3 pw, vec3 n, vec3 rd, vec2 sp, vec2 pp){
  vec3 q = uRot * petWarp(pw / PETK), no = uRot * n;
  float t = uTime, pat = uOpt3.x;
  float trans = uOpt1.x, rough = uOpt1.y, ior = uOpt1.z, disp = uOpt1.w;
  float scat = uOpt2.x, coat = uOpt2.y, aniso = uOpt2.z, grain = uOpt2.w, glow = uOpt3.y, absb = uOpt3.z, clar = uOpt4.x;
  /* 微观法线：水的涟漪、矿物的颗粒凹凸、磨砂的细霜 */
  if (pat > 4.5 && pat < 5.5) n = normalize(n + vec3(sin(q.y * 9.0 + t * 2.1) + sin(q.x * 7.0 - t * 1.7), sin(q.x * 8.0 + t * 1.9) + sin(q.z * 6.0 + t * 1.3), 0.0) * 0.06);
  if (pat > 7.5 && pat < 8.5) n = normalize(n + (vec3(vnoise(q * 14.0), vnoise(q * 14.0 + 5.0), vnoise(q * 14.0 + 9.0)) - 0.5) * 0.45);
  if (pat > 1.5 && pat < 2.5) n = normalize(n + (vec3(vnoise(q * 48.0), vnoise(q * 48.0 + 3.0), vnoise(q * 48.0 + 7.0)) - 0.5) * 0.14);
  float ndv = clamp(dot(n, -rd), 0.0, 1.0);
  vec3 L = normalize(uLight.xyz); float I = uLight.w;
  float gW = clamp(uGrow.x, 0.0, 1.0) * uScene.y, mW = uMem.x * uScene.z;
  float w = vnoise(q * 0.9 + vec3(0.0, t * 0.12, t * 0.05));
  float u = 0.5 - 0.28 * no.y + 0.32 * (w - 0.5) + 0.12 * sin(q.x * 1.3 + t * 0.2) + 0.08 * no.x;
  u += 0.2 * gW * (0.55 + 0.45 * sin(q.y * 1.6 + t * 0.35));
  u -= 0.12 * mW;
  vec3 alb = field(u);
  float eta = 1.02 + 0.9 * ior, f0 = pow((eta - 1.0) / (eta + 1.0), 2.0);
  float ao = petAO(pw, n);
  vec3 irr = envMap(n, 1.0);
  /* 漫射：包裹光照模拟次表面的柔和明暗交界 */
  float NoL = dot(n, L), wrap = scat * 0.85;
  float diff = clamp((NoL + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 diffuse = alb * (irr * 0.62 + uLightCol * I * diff * 0.62) * ao;
  /* 透射：第二次光线步进求出体内厚度与出射面；按 R / G / B 三个折射率分别出射（色散）；Beer–Lambert 吸收给厚处上色 */
  vec3 transC = vec3(0.0);
  if (trans > 0.03) {
    vec3 rr = refract(rd, n, 1.0 / eta), pin = pw + rr * 0.012;
    float thick = 0.0;
    for (int i = 0; i < 26; i++) {
      float d = petSDF(pin);
      if (d > -0.0015) break;
      float st = max(-d * 0.92, 0.008);
      pin += rr * st; thick += st;
    }
    vec3 nx = petN(pin);
    float dsp = disp * 0.075 + 0.003, blurR = rough * rough * 0.22 + rough * 0.025, lod = rough * 6.5;
    vec3 etas = vec3(eta - dsp, eta, eta + dsp), acc = vec3(0.0);
    for (int c = 0; c < 3; c++) {
      float e = etas[c];
      vec3 r1 = refract(rd, n, 1.0 / e), r2 = refract(r1, -nx, e);
      float tir = 0.0;
      if (dot(r2, r2) < 1e-4) { r2 = reflect(r1, -nx); tir = 1.0; }
      vec2 s2 = bgProj(pin, r2, sp, pp);
      vec3 smp;
      if (blurR > 0.004 && uBgP.x < 0.5) smp = (bgAt(s2) + bgAt(s2 + vec2(blurR, blurR * 0.4)) + bgAt(s2 - vec2(blurR * 0.6, blurR)) + bgAt(s2 + vec2(-blurR, blurR * 0.7)) + bgAt(s2 + vec2(blurR * 0.5, -blurR * 0.9))) * 0.2;
      else smp = bgAtL(s2, lod);
      smp = mix(smp, envMap(r2, rough), tir * 0.6) * (1.0 - tir * 0.3);
      acc[c] = smp[c];
    }
    float absK = mix(0.12, 3.6, absb) * (1.0 - clar * 0.7);
    transC = acc * exp(-(vec3(1.0) - clamp(alb * 1.05, 0.0, 1.0)) * absK * thick);
    /* 磨砂：体内散射把透射光漂成乳白，而不是染成主体色 */
    transC = mix(transC, vec3(dot(transC, vec3(0.3333))) * 1.04 + irr * 0.05, rough * 0.55);
  }
  /* 次表面散射：光在体内散开的乳白辉光（果冻 / 青瓷 / 墨） */
  vec3 sss = alb * (irr * 0.85 + uLightCol * I * (0.3 + 0.55 * clamp(NoL * 0.5 + 0.5, 0.0, 1.0))) * mix(1.0, ao, 0.5) * (1.0 + glow * 0.35);
  vec3 body = mix(transC, sss, clamp(scat * (1.0 - trans * 0.55) * (1.0 - clar * 0.85), 0.0, 1.0));
  vec3 base = mix(diffuse, body, trans);
  /* 全内反射暗边：真实玻璃的轮廓线 */
  base *= 1.0 - trans * (1.0 - rough) * pow(1.0 - ndv, 2.6) * 0.42;
  vec3 R = reflect(rd, n);
  float F = f0 + (max(1.0 - rough, f0) - f0) * pow(1.0 - ndv, 5.0);
  vec3 col = mix(base, envMap(R, rough) * mix(1.0, ao, 0.6), F);
  float Fc = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  col = mix(col, envMap(R, 0.03), Fc * coat * (1.0 - trans * 0.6) * 0.85);
  vec3 H = normalize(L - rd);
  float NoH = max(dot(n, H), 0.0), ga = max(rough * rough, 0.0025);
  col += uLightCol * I * min(D_GGX(NoH, ga) * (f0 + 0.04 * coat) * 0.35, 6.0) * clamp(NoL, 0.0, 1.0);
  if (aniso > 0.5) { vec3 Tg = normalize(cross(n, normalize(vec3(0.35, 1.0, 0.0)))); float ta = dot(Tg, H); col += uLightCol * I * pow(sqrt(max(1.0 - ta * ta, 0.0)), 70.0) * 0.55 * aniso; }
  float coreR = 0.55 + 0.6 * uLife.y * uScene.x;
  float core = exp(-dot(q.xy, q.xy) / coreR) * (glow * 0.16 + uScene.x * 0.12 * (0.35 + uLife.y)) * mix(1.0, ndv, 0.5);
  col = mix(col, field(0.84) * 1.15, core);
  if (pat > 6.5 && pat < 7.5) {
    float cl = fbm(q * 1.5 + vec3(t * 0.05, -t * 0.03, t * 0.02)), pocket = smoothstep(0.42, 0.78, cl);
    col = mix(col, field(0.02) * 0.3, pocket * 0.78 * absb);
    col = mix(col, field(0.35) * 0.75, smoothstep(0.3, 0.42, cl) * (1.0 - pocket) * 0.3);
  }
  float ang = atan(n.y, n.x) * 0.15915 + 0.5;
  vec3 irid = 0.5 + 0.5 * cos(6.2832 * (ang + q.y * 0.05 + t * 0.02 + vec3(0.0, 0.33, 0.67)));
  col = mix(col, col * 0.6 + irid * 0.55, disp * disp * pow(1.0 - ndv, 3.0) * 0.5);
  if (pat < 1.5) {
  } else if (pat < 2.5) {
    col += (vnoise(q * 60.0) - 0.5) * 0.035;
  } else if (pat < 3.5) {
    float band = dot(no, normalize(vec3(0.6, 0.3, 0.7))) * 2.4 + q.y * 0.6 + t * 0.03;
    col = mix(col, col * 0.6 + (0.5 + 0.5 * cos(6.2832 * (band + vec3(0.0, 0.33, 0.67)))) * 0.5, 0.18 * disp * (0.4 + 0.6 * (1.0 - ndv)));
  } else if (pat < 4.5) {
  } else if (pat < 5.5) {
    vec2 vc = voronoi(q * 1.6 + vec3(t * 0.15, t * 0.1, 0.0)); col += pow(1.0 - smoothstep(0.0, 0.13, vc.y), 2.0) * 0.16 * ndv;
  } else if (pat < 6.5) {
    vec2 vc = voronoi(q * 3.0); col = mix(col, field(0.06) * 0.45, smoothstep(0.035, 0.0, vc.y) * 0.55);
    col = mix(col, field(0.12) * 0.75, pow(1.0 - ndv, 2.0) * 0.3);
  } else if (pat < 7.5) {
    col = mix(col, field(0.02) * 0.45, pow(1.0 - ndv, 3.0) * 0.35);
  } else if (pat < 8.5) {
    float s1 = h13(floor(q * 24.0)); col = mix(col, field(s1) * (s1 > 0.7 ? 1.25 : 0.55), step(0.76, h13(floor(q * 24.0) + 3.1)) * 0.6);
    float layer = fract(q.y * 3.0 + fbm(q * 1.2) * 0.8); col *= 0.84 + 0.16 * smoothstep(0.0, 0.08, layer) * smoothstep(1.0, 0.9, layer);
  } else if (pat < 9.5) {
    float fib = sin((q.x * 0.88 + q.y * 0.48) * 95.0 + vnoise(q * 3.0) * 6.0); col += (fib * 0.5 + 0.5) * 0.05 * (1.0 - ndv * 0.4);
  } else {
    vec2 vc = voronoi(q * 2.4 + vec3(0.0, -t * 0.12, 0.0));
    float ring = smoothstep(0.17, 0.15, vc.x) - smoothstep(0.15, 0.11, vc.x);
    col += vec3(1.0) * ring * 0.4 * ndv + field(0.92) * smoothstep(0.15, 0.05, vc.x) * 0.08;
    col *= 1.06;
  }
  col += (h13(q * 120.0 + t) - 0.5) * grain * 0.07;
  float bd = (q.y - (uLife.y - 0.5) * 2.6) / 0.5;
  col += field(0.84) * exp(-bd * bd) * 0.14 * uAmt.y * (0.35 + 0.65 * uScene.x);
  if (gW > 0.01) {
    vec2 cell = voronoi(q * mix(1.3, 4.6, uGrow.x) + vec3(0.0, 0.0, t * 0.02));
    col = mix(col, field(0.4) * 1.15, smoothstep(0.08, 0.0, cell.y) * gW * 0.6);
    col += field(0.62) * smoothstep(0.35, 0.0, cell.x) * gW * 0.06;
    col += field(0.6) * exp(-pow((length(q) - mod(t * 0.5, 3.2)) * 3.0, 2.0)) * gW * 0.28;
    for (int i = 1; i <= 3; i++) {
      vec4 b = bud(i, SZ(), gW);
      if (b.w <= 0.0) continue;
      vec3 mid = b.xyz - normalize(b.xyz) * b.w * 0.9; float dd = length(q - mid);
      col += field(0.55) * exp(-dd * dd / 0.09) * clamp(b.w / (0.54 * SZ()), 0.0, 1.0) * 0.5;
      vec3 dq = q - b.xyz; col = mix(col, field(0.15 + float(i) * 0.25) * 1.05, exp(-dot(dq, dq) / (b.w * b.w * 1.6)) * 0.35);
    }
  }
  if (uScene.z > 0.01) {
    for (int i = 0; i < 8; i++) {
      vec4 mp = uMemP[i];
      if (mp.w <= 0.0) continue;
      vec3 dq = q - mp.xyz; float sd = dot(dq, dq);
      float stain = exp(-sd / 0.2) * mp.w * uScene.z;
      col = mix(col, field(0.96) * 0.82, stain * 0.36);
      col += uAccent * exp(-sd / 0.04) * stain * 0.5;
      float rim = exp(-pow((sqrt(sd) - 0.42) * 9.0, 2.0)) * mp.w * uScene.z;
      col = mix(col, field(0.05) * 0.55, rim * 0.22);
    }
  }
  for (int i = 0; i < 8; i++) {
    vec4 e = uEv[i];
    if (e.w < 0.0) continue;
    float age = t - e.w; if (age < 0.0) continue;
    float kind = uEvK[i];
    vec3 d3 = q - e.xyz; float d = length(d3 - no * dot(d3, no));
    float erD = (d - age * mix(0.85, 0.5, kind)) / (mix(0.1, 0.17, kind) + age * 0.05);
    col += mix(vec3(1.0), uAccent, kind) * exp(-erD * erD) * exp(-age * mix(0.75, 0.5, kind)) * mix(0.5, 0.85, kind);
    if (kind > 0.5) { float s01 = clamp(age * 1.05, 0.0, 1.0), dd = length(q - e.xyz * (1.0 - 0.9 * s01)); col += mix(uAccent, vec3(1.0), 0.25) * exp(-dd * dd / 0.035) * (1.0 - s01) * 0.85; }
  }
  return col;
}

void main(){
  vec2 sp = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);
  vec2 p = (gl_FragCoord.xy - uCenter) / (0.5 * uRes.y);
  vec3 bg = bgAt(sp), col = bg;
  float rl = length(p), ps = 1.02 / (6.4 * uTanF);
  /* 呼吸环：呼气时一圈柔光向外扩散 */
  if (uScene.x > 0.01) {
    for (int k = 0; k < 2; k++) {
      float ph = fract(uBreathRing + float(k) * 0.5), R = ps * (1.05 + ph * 1.5);
      col += uBgGlow * 1.6 * exp(-pow((rl - R) / (0.02 + ph * 0.05), 2.0)) * (1.0 - ph) * 0.22 * uScene.x;
    }
  }
  vec2 sd = (sp - uShadowP.xy) / vec2(uShadowP.z, uShadowP.z * 0.16);
  col = mix(col, uShadow, clamp(exp(-dot(sd, sd)), 0.0, 1.0) * uShadowP.w * (1.0 - uOpt4.z));
  /* 焦散：透明主体把光聚在阴影里，偏向背光一侧 */
  if (uOpt4.y > 0.001) {
    vec2 cd = (sp - uShadowP.xy - vec2(-uLight.x * uShadowP.z * 0.3, 0.0)) / vec2(uShadowP.z * 0.34, uShadowP.z * 0.055);
    col += (uLightCol * 0.75 + uAccent * 0.5) * exp(-dot(cd, cd)) * uOpt4.y;
  }
  vec3 ro = vec3(0.0, 0.0, CAMZ), rd = normalize(vec3(p * uTanF, -1.0));
  float dcl = length(ro - rd * dot(ro, rd));
  float auraR = mix(0.62, 1.05, uForm.y) * uForm.x;
  col += uBgGlow * exp(-pow(max(dcl - auraR * 0.6, 0.0) / (0.32 + 0.18 * uHaze), 2.0)) * (0.16 + 0.22 * uHaze) * (0.7 + 0.4 * uAmt.y) * (1.0 - uBgP.x * 0.75);
  vec2 bs = sph(ro, rd, 2.05);
  float hit = 0.0, tt = 0.0, mind = 1e5, tmin = 0.0;
  float pxw = 2.0 / uRes.y * uTanF * CAMZ * 1.3;
  if (uPetK > 0.5 && bs.y > 0.0) {
    tt = max(bs.x, 0.0);
    for (int i = 0; i < 80; i++) {
      float d = petSDF(ro + rd * tt);
      if (d < mind) { mind = d; tmin = tt; }
      if (d < 0.0012) { hit = 1.0; break; }
      tt += d * 0.78;
      if (tt > bs.y) break;
    }
  }
  if (hit > 0.5 || mind < pxw) {
    float cover = hit > 0.5 ? 1.0 : 1.0 - smoothstep(0.0, pxw, mind);
    vec3 q = ro + rd * (hit > 0.5 ? tt : tmin), n = petN(q);
    vec3 pc = shade(q, n, rd, sp, p);
    pc = mix(pc, bg, uDepth * 0.32);
    col = mix(col, pc, cover);
  }
  float g = h12(gl_FragCoord.xy + fract(uTime * 7.3) * 311.0) - 0.5;
  col += g * uGrain;
  vec2 vq = sp * 0.5;
  col *= 1.0 - 0.07 * dot(vq, vq) * 2.0;
  /* 高光柔和滚降：只压 0.82 以上，背景与界面色不受影响 */
  vec3 hi = 0.82 + 0.18 * tanh((col - 0.82) / 0.18);
  col = mix(col, hi, step(0.82, col));
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const NAMES = ['uRes', 'uCenter', 'uTanF', 'uTime', 'uSpec', 'uBgTop', 'uBgBot', 'uBgGlow', 'uShadow', 'uAccent', 'uLightCol', 'uLife', 'uAmt', 'uShape', 'uForm', 'uOpt1', 'uOpt2', 'uOpt3', 'uLight', 'uScene', 'uGrow', 'uMem', 'uRoom', 'uShadowP', 'uRot', 'uSquash', 'uPetA', 'uPetD', 'uEv', 'uEvK', 'uMemP', 'uJelly', 'uPetK', 'uGrain', 'uHaze', 'uDepth', 'uTraceT', 'uBreathRing', 'uBgTex', 'uBgUV', 'uBgP', 'uOpt4'];
const lin = hex => SL.parseHex(hex).map(v => Math.pow(v, 2.2));
const deg = Math.PI / 180;

/* 旋转：R = Rz · Ry · Rx；着色器需要「视图 → 物体」的逆旋转（= 转置） */
function rotationInverse(rx, ry, rz) {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  const R = [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx]
  ];
  return R;
}
const mulT = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];

class PetRenderer {
  constructor(canvas, config) {
    this.canvas = canvas; this.config = config; this.ok = false; this.pixelRatio = 1; this.quality = 1;
    let gl = null;
    try { gl = canvas.getContext('webgl2', {alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'}); } catch { gl = null; }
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
    this.lut = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(1024));
    gl.uniform1i(this.loc.uSpec, 0);
    /* 背景纹理（第 1 号纹理单元）：图像 / 视频，带 mipmap 以便磨砂玻璃与背景虚化取模糊层 */
    this.bgTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([240, 238, 244, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(this.loc.uBgTex, 1); gl.activeTexture(gl.TEXTURE0);
    this.backdrop = null; this.bgCanvas = document.createElement('canvas');
    this.lutKey = '';
    this.ev = new Float32Array(32); this.evK = new Float32Array(8); this.memP = new Float32Array(32);
    this.anchorBuf = new Float32Array(16); this.dragBuf = new Float32Array(16);
    this.squeezes = []; this.prevDown = false; this.lastT = 0; this.objPoints = new Map();
    this.frameMs = 16; this.ok = true;
  }
  compile(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('[pet] shader error:', gl.getShaderInfoLog(s)); gl.deleteShader(s); return null; }
    return s;
  }
  resize(w, h) {
    const boost = this.boost || 1, budget = 640000 * this.quality * boost * boost, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = clamp(Math.sqrt(budget / Math.max(w * h, 1)), .3, Math.min(dpr, 1.5) * boost);
    const cw = Math.max(2, Math.round(w * scale)), ch = Math.max(2, Math.round(h * scale));
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.pixelRatio = scale; return scale;
  }
  /* 背景：source = HTMLImageElement / HTMLVideoElement / canvas；opts = {mix, blur, fade} */
  setBackdrop(source, opts = {}) {
    if (!this.ok) return;
    this.backdrop = source ? {source, video: source instanceof HTMLVideoElement, opts, w: 1, h: 1, last: -1, dirty: true} : null;
  }
  uploadBackdrop(now) {
    const b = this.backdrop; if (!b) return false;
    if (!b.dirty && !(b.video && now - b.last > 40)) return true;
    const src = b.source, sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh || (b.video && src.readyState < 2)) return b.w > 1;
    const k = Math.min(1, (b.video ? 960 : 1600) / Math.max(sw, sh)), cw = Math.max(2, Math.round(sw * k)), ch = Math.max(2, Math.round(sh * k));
    const cv = this.bgCanvas; if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const g = cv.getContext('2d'); g.drawImage(src, 0, 0, cw, ch);
    const gl = this.gl; gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.activeTexture(gl.TEXTURE0);
    b.w = cw; b.h = ch; b.last = now; b.dirty = false;
    return true;
  }
  buildLut(pal) {
    const key = pal.stops.map(s => `${s.u.toFixed(3)}${s.hex}`).join('|');
    if (key === this.lutKey) return;
    this.lutKey = key;
    const data = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const rgb = SL.parseHex(SL.Vision.lutColorAt(pal, i / 255));
      data[i * 4] = rgb[0] * 255; data[i * 4 + 1] = rgb[1] * 255; data[i * 4 + 2] = rgb[2] * 255; data[i * 4 + 3] = 255;
    }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  toLocal(p, radius) { const v = [p[0] / .6, p[1] / .6, p[2] / .6], l = Math.hypot(...v) || 1; return v.map(x => x / l * radius); }
  rayHit(bx, by, k = 1) {
    const ro = 6.4, d = [bx, -by, -6.4], l = Math.hypot(...d) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
    const bb = ro * d[2], cc = ro * ro - 1.05 * 1.05, disc = bb * bb - cc, t = disc > 0 ? -bb - Math.sqrt(disc) : -bb;
    return this.toLocal([d[0] * t, d[1] * t, ro + d[2] * t], 1.55 * k);
  }
  planePoint(bx, by, pLocal) {
    const zw = pLocal[2] * .6, d = [bx, -by, -6.4], l = Math.hypot(...d) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
    const t = (zw - 6.4) / (d[2] || -1e-6);
    return [d[0] * t / .6, d[1] * t / .6, pLocal[2]];
  }
  /* 视图坐标中的触点 → 物体坐标（记住触达那一刻的朝向，之后随物体一起转动） */
  objectPoint(key, x, y, Rinv, zFront) {
    if (!this.objPoints.has(key)) {
      const r = Math.hypot(x, y), k = r > .85 ? .85 / r : 1, h = [x * k * 1.65, -y * k * 1.65, zFront * Math.sqrt(Math.max(.15, 1 - (r * k / .85) ** 2 * .6))];
      this.objPoints.set(key, mulT(Rinv, h)); if (this.objPoints.size > 80) this.objPoints.delete(this.objPoints.keys().next().value);
    }
    return this.objPoints.get(key);
  }
  render(o) {
    if (!this.ok) return false;
    const gl = this.gl, canvas = this.canvas, engine = o.engine, s = engine.state, c = this.config, vis = o.render.visual, phys = vis.phys || SL.PHYS.jelly;
    this.resize(o.w, o.h);
    const W = canvas.width, H = canvas.height;
    gl.viewport(0, 0, W, H); gl.useProgram(this.prog);
    this.buildLut(o.palette);
    const sx = W / Math.max(o.w, 1), sy = H / Math.max(o.h, 1);
    const cx = o.center.x * sx, cy = (o.h - o.center.y) * sy, rp = Math.max(o.radius * (sx + sy) * .5, 8);
    const tanF = (1.02 / 6.4) * (H * .5) / rp;
    const amt = ({quiet: .5, natural: 1, vivid: 1.45, static: .35})[c.intensity] ?? 1;
    const morph = clamp(c.form.morph), inflate = clamp((morph - .12) / .78), slime = clamp((morph - .62) / .38);
    const shape = SL.SHAPES[c.form.shape] || SL.SHAPES.squircle;
    const tilt = -inflate * .32 + (o.ptrTilt || 0);
    const R = rotationInverse(s.rot.x * deg + tilt, s.rot.y * deg, s.rot.z * deg);
    /* 着色器内 q = uRot * p 需要 Rᵀ；GLSL 为列主序，Rᵀ 的列 = R 的行 */
    gl.uniformMatrix3fv(this.loc.uRot, false, new Float32Array([R[0][0], R[0][1], R[0][2], R[1][0], R[1][1], R[1][2], R[2][0], R[2][1], R[2][2]].map((v, i) => v)));
    const Rinv = R, zFront = (.1 + .56 * inflate + .3 * slime) * (.78 + (c.form.size - .55) * .42);
    const now = o.time ?? engine.time, eventNow = o.engineTime ?? engine.time;
    const events = (o.events || []).slice(-8);
    this.ev.fill(0); this.evK.fill(0);
    for (let i = 0; i < 8; i++) {
      const e = events[i];
      if (!e) { this.ev[i * 4 + 3] = -1; continue; }
      const q = this.objectPoint(e, e.x || 0, e.y || 0, Rinv, zFront);
      this.ev.set([q[0], q[1], q[2], e.born], i * 4); this.evK[i] = e.kind === 'recall' ? 1 : 0;
    }
    const last = events[events.length - 1], phase = last ? clamp((eventNow - last.born) / 2.4) : 1;
    let recallPulse = 0; for (const e of events) if (e.kind === 'recall') recallPulse = Math.max(recallPulse, clamp(1 - (eventNow - e.born) / 1.6));
    this.memP.fill(0);
    const mems = engine.memories.slice(-8);
    mems.forEach((m, i) => {
      const age = engine.time - m.at, decay = c.memoryMode === 'none' ? 0 : Math.exp(-age / c.traceDecay), fresh = clamp(age / .5);
      const q = this.objectPoint(m.id, m.x, m.y, Rinv, zFront);
      this.memP.set([q[0], q[1], q[2], decay * fresh * (1 + clamp(1 - (engine.time - m.lastRecall) / 1.4) * .6)], i * 4);
    });
    /* 捏压与拉扯（与 GLSL petWarp 对应）；整体颤动读取共享弹簧 jelly */
    const pt = o.ptr || {x: 0, y: 0, down: false, hover: 0, v: 0};
    const tNow = performance.now() / 1000, dt = Math.min(.05, Math.max(.004, tNow - (this.lastT || tNow - .016)));
    this.lastT = tNow;
    const squeezing = pt.down && pt.mode === 'squeeze';
    if (squeezing && !this.prevDown) { this.squeezes.push({p: this.rayHit(pt.x, pt.y), drag: [0, 0, 0], dragV: [0, 0, 0], depth: 0, depthV: 0, held: 0, target: [0, 0, 0]}); if (this.squeezes.length > 4) this.squeezes.shift(); }
    this.prevDown = squeezing;
    const active = this.squeezes[this.squeezes.length - 1] || null;
    if (active && squeezing) {
      const hit = this.planePoint(pt.x, pt.y, active.p), dx = hit[0] - active.p[0], dy = hit[1] - active.p[1], dz = hit[2] - active.p[2];
      const len = Math.hypot(dx, dy, dz) || 1, k = Math.tanh(len / 1.1) * 1.1 / len;
      active.target = [dx * k, dy * k, dz * k]; active.held += dt;
    }
    const stiff = 40 + phys.density * 60, damp = 7 + (1 - phys.elastic) * 6;
    for (const a of this.squeezes) {
      const pulling = squeezing && a === active, tgt = pulling ? a.target : [0, 0, 0];
      const tgtD = pulling ? Math.min(.12, .05 + Math.min(.05, a.held * .12) + (pt.v || 0) * .03) * (1.2 - phys.density * .6) : 0;
      for (let i = 0; i < 3; i++) { a.dragV[i] += (-stiff * (a.drag[i] - tgt[i]) - damp * a.dragV[i]) * dt; a.drag[i] += a.dragV[i] * dt; }
      a.depthV += (-130 * (a.depth - tgtD) - 15 * a.depthV) * dt; a.depth += a.depthV * dt;
    }
    this.squeezes = this.squeezes.filter(a => squeezing && a === active || Math.hypot(...a.drag) > .004 || Math.abs(a.depth) > .002);
    this.anchorBuf.fill(0); this.dragBuf.fill(0);
    let slot = 0;
    for (const a of this.squeezes) { if (slot >= 4) break; this.anchorBuf.set([a.p[0], a.p[1], a.p[2], .62], slot * 4); this.dragBuf.set([a.drag[0], a.drag[1], a.drag[2], Math.max(0, a.depth)], slot * 4); slot++; }
    if (!pt.down && pt.hover > .05 && slot < 4 && pt.mode === 'squeeze') { const h = this.rayHit(pt.x, pt.y, .97); this.anchorBuf.set([h[0], h[1], h[2], .5], slot * 4); this.dragBuf.set([0, 0, 0, .018 * pt.hover], slot * 4); }
    const jelly = clamp(s.jelly, -1.2, 1.2) * (.4 + phys.elastic * .6) * clamp(morph * 1.2 + .15, .15, 1);
    const squash = clamp((vis.compression ?? s.compression) * 1.2, -.42, .42);
    const sceneW = {breath: [1, 0, .3], growth: [.3, 1, .3], memory: [.3, 0, 1]}[c.scene] || [1, 0, 0];
    const pal = o.palette, light = c.light, la = light.azimuth * deg, le = light.elevation * deg;
    const lw = light.warmth, lightCol = lw >= 0 ? [1, 1 - lw * .1, 1 - lw * .26] : [1 + lw * .16, 1 + lw * .04, 1];
    gl.uniform2f(this.loc.uRes, W, H); gl.uniform2f(this.loc.uCenter, cx, cy); gl.uniform1f(this.loc.uTanF, tanF); gl.uniform1f(this.loc.uTime, now);
    gl.uniform3fv(this.loc.uBgTop, lin(pal.bgTop)); gl.uniform3fv(this.loc.uBgBot, lin(pal.bgBot)); gl.uniform3fv(this.loc.uBgGlow, lin(pal.glow).map(v => v * .16));
    gl.uniform3fv(this.loc.uShadow, lin(pal.deep)); gl.uniform3fv(this.loc.uAccent, lin(pal.accent)); gl.uniform3fv(this.loc.uLightCol, lightCol);
    gl.uniform4f(this.loc.uLife, clamp(s.pulse), clamp(o.render.rhythm.breath), clamp(s.tension), phase);
    gl.uniform4f(this.loc.uAmt, amt, amt, amt, amt);
    gl.uniform4f(this.loc.uShape, shape.half[0], shape.half[1], c.form.shape === 'ellipse' ? 2 : shape.corner, morph);
    gl.uniform4f(this.loc.uForm, .78 + (c.form.size - .55) * .42, inflate, slime, 0);
    gl.uniform4f(this.loc.uOpt1, phys.transmission, phys.roughness, phys.ior, phys.dispersion);
    gl.uniform4f(this.loc.uOpt2, phys.scatter, phys.clearcoat, phys.aniso, phys.grain);
    gl.uniform4f(this.loc.uOpt3, phys.pattern, phys.glow, phys.absorb, 0);
    /* 透明度、焦散（透射 × 光滑 × 光强）、透明主体的阴影更淡 */
    gl.uniform4f(this.loc.uOpt4, phys.clarity || 0, phys.transmission * (1 - phys.roughness) * light.intensity * .2 * (1 - phys.scatter * .6), phys.transmission * .55 * (1 - phys.absorb * .5), 0);
    if (this.uploadBackdrop(performance.now())) {
      const b = this.backdrop, ia = b.w / b.h, a = W / H, fu = ia > a ? a / ia : 1, fv = ia > a ? 1 : ia / a;
      gl.uniform4f(this.loc.uBgUV, fu / (2 * a), fv / 2, .5, .5);
      gl.uniform4f(this.loc.uBgP, 1, b.opts.mix ?? 1, (b.opts.blur ?? 0) * 4, b.opts.fade ?? 0);
    } else gl.uniform4f(this.loc.uBgP, 0, 0, 0, 0);
    gl.uniform4f(this.loc.uLight, Math.sin(la) * Math.cos(le), Math.sin(le), Math.cos(la) * Math.cos(le) + .35, light.intensity);
    gl.uniform4f(this.loc.uScene, sceneW[0], sceneW[1], sceneW[2], 0);
    gl.uniform4f(this.loc.uGrow, clamp(vis.growth), 0, 0, now * .55);
    gl.uniform4f(this.loc.uMem, clamp(vis.memory), recallPulse, 0, c.traceDecay);
    gl.uniform4f(this.loc.uRoom, o.room.horizon, c.space.roomSize, o.room.floor, o.render.vd.depth);
    gl.uniform4f(this.loc.uShadowP, o.room.shadow.x, o.room.shadow.y, o.room.shadow.w, o.room.shadow.a);
    gl.uniform3f(this.loc.uSquash, 1 - squash * .22 - jelly * .08, 1 + squash * .3 + jelly * .12, 1 - squash * .22 - jelly * .08);
    gl.uniform4fv(this.loc.uPetA, this.anchorBuf); gl.uniform4fv(this.loc.uPetD, this.dragBuf);
    gl.uniform4fv(this.loc.uEv, this.ev); gl.uniform1fv(this.loc.uEvK, this.evK); gl.uniform4fv(this.loc.uMemP, this.memP);
    gl.uniform1f(this.loc.uJelly, jelly); gl.uniform1f(this.loc.uPetK, o.hide ? 0 : 1);
    gl.uniform1f(this.loc.uGrain, .005 + clamp(vis.grain) * .016); gl.uniform1f(this.loc.uHaze, clamp(phys.scatter * .6 + o.render.vd.depth * .5));
    gl.uniform1f(this.loc.uDepth, clamp(o.render.vd.depth * 1.1 - .2)); gl.uniform1f(this.loc.uTraceT, c.traceDecay);
    gl.uniform1f(this.loc.uBreathRing, o.render.rhythm.breathPhase ?? 0);
    const t0 = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.frameMs = this.frameMs * .9 + (performance.now() - t0) * .1;
    return true;
  }
}

Object.assign(SL, {PetRenderer});
})();
