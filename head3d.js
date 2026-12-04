import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  DirectionalLight,
  AmbientLight,
  Box3,
  Vector3,
  PMREMGenerator,
  ACESFilmicToneMapping,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Lighting: one key from the upper left, almost no flat frontal fill, and a rim
// from behind. Flat front lighting is what made the sculpture read as a grey
// blob — the side key + rim carve out the form and separate the head from the
// black hero. **All lights are pure white**: any tint (a warm key, an orange
// rim) dyes the skin and the model no longer shows its own colour, which the
// user asked for on 04.12.2026 ("тёплое убери, сделай оригинальный цвет").
const TUNE = {
  key: 1.4,
  fill: 0.16,
  rim: 1.35,
  bounce: 0.1,
  ambient: 0.035,
  exposure: 1.0,
  env: 0.3,
};

(function initHead() {
  const container = document.getElementById('head3d');
  if (!container) return;

  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 6);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = TUNE.exposure;
  container.appendChild(renderer.domElement);

  // Image based lighting: procedural studio room -> gives real specular response,
  // ambient occlusion-ish soft shading and makes the sculpted forms readable.
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(new RoomEnvironment(renderer), 0.04);
  scene.environment = envRT.texture;

  const key = new DirectionalLight(0xffffff, TUNE.key);
  key.position.set(3.2, 4.4, 4.2);
  const fill = new DirectionalLight(0xffffff, TUNE.fill);
  fill.position.set(-4.5, -1.2, 3.2);
  const rim = new DirectionalLight(0xffffff, TUNE.rim);
  rim.position.set(-2.4, 3.3, -5.2);
  const bounce = new DirectionalLight(0xffffff, TUNE.bounce);
  bounce.position.set(0.4, -5.2, 2.6);
  const ambient = new AmbientLight(0xffffff, TUNE.ambient);
  scene.add(key, fill, rim, bounce, ambient);

  let head = null;
  let maxAniso = 1;
  try {
    maxAniso = renderer.capabilities.getMaxAnisotropy();
  } catch (e) {
    maxAniso = 1;
  }

  const targetRot = { x: 0, y: 0 };
  const currentRot = { x: 0, y: 0 };

  function onMouse(e) {
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    // ±34° of yaw made a head this big look like it was swivelling away from the
    // viewer; keep a subtle ±14° so it reads as alive without looking broken.
    targetRot.y = nx * 0.25;
    targetRot.x = ny * 0.15;
  }
  window.addEventListener('mousemove', onMouse, { passive: true });

  let raf = null;
  let running = false;
  let visible = true;

  function animate() {
    if (!running) return;
    if (!visible) {
      running = false;
      return;
    }
    if (head) {
      currentRot.x += (targetRot.x - currentRot.x) * 0.06;
      currentRot.y += (targetRot.y - currentRot.y) * 0.06;
      head.rotation.x = currentRot.x;
      head.rotation.y = currentRot.y;
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(animate);
  }

  if (typeof IntersectionObserver !== 'undefined') {
    new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        if (visible && !running) {
          running = true;
          raf = requestAnimationFrame(animate);
        } else if (!visible && running) {
          running = false;
          if (raf !== null) cancelAnimationFrame(raf);
          raf = null;
        }
      },
      { rootMargin: '200px 0px' }
    ).observe(container);
  }
  running = true;
  raf = requestAnimationFrame(animate);

  function onResize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (head) fitHead();
  }
  window.addEventListener('resize', onResize);
  onResize();

  // Bounds are measured ONCE, on the unscaled object. Measuring them again after
  // head.scale has been applied would feed the scaled size back into the fit and
  // shrink the head a little on every resize.
  let headBounds = null;

  // Block height: head ≈90% of the .head3d box height, which is what the
  // previous model showed on the live (GitHub Pages) site before any resize.
  // The title has z-index 2, the head z-index 1, so it may sit behind the
  // heading without covering the text.
  const FIT = 0.9;
  // Vertical placement: the crown used to be clipped by the top of the viewport,
  // which is a large part of why the head read as "wrong". 0.0 drops it ~45 px
  // so the whole skull is on screen while keeping the size the user asked for.
  const Y_SHIFT = 0.0;

  function fitHead() {
    if (!headBounds) headBounds = new Box3().setFromObject(head);
    const size = headBounds.getSize(new Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const fov = (camera.fov * Math.PI) / 180;
    const visibleH = 2 * Math.tan(fov / 2) * Math.abs(camera.position.z);
    const scale = (visibleH * FIT) / maxDim;
    head.scale.setScalar(scale);
    const center = headBounds.getCenter(new Vector3());
    head.position.set(
      -center.x * scale,
      -center.y * scale + visibleH * Y_SHIFT,
      -center.z * scale
    );
  }

  // The page is usually opened straight from disk (file://), where fetch() of a
  // local .glb is blocked by CORS and the head silently disappears. So the model
  // ships base64-inlined in head3d.data.js; the fetch below is only a fallback
  // for an http(s) deploy where that script is not included.
  const HEAD_URL = 'head-zombie.glb?v=2';

  function loadModelData() {
    const inline = typeof window !== 'undefined' ? window.__HEAD_GLB_BASE64 : null;
    if (inline && inline.length > 100) return Promise.resolve(inline);
    return fetch(HEAD_URL).then((res) => {
      if (!res.ok) throw new Error('head3d fetch ' + res.status);
      return res.arrayBuffer();
    });
  }

  function decodeBase64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  Promise.resolve(MeshoptDecoder.ready)
    .then(loadModelData)
    .then((data) => (typeof data === 'string' ? decodeBase64(data) : data))
    .then((arrayBuffer) => loader.parse(
      arrayBuffer,
      '',
      (gltf) => {
        head = gltf.scene;
        scene.add(head);
        head.traverse((o) => {
          if (!o.isMesh) return;
          const m = o.material;
          if (m) {
            m.envMapIntensity = TUNE.env;
            [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap].forEach((t) => {
              if (t && maxAniso > 1) {
                t.anisotropy = maxAniso;
                t.needsUpdate = true;
              }
            });
            if (m.normalScale) m.normalScale.set(1, 1);
            m.needsUpdate = true;
          }
          if (o.geometry) o.geometry.computeBoundingSphere();
        });
        fitHead();
      },
      (err) => console.error('head3d parse error', err)
    ))
    .catch((err) => console.error('head3d load error', err));
})();
