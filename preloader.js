import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  BufferGeometry,
  BufferAttribute,
  Points,
  ShaderMaterial,
  Vector3,
  Box3,
  Color,
  NormalBlending,
  AmbientLight,
  DirectionalLight,
  PMREMGenerator,
  ACESFilmicToneMapping,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const IS_MOBILE = window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
const TUNE = {
  pointSize: IS_MOBILE ? 2.8 : 2.4,
  scatter: 3.2,
  fit: IS_MOBILE ? 0.6 : 0.3, // mobile 2x bigger than desktop preloader
};

(function initPreloader() {
  const overlay = document.getElementById('preloader');
  const container = document.getElementById('preloader-canvas');
  const lineFill = document.getElementById('preloader-line-fill');

  if (!overlay || !container) return;

  // Respect reduced motion: skip the fancy animation but still gate on load.
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 6);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  container.appendChild(renderer.domElement);

  // Lights for the solid "living" head
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(new RoomEnvironment(renderer), 0.04);
  scene.environment = envRT.texture;
  const key = new DirectionalLight(0xffffff, 1.4); key.position.set(3.2, 4.4, 4.2);
  const fillL = new DirectionalLight(0xffffff, 0.16); fillL.position.set(-4.5, -1.2, 3.2);
  const rim = new DirectionalLight(0xffffff, 1.35); rim.position.set(-2.4, 3.3, -5.2);
  const bounce = new DirectionalLight(0xffffff, 0.1); bounce.position.set(0.4, -5.2, 2.6);
  const ambient = new AmbientLight(0xffffff, 0.035);
  scene.add(key, fillL, rim, bounce, ambient);

  let points = null;
  let pointsMat = null;
  let solid = null;
  let solidMaterials = [];
  let headBounds = null;
  let modelReady = false;
  let done = false;
  let finishing = false;
  let finishStart = null;

  // Progress: 0..1. We blend real loading with a minimum pace so it doesn't jump.
  let targetProgress = 0;
  let displayProgress = 0;
  let modelLoadProgress = 0;
  let pageLoaded = false;

  function setTarget(p) {
    targetProgress = Math.max(targetProgress, Math.min(1, p));
  }


  function updateProgressUI(p) {
    if (lineFill) lineFill.style.width = (p * 100).toFixed(2) + '%';
  }

  // Track page load
  function markPageLoaded() {
    pageLoaded = true;
    recomputeTarget();
  }
  if (document.readyState === 'complete') {
    markPageLoaded();
  } else {
    window.addEventListener('load', markPageLoaded, { once: true });
  }
  // images/fonts readiness as extra signal
  document.addEventListener('readystatechange', () => {
    if (document.readyState === 'interactive') setTarget(Math.max(targetProgress, 0.25));
  });

  function recomputeTarget() {
    // 70% weight for model, 30% for page load state
    let p = modelLoadProgress * 0.7 + (pageLoaded ? 0.3 : 0);
    // if model is ready and page loaded, allow 1
    if (modelReady && pageLoaded) p = 1;
    setTarget(p);
  }

  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (pointsMat) pointsMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    fitAll();
  }
  window.addEventListener('resize', resize);

  const Y_SHIFT = 0.0;
  function fitObject(obj, bounds) {
    if (!obj || !bounds) return;
    const size = bounds.getSize(new Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const fov = (camera.fov * Math.PI) / 180;
    const visibleH = 2 * Math.tan(fov / 2) * Math.abs(camera.position.z);
    const scale = (visibleH * TUNE.fit) / maxDim;
    obj.scale.setScalar(scale);
    const center = bounds.getCenter(new Vector3());
    obj.position.set(-center.x * scale, -center.y * scale + visibleH * Y_SHIFT, -center.z * scale);
  }

  function fitAll() {
    if (!headBounds) {
      if (points) headBounds = new Box3().setFromBufferAttribute(points.geometry.getAttribute('position'));
      else if (solid) headBounds = new Box3().setFromObject(solid);
    }
    if (!headBounds) return;
    fitObject(points, headBounds);
    fitObject(solid, headBounds);
  }

  // Build points from GLB scene
  function buildPoints(gltfScene) {
    const positions = [];
    const colors = [];
    const randoms = [];

    gltfScene.updateMatrixWorld(true);
    gltfScene.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      const geo = obj.geometry;
      const posAttr = geo.getAttribute('position');
      const uvAttr = geo.getAttribute('uv');
      if (!posAttr) return;

      let base = { r: 0.72, g: 0.78, b: 0.62 };
      const mat = obj.material;
      if (mat && mat.color) base = { r: mat.color.r, g: mat.color.g, b: mat.color.b };

      let texData = null; let texW = 0; let texH = 0;
      if (mat && mat.map && mat.map.image) {
        const img = mat.map.image;
        try {
          const c = document.createElement('canvas');
          c.width = img.width; c.height = img.height;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          texData = ctx.getImageData(0, 0, img.width, img.height).data;
          texW = img.width; texH = img.height;
        } catch (e) { texData = null; }
      }

      const v = new Vector3();
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i);
        v.applyMatrix4(obj.matrixWorld);
        positions.push(v.x, v.y, v.z);

        let r = base.r, g = base.g, b = base.b;
        if (texData && uvAttr) {
          const u = uvAttr.getX(i);
          const vv = uvAttr.getY(i);
          const tx = Math.min(texW - 1, Math.max(0, Math.floor(u * texW)));
          const ty = Math.min(texH - 1, Math.max(0, Math.floor((1 - vv) * texH)));
          const idx = (ty * texW + tx) * 4;
          r = texData[idx] / 255; g = texData[idx + 1] / 255; b = texData[idx + 2] / 255;
        }
        colors.push(r, g, b);

        const h1 = hash3(v.x, v.y, v.z);
        const h2 = hash3(v.y, v.z, v.x + 1.23);
        const h3 = hash3(v.z, v.x, v.y + 2.34);
        const theta = h1 * Math.PI * 2;
        const phi = Math.acos(2 * h2 - 1);
        const radius = TUNE.scatter * (0.4 + 0.6 * h3);
        randoms.push(
          Math.sin(phi) * Math.cos(theta) * radius,
          Math.cos(phi) * radius * 0.8,
          Math.sin(phi) * Math.sin(theta) * radius
        );
      }
    });

    let posArr = new Float32Array(positions);
    let colArr = new Float32Array(colors);
    let rndArr = new Float32Array(randoms);
    const total = posArr.length / 3;
    const MAX_POINTS = 120000; // cap for preloader perf
    if (total > MAX_POINTS) {
      const stride = Math.ceil(total / MAX_POINTS);
      const nCount = Math.floor(total / stride);
      const p2 = new Float32Array(nCount * 3);
      const c2 = new Float32Array(nCount * 3);
      const r2 = new Float32Array(nCount * 3);
      let j = 0;
      for (let i = 0; i < total && j < nCount; i += stride) {
        p2[j*3]=posArr[i*3]; p2[j*3+1]=posArr[i*3+1]; p2[j*3+2]=posArr[i*3+2];
        c2[j*3]=colArr[i*3]; c2[j*3+1]=colArr[i*3+1]; c2[j*3+2]=colArr[i*3+2];
        r2[j*3]=rndArr[i*3]; r2[j*3+1]=rndArr[i*3+1]; r2[j*3+2]=rndArr[i*3+2];
        j++;
      }
      posArr = p2; colArr = c2; rndArr = r2;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(posArr, 3));
    geometry.setAttribute('aColor', new BufferAttribute(colArr, 3));
    geometry.setAttribute('aRandom', new BufferAttribute(rndArr, 3));
    const sizes = new Float32Array(posArr.length / 3);
    for (let i = 0; i < sizes.length; i++) sizes[i] = 0.6 + 0.8 * hash3(posArr[i*3], posArr[i*3+2], posArr[i*3+1]);
    geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));

    pointsMat = new ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uPointSize: { value: TUNE.pointSize },
        uAlpha: { value: 1 },
      },
      vertexShader: `
        attribute vec3 aRandom;
        attribute float aSize;
        attribute vec3 aColor;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uProgress;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uPointSize;
        uniform float uAlpha;
        void main() {
          vColor = aColor;
          float p = clamp(uProgress, 0.0, 1.0);
          vec3 scattered = position + aRandom;
          float swirl = (1.0 - p) * 0.35;
          float ang = uTime * 0.6 + position.y * 1.5;
          scattered.x += cos(ang) * swirl;
          scattered.z += sin(ang) * swirl;
          vec3 pos = mix(scattered, position, p);
          float breathe = sin(uTime * 0.8 + position.y * 2.0 + position.x * 1.5) * 0.003 * p;
          pos += normalize(position + vec3(0.0001)) * breathe;
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float size = uPointSize * aSize * uPixelRatio;
          size *= (1.8 / -mvPosition.z);
          size *= mix(1.3, 1.0, p);
          gl_PointSize = clamp(size, 0.5, 6.0 * uPixelRatio);
          vAlpha = mix(0.75, 1.0, smoothstep(0.0, 0.25, p)) * uAlpha;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float dist = length(c);
          if (dist > 0.5) discard;
          float alpha = smoothstep(0.5, 0.34, dist);
          float core = smoothstep(0.18, 0.0, dist) * 0.12;
          vec3 col = vColor * (1.15 + core);
          col = clamp(pow(col, vec3(0.92)), 0.0, 1.0);
          gl_FragColor = vec4(col, alpha * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });

    points = new Points(geometry, pointsMat);
    scene.add(points);
  }

  function buildSolid(gltfScene) {
    solid = gltfScene;
    solidMaterials = [];
    const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
    solid.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (!m) return;
      m.transparent = true;
      m.opacity = 0;
      m.envMapIntensity = 0.3;
      [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap].forEach((t) => {
        if (t && maxAniso > 1) { t.anisotropy = maxAniso; t.needsUpdate = true; }
      });
      if (m.normalScale) m.normalScale.set(1, 1);
      m.needsUpdate = true;
      solidMaterials.push(m);
    });
    scene.add(solid);
  }

  function hash3(a, b, c) {
    let x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function smoothstep(e0, e1, x) { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }

  // Load model (with progress)
  const HEAD_URL = 'head-zombie.glb?v=2';
  function loadModel() {
    return fetch(HEAD_URL).then((res) => {
      if (!res.ok) throw new Error('fetch ' + res.status);
      const contentLength = res.headers.get('content-length');
      const total = contentLength ? parseInt(contentLength, 10) : 0;
      if (!res.body || !total) {
        // no streaming progress available
        modelLoadProgress = 0.5;
        recomputeTarget();
        return res.arrayBuffer().then((buf) => { modelLoadProgress = 1; recomputeTarget(); return buf; });
      }
      const reader = res.body.getReader();
      const chunks = [];
      let received = 0;
      function pump() {
        return reader.read().then(({ done, value }) => {
          if (done) {
            const out = new Uint8Array(received);
            let offset = 0;
            for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
            modelLoadProgress = 1;
            recomputeTarget();
            return out.buffer;
          }
          chunks.push(value);
          received += value.length;
          modelLoadProgress = Math.min(0.99, received / total);
          recomputeTarget();
          return pump();
        });
      }
      return pump();
    });
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const MIN_SHOW_MS = 900; // don't flash
  const startMs = performance.now();

  Promise.resolve(MeshoptDecoder.ready)
    .then(loadModel)
    .then((arrayBuffer) => new Promise((resolve, reject) => { loader.parse(arrayBuffer, '', resolve, reject); }))
    .then((gltf) => {
      // Build solid and particle representations from the same loaded gltf
      // Clone scene for solid so materials are independent
      buildPoints(gltf.scene);
      // Need a fresh parse for solid? easier to clone; but gltf.scene can be reused if we clone.
      // We'll just rebuild solid from traversing the same scene but keep separate materials.
      // Actually we can clone the scene graph for solid.
      const solidScene = gltf.scene.clone(true);
      // clone materials so we can fade independently
      solidScene.traverse((o) => {
        if (o.isMesh && o.material) {
          o.material = o.material.clone();
        }
      });
      buildSolid(solidScene);
      headBounds = new Box3().setFromBufferAttribute(points.geometry.getAttribute('position'));
      fitAll();
      resize();
      modelReady = true;
      container.style.opacity = '1';
      recomputeTarget();
    })
    .catch((err) => {
      console.error('Preloader model load error', err);
      // Don't block the site
      modelReady = true;
      pageLoaded = true;
      targetProgress = 1;
    });

  // Animation loop
  let raf = null;
  let lastTs = null;
  let autoY = 0;

  function frame(ts) {
    if (done) return;
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    // Ease display progress toward target.
    // Before model is ready hold at 0 (dark screen). Once ready, show particles immediately.
    let effectiveTarget = 0;
    if (modelReady) {
      const base = modelLoadProgress * 0.7 + (pageLoaded ? 0.3 : 0);
      // keep some progress moving while page loads so transition feels alive
      const elapsed = (ts - startMs) / 1000;
      const ambient = Math.min(0.55, elapsed * 0.06);
      effectiveTarget = pageLoaded ? 1 : Math.min(0.9, Math.max(base, ambient));
    }
    // When fully loaded, converge to 100% smoothly (no extra spinning after 100%).
    const speed = effectiveTarget >= 1 ? 1.2 : (effectiveTarget > displayProgress ? 0.42 : 0.28);
    displayProgress += (effectiveTarget - displayProgress) * Math.min(1, dt * speed);
    if (Math.abs(effectiveTarget - displayProgress) < 0.0008) displayProgress = effectiveTarget;
    displayProgress = clamp01(displayProgress);

    // Extra smoothing for visuals (removes micro-jumps from progress updates)
    if (typeof window.__preloaderVisualP !== 'number') window.__preloaderVisualP = 0;
    const visualSpeed = (modelReady && pageLoaded) ? 1.6 : 1.1;
    window.__preloaderVisualP += (displayProgress - window.__preloaderVisualP) * Math.min(1, dt * visualSpeed);
    const visualP = window.__preloaderVisualP;

    // Smooth the line fill separately a bit more
    if (typeof window.__preloaderLineP !== 'number') window.__preloaderLineP = 0;
    const lineSpeed = (modelReady && pageLoaded) ? 1.4 : 0.9;
    window.__preloaderLineP += (visualP - window.__preloaderLineP) * Math.min(1, dt * lineSpeed);
    updateProgressUI(window.__preloaderLineP);

    // Drive visuals: head is already formed as particles, rotates around Y.
    // 0% -> particles, 100% -> fully "living" solid head.
    const p = visualP;
    const solidIn = smoothstep(0.2, 1.0, p);        // solid appears progressively
    const particlesOut = 1 - smoothstep(0.45, 1.0, p); // particles fade out by 100%

    if (pointsMat) {
      pointsMat.uniforms.uProgress.value = 1.0; // fully formed, no scatter/assembly
      pointsMat.uniforms.uTime.value = ts * 0.001;
      pointsMat.uniforms.uAlpha.value = particlesOut;
    }
    for (const m of solidMaterials) {
      m.opacity = solidIn;
    }

    // Rotate around Y axis continuously (stop once finished/loading-complete handoff starts)
    if (!finishing) {
      autoY += dt * 0.65; // radians per second
      if (points) { points.rotation.y = autoY; points.rotation.x = 0; }
      if (solid) { solid.rotation.y = autoY; solid.rotation.x = 0; }
    }

    renderer.render(scene, camera);

    // Finish as soon as loading is complete and visuals reached 100%.
    if (!finishing && modelReady && pageLoaded && displayProgress >= 0.995 && visualP >= 0.995) {
      finishing = true;
      finishStart = ts;
      updateProgressUI(1);
      if (pointsMat) { pointsMat.uniforms.uProgress.value = 1; pointsMat.uniforms.uAlpha.value = 0; }
      for (const m of solidMaterials) m.opacity = 1;
      // Hide immediately (no extra "already loaded" spinning).
      overlay.classList.add('preloader--hidden');
      setTimeout(() => {
        done = true;
        if (raf) cancelAnimationFrame(raf);
        renderer.dispose();
        overlay.style.display = 'none';
        document.body.classList.remove('is-preloading');
      }, 700);
    }

    raf = requestAnimationFrame(frame);
  }

  // Hide canvas until model ready (dark bg still visible)
  container.style.opacity = '0';
  container.style.transition = 'opacity .35s ease';

  // Kick off
  resize();
  raf = requestAnimationFrame(frame);

  // Safety: never block the site forever
  setTimeout(() => {
    if (!finishing && !done) {
      modelReady = true;
      pageLoaded = true;
      targetProgress = 1;
      recomputeTarget();
    }
  }, 7000);

  // Hard fallback: if something throws before animation starts, don't trap user.
  window.addEventListener('error', () => {
    if (!done) {
      overlay.classList.add('preloader--hidden');
      document.body.classList.remove('is-preloading');
      setTimeout(() => { overlay.style.display = 'none'; }, 700);
      done = true;
    }
  }, { once: true });
})();
