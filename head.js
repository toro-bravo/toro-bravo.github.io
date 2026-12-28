import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

/* ---------- options (URL params or Look menu) ---------- */
const Q = new URLSearchParams(location.search);
const OPT = {
  rig: Q.has('rig') ? Q.get('rig') === '1' : true,
  trk: Q.get('trk') === '1',
  data: Q.has('data') ? Q.get('data') === '1' : true,
  wire: Q.get('wire') === '1',
  cav: Q.has('cav') ? Q.get('cav') === '1' : true,
  outl: Q.get('outl') === '1',
  ao: Q.has('ao') ? Q.get('ao') === '1' : true,
  xray: Q.has('xray') ? Q.get('xray') === '1' : true,
  mat: Q.has('mat') ? +Q.get('mat') : 3,
  crunch: Q.has('crunch') ? Q.get('crunch') === '1' : true,
};
document.querySelectorAll('[data-k]').forEach(i => {
  i.checked = OPT[i.dataset.k];
  i.addEventListener('change', () => { OPT[i.dataset.k] = i.checked; applyOpts(); });
});
document.querySelectorAll('input[name=mat]').forEach(i => {
  i.checked = +i.value === OPT.mat;
  i.addEventListener('change', () => { OPT.mat = +i.value; applyOpts(); });
});

const vp = document.getElementById('vp');
const loadingEl = document.getElementById('loading');
const ov = document.getElementById('overlay'), ctx = ov.getContext('2d');
const dataEl = document.getElementById('data');

const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
renderer.setClearColor(0x000000, 0);
renderer.autoClear = true;
vp.prepend(renderer.domElement);
const DPR = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 500);

/* ---------- materials ---------- */
const solidVS = `
  varying vec3 vN; varying vec3 vV;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position,1.0);
    vN = normalize(normalMatrix * normal); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const solidFS = `
  uniform int mode; uniform float opacity; varying vec3 vN; varying vec3 vV;
  void main(){
    vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    vec3 L1 = normalize(vec3(-0.45, 0.70, 0.55)), L2 = normalize(vec3(0.75, 0.10, 0.45)), L3 = normalize(vec3(0.05,-0.90, 0.30));
    float d1 = max(dot(n,L1),0.0), d2 = max(dot(n,L2),0.0), d3 = max(dot(n,L3),0.0);
    float hemi = 0.5 + 0.5*n.y;
    float fres = pow(1.0 - max(dot(n,v),0.0), 3.0);
    vec3 h = normalize(L1 + v);
    vec3 c;
    if (mode == 1) {            // clay (Blender red clay matcap)
      vec3 base = vec3(0.80, 0.52, 0.44);
      c = base * (0.22 + 0.25*hemi + 0.55*d1 + 0.18*d2);
      c += vec3(0.25,0.12,0.08) * fres;
    } else if (mode == 2) {     // glossy ceramic
      vec3 base = vec3(0.86);
      c = base * (0.20 + 0.18*hemi + 0.55*d1 + 0.22*d2 + 0.08*d3);
      c += 0.55 * pow(max(dot(n,h),0.0), 70.0) + 0.25 * pow(max(dot(n,normalize(L2+v)),0.0), 50.0);
      c += 0.12 * fres;
    } else if (mode == 3) {     // chrome-ish metal
      vec3 r = reflect(-v, n);
      float band = smoothstep(-0.05, 0.12, r.y) * 0.75 + 0.15;
      band -= 0.35 * smoothstep(0.55, 0.75, r.y) * (1.0 - smoothstep(0.75, 0.95, r.y));
      c = vec3(band) * vec3(0.92, 0.94, 0.98) + 0.6 * pow(max(dot(n,h),0.0), 90.0);
    } else {                    // studio (Blender solid)
      vec3 base = vec3(0.80);
      c = base * (0.16 + 0.20*hemi + 0.66*d1 + 0.24*d2 + 0.10*d3);
      c += 0.10 * pow(max(dot(n,h),0.0), 28.0) + 0.05 * fres;
    }
    gl_FragColor = vec4(c, opacity);
  }`;
const mkSolid = () => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { mode: { value: 0 }, opacity: { value: 1 } }, vertexShader: solidVS, fragmentShader: solidFS });
const headMat = mkSolid(), eyeMat = mkSolid();

// view-space normals for cavity / outline / AO
const normalMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `varying vec3 vN; void main(){ vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n; gl_FragColor = vec4(n*0.5+0.5, 1.0); }`
});

// wireframe only inside a circle around the cursor
const wireMat = new THREE.ShaderMaterial({
  wireframe: true, transparent: true, depthWrite: false,
  uniforms: { cur: { value: new THREE.Vector2(-1e4, -1e4) }, rad: { value: 160 } },
  vertexShader: `void main(){ vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); p.z -= 0.0004*p.w; gl_Position = p; }`,
  fragmentShader: `uniform vec2 cur; uniform float rad;
    void main(){ float d = distance(gl_FragCoord.xy, cur); if (d > rad) discard;
      gl_FragColor = vec4(0.0,0.0,0.0, 0.35 * (1.0 - smoothstep(rad*0.75, rad, d))); }`
});

/* ---------- render targets + composite ---------- */
const rtColor = new THREE.WebGLRenderTarget(1, 1, { samples: 4 });
const rtNormal = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
rtNormal.depthTexture = new THREE.DepthTexture(1, 1);
rtNormal.depthTexture.type = THREE.UnsignedIntType;

const comp = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false, transparent: true,
  uniforms: {
    tColor: { value: rtColor.texture }, tNormal: { value: rtNormal.texture }, tDepth: { value: rtNormal.depthTexture },
    res: { value: new THREE.Vector2(1, 1) }, near: { value: 0.1 }, far: { value: 100 }, px: { value: 1 },
    cav: { value: 0 }, outl: { value: 0 }, ao: { value: 0 }, white: { value: 0 }
  },
  vertexShader: `varying vec2 uv0; void main(){ uv0 = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tColor, tNormal, tDepth; uniform vec2 res; uniform float near, far, px, cav, outl, ao, white;
    varying vec2 uv0;
    float lin(float d){ float z = d*2.0-1.0; return (2.0*near*far)/(far+near-z*(far-near)); }
    vec3 N(vec2 uv){ return texture2D(tNormal, uv).xyz*2.0-1.0; }
    float D(vec2 uv){ return texture2D(tDepth, uv).r; }
    void main(){
      vec4 base = texture2D(tColor, uv0);
      vec3 col = base.rgb; float a = base.a;
      float d0 = D(uv0); bool bg = d0 >= 0.99999;
      vec2 e = px / res;
      if (!bg && cav > 0.5) {
        // screen-space curvature, ignoring samples across depth jumps (silhouettes)
        float zc = lin(d0), curv = 0.0, wsum = 0.0;
        for (int k = 0; k < 2; k++) {
          float s = k == 0 ? 1.5 : 4.0, wk = k == 0 ? 0.55 : 0.45;
          vec2 ox = vec2(e.x*s, 0.0), oy = vec2(0.0, e.y*s);
          float zl = lin(D(uv0-ox)), zr = lin(D(uv0+ox)), zd = lin(D(uv0-oy)), zu = lin(D(uv0+oy));
          float tol = 0.03 * zc;
          float okx = step(abs(zl-zc), tol) * step(abs(zr-zc), tol);
          float oky = step(abs(zd-zc), tol) * step(abs(zu-zc), tol);
          curv += wk * (okx * (N(uv0+ox).x - N(uv0-ox).x) + oky * (N(uv0+oy).y - N(uv0-oy).y));
        }
        col += clamp(curv, 0.0, 1.0) * 0.22;
        col *= 1.0 - clamp(-curv, 0.0, 1.0) * 0.45;
      }
      if (!bg && ao > 0.5) {
        float zc = lin(d0), occ = 0.0;
        float r = 26.0 * px;
        for (int i = 0; i < 16; i++) {
          float fi = float(i);
          float ang = fi * 2.39996 ;
          float rr = r * sqrt((fi + 0.5) / 16.0);
          vec2 o = vec2(cos(ang), sin(ang)) * rr * e;
          float zs = lin(D(uv0 + o));
          float dz = zc - zs;
          occ += smoothstep(0.02, 0.12, dz) * (1.0 - smoothstep(0.6, 1.6, dz));
        }
        col *= 1.0 - 0.75 * (occ / 16.0);
      }
      if (outl > 0.5) {
        float edge = 0.0, zc = bg ? 1e4 : lin(d0); vec3 nc = N(uv0);
        for (int i = 0; i < 4; i++) {
          vec2 o = (i==0? vec2(1,0) : i==1? vec2(-1,0) : i==2? vec2(0,1) : vec2(0,-1)) * e * 1.0;
          float dn = D(uv0 + o); bool bgn = dn >= 0.99999;
          if (bg != bgn) { edge = 1.0; continue; }
          if (bg) continue;
          float zn = lin(dn);
          if (abs(zn - zc) > 0.035 * zc) edge = max(edge, 1.0);
          if (1.0 - dot(nc, N(uv0 + o)) > 0.35) edge = max(edge, 0.8);
        }
        col = mix(col, vec3(0.0), edge); a = max(a, edge);
      }
      if (white > 0.5) { col = mix(vec3(1.0), col, a); a = 1.0; }
      gl_FragColor = vec4(col, a);
    }`
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), comp);
const quadScene = new THREE.Scene(); quadScene.add(quad);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// "broken digital" pass: slight blur, then heavy unsharp mask
const rtComp = new THREE.WebGLRenderTarget(1, 1);
const crunch = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { t: { value: rtComp.texture }, res: { value: new THREE.Vector2(1, 1) }, px: { value: 1 }, amt: { value: 5.2 } },
  vertexShader: `varying vec2 uv0; void main(){ uv0 = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D t; uniform vec2 res; uniform float px, amt; varying vec2 uv0;
    vec3 blur(float r){
      vec2 e = r * px / res;
      vec3 c = texture2D(t, uv0).rgb * 4.0;
      c += (texture2D(t, uv0+vec2(e.x,0.)).rgb + texture2D(t, uv0-vec2(e.x,0.)).rgb + texture2D(t, uv0+vec2(0.,e.y)).rgb + texture2D(t, uv0-vec2(0.,e.y)).rgb) * 2.0;
      c += texture2D(t, uv0+e).rgb + texture2D(t, uv0-e).rgb + texture2D(t, uv0+vec2(e.x,-e.y)).rgb + texture2D(t, uv0+vec2(-e.x,e.y)).rgb;
      return c / 16.0;
    }
    void main(){
      vec3 b1 = blur(1.2), b3 = blur(3.5);
      vec3 o = b1 + amt * (b1 - b3);
      gl_FragColor = vec4(clamp(o, 0.0, 1.0), 1.0);
    }`
});
const crunchQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), crunch);
const crunchScene = new THREE.Scene(); crunchScene.add(crunchQuad);

/* ---------- model ---------- */
const rig = new THREE.Group(); scene.add(rig);
let root, head, eyes = [], wires = [], center = new THREE.Vector3(), size = new THREE.Vector3(), eyeMid = new THREE.Vector3();
let ready = false, frontX = 0, eyeR = 0;
const markers = [];

const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
new GLTFLoader().setDRACOLoader(draco).load('baby.glb', (g) => {
  root = g.scene;
  const box = new THREE.Box3().setFromObject(root);
  box.getCenter(center); box.getSize(size); frontX = box.max.x;
  const pivot = new THREE.Vector3(center.x, box.min.y + size.y * 0.25, center.z);
  rig.position.copy(pivot); root.position.sub(pivot); rig.add(root);
  rig.updateMatrixWorld(true);

  head = root.getObjectByName('mesh');
  eyes = ['EYE_L', 'EYE_R'].map(n => root.getObjectByName(n) || root.getObjectByName(n.replace('_', ' '))).filter(Boolean);
  head.material = headMat; head.renderOrder = 2;
  eyes.forEach(e => {
    e.material = eyeMat; e.renderOrder = 1;
    e.userData.rest = e.quaternion.clone();
    e.userData.fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(e.quaternion);
  });
  eyeR = eyes[0] ? eyes[0].scale.x : 0.35;
  eyeMid.set(0, 0, 0); eyes.forEach(e => eyeMid.add(e.position)); eyeMid.multiplyScalar(1 / Math.max(eyes.length, 1));
  [head].forEach(m => { const w = new THREE.Mesh(m.geometry, wireMat); w.renderOrder = 3; m.add(w); wires.push(w); });

  // tracking markers: ray-cast points on the face (world == root space + offset at load)
  const eW = eyes.length > 1 ? Math.abs(eyes[0].position.z - eyes[1].position.z) : 2.2;
  const em = eyeMid.clone().add(root.position).add(rig.position);
  const pts = [
    [0.46, 0], [0.30, 0.34], [0.30, -0.34], [-0.38, 0], [-0.40, 0.70], [-0.40, -0.70],
    [-0.78, 0.44], [-0.78, -0.44], [-1.06, 0], [0.02, 0.95], [0.02, -0.95]
  ];
  const ray = new THREE.Raycaster();
  pts.forEach(([dy, dz]) => {
    ray.set(new THREE.Vector3(frontX + 10, em.y + dy * eW, em.z + dz * eW), new THREE.Vector3(-1, 0, 0));
    const hit = ray.intersectObject(head, false)[0];
    if (hit) markers.push(root.worldToLocal(hit.point.clone()));
  });

  loadingEl.remove(); ready = true; applyOpts(); resize();
}, undefined, (err) => { loadingEl.textContent = 'Could not load model'; console.error(err); });

function applyOpts() {
  headMat.uniforms.mode.value = eyeMat.uniforms.mode.value = OPT.mat;
  headMat.transparent = OPT.xray; headMat.depthWrite = !OPT.xray; headMat.uniforms.opacity.value = OPT.xray ? 0.38 : 1;
  headMat.needsUpdate = true;
  wires.forEach(w => w.visible = OPT.wire);
  comp.uniforms.white.value = OPT.crunch ? 1 : 0;
  comp.uniforms.cav.value = OPT.cav ? 1 : 0; comp.uniforms.outl.value = OPT.outl ? 1 : 0; comp.uniforms.ao.value = OPT.ao ? 1 : 0;
  dataEl.style.display = OPT.data ? 'block' : 'none';
}

/* ---------- framing ---------- */
const camElev = THREE.MathUtils.degToRad(1);
let W = 1, H = 1;
function resize() {
  W = vp.clientWidth; H = vp.clientHeight;
  renderer.setSize(W * DPR, H * DPR, false);
  renderer.domElement.style.width = W + 'px'; renderer.domElement.style.height = H + 'px';
  rtColor.setSize(W * DPR, H * DPR); rtNormal.setSize(W * DPR, H * DPR); rtComp.setSize(W * DPR, H * DPR);
  crunch.uniforms.res.value.set(W * DPR, H * DPR); crunch.uniforms.px.value = DPR;
  comp.uniforms.res.value.set(W * DPR, H * DPR); comp.uniforms.px.value = DPR;
  ov.width = W * DPR; ov.height = H * DPR;
  camera.aspect = W / H;
  if (ready) {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dH = (size.y * 0.78 / 2) / t;
    const dW = (size.z * 0.92 / 2) / (t * camera.aspect);
    let d = Math.max(dH, dW) + size.x * 0.12;
    if (camera.aspect < 0.8) d = (size.z * 0.6 / 2) / (t * camera.aspect) + (frontX - center.x);
    const look = new THREE.Vector3(center.x, camera.aspect < 0.8 ? center.y + size.y * 0.06 : eyeMid.y - size.y * 0.08, center.z);
    camera.position.set(look.x + d * Math.cos(camElev), look.y + d * Math.sin(camElev), look.z);
    camera.lookAt(look);
    camera.near = d * 0.3; camera.far = d * 3;
    comp.uniforms.near.value = camera.near; comp.uniforms.far.value = camera.far;
  }
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); new ResizeObserver(resize).observe(vp);

/* ---------- input ---------- */
const ptr = new THREE.Vector2(0, 0), look = new THREE.Vector2(0, 0);
const mouse = { x: -1e4, y: -1e4, in: false };   // raw px inside vp, for the scope
let lastMove = -1e9;
function onPtr(x, y, isMouse) {
  const r = vp.getBoundingClientRect();
  ptr.set(((x - r.left) / r.width) * 2 - 1, -(((y - r.top) / r.height) * 2 - 1)).clampScalar(-1.6, 1.6);
  if (isMouse) { mouse.x = x - r.left; mouse.y = y - r.top; mouse.in = mouse.y >= 0; }
  lastMove = performance.now();
}
addEventListener('pointermove', e => onPtr(e.clientX, e.clientY, e.pointerType === 'mouse'), { passive: true });
addEventListener('pointerdown', e => onPtr(e.clientX, e.clientY, e.pointerType === 'mouse'), { passive: true });
document.addEventListener('mouseleave', () => { mouse.in = false; });
window.__look = (x, y) => {  // test hook: also moves the scope
  ptr.set(x, y); lastMove = performance.now();
  mouse.x = (x + 1) / 2 * W; mouse.y = (1 - (y + 1) / 2) * H; mouse.in = true;
};

const wander = new THREE.Vector2(); let nextWander = 0;
const twitch = new THREE.Vector2(); let twitchUntil = 0, nextTwitch = 2000;
const MAX_YAW = THREE.MathUtils.degToRad(34), MAX_PITCH = THREE.MathUtils.degToRad(24);
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
const eyeDeg = [[0, 0], [0, 0]];
let prev = performance.now(), frameN = 0, fps = 60;

/* ---------- "don't click here": crazy eyes + exposure / shadow / invert flicker ---------- */
let chaos = false, chaosT = [[0, 0], [0, 0]], chaosNext = [0, 0], fxNext = 0;
const FX = ['invert(1)', 'brightness(2.6) contrast(1.4)', 'brightness(.45) contrast(3.2)', 'invert(1) contrast(2.5)', 'none', 'brightness(4)', 'contrast(6) grayscale(1)'];
function startChaos() { chaos = true; }
function stopChaos() { chaos = false; document.body.style.filter = ''; }
window.addEventListener('toro:chaos', () => setTimeout(() => { startChaos();
  const end = () => { stopChaos(); removeEventListener('pointerdown', end, true); removeEventListener('keydown', end, true); };
  addEventListener('pointerdown', end, true); addEventListener('keydown', end, true);
}, 0));

/* ---------- overlay drawing ---------- */
const project = (v) => { const p = v.clone().project(camera); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H, p.z]; };
const YEL = '#ffcb4c';
function label(t, x, y) { ctx.save(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.lineJoin = 'round'; ctx.strokeText(t, x, y); ctx.fillStyle = '#000'; ctx.fillText(t, x, y); ctx.restore(); }
function halo(draw, w = 1) { ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = w + 1.5; draw(); ctx.restore(); ctx.strokeStyle = '#000'; ctx.lineWidth = w; draw(); }
function drawOverlay(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.font = "10px 'Courier Prime', 'Courier New', monospace";
  ctx.lineWidth = 1;

  // controller sits where the eyes are told to look (smoothed pointer)
  const cx = (look.x + 1) / 2 * W, cy = (1 - (look.y + 1) / 2) * H;

  if (OPT.trk && ready) {
    markers.forEach((m, i) => {
      const [x, y] = project(root.localToWorld(m.clone()));
      const s = 7;
      halo(() => ctx.strokeRect(x - s + .5, y - s + .5, s * 2, s * 2));
      ctx.setLineDash([2, 3]); ctx.strokeRect(x - s * 2.6 + .5, y - s * 2.6 + .5, s * 5.2, s * 5.2); ctx.setLineDash([]);
      halo(() => { ctx.beginPath(); ctx.moveTo(x - 3, y + .5); ctx.lineTo(x + 4, y + .5); ctx.moveTo(x + .5, y - 3); ctx.lineTo(x + .5, y + 4); ctx.stroke(); });
      label('TRK_' + String(i + 1).padStart(2, '0'), x + s * 2.6 + 4, y - s * 2.6 + 8);
    });
  }

  if (OPT.rig && ready && eyes.length === 2) {
    const R = 46, r = 11, off = 20;
    // inner targets: screen order (EYE_L is on screen right)
    const tgt = [[cx + off, cy], [cx - off, cy]];
    eyes.forEach((e, i) => {
      const c = e.getWorldPosition(new THREE.Vector3());
      const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(e.getWorldQuaternion(new THREE.Quaternion()));
      const [px, py] = project(c.clone().addScaledVector(dir, eyeR * 0.95));
      ctx.setLineDash([3, 4]);
      halo(() => { ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tgt[i][0], tgt[i][1]); ctx.stroke(); }, 0.6); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(px, py, 3, 0, 7); ctx.fillStyle = '#000'; ctx.fill();
    });
    halo(() => { ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke(); }, 0.6);
    tgt.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 0.6; ctx.stroke(); ctx.lineWidth = 1; });
    label('CTRL.look', cx + R * 0.72 + 4, cy - R * 0.72 - 2);
  }

  // sniper scope cursor (minimal: thin ring + cross with open centre)
  if (mouse.in) {
    const x = Math.round(mouse.x) + .5, y = Math.round(mouse.y) + .5, R = 18, g = 5;
    halo(() => {
      ctx.beginPath(); ctx.arc(x, y, R, 0, 7);
      ctx.moveTo(x - R, y); ctx.lineTo(x - g, y); ctx.moveTo(x + g, y); ctx.lineTo(x + R, y);
      ctx.moveTo(x, y - R); ctx.lineTo(x, y - g); ctx.moveTo(x, y + g); ctx.lineTo(x, y + R);
      ctx.stroke();
    }, 0.75);
  }
}

const f1 = (v) => (v >= 0 ? '+' : '-') + Math.abs(v).toFixed(1).padStart(4, '0');
function drawData() {
  if (!OPT.data) return;
  const hy = THREE.MathUtils.radToDeg(rig.rotation.y), hz = THREE.MathUtils.radToDeg(rig.rotation.z);
  dataEl.textContent =
`CTRL.look  x ${f1(look.x)}  y ${f1(look.y)}
EYE.L      rot X ${f1(eyeDeg[0][1])}°  Z ${f1(eyeDeg[0][0])}°
EYE.R      rot X ${f1(eyeDeg[1][1])}°  Z ${f1(eyeDeg[1][0])}°
HEAD       rot Y ${f1(hy)}°  Z ${f1(hz)}°
TRACK      ${markers.length}/${markers.length}  f ${String(frameN).padStart(5, '0')}  ${Math.round(fps)} fps`;
}

/* ---------- loop ---------- */
function frame(now) {
  const dt = Math.min((now - prev) / 1000, 0.05); prev = now; frameN++;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;
  if (ready) {
    let tx = ptr.x, ty = ptr.y;
    if (now - lastMove > 4000) {
      if (now > nextWander) { wander.set((Math.random() * 2 - 1) * 0.9, (Math.random() * 2 - 1) * 0.6); nextWander = now + 1200 + Math.random() * 2200; }
      tx = wander.x; ty = wander.y;
    }
    if (now > nextTwitch) { twitch.set((Math.random() - .5) * 0.14, (Math.random() - .5) * 0.10); twitchUntil = now + 120 + Math.random() * 120; nextTwitch = now + 1800 + Math.random() * 4200; }
    if (now < twitchUntil) { tx += twitch.x; ty += twitch.y; }
    const k = 1 - Math.exp(-dt * 16);
    look.x += (tx - look.x) * k; look.y += (ty - look.y) * k;
    const hum = Math.sin(now * 0.09) * 0.0025;
    const hk = 1 - Math.exp(-dt * 2.2);
    rig.rotation.y += (THREE.MathUtils.clamp(look.x, -1, 1) * 0.10 - rig.rotation.y) * hk;
    rig.rotation.z += (THREE.MathUtils.clamp(look.y, -1, 1) * 0.06 - rig.rotation.z) * hk;
    rig.rotation.x = Math.sin(now * 0.0007) * 0.012;
    const yaw = THREE.MathUtils.clamp(look.x, -1.2, 1.2) * MAX_YAW + hum;
    const pitch = THREE.MathUtils.clamp(look.y, -1.2, 1.2) * MAX_PITCH;
    const dist = size.x * 0.9;
    const target = new THREE.Vector3(eyeMid.x + dist, eyeMid.y + Math.tan(pitch) * dist, eyeMid.z - Math.tan(yaw) * dist);
    if (chaos) {
      // flicker: new exposure / shadow / invert state every 30-90 ms
      if (now > fxNext) { document.body.style.filter = FX[(Math.random() * FX.length) | 0]; fxNext = now + 30 + Math.random() * 60; }
      rig.rotation.y += (Math.random() - .5) * 0.05; rig.rotation.z += (Math.random() - .5) * 0.04;
    }
    eyes.forEach((e, i) => {
      if (chaos) {
        // each eye on its own, snapping to random extremes
        if (now > chaosNext[i]) { chaosT[i] = [(Math.random() * 2 - 1) * 1.9, (Math.random() * 2 - 1) * 1.6]; chaosNext[i] = now + 40 + Math.random() * 140; }
        const d = size.x * 0.9;
        target.set(eyeMid.x + d, eyeMid.y + Math.tan(chaosT[i][1] * MAX_PITCH) * d, eyeMid.z - Math.tan(chaosT[i][0] * MAX_YAW) * d);
      }
      tmpV.copy(target).sub(e.position).normalize();
      eyeDeg[i][0] = THREE.MathUtils.radToDeg(Math.atan2(-tmpV.z, tmpV.x));
      eyeDeg[i][1] = THREE.MathUtils.radToDeg(Math.asin(tmpV.y));
      tmpQ.setFromUnitVectors(e.userData.fwd, tmpV);
      e.quaternion.copy(tmpQ).multiply(e.userData.rest);
    });
    // wire lens follows the scope (GL coords: bottom-left origin)
    wireMat.uniforms.cur.value.set(mouse.in ? mouse.x * DPR : -1e4, (H - mouse.y) * DPR);
    wireMat.uniforms.rad.value = 150 * DPR;

    // pass 1: color
    renderer.setRenderTarget(rtColor); renderer.render(scene, camera);
    // pass 2: normals + depth (no wire, opaque)
    if (OPT.cav || OPT.outl || OPT.ao) {
      wires.forEach(w => w.visible = false);
      scene.overrideMaterial = normalMat;
      renderer.setRenderTarget(rtNormal); renderer.render(scene, camera);
      scene.overrideMaterial = null;
      wires.forEach(w => w.visible = OPT.wire);
    }
    if (OPT.crunch) {
      renderer.setRenderTarget(rtComp); renderer.render(quadScene, quadCam);
      renderer.setRenderTarget(null); renderer.render(crunchScene, quadCam);
    } else { renderer.setRenderTarget(null); renderer.render(quadScene, quadCam); }
  }
  drawOverlay(now);
  drawData();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
