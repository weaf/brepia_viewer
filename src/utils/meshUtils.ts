import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three-stdlib';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Mesh } from '@shared/types';
import { buildColoredGroupFromOff } from './coloredOffMesh';

const INSPECTION_VIEWS = [
  { name: 'ISO', direction: new THREE.Vector3(1, 1, 1) },
  { name: 'FRONT', direction: new THREE.Vector3(0, 0, 1) },
  { name: 'BACK', direction: new THREE.Vector3(0, 0, -1) },
  { name: 'LEFT', direction: new THREE.Vector3(-1, 0, 0) },
  { name: 'RIGHT', direction: new THREE.Vector3(1, 0, 0) },
  { name: 'TOP', direction: new THREE.Vector3(0, 1, 0) },
  { name: 'BOTTOM', direction: new THREE.Vector3(0, -1, 0) },
] as const;

function createPreviewRenderer(size: number) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(size, size);
  renderer.toneMapping = THREE.NoToneMapping;
  // Exactly `size` device pixels: the previous devicePixelRatio
  // multiplier rendered gallery thumbnails at 2-3x their nominal size
  // on retina/phone screens, which made every image slower to encode,
  // store and decode for no visible gain at card size.
  renderer.setPixelRatio(1);
  // Transparent backdrop: the card surface behind the image owns the
  // background, so thumbnails follow the active theme instead of
  // baking in a fixed gray rectangle.
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

function frameScene(scene: THREE.Scene) {
  const box = new THREE.Box3().setFromObject(scene);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);

  // Use the bounding-box diagonal both as the ortho half-extent (with light
  // padding) and as the camera's stand-off distance from `center`. Ortho has
  // no foreshortening, so distance only needs to keep the model inside the
  // near/far planes.
  const diagonal =
    Math.sqrt(size.x * size.x + size.y * size.y + size.z * size.z) || 1;
  const halfExtent = (diagonal / 2) * 1.1;
  return { center, diagonal, halfExtent };
}

function createPreviewCamera(halfExtent: number, diagonal: number) {
  // Orthographic gives the clean technical-drawing look you want for previews:
  // parallel edges stay parallel, scale comparison reads correctly across
  // different artifacts.
  return new THREE.OrthographicCamera(
    -halfExtent,
    halfExtent,
    halfExtent,
    -halfExtent,
    0.1,
    diagonal * 10,
  );
}

function createPreviewScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const renderScene = new THREE.Scene();
  renderScene.environment = pmremGenerator.fromScene(
    new RoomEnvironment(),
    0.04,
  ).texture;

  const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
  directionalLight.position.set(1, 1, 1);
  renderScene.add(directionalLight);

  renderScene.add(scene);
  return { renderScene, pmremGenerator };
}

function renderView({
  camera,
  center,
  diagonal,
  direction,
}: {
  camera: THREE.OrthographicCamera;
  center: THREE.Vector3;
  diagonal: number;
  direction: THREE.Vector3;
}) {
  camera.position.copy(center).add(
    direction
      .clone()
      .normalize()
      .multiplyScalar(diagonal * 2),
  );
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

// Render any prebuilt THREE.Scene to a 1000×1000 PNG data URL using the same
// camera framing (top-right-front isometric), HDR environment, and lighting
// that both `generatePreview` and `generateColoredPreview` rely on.
function renderSceneToDataUrl(scene: THREE.Scene, size = 1000): string {
  const { center, diagonal, halfExtent } = frameScene(scene);
  const renderer = createPreviewRenderer(size);
  const camera = createPreviewCamera(halfExtent, diagonal);
  const { renderScene, pmremGenerator } = createPreviewScene(renderer, scene);

  // Top-right-front isometric framing — matches the live viewer's gizmo TFR
  // corner instead of staring straight down +Z, which on a Z-up OpenSCAD
  // STL/OFF produced a flat top-down view.
  renderView({
    camera,
    center,
    diagonal,
    direction: INSPECTION_VIEWS[0].direction,
  });

  renderer.render(renderScene, camera);
  // WebP where the browser encodes it (much smaller than PNG for a
  // shaded model); browsers without WebP encoding return PNG instead.
  const image = renderer.domElement.toDataURL('image/webp', 0.85);

  pmremGenerator.dispose();
  renderer.dispose();
  return image;
}

export const generatePreview = async (
  mesh: Blob,
  fileType: Mesh['fileType'] = 'glb',
  size = 1000,
) => {
  const arrayBuffer = await mesh.arrayBuffer();

  let scene: THREE.Scene;

  if (fileType === 'stl') {
    // Handle STL files
    const loader = new STLLoader();
    const geometry = loader.parse(arrayBuffer);

    // OpenSCAD emits Z-up STLs. Bake the same -π/2 X rotation the live viewer
    // applies so the camera framing below sees a Y-up model and the brand
    // color reads as the author would on screen.
    geometry.rotateX(-Math.PI / 2);
    geometry.center();
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({
      color: 0x00a6ff,
      metalness: 0.6,
      roughness: 0.3,
      envMapIntensity: 0.3,
    });
    const mesh = new THREE.Mesh(geometry, material);

    // Create scene and add the mesh
    scene = new THREE.Scene();
    scene.add(mesh);
  } else if (fileType === 'obj') {
    // Handle OBJ files
    const loader = new OBJLoader();
    const objText = new TextDecoder().decode(arrayBuffer);
    const objGroup = loader.parse(objText);

    // Create scene and add the OBJ group
    scene = new THREE.Scene();
    scene.add(objGroup);
  } else {
    // Handle GLB files (original logic)
    const loader = new GLTFLoader();
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      loader.parse(arrayBuffer, '', resolve, reject);
    });

    scene = new THREE.Scene();
    scene.add(gltf.scene);
  }

  return renderSceneToDataUrl(scene, size);
};

// Render an OpenSCAD OFF file (which carries per-face color() data) to a PNG
// data URL using the same camera/lighting as `generatePreview`. Faces without
// an explicit color fall back to `fallbackColor` (a packed 0xRRGGBB number).
// Returns null if the OFF parses to zero usable faces so the caller can fall
// back to the STL render path.
export const generateColoredPreview = async (
  off: Blob,
  fallbackColor: number = 0x00a6ff,
  size = 1000,
): Promise<string | null> => {
  const text = await off.text();
  const group = buildColoredGroupFromOff(text, fallbackColor);
  if (!group) return null;

  // OpenSCAD coordinates are Z-up; match the live viewer's parent-group
  // rotation so the iso camera frames the model the same way.
  const rotated = new THREE.Group();
  rotated.rotation.x = -Math.PI / 2;

  // Center the colored group at the origin (its meshes sit at raw OpenSCAD
  // coordinates) so the iso framing math centers correctly after rotation.
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    group.position.sub(center);
  }
  rotated.add(group);

  const scene = new THREE.Scene();
  scene.add(rotated);

  return renderSceneToDataUrl(scene, size);
};

