/** Runs only in the local capture browser. Uses the production assembly, not a second importer. */
import * as THREE from "three";
import { createSceneRenderer } from "../../client/src/lib/sceneRenderer";
import type { RenderFile, SceneManifest } from "../../shared/renderWorkspace";
import { ADAPTER_VERSION, type MaterialSnapshot, type MeshSnapshot, type SceneSnapshot, type TextureSnapshot } from "./contract";

const fail = (message: string): never => { throw new Error(`Unsupported Cycles conversion: ${message}`); };
const mapKeys = ["map", "emissiveMap", "roughnessMap", "metalnessMap", "normalMap", "bumpMap", "alphaMap", "aoMap",
  "clearcoatMap", "clearcoatRoughnessMap", "clearcoatNormalMap"];
function captureTexture(texture: THREE.Texture): TextureSnapshot {
  const t = texture as any;
  if (t.isCompressedTexture || t.isDataTexture || t.isCubeTexture || t.isVideoTexture) fail("non-image texture");
  if (![THREE.SRGBColorSpace, THREE.NoColorSpace].includes(texture.colorSpace as any)) fail("texture color space");
  if (texture.premultiplyAlpha || texture.mapping !== THREE.UVMapping) fail("texture mapping/premultiplied alpha");
  if (![0, 1, 2, 3].includes(texture.channel)) fail("texture UV channel");
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  if (!image?.width || !image.height) fail("missing texture pixels");
  const canvas = document.createElement("canvas");
  canvas.width = image.width; canvas.height = image.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0);
  if (texture.matrixAutoUpdate) texture.updateMatrix();
  return {
    id: texture.uuid, png: canvas.toDataURL("image/png").split(",")[1], width: image.width, height: image.height,
    colorSpace: texture.colorSpace, matrix: texture.matrix.toArray(), flipY: texture.flipY,
    wrapS: texture.wrapS, wrapT: texture.wrapT, channel: texture.channel,
  };
}
export function captureMaterial(material: THREE.Material, textures: Map<string, TextureSnapshot>): MaterialSnapshot {
  const m = material as any;
  if (!m.isMeshStandardMaterial && !m.isMeshPhongMaterial && !m.isMeshBasicMaterial) fail(`shader ${material.type}`);
  if (material.onBeforeCompile.toString() !== THREE.Material.prototype.onBeforeCompile.toString() ||
      !material.colorWrite || material.blending !== THREE.NormalBlending || !material.depthTest ||
      material.polygonOffset || material.clippingPlanes?.length || !material.visible ||
      material.alphaHash || material.alphaToCoverage) fail("custom shader/render state");
  if (m.aoMap) fail("ambient occlusion texture (no exact Cycles indirect-only equivalent)");
  for (const field of ["transmission", "thickness", "sheen", "iridescence", "anisotropy", "dispersion"]) {
    if (m[field]) fail(field);
  }
  if (m.isMeshPhysicalMaterial && (m.specularIntensity !== 1 || !m.specularColor.equals(new THREE.Color(1, 1, 1)) ||
      m.specularIntensityMap || m.specularColorMap)) fail("physical specular override");
  for (const [key, value] of Object.entries(m)) {
    if (value instanceof THREE.Texture && !mapKeys.includes(key)) fail(`texture slot ${key}`);
  }
  if (m.wireframe || m.normalMapType && m.normalMapType !== THREE.TangentSpaceNormalMap) fail("wireframe/object-space normals");
  if (m.isMeshPhongMaterial && (m.specular.r !== m.specular.g || m.specular.r !== m.specular.b)) fail("colored Phong specular");
  for (const key of ["normalMap", "clearcoatNormalMap"]) {
    const texture = m[key] as THREE.Texture | undefined;
    if (!texture) continue;
    if (texture.matrixAutoUpdate) texture.updateMatrix();
    const uv = texture.matrix.elements;
    if (Math.abs(uv[1]) > 1e-8 || Math.abs(uv[3]) > 1e-8 || uv[0] <= 0 || uv[4] <= 0) {
      fail(`rotated/reflected tangent-space ${key} UV transform`);
    }
  }
  const maps: Record<string, string> = {};
  for (const key of mapKeys) {
    const texture = m[key] as THREE.Texture | undefined;
    if (texture) {
      if (!textures.has(texture.uuid)) textures.set(texture.uuid, captureTexture(texture));
      maps[key] = texture.uuid;
    }
  }
  return {
    id: material.uuid, name: material.name, type: m.isMeshStandardMaterial ? "standard" : m.isMeshPhongMaterial ? "phong" : "basic",
    color: m.color.toArray(), emissive: m.emissive?.toArray() ?? [0, 0, 0], emissiveIntensity: m.emissiveIntensity ?? 1,
    roughness: m.roughness ?? .5, metalness: m.metalness ?? 0, shininess: m.shininess ?? 30, specular: m.specular?.r ?? .04,
    opacity: material.opacity, alphaTest: material.alphaTest, side: material.side, transparent: material.transparent,
    normalScale: m.normalScale?.toArray() ?? [1, 1], bumpScale: m.bumpScale ?? 1, aoIntensity: m.aoMapIntensity ?? 1,
    ior: m.ior ?? 1.5, clearcoat: m.clearcoat ?? 0, clearcoatRoughness: m.clearcoatRoughness ?? 0,
    clearcoatNormalScale: m.clearcoatNormalScale?.toArray() ?? [1, 1], vertexColors: m.vertexColors ?? false,
    flatShading: m.flatShading ?? false, maps,
  };
}
const attribute = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number[] => {
  const values: number[] = [];
  for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) values.push(a.getComponent(i, j));
  if (values.some(v => !Number.isFinite(v))) fail("non-finite mesh attributes");
  return values;
};
export async function assembleSnapshot(manifest: SceneManifest, files: RenderFile[]) {
  const canvas = document.createElement("canvas");
  canvas.style.width = "512px"; canvas.style.height = "512px";
  document.body.append(canvas);
  const state = await createSceneRenderer(canvas, manifest, files);
  try {
    state.scene.updateMatrixWorld(true);
    // OrbitControls must not define the captured camera, even by round-off.
    state.camera.position.set(...manifest.camera.position);
    state.camera.up.set(...manifest.camera.up);
    state.camera.lookAt(new THREE.Vector3(...manifest.camera.target));
    state.camera.updateMatrixWorld(true);
    const meshes: MeshSnapshot[] = [], materials = new Map<string, MaterialSnapshot>(), textures = new Map<string, TextureSnapshot>();
    const hierarchy: SceneSnapshot["hierarchy"] = [];
    const visit = (object: THREE.Object3D, path: string, parent: string | null, visible: boolean, instanceId: string | null) => {
      visible = visible && object.visible;
      instanceId = object.userData.assetId ?? instanceId;
      hierarchy.push({ path, parent, matrix: object.matrix.toArray(), matrixWorld: object.matrixWorld.toArray(), visible, type: object.type });
      const mesh = object as THREE.Mesh;
      if ((object as any).isSkinnedMesh || (object as any).isInstancedMesh || (object as any).isLine || (object as any).isPoints) fail(object.type);
      if ((object as THREE.Light).isLight && !(object instanceof THREE.HemisphereLight) && !(object instanceof THREE.DirectionalLight)) fail("imported light");
      if (mesh.isMesh) {
        const g = mesh.geometry;
        if (Object.keys(g.morphAttributes).length) fail("morph geometry");
        if (!g.getAttribute("position") || g.getAttribute("position").itemSize !== 3) fail("position layout");
        if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) fail("partial draw range");
        if (!g.getAttribute("normal")) g.computeVertexNormals();
        const indices = g.index ? attribute(g.index) : Array.from({ length: g.getAttribute("position").count }, (_, i) => i);
        if (indices.length % 3) fail("non-triangle mesh");
        const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const uvs: Record<string, number[]> = {};
        for (let i = 0; i < 4; i++) {
          const name = i === 0 ? "uv" : `uv${i}`;
          const a = g.getAttribute(name);
          if (a) { if (a.itemSize !== 2) fail("UV layout"); uvs[name] = attribute(a); }
        }
        for (const m of source) {
          if (g.getAttribute("tangent") && ((m as any).normalMap || (m as any).clearcoatNormalMap)) {
            fail("authored tangent attributes with normal maps (no untested tangent reconstruction)");
          }
          if (!materials.has(m.uuid)) materials.set(m.uuid, captureMaterial(m, textures));
          const captured = materials.get(m.uuid)!;
          for (const texId of Object.values(captured.maps)) {
            const channel = textures.get(texId)!.channel;
            if (!uvs[channel === 0 ? "uv" : `uv${channel}`]) fail(`texture has no matching UV attribute on ${mesh.name || path}`);
          }
        }
        const color = g.getAttribute("color");
        if (color && ![3, 4].includes(color.itemSize)) fail("vertex color layout");
        const groups = Array.isArray(mesh.material) ? g.groups.map(group => ({ start: group.start, count: group.count, materialIndex: group.materialIndex ?? 0 }))
          : [{ start: 0, count: indices.length, materialIndex: 0 }];
        // Reject holes/overlaps rather than drawing triangles the preview doesn't draw.
        const sorted = [...groups].sort((a, b) => a.start - b.start);
        let end = 0;
        for (const group of sorted) {
          if (group.start !== end || group.start % 3 || group.count % 3 || !source[group.materialIndex]) fail("material groups");
          end += group.count;
        }
        if (end !== indices.length) fail(`incomplete material groups on ${mesh.name || path}; preview triangles are not silently repaired`);
        meshes.push({
          path, name: mesh.name, instanceId, visible, matrixWorld: mesh.matrixWorld.toArray(),
          positions: attribute(g.getAttribute("position")), normals: attribute(g.getAttribute("normal")), indices,
          uvs, colors: color ? attribute(color) : null, colorSize: color?.itemSize ?? 0,
          groups, materials: source.map(m => m.uuid),
        });
      }
      object.children.forEach((child, i) => visit(child, `${path}/${i}`, path, visible, instanceId));
    };
    visit(state.scene, "scene", null, true, null);
    const bounds = new THREE.Box3().setFromObject(state.sourceRoot!);
    const sun = state.scene.children.find(child => child instanceof THREE.DirectionalLight) as THREE.DirectionalLight;
    const snapshot: SceneSnapshot = {
      version: 1, adapter: ADAPTER_VERSION, threeRevision: THREE.REVISION, manifest,
      meshes, materials: [...materials.values()], textures: [...textures.values()],
      cameraMatrixWorld: state.camera.matrixWorld.toArray(), sunTarget: sun.target.position.toArray(),
      sourceBounds: { min: bounds.min.toArray(), max: bounds.max.toArray() }, hierarchy,
    };
    if (!meshes.length) fail("empty scene");
    return snapshot;
  } finally { state.dispose(); canvas.remove(); }
}
(window as any).assembleSnapshot = assembleSnapshot;
