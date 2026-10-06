import { camerasEquivalent } from "@shared/renderWorkspace";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { RenderFile, SceneManifest } from "@shared/renderWorkspace";
import { METRES_PER_UNIT } from "@shared/renderWorkspace";
import { createSceneRenderer, captureScenePNG, type SceneRenderCanvas, type SceneRendererState } from "@/lib/sceneRenderer";

export type ImportedCamera = {
  name: string;
  type: "perspective" | "orthographic";
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
  orthoHeight: number;
  aspect: number;
};

type Props = {
  manifest: SceneManifest;
  files: RenderFile[];
  picking: boolean;
  measurementPoints: [number, number, number][];
  onPick: (point: [number, number, number]) => void;
  onCamera: (camera: SceneManifest["camera"]) => void;
  onDimensions: (dimensions: Record<string, [number, number, number]>) => void;
  onImportedCameras: (cameras: ImportedCamera[]) => void;
  onRetry: () => void;
  onError: (message: string) => void;
};

function readDimensions(state: SceneRendererState) {
  const result: Record<string, [number, number, number]> = Object.fromEntries(Array.from(state.objects.entries()).map(([id, object]) => [id, object.userData.dimensionsMeters as [number, number, number]]));
  if (state.sourceRoot) {
    state.sourceRoot.updateWorldMatrix(true, true);
    const size = new THREE.Box3().setFromObject(state.sourceRoot).getSize(new THREE.Vector3());
    result.source = [size.x, size.y, size.z];
  }
  return result;
}

export function SceneViewport({ manifest, files, picking, measurementPoints, onPick, onCamera, onDimensions, onImportedCameras, onRetry, onError }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<SceneRendererState | null>(null);
  const manifestRef = useRef(manifest);
  manifestRef.current = manifest;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const renderAssetSignature = JSON.stringify(manifest.assets.map(asset => ({
    id: asset.id, fileId: asset.fileId, kind: asset.kind,
    widthMeters: asset.widthMeters, heightMeters: asset.heightMeters, material: asset.material,
  })));
  const usedFileIds = new Set([manifest.sourceFileId, ...manifest.assets.flatMap(asset =>
    [asset.fileId, ...(asset.material?.textureFileId ? [asset.material.textureFileId] : [])])]);
  const fileSignature = JSON.stringify(files.filter(file => usedFileIds.has(file.id)).map(file =>
    ({ id: file.id, url: file.url, resources: file.resources })));
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setLoading(true); setError("");
    void createSceneRenderer(canvas, manifest, files).then(state => {
      if (cancelled) { state.dispose(); return; }
      stateRef.current = state;
      const current = manifestRef.current;
      state.setProjection(current.camera.aspect, current.camera.orthoHeight, current.camera.fov);
      state.camera.position.set(...current.camera.position);
      state.camera.up.set(...current.camera.up);
      state.camera.lookAt(...current.camera.target);
      state.controls.target.set(...current.camera.target);
      state.controls.update();
      onDimensions(readDimensions(state));
      const cameras: ImportedCamera[] = [];
      state.sourceRoot?.traverse(object => {
        if (!(object instanceof THREE.Camera)) return;
        object.updateWorldMatrix(true, false);
        const position = object.getWorldPosition(new THREE.Vector3());
        const direction = object.getWorldDirection(new THREE.Vector3());
        const target = position.clone().add(direction.multiplyScalar(5));
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(object.getWorldQuaternion(new THREE.Quaternion())).normalize();
        const perspective = object instanceof THREE.PerspectiveCamera;
        const orthographic = object instanceof THREE.OrthographicCamera;
        if (!perspective && !orthographic) return;
        cameras.push({
          name: object.name || `Camera ${cameras.length + 1}`,
          type: perspective ? "perspective" : "orthographic",
          position: position.toArray() as [number, number, number],
          target: target.toArray() as [number, number, number],
          up: up.toArray() as [number, number, number],
          fov: perspective ? object.fov : current.camera.fov,
          orthoHeight: orthographic ? (object.top - object.bottom) / object.zoom : current.camera.orthoHeight,
          aspect: perspective ? object.aspect : current.camera.aspect,
        });
      });
      onImportedCameras(cameras);
      (canvas as SceneRenderCanvas).captureRender = approvedCamera => captureScenePNG(state, approvedCamera);
      const saveCamera = () => {
        const camera = state.camera;
        const target = state.controls.target;
        const previous = manifestRef.current.camera;
        const next: SceneManifest["camera"] = {
          ...previous,
          type: camera instanceof THREE.OrthographicCamera ? "orthographic" : "perspective",
          position: [camera.position.x, camera.position.y, camera.position.z],
          target: [target.x, target.y, target.z],
          up: [camera.up.x, camera.up.y, camera.up.z],
          fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : previous.fov,
          orthoHeight: camera instanceof THREE.OrthographicCamera ? camera.top - camera.bottom : previous.orthoHeight,
          aspect: camera instanceof THREE.PerspectiveCamera ? camera.aspect : previous.aspect,
        };
        if (!camerasEquivalent(previous, next)) onCamera(next);
      };
      state.controls.addEventListener("change", () => {
        saveCamera();
      });
      saveCamera();
      setLoading(false);
    }).catch(cause => {
      if (cancelled) return;
      const message = cause instanceof Error ? cause.message : "The scene could not be rendered.";
      setError(message); onError(message); setLoading(false);
    });
    return () => { cancelled = true; delete (canvas as SceneRenderCanvas).captureRender; stateRef.current?.dispose(); stateRef.current = null; };
  }, [manifest.sourceFileId, manifest.sourceUnits, manifest.sourceUpAxis, manifest.camera.type, fileSignature, renderAssetSignature]);

  useEffect(() => {
    stateRef.current?.setProjection(manifest.camera.aspect, manifest.camera.orthoHeight, manifest.camera.fov);
  }, [manifest.camera.fov, manifest.camera.orthoHeight, manifest.camera.aspect]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    const [px, py, pz] = manifest.camera.position;
    const [tx, ty, tz] = manifest.camera.target;
    const [ux, uy, uz] = manifest.camera.up;
    const changed = state.camera.position.distanceToSquared(new THREE.Vector3(px, py, pz)) > 1e-10 ||
      state.controls.target.distanceToSquared(new THREE.Vector3(tx, ty, tz)) > 1e-10 ||
      state.camera.up.distanceToSquared(new THREE.Vector3(ux, uy, uz)) > 1e-10;
    if (!changed) return;
    state.camera.position.set(px, py, pz);
    state.camera.up.set(ux, uy, uz);
    state.camera.lookAt(tx, ty, tz);
    state.controls.target.set(tx, ty, tz);
    state.controls.update();
  }, [
    manifest.camera.position[0], manifest.camera.position[1], manifest.camera.position[2],
    manifest.camera.target[0], manifest.camera.target[1], manifest.camera.target[2],
    manifest.camera.up[0], manifest.camera.up[1], manifest.camera.up[2],
  ]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    state.scene.background = new THREE.Color(manifest.lighting.background);
    state.renderer.setClearColor(manifest.lighting.background, 1);
    state.renderer.toneMappingExposure = manifest.lighting.exposure;
    state.scene.traverse(object => {
      if (object instanceof THREE.HemisphereLight) object.intensity = manifest.lighting.ambient;
      if (object instanceof THREE.DirectionalLight) {
        object.intensity = manifest.lighting.sunIntensity;
        object.position.set(...manifest.lighting.sunPosition);
      }
    });
  }, [manifest.lighting]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state || !manifest.assets.length) return;
    manifest.assets.forEach(asset => {
      const object = state.objects.get(asset.id);
      if (!object) return;
      object.position.set(...asset.position);
      object.rotation.set(...asset.rotation.map(value => THREE.MathUtils.degToRad(value)) as [number, number, number]);
      object.scale.setScalar(asset.scale * METRES_PER_UNIT[asset.units]);
      object.visible = asset.visible;
      object.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !asset.material) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach(material => {
          if (!(material instanceof THREE.MeshStandardMaterial)) return;
          material.color.set(asset.material!.color);
          material.roughness = asset.material!.roughness;
          material.metalness = asset.material!.metalness;
          if (material.map && asset.material!.textureFileId) {
            material.map.wrapS = material.map.wrapT = THREE.RepeatWrapping;
            material.map.repeat.set(1 / (asset.material!.repeatMeters || 1), 1 / (asset.material!.repeatMeters || 1));
            material.map.needsUpdate = true;
          }
        });
      });
    });
    onDimensions(readDimensions(state));
  }, [manifest.assets]);

  useEffect(() => {
    const scene = stateRef.current?.scene;
    if (!scene) return;
    const overlay = new THREE.Group();
    overlay.name = "measurement-overlays";
    const addPoint = (point: [number, number, number], color: number) => {
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(.025, 12, 10),
        new THREE.MeshBasicMaterial({ color, depthTest: false }),
      );
      marker.position.set(...point); marker.renderOrder = 20; overlay.add(marker);
    };
    manifest.measurements.forEach(measurement => {
      const start = new THREE.Vector3(...measurement.start), end = new THREE.Vector3(...measurement.end);
      addPoint(measurement.start, 0x9d442e); addPoint(measurement.end, 0x9d442e);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), new THREE.LineBasicMaterial({ color: 0x9d442e, depthTest: false }));
      line.renderOrder = 19; overlay.add(line);
    });
    measurementPoints.forEach(point => addPoint(point, 0x43806b));
    scene.add(overlay);
    return () => {
      scene.remove(overlay);
      overlay.traverse(child => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach(item => item.dispose()); else material?.dispose();
      });
    };
  }, [manifest.measurements, measurementPoints]);

  const pick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!picking || !stateRef.current?.sourceRoot) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, stateRef.current.camera);
    const intersections = raycaster.intersectObject(stateRef.current.sourceRoot, true);
    const first = intersections.find(hit => hit.object.userData.structural);
    if (first) onPick([first.point.x, first.point.y, first.point.z]);
  };

  return <div className="relative min-h-[420px] h-[min(68vh,760px)] overflow-hidden rounded-xl border border-[#d5d1c7] bg-[#e9e6df]">
    <canvas ref={canvasRef} onClick={pick} className={`h-full w-full ${picking ? "cursor-crosshair" : "cursor-grab"}`} aria-label="Interactive 3D scene viewport" />
    {loading && <div className="absolute inset-0 grid place-items-center bg-[#f2f0eb]/90 p-8 text-center">
      <div className="max-w-sm">
        <div className="mx-auto mb-4 h-24 w-40 animate-pulse rounded-lg border border-[#d1ccc2] bg-[#ddd9d0]" />
        <div className="mx-auto mb-2 h-3 w-52 animate-pulse rounded bg-[#ddd9d0]" />
        <p className="text-sm font-medium text-[#373a35]">Loading source geometry and authorized assets</p>
        <p className="mt-1 text-xs text-[#74746c]">Checking model budgets and original materials</p>
      </div>
    </div>}
    {error && <div className="absolute inset-0 grid place-items-center bg-[#f2f0eb]/95 p-8 text-center">
      <div className="max-w-sm"><p className="font-semibold text-[#7f392a]">Scene could not be opened</p><p className="mt-2 text-sm text-[#9c3d2a]" role="alert">{error}</p><button onClick={onRetry} className="mt-4 rounded-md border border-[#b9b5aa] px-4 py-2 text-sm font-medium text-[#373a35] hover:bg-[#e8e5dd]">Retry scene load</button></div>
    </div>}
    <div className="absolute bottom-3 left-3 rounded-md bg-[#282a27]/80 px-3 py-1.5 text-xs tracking-wide text-[#f1eee8]">
      {picking ? "MEASURE · choose a source surface point" : "DRAG TO ORBIT · SCROLL TO ZOOM"}
    </div>
  </div>;
}
