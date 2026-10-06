import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { RenderFile, SceneManifest } from "@shared/renderWorkspace";
import { METRES_PER_UNIT, RENDER_LIMITS } from "@shared/renderWorkspace";

export type SceneRendererState = {
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  sourceRoot: THREE.Object3D | null;
  objects: Map<string, THREE.Object3D>;
  setProjection: (aspect: number, orthoHeight: number, fov: number) => void;
  dispose: () => void;
};
export type SceneRenderCanvas = HTMLCanvasElement & {
  captureRender?: (camera: SceneManifest["camera"]) => Promise<Blob>;
};
export function captureScenePNG(state: SceneRendererState, approvedCamera: SceneManifest["camera"]): Promise<Blob> {
  const { renderer, camera, scene } = state;
  if ((camera instanceof THREE.PerspectiveCamera ? "perspective" : "orthographic") !== approvedCamera.type) {
    return Promise.reject(new Error("Camera projection is still loading. Wait before exporting."));
  }
  const size = renderer.getSize(new THREE.Vector2()), pixelRatio = renderer.getPixelRatio();
  const position = camera.position.clone(), quaternion = camera.quaternion.clone(), up = camera.up.clone();
  const projection = camera.projectionMatrix.clone(), inverse = camera.projectionMatrixInverse.clone();
  const width = Math.round(RENDER_LIMITS.exportLongEdge * Math.min(1, approvedCamera.aspect));
  const height = Math.round(RENDER_LIMITS.exportLongEdge * Math.min(1, 1 / approvedCamera.aspect));
  const enabled = state.controls.enabled;
  state.controls.enabled = false;
  try {
    camera.position.set(...approvedCamera.position); camera.up.set(...approvedCamera.up);
    camera.lookAt(new THREE.Vector3(...approvedCamera.target)); camera.updateMatrixWorld(true);
    renderer.setPixelRatio(1); renderer.setSize(width, height, false);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, width, height);
    renderer.clear(); renderer.render(scene, camera);
    // toBlob captures the current bitmap at invocation, before the next frame.
    return new Promise((resolve, reject) => renderer.domElement.toBlob(blob =>
      blob ? resolve(blob) : reject(new Error("Could not encode the 2048px scene render.")), "image/png"));
  } finally {
    camera.position.copy(position); camera.quaternion.copy(quaternion); camera.up.copy(up);
    camera.projectionMatrix.copy(projection); camera.projectionMatrixInverse.copy(inverse); camera.updateMatrixWorld(true);
    renderer.setPixelRatio(pixelRatio); renderer.setSize(size.x, size.y, false);
    state.controls.enabled = enabled;
  }
}

const toVector = (values: number[]) => new THREE.Vector3(values[0], values[1], values[2]);
const authorizedResource = (file: RenderFile, requested: string) => {
  if (new URL(requested, window.location.href).href === new URL(file.url, window.location.href).href) return requested;
  const normalized = decodeURIComponent(requested.split(/[?#]/)[0]).replaceAll("\\", "/");
  const entries = Object.entries(file.resources);
  const exactAuthorizedUrl = entries.find(([, url]) => {
    try { return new URL(url, window.location.href).href === new URL(requested, window.location.href).href; }
    catch { return url === requested; }
  });
  if (exactAuthorizedUrl) return exactAuthorizedUrl[1];
  if (/^(?:https?:)?\/\//i.test(normalized)) throw new Error("Model requested a texture URL that is not in its authorized resource manifest.");
  const relative = normalized.replace(/^\.\/+/, "").replace(/^\/+/, "");
  const fileBase = new URL(".", new URL(file.url, window.location.href)).href;
  const matches = entries.filter(([name]) => {
    const resourcePath = name.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
    try {
      return resourcePath === relative ||
        resourcePath.endsWith(`/${relative}`) ||
        new URL(resourcePath, fileBase).href === new URL(relative, fileBase).href;
    } catch { return false; }
  });
  if (matches.length !== 1) throw new Error(`Model references an unavailable or ambiguous texture resource: ${relative}`);
  return matches[0][1];
};

async function loadModel(file: RenderFile): Promise<THREE.Object3D> {
  if (file.format === "glb") {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(url => {
      if (url.startsWith("data:") || url.startsWith("blob:") || url === file.url) return url;
      return authorizedResource(file, url);
    });
    const loader = new GLTFLoader(manager);
    loader.setResourcePath(new URL(".", new URL(file.url, window.location.href)).href);
    const gltf = await loader.loadAsync(file.url);
    return gltf.scene;
  }
  const resources = Object.values(file.resources);
  const mtlUrl = resources.find(url => /\.mtl(?:$|[?#])/i.test(url));
  let materials;
  if (mtlUrl) {
    const response = await fetch(mtlUrl, { credentials: "include" });
    if (!response.ok) throw new Error("The authorized material library could not be loaded.");
    const text = await response.text();
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(url => authorizedResource(file, url));
    materials = new MTLLoader(manager).parse(text, "");
    const hasTextures = Object.values(materials.materialsInfo).some(info => Object.keys(info).some(key => key.toLowerCase().startsWith("map_")));
    if (hasTextures) {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Timed out while loading authorized OBJ textures.")), 30000);
        manager.onLoad = () => { window.clearTimeout(timeout); resolve(); };
        manager.onError = url => { window.clearTimeout(timeout); reject(new Error(`An authorized OBJ texture failed to load: ${url}`)); };
        materials!.preload();
      });
    } else materials.preload();
  }
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => authorizedResource(file, url));
  const objResponse = await fetch(file.url, { credentials: "include" });
  if (!objResponse.ok) throw new Error("The model file could not be loaded.");
  const object = new OBJLoader(manager).parse(await objResponse.text());
  if (materials) object.traverse(child => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      const sourceMaterial = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
       mesh.material = sourceMaterial.map(material => {
         const loaded = materials!.create(material.name);
         if (!loaded) throw new Error(`OBJ material "${material.name}" is missing from its authorized MTL library.`);
         return loaded;
       });
      if (!Array.isArray(mesh.material)) mesh.material = mesh.material[0];
    }
  });
  return object;
}

function countTriangles(root: THREE.Object3D) {
  let triangles = 0;
  root.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    triangles += geometry.index ? geometry.index.count / 3 : position.count / 3;
  });
  return triangles;
}

function disposeSceneResources(scene: THREE.Scene, additionalRoots: THREE.Object3D[] = [], additionalTextures: THREE.Texture[] = []) {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  for (const root of [scene, ...additionalRoots]) root.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) geometries.add(mesh.geometry);
    for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  additionalTextures.forEach(texture => textures.add(texture));
  const bitmaps = new Set<ImageBitmap>();
  textures.forEach(texture => {
    const image = texture.source?.data ?? texture.image;
    if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) bitmaps.add(image);
    texture.dispose();
  });
  materials.forEach(material => material.dispose());
  geometries.forEach(geometry => geometry.dispose());
  bitmaps.forEach(bitmap => bitmap.close());
}

export async function createSceneRenderer(canvas: HTMLCanvasElement, manifest: SceneManifest, files: RenderFile[]) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(manifest.lighting.background);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = manifest.lighting.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(manifest.lighting.background, 1);
  const camera = manifest.camera.type === "perspective"
    ? new THREE.PerspectiveCamera(manifest.camera.fov, manifest.camera.aspect, 0.01, 100000)
    : new THREE.OrthographicCamera(-manifest.camera.orthoHeight * manifest.camera.aspect / 2, manifest.camera.orthoHeight * manifest.camera.aspect / 2, manifest.camera.orthoHeight / 2, -manifest.camera.orthoHeight / 2, 0.01, 100000);
  camera.position.copy(toVector(manifest.camera.position));
  camera.up.copy(toVector(manifest.camera.up));
  camera.lookAt(toVector(manifest.camera.target));
  scene.add(new THREE.HemisphereLight(0xf2f0e9, 0x67665e, manifest.lighting.ambient));
  const sun = new THREE.DirectionalLight(0xfff5e6, manifest.lighting.sunIntensity);
  sun.position.copy(toVector(manifest.lighting.sunPosition));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // Large coplanar room surfaces must not develop self-shadow stripes.
  sun.shadow.bias = -.0001;
  sun.shadow.normalBias = .01;
  scene.add(sun);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(toVector(manifest.camera.target));
  controls.update();
  const objects = new Map<string, THREE.Object3D>();
  const loadedProducts = new Map<string, THREE.Object3D>();
  const productTriangles = new Map<string, number>();
  const loadedArt = new Map<string, THREE.Texture>();
  let sourceRoot: THREE.Object3D | null = null;
  let totalTriangles = 0;
  try {
    const distinctFiles = new Set(manifest.assets.map(asset => asset.fileId));
    if (distinctFiles.size > RENDER_LIMITS.distinctAssets) throw new Error(`Scene budget exceeded: at most ${RENDER_LIMITS.distinctAssets} distinct asset files.`);
    if (manifest.assets.length > RENDER_LIMITS.instances) throw new Error(`Scene budget exceeded: at most ${RENDER_LIMITS.instances} asset instances.`);
    const sourceFile = files.find(file => file.id === manifest.sourceFileId);
    if (!sourceFile) throw new Error("The source model file is missing from this saved scene.");
    sourceRoot = await loadModel(sourceFile);
    sourceRoot.scale.setScalar(METRES_PER_UNIT[manifest.sourceUnits]);
    if (manifest.sourceUpAxis === "z") sourceRoot.rotation.x = -Math.PI / 2;
    sourceRoot.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.structural = true; }
    });
    totalTriangles += countTriangles(sourceRoot);
    scene.add(sourceRoot);
    sourceRoot.updateMatrixWorld(true);
    const roomBounds = new THREE.Box3().setFromObject(sourceRoot);
    const roomCenter = roomBounds.getCenter(new THREE.Vector3());
    const shadowExtent = Math.max(5, roomBounds.getSize(new THREE.Vector3()).length());
    sun.target.position.copy(roomCenter);
    scene.add(sun.target);
    sun.shadow.camera.left = -shadowExtent;
    sun.shadow.camera.right = shadowExtent;
    sun.shadow.camera.top = shadowExtent;
    sun.shadow.camera.bottom = -shadowExtent;
    sun.shadow.camera.far = Math.max(50, shadowExtent * 4);
    sun.shadow.camera.updateProjectionMatrix();
    for (const asset of manifest.assets) {
      const file = files.find(item => item.id === asset.fileId);
      if (!file) throw new Error(`File missing for ${asset.name}.`);
      let object: THREE.Object3D;
      if (asset.kind === "artwork") {
        totalTriangles += 2;
        let texture = loadedArt.get(file.id);
        if (!texture) {
          texture = await new THREE.TextureLoader().loadAsync(file.url);
          loadedArt.set(file.id, texture);
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        const image = texture.image as { width?: number; height?: number };
        const actualAspect = (image.width || 0) / (image.height || 1);
        if (actualAspect && Math.abs(actualAspect - asset.widthMeters! / asset.heightMeters!) > Math.max(.001, actualAspect * .005)) {
          texture.dispose();
          throw new Error(`${asset.name} dimensions do not match the original image ratio. Artwork was not stretched.`);
        }
        const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .85, side: THREE.DoubleSide });
        object = new THREE.Mesh(new THREE.PlaneGeometry(asset.widthMeters!, asset.heightMeters!), material);
        object.userData.ownedTexture = true;
      } else {
        let model = loadedProducts.get(file.id);
        if (!model) {
          model = await loadModel(file);
          loadedProducts.set(file.id, model);
          productTriangles.set(file.id, countTriangles(model));
        }
        totalTriangles += productTriangles.get(file.id) || 0;
        object = model.clone(true);
      }
      if (asset.material && asset.kind === "model") {
        let overrideTexture: THREE.Texture | undefined;
        if (asset.material.textureFileId) {
          const textureFile = files.find(item => item.id === asset.material!.textureFileId);
          if (!textureFile) throw new Error(`Material texture for ${asset.name} is missing.`);
          overrideTexture = loadedArt.get(textureFile.id);
          if (!overrideTexture) {
            overrideTexture = await new THREE.TextureLoader().loadAsync(textureFile.url);
            loadedArt.set(textureFile.id, overrideTexture);
          }
          overrideTexture.wrapS = overrideTexture.wrapT = THREE.RepeatWrapping;
          overrideTexture.repeat.set(1 / (asset.material.repeatMeters || 1), 1 / (asset.material.repeatMeters || 1));
        }
        object.traverse(child => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh || mesh.userData.structural) return;
          const apply = (material: THREE.Material) => {
            if (!(material instanceof THREE.MeshStandardMaterial) && !(material instanceof THREE.MeshPhongMaterial)) return material;
            const copy = material instanceof THREE.MeshStandardMaterial ? material.clone() : new THREE.MeshStandardMaterial({
              color: material.color,
              map: material.map,
              alphaMap: material.alphaMap,
              emissive: material.emissive,
              emissiveMap: material.emissiveMap,
              transparent: material.transparent,
              opacity: material.opacity,
              side: material.side,
            });
            copy.color.set(asset.material!.color);
            copy.roughness = asset.material!.roughness;
            copy.metalness = asset.material!.metalness;
            if (overrideTexture) copy.map = overrideTexture;
            return copy;
          };
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map(apply) : apply(mesh.material);
        });
      }
      const holder = new THREE.Group();
      holder.name = asset.name;
      holder.position.copy(toVector(asset.position));
      holder.rotation.set(...asset.rotation.map(v => THREE.MathUtils.degToRad(v)) as [number, number, number]);
      holder.scale.setScalar(asset.scale * METRES_PER_UNIT[asset.units]);
      holder.visible = asset.visible;
      object.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
      });
      holder.add(object);
      holder.userData.assetId = asset.id;
      holder.updateWorldMatrix(true, true);
      const physicalSize = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
      holder.userData.dimensionsMeters = [physicalSize.x, physicalSize.y, physicalSize.z] as [number, number, number];
      objects.set(asset.id, holder);
      scene.add(holder);
    }
    const fileById = new Map(files.map(file => [file.id, file]));
    const texturePixels = (fileById.get(manifest.sourceFileId)?.texturePixels || 0) + manifest.assets.reduce((sum, asset) =>
      sum + (fileById.get(asset.fileId)?.texturePixels || 0) + (asset.material?.textureFileId ? fileById.get(asset.material.textureFileId)?.texturePixels || 0 : 0), 0);
    if (totalTriangles > RENDER_LIMITS.triangles) throw new Error(`Scene budget exceeded: ${totalTriangles.toLocaleString()} triangles exceeds ${RENDER_LIMITS.triangles.toLocaleString()}.`);
    if (texturePixels > RENDER_LIMITS.texturePixels) throw new Error(`Scene budget exceeded: ${texturePixels.toLocaleString()} texture pixels exceeds ${RENDER_LIMITS.texturePixels.toLocaleString()}.`);
    let frame = 0;
    let viewAspect = manifest.camera.aspect;
    let viewOrthoHeight = manifest.camera.orthoHeight;
    const resize = () => {
      const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
      renderer.setSize(width, height, false);
      if (camera instanceof THREE.PerspectiveCamera) camera.aspect = viewAspect;
      if (camera instanceof THREE.OrthographicCamera) {
        const aspect = viewAspect, half = viewOrthoHeight / 2;
        camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half;
      }
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    const render = () => {
      frame = requestAnimationFrame(render);
      const viewportWidth = Math.max(1, canvas.clientWidth), viewportHeight = Math.max(1, canvas.clientHeight);
      const bufferAspect = viewportWidth / viewportHeight;
      const aspect = viewAspect;
      const width = bufferAspect > aspect ? viewportHeight * aspect : viewportWidth;
      const height = bufferAspect > aspect ? viewportHeight : viewportWidth / aspect;
      const x = (viewportWidth - width) / 2, y = (viewportHeight - height) / 2;
      renderer.setScissorTest(false);
      renderer.clear(true, true, true);
      renderer.setScissorTest(true);
      renderer.setViewport(x, y, width, height);
      renderer.setScissor(x, y, width, height);
      renderer.render(scene, camera);
    };
    render();
    return {
      scene, camera, renderer, controls, sourceRoot, objects,
      setProjection: (aspect: number, orthoHeight: number, fov: number) => {
        viewAspect = aspect; viewOrthoHeight = orthoHeight;
        if (camera instanceof THREE.PerspectiveCamera) { camera.aspect = aspect; camera.fov = fov; }
        if (camera instanceof THREE.OrthographicCamera) {
          const half = orthoHeight / 2;
          camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half;
        }
        camera.updateProjectionMatrix();
      },
      dispose: () => {
        cancelAnimationFrame(frame); observer.disconnect(); controls.dispose();
        disposeSceneResources(scene, Array.from(loadedProducts.values()), Array.from(loadedArt.values()));
        renderer.dispose();
      },
    } satisfies SceneRendererState;
  } catch (error) {
    disposeSceneResources(scene, Array.from(loadedProducts.values()), Array.from(loadedArt.values()));
    controls.dispose(); renderer.dispose();
    throw error;
  }
}
