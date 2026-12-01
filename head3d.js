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

const TUNE = {
  key: 1.55,
  fill: 0.28,
  rim: 0.95,
  bounce: 0.15,
  ambient: 0.055,
  exposure: 0.9,
  env: 0.36,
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
  key.position.set(4, 5, 5);
  const fill = new DirectionalLight(0xdfe6ff, TUNE.fill);
  fill.position.set(-5, -1.5, 4);
  const rim = new DirectionalLight(0xffffff, TUNE.rim);
  rim.position.set(-1.5, 3.5, -6);
  const bounce = new DirectionalLight(0xffe2c4, TUNE.bounce);
  bounce.position.set(0, -6, 2);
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
    targetRot.y = nx * 0.6;
    targetRot.x = ny * 0.4;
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

  function fitHead() {
    const box = new Box3().setFromObject(head);
    const size = box.getSize(new Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const fov = (camera.fov * Math.PI) / 180;
    const visibleH = 2 * Math.tan(fov / 2) * Math.abs(camera.position.z);
    const scale = (visibleH * 0.9) / maxDim;
    head.scale.setScalar(scale);
    const center = box.getCenter(new Vector3());
    head.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  }

  const b64 = window.__HEAD_GLB_BASE64;
  if (!b64) return;

  try {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    const arrayBuffer = bytes.buffer;

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    Promise.resolve(MeshoptDecoder.ready).then(() => loader.parse(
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
    ));
  } catch (err) {
    console.error('head3d base64 error', err);
  }
})();
