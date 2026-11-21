import * as THREE from "three";

/**
 * The hero scene: a funnel-shaped tunnel of stage gates, and thousands of "sample leads" flowing through it.
 * Leads drop out along the way (the funnel), a few reach the end (won). The camera flies down the tunnel as the
 * visitor scrolls through the pipeline. Everything is GPU-side: one Points draw call and a handful of rings.
 */

const TUNNEL = 120; // length in world units
const RADIUS_START = 10;
const RADIUS_END = 1.7;

const vertex = /* glsl */ `
  attribute vec4 aSeed;
  attribute float aDrop;
  attribute float aKind;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uLength;
  uniform float uR0;
  uniform float uR1;
  uniform float uCamZ;
  uniform vec2 uPointer;
  varying float vAlpha;
  varying vec3 vColor;

  vec3 kindColor(float k) {
    // 0 muted warm, 1 verdigris, 2 amber, 3 blue, 4 gold (the ones that win)
    if (k < 0.5) return vec3(0.63, 0.59, 0.52);
    if (k < 1.5) return vec3(0.435, 0.722, 0.682);
    if (k < 2.5) return vec3(0.878, 0.663, 0.29);
    if (k < 3.5) return vec3(0.541, 0.69, 0.863);
    return vec3(1.0, 0.86, 0.5);
  }

  void main() {
    float speed = 0.012 + aSeed.y * 0.012;
    float t = fract(aSeed.x + uTime * speed);
    float z = -t * uLength;
    float funnel = pow(t, 0.8);
    float radius = mix(uR0, uR1, funnel) * (0.12 + 0.88 * sqrt(aSeed.z));
    float ang = aSeed.w * 6.28318 + t * (2.0 + aSeed.y * 3.0) + uTime * 0.05;
    vec3 p = vec3(cos(ang) * radius, sin(ang) * radius, z);
    p.xy += uPointer * (1.0 - t) * 0.6;

    // survive until the stage this lead drops out at, then fade quickly
    float alive = 1.0 - smoothstep(aDrop - 0.015, aDrop + 0.015, t);
    // fade in near the start and fade out at the far end and very close to the camera
    float fadeIn = smoothstep(0.0, 0.04, t);
    float camDist = p.z - uCamZ;
    float nearFade = smoothstep(0.0, 6.0, -camDist);
    vAlpha = alive * fadeIn * nearFade;
    vColor = kindColor(aKind);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uSize * (0.6 + aSeed.y * 0.9) * (aKind > 3.5 ? 1.7 : 1.0);
    gl_PointSize = size * uPixelRatio * (34.0 / max(1.0, -mv.z));
  }
`;

const fragment = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uGlobalAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float core = smoothstep(0.5, 0.0, d);
    float a = core * core * vAlpha * uGlobalAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * (0.7 + core), a);
  }
`;

export function createScene(canvas, { mobile = false, reduced = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x15130f, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
  camera.position.set(0, 0, 0);

  // ── lead particles ──
  const COUNT = mobile ? 2600 : 5200;
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(COUNT * 4);
  const drop = new Float32Array(COUNT);
  const kind = new Float32Array(COUNT);
  const pos = new Float32Array(COUNT * 3); // required by three, unused by the shader
  for (let i = 0; i < COUNT; i++) {
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    const r = Math.random();
    // A funnel: most leads drop out early, very few survive to the end.
    const survive = 1 - Math.pow(r, 0.55);
    const won = Math.random() < 0.022;
    drop[i] = won ? 1.02 : Math.min(0.98, 0.04 + survive * 0.94);
    const k = Math.random();
    kind[i] = won ? 4 : k < 0.58 ? 0 : k < 0.84 ? 1 : k < 0.95 ? 2 : 3;
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  geo.setAttribute("aDrop", new THREE.BufferAttribute(drop, 1));
  geo.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  const uniforms = {
    uTime: { value: 0 },
    uSize: { value: mobile ? 2.6 : 2.4 },
    uPixelRatio: { value: pixelRatio },
    uLength: { value: TUNNEL },
    uR0: { value: RADIUS_START },
    uR1: { value: RADIUS_END },
    uCamZ: { value: 0 },
    uPointer: { value: new THREE.Vector2() },
    uGlobalAlpha: { value: 1 },
  };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  scene.add(points);

  // ── stage gates ──
  const GATES = 11;
  const gates = [];
  const ringMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
  for (let i = 0; i < GATES; i++) {
    const t = (i + 0.6) / (GATES + 0.2);
    const z = -t * TUNNEL;
    const radius = (RADIUS_START + (RADIUS_END - RADIUS_START) * Math.pow(t, 0.8)) * 1.12;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.045, 8, 120), ringMat(0x6fb8ae));
    ring.position.z = z;
    // a faint inner ring gives each gate some depth
    const inner = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.86, 0.015, 6, 96), ringMat(0xefe9dd));
    inner.material.opacity = 0.05;
    inner.position.z = z;
    scene.add(ring, inner);
    gates.push({ ring, inner, z, radius });
  }

  // ── state ──
  const state = { progress: 0, target: 0, dim: 1, targetDim: 1, active: -1, pointer: new THREE.Vector2(), pointerTarget: new THREE.Vector2() };
  let raf = 0;
  let running = true;
  let last = performance.now();
  let frames = 0;
  let slow = 0;
  let adaptiveDone = false;
  const clock = { t: 0 };

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function setPixelRatio(pr) {
    pixelRatio = pr;
    renderer.setPixelRatio(pr);
    uniforms.uPixelRatio.value = pr;
    resize();
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock.t += reduced ? dt * 0.25 : dt;
    uniforms.uTime.value = clock.t;

    // ease toward the scroll-driven targets
    state.progress += (state.target - state.progress) * Math.min(1, dt * 5);
    state.dim += (state.targetDim - state.dim) * Math.min(1, dt * 3.5);
    state.pointer.lerp(state.pointerTarget, Math.min(1, dt * 3));
    uniforms.uPointer.value.copy(state.pointer);
    uniforms.uGlobalAlpha.value = state.dim;

    const camZ = -state.progress * (TUNNEL * 0.93);
    camera.position.set(Math.sin(clock.t * 0.21) * 0.35 + state.pointer.x * 0.5, Math.cos(clock.t * 0.17) * 0.25 + state.pointer.y * 0.35, camZ);
    camera.lookAt(state.pointer.x * 1.4, state.pointer.y * 0.9, camZ - 14);
    uniforms.uCamZ.value = camZ;

    // gates glow as the camera approaches them
    let nearest = -1;
    let nearestD = 1e9;
    gates.forEach((g, i) => {
      const d = Math.abs(g.z - camZ);
      if (d < nearestD) { nearestD = d; nearest = i; }
      const glow = Math.max(0, 1 - d / 16);
      g.ring.material.opacity = (0.1 + glow * 0.75) * state.dim;
      g.inner.material.opacity = (0.04 + glow * 0.18) * state.dim;
      g.ring.scale.setScalar(1 + glow * 0.04 + Math.sin(clock.t * 2 + i) * 0.004);
      g.ring.rotation.z = clock.t * 0.05 * (i % 2 ? 1 : -1);
    });
    state.active = nearest;

    renderer.render(scene, camera);

    // adaptive quality: if the first second runs slowly on weak graphics, lower the pixel ratio once
    if (!adaptiveDone) {
      frames++;
      if (dt > 1 / 38) slow++;
      if (frames === 70) {
        adaptiveDone = true;
        if (slow > 24 && pixelRatio > 1) setPixelRatio(1);
        if (slow > 40) geo.setDrawRange(0, Math.floor(COUNT * 0.55));
      }
    }
  }

  function start() {
    if (running && raf) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  resize();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  raf = requestAnimationFrame(frame);

  return {
    /** 0..1 position along the tunnel */
    setProgress(p) { state.target = Math.max(0, Math.min(1, p)); },
    /** 0..1 overall brightness of the scene (it dims behind long reading sections) */
    setDim(d) { state.targetDim = Math.max(0, Math.min(1, d)); },
    setPointer(x, y) { state.pointerTarget.set(x, y); },
    get activeGate() { return state.active; },
    gateCount: GATES,
    start, stop,
    dispose() {
      stop();
      window.removeEventListener("resize", resize);
      geo.dispose();
      points.material.dispose();
      gates.forEach((g) => { g.ring.geometry.dispose(); g.ring.material.dispose(); g.inner.geometry.dispose(); g.inner.material.dispose(); });
      renderer.dispose();
    },
  };
}
