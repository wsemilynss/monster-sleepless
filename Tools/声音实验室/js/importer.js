/* ============================================================
   声音实验室 · 导入
   A. 视觉交互对象：交互网页 .html / 算法 .js / 着色器 .glsl .frag / 图像 / 视频
      在 sandbox iframe（无同源权限）中运行；注入的桥接脚本把 64×64 像素帧与指针事件 postMessage 回来，
      在本页做视觉识别：覆盖面积、质心、圆润度、OKLCH 均色、色彩离散、边缘 / 颗粒、高光、运动能量。
   B. 色彩文件 JSON：生境光谱场护照（spectrum.stops + roles）、设计 token、颜色数组等。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL;
const {clamp, rgbToOklch, hexToOklch, isHex, normHex} = SL;

/* ---------- 注入 iframe 的脚本 ---------- */
const PRE = `<script>(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,o){if(/webgl/.test(t))o=Object.assign({},o||{},{preserveDrawingBuffer:true});return g.call(this,t,o)}})();<\/script>`;
const BRIDGE = `<script>(()=>{
const post=(type,data,tr)=>{try{parent.postMessage(Object.assign({__soundlab:1,type},data),'*',tr||[])}catch(e){}};
const P=e=>({x:e.clientX/innerWidth,y:e.clientY/innerHeight,buttons:e.buttons||0});
for(const t of ['pointerdown','pointermove','pointerup','pointercancel'])addEventListener(t,e=>post('pointer',Object.assign({kind:t},P(e))),{passive:true,capture:true});
addEventListener('wheel',e=>post('pointer',Object.assign({kind:'wheel',dy:e.deltaY},P(e))),{passive:true,capture:true});
addEventListener('error',e=>post('error',{message:String(e.message||e)}));
const off=document.createElement('canvas');off.width=64;off.height=64;const o=off.getContext('2d',{willReadFrequently:true});
function pick(){let best=null,area=0;for(const el of document.querySelectorAll('canvas,video,img,svg')){const r=el.getBoundingClientRect();const a=Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));if(a>area&&getComputedStyle(el).visibility!=='hidden'){area=a;best=el}}return area>innerWidth*innerHeight*.04?best:null}
function css(c){const m=/rgba?\\(([^)]+)\\)/.exec(c);if(!m)return null;const v=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return v.length>=3&&(v[3]===undefined||v[3]>.05)?v:null}
function bgc(s){const c=css(s.backgroundColor);if(c)return c;const all=[...String(s.backgroundImage).matchAll(/rgba?\\([^)]+\\)/g)].map(m=>css(m[0])).filter(Boolean);if(!all.length)return null;const n=all.length;return [0,1,2].map(i=>all.reduce((a,v)=>a+v[i],0)/n).concat([all.reduce((a,v)=>a+(v[3]===undefined?1:v[3]),0)/n])}
function dom(){o.clearRect(0,0,64,64);const bg=bgc(getComputedStyle(document.body))||bgc(getComputedStyle(document.documentElement))||[255,255,255];o.fillStyle='rgb('+bg.slice(0,3)+')';o.fillRect(0,0,64,64);let n=0;for(const el of document.body.querySelectorAll('*')){if(n++>600)break;const r=el.getBoundingClientRect();if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight)continue;const s=getComputedStyle(el),c=bgc(s);if(c){o.globalAlpha=c[3]===undefined?1:c[3];o.fillStyle='rgb('+c.slice(0,3)+')';const rad=parseFloat(s.borderTopLeftRadius)||0;o.beginPath();if(o.roundRect)o.roundRect(r.left/innerWidth*64,r.top/innerHeight*64,r.width/innerWidth*64,r.height/innerHeight*64,rad/innerWidth*64);else o.rect(r.left/innerWidth*64,r.top/innerHeight*64,r.width/innerWidth*64,r.height/innerHeight*64);o.fill()}if(!el.children.length&&el.textContent.trim()){const t=css(s.color);if(t){o.globalAlpha=.5;o.fillStyle='rgb('+t.slice(0,3)+')';o.fillRect(r.left/innerWidth*64,(r.top+r.height*.3)/innerHeight*64,Math.max(1,r.width/innerWidth*64),Math.max(1,r.height*.4/innerHeight*64))}}}o.globalAlpha=1;return o.getImageData(0,0,64,64).data}
let mirror=false;
function frame(){const el=pick();let d=null,kind='dom',rect=null;if(el&&el.tagName!=='svg'){try{o.clearRect(0,0,64,64);const r=el.getBoundingClientRect();rect=[r.left/innerWidth,r.top/innerHeight,r.width/innerWidth,r.height/innerHeight];o.drawImage(el,r.left/innerWidth*64,r.top/innerHeight*64,r.width/innerWidth*64,r.height/innerHeight*64);d=o.getImageData(0,0,64,64).data;kind=el.tagName.toLowerCase()}catch(e){d=null}}if(!d)d=dom();post('frame',{pixels:d.buffer,w:64,h:64,kind,rect},[d.buffer])}
setInterval(frame,110);
async function loop(){if(mirror){const el=pick();if(el&&el.tagName!=='svg'&&window.createImageBitmap){try{const r=el.getBoundingClientRect();const b=await createImageBitmap(el);post('bitmap',{bmp:b,rect:[r.left/innerWidth,r.top/innerHeight,r.width/innerWidth,r.height/innerHeight]},[b])}catch(e){}}}setTimeout(loop,40)}loop();
addEventListener('message',e=>{if(e.data&&e.data.__soundlab==='mirror')mirror=!!e.data.on});
post('ready',{title:document.title||''});
})();<\/script>`;

const HELPERS = `const TAU=Math.PI*2,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));const params={};const U={clamp,
bg(ctx,w,h,color='#05090e'){ctx.fillStyle=color;ctx.fillRect(0,0,w,h)},
dot(ctx,x,y,r,color){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,Math.max(.1,r),0,TAU);ctx.fill()},
line(ctx,pts,color,width=1){if(!pts.length)return;ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke()},
blob(ctx,x,y,r,t,phase=0,lobes=3){const N=40;ctx.beginPath();for(let j=0;j<=N;j++){const a=j/N*TAU,rr=r*(1+.07*Math.sin(lobes*a+t*.9+phase)+.035*Math.cos(2*a-t*.6));j?ctx.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr):ctx.moveTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr)}ctx.closePath()},
noise(x){return Math.sin(x*1.73+Math.sin(x*.41)*2.1)*.56+Math.sin(x*3.17+1.4)*.28+Math.sin(x*7.13-.8)*.16},
rng(seed=1){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}},
rgba(hex,a){const n=parseInt(hex.slice(1),16);return'rgba('+(n>>16)+','+(n>>8&255)+','+(n&255)+','+a+')'},tone(){}};`;

function runnerJs(code) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%}</style>${PRE}</head><body><canvas id="c"></canvas>
<script>${HELPERS}
const canvas=document.getElementById('c'),ctx=canvas.getContext('2d');const input={x:0,y:0,down:false,active:false,justPressed:false};
const api={ctx,w:0,h:0,time:0,dt:1/60,input,state:{},params,status:'',stats:{}};
canvas.addEventListener('pointerdown',e=>{input.down=true;input.active=true;input.justPressed=true;input.x=e.clientX;input.y=e.clientY});
addEventListener('pointermove',e=>{input.x=e.clientX;input.y=e.clientY;input.active=true});addEventListener('pointerup',()=>input.down=false);
let draw=null,setup=null;
try{const r=(0,eval)('('+${safe(code)}.trim().replace(/;\\s*$/,'')+')');if(typeof r==='function')draw=r;else if(r&&typeof r.draw==='function'){draw=r.draw.bind(r);setup=r.reset||r.setup||null;if(Array.isArray(r.params))for(const p of r.params)params[p.key]=p.value}}catch(e){try{(0,eval)(${safe(code)});draw=window.draw||null;setup=window.setup||null}catch(err){document.body.innerHTML='<pre style="color:#c55;padding:16px;font:12px monospace">'+err.message+'</pre>'}}
function size(){const d=Math.min(2,devicePixelRatio||1);canvas.width=innerWidth*d;canvas.height=innerHeight*d;ctx.setTransform(d,0,0,d,0,0);api.w=innerWidth;api.h=innerHeight}size();addEventListener('resize',size);
if(setup)try{setup(api,U)}catch(e){console.error(e)}
let last=performance.now();function loop(t){api.dt=Math.min(.05,(t-last)/1000);last=t;api.time+=api.dt;if(draw)try{draw(api,U)}catch(e){console.error(e)}input.justPressed=false;requestAnimationFrame(loop)}requestAnimationFrame(loop);
<\/script>${BRIDGE}</body></html>`;
}
function runnerGlsl(code) {
  const shadertoy = /mainImage\s*\(/.test(code);
  const body = shadertoy ? `${code}\nvoid main(){vec4 c=vec4(0.);mainImage(c,gl_FragCoord.xy);outColor=vec4(c.rgb,1.);}` : code.replace(/gl_FragColor/g, 'outColor').replace(/^\s*#version.*$/m, '').replace(/^\s*precision\s+\w+\s+float\s*;/m, '');
  const frag = `#version 300 es\nprecision highp float;\nuniform vec3 iResolution;uniform float iTime;uniform vec4 iMouse;uniform vec2 u_resolution;uniform float u_time;uniform vec2 u_mouse;uniform vec2 resolution;uniform float time;uniform vec2 mouse;\nout vec4 outColor;\n${body}`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{display:block;width:100%;height:100%}</style>${PRE}</head><body><canvas id="c"></canvas>
<script>const cv=document.getElementById('c'),gl=cv.getContext('webgl2');const fs=${safe(frag)};
function sh(t,s){const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(x));return x}
let prog;try{prog=gl.createProgram();gl.attachShader(prog,sh(gl.VERTEX_SHADER,'#version 300 es\\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'));gl.attachShader(prog,sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(prog);gl.useProgram(prog);gl.bindVertexArray(gl.createVertexArray())}catch(e){document.body.innerHTML='<pre style="color:#f99;padding:16px;font:12px monospace;white-space:pre-wrap">'+e.message+'</pre>'}
const U=n=>gl.getUniformLocation(prog,n);let m=[0,0,0,0];addEventListener('pointermove',e=>{if(e.buttons){m[0]=e.clientX*devicePixelRatio;m[1]=(innerHeight-e.clientY)*devicePixelRatio}});addEventListener('pointerdown',e=>{m[0]=m[2]=e.clientX*devicePixelRatio;m[1]=m[3]=(innerHeight-e.clientY)*devicePixelRatio});
function size(){cv.width=innerWidth*Math.min(1.5,devicePixelRatio||1);cv.height=innerHeight*Math.min(1.5,devicePixelRatio||1)}size();addEventListener('resize',size);
const t0=performance.now();function loop(){if(prog){const t=(performance.now()-t0)/1000;gl.viewport(0,0,cv.width,cv.height);gl.uniform3f(U('iResolution'),cv.width,cv.height,1);gl.uniform1f(U('iTime'),t);gl.uniform4f(U('iMouse'),...m);for(const n of ['u_resolution','resolution'])gl.uniform2f(U(n),cv.width,cv.height);for(const n of ['u_time','time'])gl.uniform1f(U(n),t);for(const n of ['u_mouse','mouse'])gl.uniform2f(U(n),m[0],m[1]);gl.drawArrays(gl.TRIANGLES,0,3)}requestAnimationFrame(loop)}loop();
<\/script>${BRIDGE}</body></html>`;
}
function runnerMedia(url, kind) {
  const el = kind === 'video' ? `<video src="${url}" autoplay loop muted playsinline></video>` : `<img src="${url}" alt="">`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent;display:grid;place-items:center}img,video{max-width:86%;max-height:86%;object-fit:contain}</style></head><body>${el}${BRIDGE}</body></html>`;
}
function runnerHtml(html) {
  const withPre = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + PRE) : PRE + html;
  return /<\/body>/i.test(withPre) ? withPre.replace(/<\/body>(?![\s\S]*<\/body>)/i, BRIDGE + '</body>') : withPre + BRIDGE;
}
const safe = s => JSON.stringify(String(s)).replace(/<\//g, '<\\/').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const readAs = (file, how) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r[how](file); });

/* ---------- 视觉识别：64×64 像素帧 → 视觉特征 ---------- */
function analyse(px, w, h, prev) {
  const n = w * h, lum = new Float32Array(n), labA = new Float32Array(n), labB = new Float32Array(n), Ls = new Float32Array(n), alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, a = px[i * 4 + 3] / 255; alpha[i] = a;
    const o = rgbToOklch([r, g, b]); Ls[i] = o.L; labA[i] = o.C * Math.cos(o.h * Math.PI / 180); labB[i] = o.C * Math.sin(o.h * Math.PI / 180); lum[i] = o.L;
  }
  const border = []; for (let x = 0; x < w; x++) { border.push(x, (h - 1) * w + x); } for (let y = 1; y < h - 1; y++) { border.push(y * w, y * w + w - 1); }
  const transparent = border.filter(i => alpha[i] < .1).length > border.length * .6;
  const med = arr => { const s = border.map(i => arr[i]).sort((a, b) => a - b); return s[s.length >> 1]; };
  const bgL = med(Ls), bgA = med(labA), bgB = med(labB);
  const fg = new Uint8Array(n), dist = new Float32Array(n); let count = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) dist[i] = Math.hypot(Ls[i] - bgL, (labA[i] - bgA) * 1.6, (labB[i] - bgB) * 1.6);
  const sorted = Float32Array.from(dist).sort(), thr = clamp(sorted[Math.floor(n * .95)] * .45, .018, .08);
  for (let i = 0; i < n; i++) {
    if (transparent ? alpha[i] > .25 : dist[i] > thr) { fg[i] = 1; count++; sx += i % w; sy += Math.floor(i / w); }
  }
  if (count < n * .01) { for (let i = 0; i < n; i++) fg[i] = 1; count = n; sx = n * (w - 1) / 2; sy = n * (h - 1) / 2; }
  const cx = sx / count, cy = sy / count;
  let sxx = 0, syy = 0, sxy = 0, mL = 0, mA = 0, mB = 0, hl = 0;
  for (let i = 0; i < n; i++) if (fg[i]) { const x = i % w - cx, y = Math.floor(i / w) - cy; sxx += x * x; syy += y * y; sxy += x * y; mL += Ls[i]; mA += labA[i]; mB += labB[i]; if (Ls[i] > .93 && Math.hypot(labA[i], labB[i]) < .04) hl++; }
  sxx /= count; syy /= count; sxy /= count; mL /= count; mA /= count; mB /= count;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det)), l1 = tr / 2 + disc, l2 = Math.max(1e-6, tr / 2 - disc);
  const ellipseArea = 4 * Math.PI * Math.sqrt(l1 * l2), fill = clamp(count / Math.max(1, ellipseArea)), aspect = Math.sqrt(l2 / l1);
  let vA = 0, vB = 0, vL = 0, edge = 0, noise = 0, motion = 0, en = 0;
  for (let i = 0; i < n; i++) {
    const x = i % w, y = Math.floor(i / w);
    if (prev) motion += Math.abs(lum[i] - prev[i]);
    if (!fg[i]) continue;
    vA += (labA[i] - mA) ** 2; vB += (labB[i] - mB) ** 2; vL += (Ls[i] - mL) ** 2;
    if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
      const gx = lum[i + 1] - lum[i - 1], gy = lum[i + w] - lum[i - w]; edge += Math.hypot(gx, gy);
      const avg = (lum[i - 1] + lum[i + 1] + lum[i - w] + lum[i + w]) / 4; noise += Math.abs(lum[i] - avg); en++;
    }
  }
  const C = Math.hypot(mA, mB), hdeg = ((Math.atan2(mB, mA) * 180 / Math.PI) + 360) % 360;
  /* ---- 场景层：边界占用、连通体、运动场、区域活动、天地分区 ---- */
  let borderFg = 0; for (const i of border) borderFg += fg[i];
  const touch = borderFg / border.length, bL = border.map(i => Ls[i]), bMean = bL.reduce((a, b) => a + b, 0) / bL.length;
  const borderVar = Math.sqrt(bL.reduce((a, v) => a + (v - bMean) ** 2, 0) / bL.length);
  const cw = w >> 1, chh = h >> 1, cm = new Uint8Array(cw * chh), seen = new Uint8Array(cw * chh), comps = [];
  for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) cm[y * cw + x] = fg[(y * 2) * w + x * 2];
  for (let s = 0; s < cm.length; s++) {
    if (!cm[s] || seen[s]) continue;
    const stack = [s]; seen[s] = 1; let size = 0, ax = 0, ay = 0;
    while (stack.length) { const k = stack.pop(), x = k % cw, y = (k / cw) | 0; size++; ax += x; ay += y;
      for (const nk of [x > 0 ? k - 1 : -1, x < cw - 1 ? k + 1 : -1, y > 0 ? k - cw : -1, y < chh - 1 ? k + cw : -1]) if (nk >= 0 && cm[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); } }
    if (size >= 2) comps.push({size, x: ax / size / cw, y: ay / size / chh});
  }
  const fgCells = comps.reduce((a, c) => a + c.size, 0) || 1, largest = comps.length ? Math.max(...comps.map(c => c.size)) / fgCells : 1;
  const regions = new Float32Array(32), blocks = [];
  let fx = 0, fy = 0, fsum = 0, fabs = 0;
  if (prev) for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
    const x0 = bx * 8, y0 = by * 8; let e = 0;
    for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) e += Math.abs(lum[y * w + x] - prev[y * w + x]);
    e /= 64; blocks.push(e); regions[(by >> 1) * 8 + bx] += e / 2;
    if (e < .004) continue;
    let best = Infinity, bdx = 0, bdy = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      let sad = 0;
      for (let y = Math.max(y0, 2); y < Math.min(y0 + 8, h - 2); y += 2) for (let x = Math.max(x0, 2); x < Math.min(x0 + 8, w - 2); x += 2) sad += Math.abs(lum[y * w + x] - prev[(y - dy) * w + (x - dx)]);
      if (sad < best - 1e-6) { best = sad; bdx = dx; bdy = dy; }
    }
    fx += bdx * e; fy += bdy * e; fsum += e; fabs += Math.hypot(bdx, bdy) * e;
  }
  const sortedB = blocks.slice().sort((a, b) => a - b), medB = sortedB[sortedB.length >> 1] || 0;
  const sparks = blocks.filter(e => e > Math.max(.012, medB * 3)).length;
  const third = Math.floor(h / 3); let tL = 0, tA = 0, tB = 0, gL = 0, gA = 0, gB = 0, dL = 0, dA = 0, dB = 0;
  for (let i = 0; i < n; i++) { const y = Math.floor(i / w); gL += Ls[i]; gA += labA[i]; gB += labB[i]; if (y < third) { tL += Ls[i]; tA += labA[i]; tB += labB[i]; } else if (y >= h - third) { dL += Ls[i]; dA += labA[i]; dB += labB[i]; } }
  const nt = third * w; tL /= nt; tA /= nt; tB /= nt; dL /= nt; dA /= nt; dB /= nt; gL /= n; gA /= n; gB /= n;
  const coverage = clamp(count / n), objectness = clamp((1 - touch) * (.4 + .6 * largest) * (coverage > .015 && coverage < .7 ? 1 : .35));
  const fieldness = clamp(touch * 1.15 + clamp(borderVar * 8) * .55 + clamp((coverage - .6) * 2.5) * .45 - objectness * .55);
  const motionG = prev ? clamp(motion / n * 14) : 0;
  const swarm = clamp((sparks / 64 * 4 + clamp((comps.length - 3) / 14) * .6) * clamp(motionG * 12 + .25));
  const hue = (a, b) => ((Math.atan2(b, a) * 180 / Math.PI) + 360) % 360;
  return {
    lum, features: {
      L: mL, C, h: hdeg, contrast: clamp(Math.sqrt(vL / count) * 3), colorSpread: clamp(Math.sqrt((vA + vB) / count) * 6),
      edge: clamp(edge / Math.max(1, en) * 4), noise: clamp(noise / Math.max(1, en) * 12), highlight: clamp(hl / count), coverage,
      cx: (cx + .5) / w, cy: (cy + .5) / h, circularity: clamp(fill * (.45 + .55 * aspect)), aspect, motion: motionG, transparent,
      objectness, fieldness, swarm, touch, borderVar, components: comps.length,
      flowX: fsum ? fx / fsum / 2 : 0, flowY: fsum ? fy / fsum / 2 : 0, coherence: fabs > 1e-6 ? clamp(Math.hypot(fx, fy) / fabs) : 0,
      regions: Array.from(regions), cut: prev ? motion / n > .16 : false,
      gL, gC: Math.hypot(gA, gB), gH: hue(gA, gB), topL: tL, topC: Math.hypot(tA, tB), topH: hue(tA, tB), botL: dL, botC: Math.hypot(dA, dB), botH: hue(dA, dB)
    }
  };
}

class Importer {
  constructor({engine, config, stage, frame, onPointer, onStatus, toast}) {
    Object.assign(this, {engine, config, stage, frame, onPointer, onStatus, toast});
    this.prevLum = null; this.objectUrl = null; this.mirror = null; this.mirrorRect = null; this.meta = null;
    window.addEventListener('message', e => this.message(e));
  }
  get active() { return !!this.engine.imported?.active; }
  async load(file) {
    const name = file.name || '导入对象', ext = (name.split('.').pop() || '').toLowerCase();
    let srcdoc, kind, raw;
    if (this.objectUrl) { URL.revokeObjectURL(this.objectUrl); this.objectUrl = null; }
    if (['html', 'htm'].includes(ext) || file.type === 'text/html') { raw = await readAs(file, 'readAsText'); srcdoc = runnerHtml(raw); kind = 'web'; }
    else if (['js', 'mjs', 'txt'].includes(ext)) { raw = await readAs(file, 'readAsText'); srcdoc = runnerJs(raw); kind = 'algorithm'; }
    else if (['glsl', 'frag', 'fs', 'shader'].includes(ext)) { raw = await readAs(file, 'readAsText'); srcdoc = runnerGlsl(raw); kind = 'shader'; }
    else if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif'].includes(ext)) { raw = await readAs(file, 'readAsDataURL'); srcdoc = runnerMedia(raw, 'image'); kind = 'image'; }
    else if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext)) { raw = await readAs(file, 'readAsDataURL'); srcdoc = runnerMedia(raw, 'video'); kind = 'video'; }
    else throw new Error('不支持的文件类型：请导入 .html / .js / .glsl / 图像 / 视频');
    this.mount(srcdoc, kind, name); this.source = {kind, name, raw};
  }
  loadCode(code, kind = 'algorithm', name = '粘贴的算法') { this.mount(kind === 'shader' ? runnerGlsl(code) : kind === 'web' ? runnerHtml(code) : runnerJs(code), kind, name); this.source = {kind, name, raw: code}; }
  /* 工程文件复原：按保存时的原始内容重新运行 */
  loadSource(src) {
    if (!src?.raw) return;
    const build = {web: runnerHtml, algorithm: runnerJs, shader: runnerGlsl, image: r => runnerMedia(r, 'image'), video: r => runnerMedia(r, 'video')}[src.kind];
    if (!build) return;
    this.mount(build(src.raw), src.kind, src.name || '导入对象'); this.source = {kind: src.kind, name: src.name, raw: src.raw};
  }
  mount(srcdoc, kind, name) {
    this.frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
    this.frame.srcdoc = srcdoc; this.prevLum = null; this.mirror = null; this.lowres = null;
    this.meta = {kind, name, at: new Date().toISOString(), frames: 0};
    this.engine.imported = {active: true, kind, name, features: null, blend: this.engine.imported?.blend ?? 1, showOverlay: true};
    document.body.dataset.object = 'import'; this.stage.hidden = false; this.onStatus?.('loading');
  }
  unload() {
    this.frame.removeAttribute('srcdoc'); this.frame.src = 'about:blank'; this.stage.hidden = true;
    if (this.engine.imported) this.engine.imported.active = false;
    document.body.dataset.object = 'pet'; this.meta = null; this.mirror = null; this.lowres = null; this.source = null; this.onStatus?.('off');
  }
  setMirror(on) { try { this.frame.contentWindow?.postMessage({__soundlab: 'mirror', on}, '*'); } catch {} if (!on) this.mirror = null; }
  message(e) {
    if (e.source !== this.frame.contentWindow || !e.data || e.data.__soundlab !== 1) return;
    const d = e.data, imp = this.engine.imported; if (!imp?.active) return;
    if (d.type === 'ready') { this.onStatus?.('ready', d.title); return; }
    if (d.type === 'error') { this.onStatus?.('error', d.message); return; }
    if (d.type === 'frame' && d.pixels) {
      const {lum, features} = analyse(new Uint8ClampedArray(d.pixels), d.w, d.h, this.prevLum);
      this.prevLum = lum; features.source = d.kind; features.rect = d.rect;
      const prev = imp.features;
      if (prev) {
        for (const k of ['L', 'C', 'contrast', 'colorSpread', 'edge', 'noise', 'highlight', 'coverage', 'cx', 'cy', 'circularity', 'motion', 'objectness', 'fieldness', 'swarm', 'flowX', 'flowY', 'coherence', 'gL', 'gC', 'topL', 'topC', 'botL', 'botC']) features[k] = prev[k] + (features[k] - prev[k]) * (['motion', 'flowX', 'flowY', 'swarm'].includes(k) ? .6 : .35);
        features.base = prev.base ? prev.base.map((b, i) => b + (features.regions[i] - b) * .06) : features.regions.slice();
        features.cutAt = features.cut && (performance.now() - (prev.cutAt || 0)) > 1500 ? performance.now() : prev.cutAt || 0;
      } else { features.base = features.regions.slice(); features.cutAt = 0; }
      imp.features = features; this.meta.frames++;
      /* 低清兜底：网页没有 canvas / video / img 可截取时，录制使用这一帧 64×64 的色彩近似 */
      try { const lc = this.lowCanvas ||= Object.assign(document.createElement('canvas'), {width: d.w, height: d.h}); lc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d.pixels), d.w, d.h), 0, 0); this.lowres = lc; } catch {}
      this.onStatus?.('frame', features);
      return;
    }
    if (d.type === 'bitmap' && d.bmp) { this.mirror?.close?.(); this.mirror = d.bmp; this.mirrorRect = d.rect; return; }
    if (d.type === 'pointer') this.onPointer?.(d);
  }
}

/* ---------- B. 色彩 JSON ---------- */
function collectHex(node, path = [], out = []) {
  if (out.length >= 16 || node == null) return out;
  if (typeof node === 'string') { const m = node.match(/#[\da-f]{6}\b|#[\da-f]{3}\b/i); if (m) out.push({hex: normHex(m[0]), name: path.slice(-2).join('.')}); return out; }
  if (Array.isArray(node)) { node.forEach((v, i) => collectHex(v, [...path, String(i)], out)); return out; }
  if (typeof node === 'object') for (const [k, v] of Object.entries(node)) collectHex(v, [...path, k], out);
  return out;
}
function parsePalette(text, fileName = '') {
  const data = JSON.parse(text);
  let name = data.spectrum?.name || data.palette?.name || data.name || fileName.replace(/\.json$/i, '') || '导入色系', stops = [], roles = {}, source = 'json';
  if (data.spectrum?.stops?.length) {
    source = data.type === 'living-spectrum-passport' ? 'living-spectrum' : 'spectrum';
    stops = data.spectrum.stops.filter(s => isHex(s.hex)).map((s, i, a) => ({hex: normHex(s.hex), u: Number.isFinite(s.u) ? s.u : i / Math.max(1, a.length - 1), name: s.name || ''}));
    for (const [k, v] of Object.entries(data.roles || {})) { const hex = typeof v === 'string' ? v : v?.hex; if (isHex(hex)) roles[k] = normHex(hex); }
  } else if (data.palette?.stops?.length) {
    return SL.sanitizePalette({...data.palette, name});
  } else {
    const list = Array.isArray(data) ? data : data.colors || data.palette || data.swatches || data;
    const found = collectHex(list);
    stops = found.map((f, i) => ({hex: f.hex, u: i / Math.max(1, found.length - 1), name: f.name}));
    for (const f of found) {
      const k = f.name.toLowerCase();
      if (!roles.identity && /identity|primary|brand|main|身份|主/.test(k)) roles.identity = f.hex;
      if (!roles.background && /background|bg|surface|canvas|背景|空间/.test(k)) roles.background = f.hex;
      if (!roles.accent && /accent|highlight|强调|节奏/.test(k)) roles.accent = f.hex;
      if (!roles.trace && /trace|shadow|dark|痕迹/.test(k)) roles.trace = f.hex;
    }
    if (stops.length > 2 && !data.spectrum) {
      const chromatic = stops.filter(s => !(roles.background === s.hex)).sort((a, b) => hexToOklch(a.hex).h - hexToOklch(b.hex).h);
      if (chromatic.length >= 2) stops = chromatic.map((s, i) => ({...s, u: i / Math.max(1, chromatic.length - 1)}));
    }
  }
  const palette = SL.sanitizePalette({name, source, stops, roles});
  if (!palette) throw new Error('文件中至少需要两个有效颜色（#RRGGBB）');
  return palette;
}
function applyPalette(config, palette) {
  config.palette = palette;
  if (!palette) return;
  const idHex = palette.roles.identity || palette.stops.reduce((best, st) => hexToOklch(st.hex).C > hexToOklch(best.hex).C ? st : best, palette.stops[0]).hex;
  const id = hexToOklch(idHex);
  config.hue = Math.round(id.h); config.lightness = clamp(id.L, .35, .95); config.chroma = clamp(id.C, 0, .3);
}
function exportPalette(config, visual) {
  const pal = SL.Vision.palette(config, visual);
  return {
    type: 'living-spectrum-passport', version: '4.0', app: 'sound-lab', exportedAt: new Date().toISOString(),
    spectrum: {name: pal.name || '声音实验室色系', source: 'sound-lab', stops: pal.stops.map((s, i) => {const o = hexToOklch(s.hex); return {name: `S${i + 1}`, u: +s.u.toFixed(4), hex: s.hex, oklch: {L: +o.L.toFixed(4), C: +o.C.toFixed(4), h: +o.h.toFixed(2)}};})},
    roles: {identity: {label: '身份', hex: pal.identity}, space: {label: '空间', hex: pal.bgBot}, rhythm: {label: '节奏', hex: pal.accent}, material: {label: '材料', hex: pal.light}, trace: {label: '痕迹', hex: pal.trace}},
    note: '可直接导入《生境光谱场》或声音实验室；身份色决定主体，空间色决定背景，节奏色用于事件光与强调。'
  };
}

Object.assign(SL, {Importer, analyseFrame: analyse, parsePalette, applyPalette, exportPalette});
})();
