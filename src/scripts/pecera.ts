import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const DIAMETER = 30;
const OUTER_RADIUS = DIAMETER / 2;
const WALL = 0.9;
const INNER_RADIUS = OUTER_RADIUS - WALL;
const OPENING_POLAR = THREE.MathUtils.degToRad(38);
const FISH_RADIUS = 2.15;
const RIM_FILLET_SEGS = 14;

type ThemeColors = {
  fish: THREE.Color;
};

type PeceraHandle = {
  dispose: () => void;
};

let active: PeceraHandle | null = null;

function readCssColor(name: string, fallback: string): THREE.Color {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return new THREE.Color(value || fallback);
}

function readThemeColors(): ThemeColors {
  const accent = readCssColor("--accent", "#073b4c");
  const title = readCssColor("--title", "#0a0908");
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";

  return {
    fish: isDark ? title.clone() : accent.clone(),
  };
}

function spherePoint(radius: number, theta: number): THREE.Vector2 {
  return new THREE.Vector2(radius * Math.sin(theta), radius * Math.cos(theta));
}

function appendArc(
  points: THREE.Vector2[],
  radius: number,
  thetaStart: number,
  thetaEnd: number,
  segments: number
): void {
  for (let i = 0; i <= segments; i += 1) {
    const theta = thetaStart + ((thetaEnd - thetaStart) * i) / segments;
    points.push(spherePoint(radius, theta));
  }
}

function appendRimFillet(
  points: THREE.Vector2[],
  innerRadius: number,
  outerRadius: number,
  alpha: number,
  fromOuter: boolean,
  bulgeSign: 1 | -1
): void {
  const inner = spherePoint(innerRadius, alpha);
  const outer = spherePoint(outerRadius, alpha);
  const center = inner.clone().add(outer).multiplyScalar(0.5);
  const radial = new THREE.Vector2(Math.sin(alpha), Math.cos(alpha));
  const bulge = new THREE.Vector2(
    -Math.cos(alpha) * bulgeSign,
    Math.sin(alpha) * bulgeSign
  );
  const half = (outerRadius - innerRadius) / 2;

  for (let i = 1; i <= RIM_FILLET_SEGS; i += 1) {
    const phi = fromOuter
      ? Math.PI * (1 - i / RIM_FILLET_SEGS)
      : Math.PI * (i / RIM_FILLET_SEGS);
    points.push(
      center
        .clone()
        .addScaledVector(radial, -Math.cos(phi) * half)
        .addScaledVector(bulge, Math.sin(phi) * half)
    );
  }
}

function createShellGeometry(): THREE.LatheGeometry {
  const points: THREE.Vector2[] = [];
  appendArc(points, INNER_RADIUS, OPENING_POLAR, Math.PI, 96);
  appendArc(points, OUTER_RADIUS, Math.PI, OPENING_POLAR, 96);
  appendRimFillet(points, INNER_RADIUS, OUTER_RADIUS, OPENING_POLAR, true, 1);
  return new THREE.LatheGeometry(points, 160);
}

function swimPosition(time: number, target: THREE.Vector3): THREE.Vector3 {
  const orbit = 5.6;
  const yMin = -INNER_RADIUS + FISH_RADIUS + 0.7;
  const rimY = INNER_RADIUS * Math.cos(OPENING_POLAR);
  const yMax = rimY - FISH_RADIUS - 0.55;
  const yMid = (yMin + yMax) / 2;
  const yAmp = Math.min(1.8, (yMax - yMin) / 2 - 0.15);

  target.set(
    Math.cos(time * 0.42) * orbit,
    yMid + Math.sin(time * 0.85) * yAmp + Math.sin(time * 0.31) * 0.35,
    Math.sin(time * 0.42) * orbit
  );

  const maxRadius = INNER_RADIUS - FISH_RADIUS - 0.35;
  const radius = target.length();
  if (radius > maxRadius) {
    target.multiplyScalar(maxRadius / radius);
  }
  target.y = THREE.MathUtils.clamp(target.y, yMin, yMax);
  return target;
}

function applyTheme(
  renderer: THREE.WebGLRenderer,
  fish: THREE.MeshStandardMaterial
): void {
  const colors = readThemeColors();
  fish.color.copy(colors.fish);
  renderer.setClearColor(readCssColor("--background", "#121212"), 1);
}

export function mountPecera(canvas: HTMLCanvasElement): PeceraHandle {
  active?.dispose();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  camera.position.set(26, 12, 46);
  camera.lookAt(0, 0, 0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.28;

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.012,
    metalness: 0,
    transmission: 0.98,
    thickness: WALL,
    ior: 1.5,
    transparent: true,
    opacity: 1,
    attenuationColor: new THREE.Color("#d7e4e6"),
    attenuationDistance: 22,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    depthWrite: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const fishMaterial = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0,
  });

  applyTheme(renderer, fishMaterial);

  const bowl = new THREE.Mesh(createShellGeometry(), glassMaterial);
  bowl.renderOrder = 2;

  const fish = new THREE.Mesh(
    new THREE.SphereGeometry(FISH_RADIUS, 32, 24),
    fishMaterial
  );
  fish.renderOrder = 1;
  const fishPos = new THREE.Vector3();
  swimPosition(0, fishPos);
  fish.position.copy(fishPos);

  scene.add(bowl, fish);
  scene.add(new THREE.AmbientLight(0xffffff, 0.42));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(18, 24, 16);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.4);
  fill.position.set(-16, 6, -12);
  scene.add(fill);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.minPolarAngle = 0.18;
  controls.maxPolarAngle = Math.PI - 0.18;
  controls.target.set(0, 0, 0);
  controls.update();

  const resize = () => {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);

  const themeObserver = new MutationObserver(() => {
    applyTheme(renderer, fishMaterial);
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  const timer = new THREE.Timer();
  timer.connect(document);
  let frame = 0;
  let disposed = false;

  const tick = (timestamp: number) => {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    timer.update(timestamp);
    const time = timer.getElapsed();
    swimPosition(time, fishPos);
    fish.position.copy(fishPos);
    controls.update();
    renderer.render(scene, camera);
  };
  frame = requestAnimationFrame(tick);

  const handle: PeceraHandle = {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      timer.dispose();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      controls.dispose();
      bowl.geometry.dispose();
      fish.geometry.dispose();
      glassMaterial.dispose();
      fishMaterial.dispose();
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (active === handle) active = null;
    },
  };

  active = handle;
  return handle;
}

export function unmountPecera(): void {
  active?.dispose();
}
