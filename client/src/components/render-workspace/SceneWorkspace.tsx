import type { SceneRenderCanvas } from "@/lib/sceneRenderer";
import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDownToLine, ArrowLeft, Camera, Check, ChevronDown, CircleAlert, Copy, Eye, EyeOff, Gauge, History, Layers3, Plus, RotateCcw, RotateCw, Save, ShieldCheck, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { VectorFields } from "./VectorFields";
import type { Project } from "@shared/schema";
import { METRES_PER_UNIT, RENDER_LIMITS, sceneVerificationErrors, type RenderDocument, type RenderDocumentDetail, type RenderFile, type RenderRevision, type RenderUnits, type SceneAsset, type SceneManifest } from "@shared/renderWorkspace";
import { renderWorkspaceApi } from "@/lib/renderWorkspaceApi";
import { ArtworkAssetPicker } from "./AssetPicker";
import { SceneViewport, type ImportedCamera } from "./SceneViewport";
import { hasSketchUpBridge, requestSketchUpExport } from "@/lib/sketchupBridge";

type Props = { projects: Project[]; onExit: () => void };
const units: RenderUnits[] = ["m", "cm", "mm", "in", "ft"];
const uid = () => crypto.randomUUID();
const initialManifest = (sourceFileId: string, format: string, sketchup?: RenderFile["sketchup"]): SceneManifest => ({
  version: 1, mode: "scene", sourceFileId, sourceUnits: sketchup?.sourceUnits || "m", sourceUpAxis: sketchup?.sourceUpAxis || "y", measurements: [], unitsConfirmed: format === "glb" && !sketchup,
  camera: sketchup?.camera || { type: "perspective", position: [5, 4, 7], target: [0, 1, 0], up: [0, 1, 0], fov: 45, orthoHeight: 8, aspect: 1.6 },
  lighting: { exposure: 1, ambient: 1.1, sunIntensity: 2.4, sunPosition: [4, 8, 5], background: "#d9d6cc" }, assets: [],
});

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-[11px] font-semibold uppercase tracking-[.12em] text-[#78776e]">{label}</span>{children}</label>;
}

export function SceneWorkspace({ projects, onExit }: Props) {
  const availableProjects = useMemo(() => projects.filter(project => project.id), [projects]);
  const [projectId, setProjectId] = useState("");
  const [documents, setDocuments] = useState<RenderDocument[]>([]);
  const [detail, setDetail] = useState<RenderDocumentDetail | null>(null);
  const [manifest, setManifest] = useState<SceneManifest | null>(null);
  const [savedManifest, setSavedManifest] = useState("");
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [candidateParentId, setCandidateParentId] = useState<string | null>(null);
  const [name, setName] = useState("Measured room scene");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<"assets" | "measure" | "camera" | "light" | "history">("assets");
  const [pendingMeasurement, setPendingMeasurement] = useState<[number, number, number][]>([]);
  const [measureLabel, setMeasureLabel] = useState("");
  const [measureLength, setMeasureLength] = useState("");
  const [measureUnit, setMeasureUnit] = useState<RenderUnits>("m");
  const productInput = useRef<HTMLInputElement>(null);
  const [assetFile, setAssetFile] = useState<File | null>(null);
  const [assetName, setAssetName] = useState("");
  const [assetUnits, setAssetUnits] = useState<RenderUnits>("m");
  const [revisionUndoIds, setRevisionUndoIds] = useState<string[]>([]);
  const [revisionRedoIds, setRevisionRedoIds] = useState<string[]>([]);
  const [assetDimensions, setAssetDimensions] = useState<Record<string, [number, number, number]>>({});
  const [rendererAttempt, setRendererAttempt] = useState(0);
  const [importedCameras, setImportedCameras] = useState<ImportedCamera[]>([]);
  const [selectedImportedCamera, setSelectedImportedCamera] = useState("");
  const [driveUrl, setDriveUrl] = useState("");
  const [driveKind, setDriveKind] = useState<"model" | "native">("model");
  const nativeInput = useRef<HTMLInputElement>(null);
  const convertedInput = useRef<HTMLInputElement>(null);
  const sketchupExportBusy = useRef(false);
  const dirty = !!manifest && JSON.stringify(manifest) !== savedManifest;
  const revisions = detail?.revisions || [];
  const activeRevision = candidateId ? revisions.find(revision => revision.id === candidateId) : undefined;
  const acceptedRevision = revisions.find(revision => revision.id === detail?.headId);
  const differsFromAccepted = !!manifest && !!acceptedRevision && JSON.stringify(manifest) !== JSON.stringify(acceptedRevision.manifest);
  const verification = manifest ? sceneVerificationErrors(manifest) : [];
  const sceneFiles = detail?.files || [];
  const sourceFile = sceneFiles.find(file => file.id === manifest?.sourceFileId);
  const sourceIsGlb = sceneFiles.find(file => file.id === manifest?.sourceFileId)?.format === "glb";
  const pendingNativeFile = detail?.files.find(file => file.kind === "native");
  const isPendingNative = !!detail && !manifest && !!pendingNativeFile;
  const nativeSourceLocked = !!detail && (!!detail.headId || detail.revisions.some(revision => revision.status === "accepted"));

  const refreshList = async (id: string) => {
    const list = await renderWorkspaceApi.list(id, "scene");
    setDocuments(list);
  };
  const openDocument = async (document: RenderDocument) => {
    setBusy("Loading saved scene"); setError("");
    try {
      const loaded = await renderWorkspaceApi.detail(document.id);
      setDetail(loaded);
      setImportedCameras([]); setSelectedImportedCamera("");
      const latestCandidate = loaded.revisions.filter(item => item.status === "candidate").sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).at(-1);
      const revision = loaded.revisions.find(item => item.id === loaded.headId) || latestCandidate;
      if (revision?.manifest.mode === "scene") {
        setManifest(revision.manifest);
        setSavedManifest(JSON.stringify(revision.manifest));
        setCandidateId(revision.status === "candidate" ? revision.id : null);
        setCandidateParentId(revision.status === "candidate" ? revision.parentId : revision.id);
        const byId = new Map(loaded.revisions.map(item => [item.id, item]));
        const ancestry: string[] = [];
        let cursor = revision.status === "accepted" ? revision : undefined;
        while (cursor?.parentId) {
          const parent = byId.get(cursor.parentId);
          if (!parent || parent.status !== "accepted") break;
          ancestry.unshift(parent.id); cursor = parent;
        }
        setRevisionUndoIds(ancestry); setRevisionRedoIds([]);
      } else {
        setManifest(null); setSavedManifest(""); setCandidateId(null); setCandidateParentId(null);
        setRevisionUndoIds([]); setRevisionRedoIds([]);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load scene."); }
    finally { setBusy(""); }
  };
  useEffect(() => {
    let cancelled = false;
    if (!projectId) { setDocuments([]); setDetail(null); setManifest(null); return; }
    setLoading(true); setError("");
    void renderWorkspaceApi.list(projectId, "scene").then(list => { if (!cancelled) setDocuments(list); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load project scenes."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId]);

  const updateManifest = (update: (current: SceneManifest) => SceneManifest) => {
    setManifest(current => {
      if (!current) return current;
      const next = update(current);
      return next;
    });
    setCandidateId(null); setNotice("");
  };
  const uploadSource = async (file: File) => {
    if (!projectId) { setError("Select an available project before creating a scene."); return; }
    if (!/\.(glb|obj|zip)$/i.test(file.name)) { setError("Scene sources must be .glb, .obj, or a zipped OBJ package. Upload native .skp files to stage desktop conversion instead."); return; }
    setBusy("Creating scene workspace"); setError("");
    try {
      const document = await renderWorkspaceApi.create(projectId, name.trim() || file.name, "scene");
      const uploaded = await renderWorkspaceApi.upload(document.id, file, "model");
      await initializeModelDocument(document.id, uploaded);
      setNotice("Original model and initial draft are saved. Confirm units and verify two source measurements before accepting a revision.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create scene."); }
    finally { setBusy(""); }
  };
  const initializeModelDocument = async (documentId: string, uploaded: RenderFile) => {
    const loaded = await renderWorkspaceApi.detail(documentId);
    const sketchup = uploaded.sketchup;
    const initial = initialManifest(uploaded.id, uploaded.format, sketchup);
    const initialCandidate = await renderWorkspaceApi.candidate(documentId, initial, "Initial import · unverified", loaded.lockVersion, loaded.headId);
    setDetail(await renderWorkspaceApi.detail(documentId)); setManifest(initial);
    setSavedManifest(JSON.stringify(initial)); setCandidateId(initialCandidate.id); setRevisionUndoIds([]); setRevisionRedoIds([]);
    setCandidateParentId(null); setImportedCameras([]); setSelectedImportedCamera("");
    await refreshList(projectId);
  };
  const stageNativeFile = async (file: File) => {
    if (!projectId) { setError("Select an available project before staging a native SketchUp model."); return; }
    if (!file.name.toLowerCase().endsWith(".skp")) { setError("Native SketchUp source must be a .skp file."); return; }
    if (file.size > RENDER_LIMITS.nativeUploadBytes) { setError(`Native .skp files must be no larger than ${Math.round(RENDER_LIMITS.nativeUploadBytes / (1024 * 1024))} MiB.`); return; }
    setBusy("Staging native SketchUp source"); setError("");
    try {
      const document = await renderWorkspaceApi.create(projectId, name.trim() || file.name, "scene");
      await renderWorkspaceApi.upload(document.id, file, "native");
      setDetail(await renderWorkspaceApi.detail(document.id)); setManifest(null); setSavedManifest("");
      setCandidateId(null); setCandidateParentId(null); setRevisionUndoIds([]); setRevisionRedoIds([]);
      await refreshList(projectId);
      setDriveUrl("");
      setNotice("Native .skp is preserved in this pending scene. Open it in SketchUp and export a helper .zip; no web conversion is performed.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not stage the native SketchUp file."); }
    finally { setBusy(""); }
  };
  const importDriveSource = async () => {
    if (!projectId) { setError("Select an available project before importing a Drive link."); return; }
    if (!driveUrl.trim()) { setError("Paste a publicly accessible Google Drive file link."); return; }
    setBusy(driveKind === "native" ? "Staging Drive SketchUp source" : "Importing Drive model"); setError("");
    try {
      const document = await renderWorkspaceApi.create(projectId, name.trim() || (driveKind === "native" ? "SketchUp source" : "Drive model"), "scene");
      const imported = await renderWorkspaceApi.importDrive(document.id, driveUrl.trim(), driveKind);
      setDriveUrl("");
      if (driveKind === "native") {
        setDetail(await renderWorkspaceApi.detail(document.id)); setManifest(null); setSavedManifest("");
        setCandidateId(null); setCandidateParentId(null);
        await refreshList(projectId);
        setNotice("Native .skp is preserved in a pending scene. Open it in SketchUp and export a helper .zip; no web conversion is performed.");
      } else {
        await initializeModelDocument(document.id, imported);
        setNotice("Drive model saved as an unverified draft. Confirm source units and verify two measurements before accepting.");
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not import the Drive link. Check its sharing access and file type."); }
    finally { setBusy(""); }
  };
  const attachConvertedPackage = async (uploaded: RenderFile) => {
    if (!detail || !isPendingNative || !pendingNativeFile) {
      throw new Error("A converted package can only be added to a pending native .skp scene before an accepted source exists.");
    }
    if (!uploaded.name.toLowerCase().endsWith(".zip")) throw new Error("SketchUp helper conversion must be a .zip package.");
    const latest = await renderWorkspaceApi.detail(detail.id);
    if (latest.headId || latest.revisions.some(revision => revision.status === "accepted")) {
      throw new Error("This scene already has an accepted source. The converted package was not added; create a separate scene to protect the accepted branch.");
    }
    try {
      const refreshed = await renderWorkspaceApi.detail(detail.id);
      if (refreshed.headId || refreshed.revisions.some(revision => revision.status === "accepted")) {
        throw new Error("An accepted source appeared while conversion was uploading. The original .skp remains preserved; refresh this scene before continuing.");
      }
      const initial = initialManifest(uploaded.id, uploaded.format, uploaded.sketchup);
      const candidate = await renderWorkspaceApi.candidate(detail.id, initial, "SketchUp helper import · unverified", refreshed.lockVersion, refreshed.headId);
      setDetail(await renderWorkspaceApi.detail(detail.id)); setManifest(initial); setSavedManifest(JSON.stringify(initial));
      setCandidateId(candidate.id); setCandidateParentId(null); setImportedCameras([]); setSelectedImportedCamera("");
      setNotice(`Converted package added beside the untouched .skp. Helper metadata sets ${uploaded.sketchup?.sourceUnits || initial.sourceUnits} and ${uploaded.sketchup?.sourceUpAxis || initial.sourceUpAxis}-up; confirm units, verify two measurements, then explicitly accept the candidate.`);
      await refreshList(projectId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add the converted helper package."); throw cause; }
  };
  const appendConvertedPackage = async (file: File) => {
    if (!detail || !isPendingNative || !pendingNativeFile) {
      throw new Error("A converted package can only be added to a pending native .skp scene before an accepted source exists.");
    }
    if (!file.name.toLowerCase().endsWith(".zip")) throw new Error("SketchUp helper conversion must be a .zip package.");
    setBusy("Adding converted package to pending scene"); setError("");
    try {
      const latest = await renderWorkspaceApi.detail(detail.id);
      if (latest.headId || latest.revisions.some(revision => revision.status === "accepted")) {
        throw new Error("This scene already has an accepted source. The converted package was not uploaded; create a separate scene to protect the accepted branch.");
      }
      const uploaded = await renderWorkspaceApi.upload(detail.id, file, "model");
      await attachConvertedPackage(uploaded);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add the converted helper package."); throw cause; }
    finally { setBusy(""); }
  };
  const importConvertedDrivePackage = async () => {
    if (!detail || !isPendingNative || !driveUrl.trim()) { setError("Paste a publicly accessible Drive link to the converted .zip package."); return; }
    setBusy("Importing helper package into pending scene"); setError("");
    try {
      const latest = await renderWorkspaceApi.detail(detail.id);
      if (latest.headId || latest.revisions.some(revision => revision.status === "accepted")) {
        throw new Error("This scene already has an accepted source. The converted package was not imported; create a separate scene to protect the accepted branch.");
      }
      const uploaded = await renderWorkspaceApi.importDrive(detail.id, driveUrl.trim(), "model");
      await attachConvertedPackage(uploaded);
      setDriveUrl("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not import the converted package. Check the Drive sharing access and .zip file type."); }
    finally { setBusy(""); }
  };
  const requestDesktopExport = async () => {
    if (busy || sketchupExportBusy.current || !projectId || !isPendingNative || nativeSourceLocked) return;
    sketchupExportBusy.current = true;
    setError(""); setBusy("Waiting for SketchUp to send the current model");
    try {
      await requestSketchUpExport(async (file: File) => { await appendConvertedPackage(file); });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "SketchUp export failed. Keep this scene open and try again."); }
    finally { sketchupExportBusy.current = false; setBusy(""); }
  };
  const downloadHelper = async () => {
    if (!projectId) { setError("Choose a project before downloading the SketchUp helper."); return; }
    setBusy("Downloading SketchUp helper"); setError("");
    try {
      const blob = await renderWorkspaceApi.downloadSketchUpHelper(projectId);
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = "pixelcraft-sketchup-helper.rbz"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Helper downloaded. Install the RBZ in SketchUp, then open the signed-in /ai-renders?import=sketchup page in its dialog.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not download the SketchUp helper."); }
    finally { setBusy(""); }
  };
  const downloadPendingNative = async () => {
    if (!pendingNativeFile) return;
    setBusy("Downloading untouched .skp source"); setError("");
    try {
      const response = await fetch(pendingNativeFile.url, { credentials: "include" });
      if (!response.ok) throw new Error("Could not retrieve the authorized original .skp file.");
      const url = URL.createObjectURL(await response.blob()), link = document.createElement("a");
      link.href = url; link.download = pendingNativeFile.name; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Native source download failed."); }
    finally { setBusy(""); }
  };
  const uploadImage = async (file: File, displayName: string) => {
    if (!detail || !manifest) throw new Error("Open a scene before adding artwork.");
    if (manifest.assets.length >= RENDER_LIMITS.instances || new Set(manifest.assets.map(asset => asset.fileId)).size >= RENDER_LIMITS.distinctAssets) throw new Error("The scene has reached its asset-file or instance limit.");
    const uploaded = await renderWorkspaceApi.upload(detail.id, file, "image");
    const bitmap = await createImageBitmap(file);
    const aspect = bitmap.width / bitmap.height; bitmap.close();
    const width = 1, height = width / aspect;
    const asset: SceneAsset = {
      id: uid(), fileId: uploaded.id, kind: "artwork", name: displayName,
      units: "m", position: [0, 1.5, 0], rotation: [0, 0, 0], scale: 1, visible: true, widthMeters: width, heightMeters: height,
    };
    setDetail(current => current ? { ...current, files: [...current.files, uploaded] } : current);
    updateManifest(current => ({ ...current, assets: [...current.assets, asset] }));
  };
  const uploadProduct = async () => {
    if (!detail || !manifest || !assetFile) return;
    if (manifest.assets.length >= RENDER_LIMITS.instances || new Set(manifest.assets.map(asset => asset.fileId)).size >= RENDER_LIMITS.distinctAssets) { setError("The scene has reached its asset-file or instance limit."); return; }
    setBusy("Uploading product model"); setError("");
    try {
      const uploaded = await renderWorkspaceApi.upload(detail.id, assetFile, "model");
      const asset: SceneAsset = { id: uid(), fileId: uploaded.id, kind: "model", name: assetName.trim() || assetFile.name, units: uploaded.format === "glb" ? "m" : assetUnits, position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, visible: true };
      setDetail(current => current ? { ...current, files: [...current.files, uploaded] } : current);
      updateManifest(current => ({ ...current, assets: [...current.assets, asset] }));
      setAssetFile(null); setAssetName("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Model upload failed."); }
    finally { setBusy(""); }
  };
  const commitCandidate = async () => {
    if (!detail || !manifest) return;
    const issues = sceneVerificationErrors(manifest);
    if (issues.length) { setError(issues.join(" ")); return; }
    setBusy("Saving candidate"); setError("");
    try {
      const latest = await renderWorkspaceApi.detail(detail.id);
      if (latest.lockVersion !== detail.lockVersion) {
        throw new Error("This scene changed in another tab. Reopen it before saving; your local edits were not applied.");
      }
      const parentId = candidateParentId ?? latest.headId;
      if (parentId && latest.revisions.find(revision => revision.id === parentId)?.status !== "accepted") {
        throw new Error("The selected branch parent is no longer accepted. Refresh the revision history and choose an accepted branch.");
      }
      const created = await renderWorkspaceApi.candidate(detail.id, manifest, "Scene edit", latest.lockVersion, parentId);
      if (created.manifest.mode === "scene") {
        setManifest(created.manifest);
        setSavedManifest(JSON.stringify(created.manifest));
      }
      setCandidateId(created.id);
      setCandidateParentId(parentId);
      setDetail(await renderWorkspaceApi.detail(detail.id));
      setNotice("Candidate saved. It is not accepted until you review and accept it.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save candidate."); }
    finally { setBusy(""); }
  };
  const acceptCandidate = async (revision: RenderRevision) => {
    if (!detail) return;
    if (revision.manifest.mode !== "scene") return;
    const issues = sceneVerificationErrors(revision.manifest);
    if (issues.length) { setError(issues.join(" ")); return; }
    setBusy("Accepting revision"); setError("");
    try {
      const updated = await renderWorkspaceApi.accept(detail.id, revision.id, detail.lockVersion);
      const loaded = await renderWorkspaceApi.detail(updated.id);
      if (detail.headId) setRevisionUndoIds(stack => [...stack, detail.headId!]);
      setRevisionRedoIds([]);
      setDetail(loaded); setManifest(revision.manifest as SceneManifest);
      setSavedManifest(JSON.stringify(revision.manifest)); setCandidateId(null); setCandidateParentId(loaded.headId);
      setNotice("Accepted revision is now the scene's current branch.");
      await refreshList(projectId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not accept revision."); }
    finally { setBusy(""); }
  };
  const restoreRevision = async (revision: RenderRevision, recordCurrent = true): Promise<boolean> => {
    if (!detail) return false;
    setBusy("Restoring revision"); setError("");
    try {
      const updated = await renderWorkspaceApi.restore(detail.id, revision.id, detail.lockVersion);
      const loaded = await renderWorkspaceApi.detail(updated.id);
      if (recordCurrent && detail.headId) {
        setRevisionUndoIds(stack => [...stack, detail.headId!]);
        setRevisionRedoIds([]);
      }
      setDetail(loaded); setManifest(revision.manifest as SceneManifest);
      setSavedManifest(JSON.stringify(revision.manifest)); setCandidateId(null); setCandidateParentId(revision.id);
      setNotice("Restored as a new accepted branch; previous revisions and originals remain unchanged.");
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not restore revision."); return false; }
    finally { setBusy(""); }
  };
  const discardRevision = async (revision: RenderRevision) => {
    if (!detail) return;
    setBusy("Discarding candidate"); setError("");
    try {
      await renderWorkspaceApi.discard(detail.id, revision.id);
      const loaded = await renderWorkspaceApi.detail(detail.id);
      const accepted = loaded.revisions.find(item => item.id === loaded.headId);
      setDetail(loaded); setCandidateId(null); setCandidateParentId(loaded.headId);
      if (accepted?.manifest.mode === "scene") {
        setManifest(accepted.manifest);
        setSavedManifest(JSON.stringify(accepted.manifest));
      } else {
        setDetail(null); setManifest(null); setSavedManifest("");
      }
      setNotice("Candidate discarded. The accepted scene is unchanged.");
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not discard candidate."); }
    finally { setBusy(""); }
  };
  const undoAccepted = async () => {
    if (!detail || !revisionUndoIds.length) return;
    const targetId = revisionUndoIds[revisionUndoIds.length - 1];
    const currentId = detail.headId;
    const target = revisions.find(revision => revision.id === targetId);
    if (!target || !currentId) return;
    if (await restoreRevision(target, false)) {
      setRevisionUndoIds(revisionUndoIds.slice(0, -1)); setRevisionRedoIds(stack => [...stack, currentId]);
    }
  };
  const leaveWorkspace = () => {
    if (dirty && !window.confirm("Discard unsaved scene edits?")) return;
    onExit();
  };
  const redoAccepted = async () => {
    if (!detail || !revisionRedoIds.length) return;
    const targetId = revisionRedoIds[revisionRedoIds.length - 1];
    const currentId = detail.headId;
    const target = revisions.find(revision => revision.id === targetId);
    if (!target || !currentId) return;
    if (await restoreRevision(target, false)) {
      setRevisionRedoIds(revisionRedoIds.slice(0, -1)); setRevisionUndoIds(stack => [...stack, currentId]);
    }
  };
  const exportAccepted = async () => {
    if (!detail || !manifest || !acceptedRevision || dirty || differsFromAccepted || candidateId || verification.length) return;
    const canvas = document.querySelector<HTMLCanvasElement>("[aria-label='Interactive 3D scene viewport']");
    if (!canvas) return setError("The scene canvas is not available.");
    setBusy("Preparing 2048px scene export"); setError("");
    try {
      const latest = await renderWorkspaceApi.detail(detail.id);
      const latestHead = latest.revisions.find(revision => revision.id === latest.headId);
      if (latest.headId !== acceptedRevision.id || !latestHead || JSON.stringify(latestHead.manifest) !== JSON.stringify(acceptedRevision.manifest)) {
        setDetail(latest);
        throw new Error("The accepted scene changed in another session. Reload and review the latest version before exporting.");
      }
      if (acceptedRevision.manifest.mode !== "scene" || !(canvas as SceneRenderCanvas).captureRender) {
        throw new Error("Wait for the accepted scene and textures to finish loading before export.");
      }
      const blob = await (canvas as SceneRenderCanvas).captureRender!(acceptedRevision.manifest.camera);
      const file = new File([blob], `${detail.name.replace(/[^\w-]+/g, "-")}-scene.png`, { type: "image/png" });
      const uploaded = await renderWorkspaceApi.upload(detail.id, file, "output");
      const result = await renderWorkspaceApi.export(detail.id, acceptedRevision.id, uploaded.id);
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = file.name; link.click(); URL.revokeObjectURL(url);
      const provenance = new Blob([JSON.stringify(result.provenance, null, 2)], { type: "application/json" });
      const provenanceUrl = URL.createObjectURL(provenance), provenanceLink = document.createElement("a");
      provenanceLink.href = provenanceUrl; provenanceLink.download = `${file.name}.provenance.json`; provenanceLink.click(); URL.revokeObjectURL(provenanceUrl);
      setNotice(`PNG and provenance downloaded. Saved moodboard ${result.moodboardId}.`);
      setDetail(current => current ? { ...current, files: [...current.files, uploaded] } : current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Export failed."); }
    finally { setBusy(""); }
  };
  const addScreenshot = async (file: File) => {
    if (!detail || !manifest) return;
    setBusy("Uploading camera reference");
    try {
      const uploaded = await renderWorkspaceApi.upload(detail.id, file, "image");
      setDetail(current => current ? { ...current, files: [...current.files, uploaded] } : current);
      updateManifest(current => ({ ...current, screenshotFileId: uploaded.id }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Screenshot upload failed."); }
    finally { setBusy(""); }
  };
  const addMeasurement = () => {
    if (!manifest || pendingMeasurement.length !== 2 || !measureLabel.trim() || Number(measureLength) <= 0) return;
    const start = pendingMeasurement[0], end = pendingMeasurement[1];
    updateManifest(current => ({ ...current, measurements: [...current.measurements, { label: measureLabel.trim(), start, end, expectedMeters: Number(measureLength) * METRES_PER_UNIT[measureUnit] }] }));
    setPendingMeasurement([]); setMeasureLabel(""); setMeasureLength("");
  };
  const addInstance = (asset: SceneAsset) => {
    updateManifest(current => current.assets.length >= RENDER_LIMITS.instances ? current : ({ ...current, assets: [...current.assets, { ...asset, id: uid(), name: `${asset.name} · copy` }] }));
  };
  const editAsset = (id: string, changes: Partial<SceneAsset>) => updateManifest(current => ({ ...current, assets: current.assets.map(asset => asset.id === id ? { ...asset, ...changes } : asset) }));
  const editArtworkDimension = (id: string, dimension: "widthMeters" | "heightMeters", value: number) => updateManifest(current => ({
    ...current,
    assets: current.assets.map(asset => {
      if (asset.id !== id || asset.kind !== "artwork") return asset;
      const ratio = (asset.widthMeters || 1) / (asset.heightMeters || 1);
      return dimension === "widthMeters"
        ? { ...asset, widthMeters: value, heightMeters: value / ratio }
        : { ...asset, heightMeters: value, widthMeters: value * ratio };
    }),
  }));
  const uploadMaterialTexture = async (assetId: string, file: File) => {
    if (!detail) return;
    setBusy("Uploading material texture"); setError("");
    try {
      const uploaded = await renderWorkspaceApi.upload(detail.id, file, "image");
      setDetail(current => current ? { ...current, files: [...current.files, uploaded] } : current);
      updateManifest(current => ({ ...current, assets: current.assets.map(asset => asset.id === assetId && asset.material ? { ...asset, material: { ...asset.material, textureFileId: uploaded.id, repeatMeters: asset.material.repeatMeters || 1 } } : asset) }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Material texture upload failed."); }
    finally { setBusy(""); }
  };
  const downloadOriginalSource = async () => {
    if (!sourceFile) return;
    const sourceUrl = sourceFile.format === "glb"
      ? sourceFile.url
      : Object.entries(sourceFile.resources).find(([name]) => name.replaceAll("\\", "/").endsWith("_original.zip"))?.[1];
    if (!sourceUrl) { setError("The original OBJ package is not available in the authorized resources."); return; }
    setBusy("Downloading untouched source"); setError("");
    try {
      const response = await fetch(sourceUrl, { credentials: "include" });
      if (!response.ok) throw new Error("Could not retrieve the authorized original source.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url;
      link.download = sourceFile.format === "glb" ? sourceFile.name : `${sourceFile.name.replace(/\.[^.]+$/, "")}-original.zip`;
      document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Source download failed."); }
    finally { setBusy(""); }
  };

  return <main className="min-h-[100dvh] bg-[#f0eee8] text-[#343630]">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d5d1c7] bg-[#f7f5f0] px-4 py-4 sm:px-7">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={leaveWorkspace} aria-label="Back to AI renders"><ArrowLeft className="h-4 w-4" /></Button>
        <div><p className="text-[10px] font-semibold uppercase tracking-[.22em] text-[#a24e35]">Measured scene workspace</p><h1 className="font-serif text-xl tracking-tight">Geometry stays true.</h1></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-3 py-1 text-xs ${dirty ? "bg-[#f4e1cb] text-[#874d29]" : "bg-[#e4e9df] text-[#4e624d]"}`}>{dirty ? "Unsaved edits" : "Saved state"}</span>
        <Button variant="outline" data-testid="button-save-scene-candidate" onClick={commitCandidate} disabled={!manifest || !dirty || !!busy}><Save className="mr-2 h-4 w-4" />Save candidate</Button>
        <Button data-testid="button-export-accepted-scene" onClick={exportAccepted} disabled={!acceptedRevision || dirty || differsFromAccepted || !!candidateId || verification.length > 0 || !!busy} className="bg-[#a24e35] text-white hover:bg-[#8d422d]"><ArrowDownToLine className="mr-2 h-4 w-4" />Export accepted</Button>
      </div>
    </header>
    <div className="px-4 py-5 sm:px-7" aria-busy={!!busy} {...(busy ? { inert: "" } : {})}>
      {!projectId || !detail ? <section className="mx-auto max-w-5xl">
        <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
          <div className="rounded-xl border border-[#d5d1c7] bg-[#f8f7f3] p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-[#a24e35]">Project-scoped files</p><h2 className="mt-2 font-serif text-3xl">Open a scene or start from an original.</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-[#74746c]">Original model geometry is retained as uploaded. Measurements verify scale; the scene never stretches a model to fit.</p>
            <div className="mt-6 space-y-4">
              <Field label="Available project"><Select value={projectId} onValueChange={setProjectId}><SelectTrigger data-testid="select-scene-project"><SelectValue placeholder="Choose a project" /></SelectTrigger><SelectContent>{availableProjects.map(project => <SelectItem key={project.id} value={String(project.id)}>{project.projectName}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="New scene name"><Input value={name} onChange={event => setName(event.target.value)} /></Field>
              <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[#b9b5aa] bg-[#f0eee8] text-center hover:bg-[#eae7df]">
                <Upload className="mb-2 h-5 w-5 text-[#a24e35]" /><span className="text-sm font-semibold">Upload original .glb, .obj or zipped OBJ package</span><span className="mt-1 text-xs text-[#77766e]">Rendered model uploads: up to 50 MiB. Original geometry stays unchanged.</span>
                <input data-testid="input-scene-source" className="hidden" type="file" accept=".glb,.obj,.zip" onChange={event => { const file = event.target.files?.[0]; if (file) void uploadSource(file); event.target.value = ""; }} />
              </label>
              <input ref={nativeInput} data-testid="input-scene-native-source" className="hidden" type="file" accept=".skp" onChange={event => { const file = event.target.files?.[0]; if (file) void stageNativeFile(file); event.target.value = ""; }} />
              <Button type="button" variant="outline" className="w-full" onClick={() => nativeInput.current?.click()} disabled={!projectId || !!busy}>
                <Upload className="mr-2 h-4 w-4" />Stage native SketchUp .skp · up to 100 MiB
              </Button>
              <div className="rounded-lg border border-[#d5d1c7] bg-[#eeece5] p-4">
                <p className="text-xs font-semibold uppercase tracking-[.14em] text-[#77766e]">Google Drive import</p>
                <p className="mt-1 text-xs leading-5 text-[#77766e]">Use a publicly accessible file link. A native .skp still requires SketchUp desktop conversion.</p>
                <Input data-testid="input-scene-drive-url" aria-label="Public Google Drive file link" className="mt-3 bg-[#f8f7f3]" placeholder="https://drive.google.com/file/d/…" value={driveUrl} onChange={event => setDriveUrl(event.target.value)} />
                <div className="mt-3 flex gap-2">
                  <Select value={driveKind} onValueChange={value => setDriveKind(value as "model" | "native")}><SelectTrigger aria-label="Drive import type" className="w-36 bg-[#f8f7f3]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="model">3D model</SelectItem><SelectItem value="native">Native .skp</SelectItem></SelectContent></Select>
                  <Button type="button" data-testid="button-import-drive-scene" className="flex-1" onClick={() => void importDriveSource()} disabled={!projectId || !driveUrl.trim() || !!busy}>Import link</Button>
                </div>
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-[#d5d1c7] bg-[#e7e4dc] p-6 sm:p-8">
            <div className="flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-[#79776e]">Saved project scenes</p><h2 className="mt-1 font-serif text-2xl">Continue a measured study</h2></div><Layers3 className="h-5 w-5 text-[#a24e35]" /></div>
            {error && <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-[#f6dfd8] p-3 text-sm text-[#8c3527]"><span>{error}</span><Button size="sm" variant="outline" onClick={() => { if (projectId) void refreshList(projectId).catch(cause => setError(cause instanceof Error ? cause.message : "Could not reload scenes.")); }}>Retry</Button></div>}
            {!projectId ? <p className="mt-8 rounded-lg bg-[#f6f4ee] p-4 text-sm text-[#77766e]">Choose an available project to see its scene documents.</p> : loading ? <div className="mt-5 space-y-3">{[1,2,3].map(index => <div key={index} className="h-16 animate-pulse rounded-lg bg-[#d8d5cd]" />)}</div> : documents.length ? <div className="mt-5 space-y-2">{documents.map(document => <button key={document.id} onClick={() => void openDocument(document)} className="flex w-full items-center justify-between rounded-lg border border-[#d5d1c7] bg-[#f6f4ee] p-4 text-left transition-colors hover:bg-white"><span><span className="block font-medium">{document.name}</span><span className="text-xs text-[#79776e]">Created {new Date(document.createdAt).toLocaleDateString()}</span></span><ChevronDown className="h-4 w-4 -rotate-90" /></button>)}</div> : <div className="mt-6 rounded-lg border border-dashed border-[#b9b5aa] p-6 text-sm text-[#77766e]">No saved scene workspaces yet. Start with an original model.</div>}
          </div>
        </div>
      </section> : isPendingNative ? <section className="mx-auto max-w-3xl rounded-xl border border-[#d5d1c7] bg-[#f8f7f3] p-6 sm:p-8">
        <button className="text-xs text-[#77766e] hover:text-[#a24e35]" onClick={() => { setDetail(null); setManifest(null); setError(""); }}>← Project scenes</button>
        <p className="mt-5 text-[10px] font-semibold uppercase tracking-[.2em] text-[#a24e35]">Pending desktop conversion</p>
        <h2 className="mt-2 font-serif text-3xl">{detail.name}</h2>
        <p className="mt-2 text-sm leading-6 text-[#74746c]">This scene contains its untouched native SketchUp source. A browser cannot convert .skp files; open the original in SketchUp desktop, install the helper, then send a converted package here.</p>
        {(error || notice || busy) && <div role={error ? "alert" : "status"} className={`mt-4 rounded-lg px-4 py-3 text-sm ${error ? "bg-[#f6dfd8] text-[#8c3527]" : "bg-[#e5e9df] text-[#4f604a]"}`}>{error || notice || busy}</div>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#ece9e1] p-4">
          <div><p className="text-sm font-semibold">{pendingNativeFile.name}</p><p className="mt-1 text-xs text-[#77766e]">Original .skp · preserved unchanged</p></div>
          <Button variant="outline" onClick={() => void downloadPendingNative()} disabled={!!busy}><ArrowDownToLine className="mr-2 h-4 w-4" />Download original</Button>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Button variant="outline" onClick={() => void downloadHelper()} disabled={!projectId || !!busy}><ArrowDownToLine className="mr-2 h-4 w-4" />Download SketchUp helper</Button>
          {hasSketchUpBridge() ? <Button onClick={() => void requestDesktopExport()} disabled={!!busy || nativeSourceLocked}>Send current model from SketchUp</Button> : <div className="rounded-lg border border-[#d5d1c7] p-4 text-xs leading-5 text-[#6f7068]"><b className="block text-sm text-[#343630]">Install and open the desktop helper</b>In SketchUp, open Extension Manager, choose Install Extension and select the downloaded .rbz. Open your original model, then choose Extensions → Send to Pixelcraft. Sign in, select this project and saved scene, then click “Send current model from SketchUp”.</div>}
        </div>
        <div className="mt-5 rounded-lg border border-dashed border-[#b9b5aa] p-4">
          <p className="text-sm font-semibold">Add the helper-converted package to this scene</p>
          <p className="mt-1 text-xs leading-5 text-[#77766e]">{nativeSourceLocked ? "This scene already has an accepted source. The native original stays available, but a converted source cannot be appended to or replace this branch." : "Choose the .zip exported by the helper, or paste its publicly accessible Drive link. It is appended alongside the .skp, never substituted for it."}</p>
          <input ref={convertedInput} data-testid="input-converted-scene-zip" className="hidden" type="file" accept=".zip" onChange={event => { const file = event.target.files?.[0]; if (file) void appendConvertedPackage(file).catch(() => undefined); event.target.value = ""; }} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => convertedInput.current?.click()} disabled={!!busy || nativeSourceLocked}><Upload className="mr-2 h-4 w-4" />Upload converted .zip</Button>
            <Input aria-label="Drive link to converted SketchUp package" placeholder="Drive link to helper .zip" value={driveUrl} onChange={event => setDriveUrl(event.target.value)} className="min-w-48 flex-1 bg-[#f8f7f3]" disabled={nativeSourceLocked} />
            <Button onClick={() => void importConvertedDrivePackage()} disabled={!driveUrl.trim() || !!busy || nativeSourceLocked}>Add Drive package</Button>
          </div>
        </div>
        <p className="mt-4 text-xs leading-5 text-[#77766e]">A converted package creates an unverified candidate using its helper camera, metre units, and recorded source axis (Y-up for GLB or Z-up for OBJ). Confirm units, verify two measurements, then explicitly accept it. Furniture photos are appearance references, not 3D assets.</p>
      </section> : manifest ? <div className="mx-auto max-w-[1600px]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><button className="text-xs text-[#77766e] hover:text-[#a24e35]" onClick={() => { if (dirty && !window.confirm("Discard unsaved scene edits?")) return; setDetail(null); setManifest(null); }}>← Project scenes</button><h2 className="mt-1 text-xl font-semibold">{detail.name}</h2><p className="text-xs text-[#77766e]">Version {detail.lockVersion} · {acceptedRevision ? `accepted ${new Date(acceptedRevision.createdAt).toLocaleString()}` : "no accepted revision"}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={!revisionUndoIds.length || !!busy} onClick={() => void undoAccepted()}><RotateCcw className="mr-1.5 h-4 w-4" />Undo branch</Button>
            <Button size="sm" variant="outline" disabled={!revisionRedoIds.length || !!busy} onClick={() => void redoAccepted()}><RotateCw className="mr-1.5 h-4 w-4" />Redo branch</Button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#d5d1c7] bg-[#f8f7f3] px-3 py-2 text-xs font-medium"><Camera className="h-4 w-4" />Save screenshot reference<input className="hidden" type="file" accept="image/*" onChange={event => { const file = event.target.files?.[0]; if (file) void addScreenshot(file); event.target.value = ""; }} /></label>
          </div>
        </div>
        {(error || notice || busy) && <div className={`mb-3 flex items-center gap-2 rounded-lg px-4 py-3 text-sm ${error ? "bg-[#f6dfd8] text-[#8c3527]" : "bg-[#e5e9df] text-[#4f604a]"}`}>{error ? <CircleAlert className="h-4 w-4 shrink-0" /> : <Activity className="h-4 w-4 shrink-0" />}{error || notice || busy}</div>}
        {activeRevision?.status === "candidate" && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#d6b99b] bg-[#f5eadd] px-4 py-3"><div><b className="text-sm">Candidate preview</b><p className="text-xs text-[#786656]">Review this branch before accepting. It does not replace the accepted scene.</p></div><div className="flex gap-2"><Button data-testid="button-discard-scene-candidate" size="sm" variant="outline" onClick={() => void discardRevision(activeRevision)}><X className="mr-1 h-4 w-4" />Discard</Button><Button data-testid="button-accept-scene-candidate" size="sm" onClick={() => void acceptCandidate(activeRevision)}><Check className="mr-1 h-4 w-4" />Accept revision</Button></div></div>}
        {differsFromAccepted && <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[#d5d1c7] bg-[#f8f7f3] px-4 py-2 text-xs"><span>Preview differs from the accepted revision. Export is held until accepted or reverted.</span><Button size="sm" variant="outline" onClick={() => { if (dirty && !window.confirm("Discard the current preview and unsaved edits?")) return; setManifest(acceptedRevision!.manifest as SceneManifest); setSavedManifest(JSON.stringify(acceptedRevision!.manifest)); setCandidateId(null); setCandidateParentId(acceptedRevision!.id); }}>Return to accepted</Button></div>}
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            <SceneViewport key={rendererAttempt} manifest={manifest} files={sceneFiles} picking={panel === "measure" && pendingMeasurement.length < 2} measurementPoints={pendingMeasurement} onPick={point => setPendingMeasurement(current => [...current, point].slice(0, 2))} onDimensions={setAssetDimensions} onImportedCameras={setImportedCameras} onRetry={() => { setError(""); setRendererAttempt(attempt => attempt + 1); }} onError={setError} onCamera={camera => setManifest(current => current ? { ...current, camera } : current)} />
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#d5d1c7] bg-[#f8f7f3] p-3">
                {(["assets", "measure", "camera", "light", "history"] as const).map((key, index) => {
                  const labels = ["Assets", "Measure", "Camera", "Lighting", "History"], icons = [Layers3, Gauge, Camera, SlidersHorizontal, History], Icon = icons[index];
                  return <button key={key} onClick={() => { setPanel(key); if (key !== "measure") setPendingMeasurement([]); }} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${panel === key ? "bg-[#32352f] text-[#f3f0e8]" : "text-[#696a62] hover:bg-[#ebe8df]"}`}><Icon className="h-3.5 w-3.5" />{labels[index]}</button>;
                })}
                <span className="ml-auto text-[11px] text-[#77766e]">{manifest.assets.length} placed · {sceneFiles.length} files</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[#d5d1c7] bg-[#f8f7f3] px-3 text-xs text-[#6f7068]"><ShieldCheck className={`h-4 w-4 ${verification.length ? "text-[#b75b3a]" : "text-[#5d7957]"}`} />{verification.length ? "Verification needed" : "Scale checks clear"}</div>
            </div>
          </div>
          <aside className="max-h-[calc(100dvh-180px)] overflow-y-auto rounded-xl border border-[#d5d1c7] bg-[#f8f7f3]">
            {panel === "assets" && <div className="p-4">
                <div className="flex items-start justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#a24e35]">Scene inventory</p><h3 className="mt-1 font-serif text-2xl">Objects & scale</h3></div><button onClick={() => productInput.current?.click()} className="rounded-md bg-[#343630] p-2 text-white" aria-label="Add product model"><Plus className="h-4 w-4" /></button></div>
              <div className="mt-4 rounded-lg bg-[#ece9e1] p-3">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">Original source model</span><div className="flex items-center gap-2">{pendingNativeFile && <Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => void downloadPendingNative()} disabled={!!busy}><ArrowDownToLine className="mr-1 h-3.5 w-3.5" />Original .skp</Button>}<Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => void downloadOriginalSource()} disabled={!!busy}><ArrowDownToLine className="mr-1 h-3.5 w-3.5" />Original file</Button><span className="rounded bg-[#dfe5da] px-2 py-1 text-[10px] font-semibold text-[#53684e]">LOCKED GEOMETRY</span></div></div>
                <Field label="Source units"><Select value={manifest.sourceUnits} disabled={sourceIsGlb} onValueChange={value => updateManifest(current => ({ ...current, sourceUnits: value as RenderUnits }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{units.map(unit => <SelectItem key={unit} value={unit} disabled={sourceIsGlb && unit !== "m"}>{unit}</SelectItem>)}</SelectContent></Select></Field>
                <div className="mt-3 flex gap-2"><Button size="sm" disabled={sourceIsGlb} variant={manifest.sourceUpAxis === "y" ? "default" : "outline"} onClick={() => updateManifest(current => ({ ...current, sourceUpAxis: "y" }))}>Y up</Button><Button size="sm" disabled={sourceIsGlb} variant={manifest.sourceUpAxis === "z" ? "default" : "outline"} onClick={() => updateManifest(current => ({ ...current, sourceUpAxis: "z" }))}>Z up</Button><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={manifest.unitsConfirmed} onChange={event => updateManifest(current => ({ ...current, unitsConfirmed: event.target.checked }))} />Units confirmed</label></div>
                {assetDimensions.source && <p className="mt-2 text-[11px] text-[#6d7167]">Original dimensions {assetDimensions.source.map(value => value.toFixed(3)).join(" × ")} m · geometry unchanged</p>}
                 {sourceFile?.sketchup && <p className="mt-2 text-[11px] leading-4 text-[#6d7167]">SketchUp helper metadata retained: {sourceFile.sketchup.sourceUnits} · {sourceFile.sketchup.sourceUpAxis}-up · saved camera{sourceFile.sketchup.componentNames.length ? ` · ${sourceFile.sketchup.componentNames.length} component names` : ""}.</p>}
                <p className="mt-2 text-[11px] text-[#79776e]">{sourceIsGlb ? "GLB source uses metres and Y-up as authored." : "Source root receives uniform unit conversion only. No fit-to-measurement scaling."}</p>
              </div>
              <div className="mt-3 flex gap-2"><Input placeholder="Product label" value={assetName} onChange={event => setAssetName(event.target.value)} /><label className="grid cursor-pointer place-items-center rounded-md border border-[#d5d1c7] px-3"><Upload className="h-4 w-4" /><input ref={productInput} className="hidden" type="file" accept=".glb,.obj,.zip" onChange={event => { const file = event.target.files?.[0] || null; setAssetFile(file); if (file?.name.toLowerCase().endsWith(".glb")) setAssetUnits("m"); event.target.value = ""; }} /></label></div>
              {assetFile && <div className="mt-2 space-y-2 rounded-lg border border-[#d5d1c7] p-3"><p className="truncate text-xs">{assetFile.name}</p><Field label="Product units"><Select value={assetUnits} disabled={assetFile.name.toLowerCase().endsWith(".glb")} onValueChange={value => setAssetUnits(value as RenderUnits)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{units.map(unit => <SelectItem key={unit} value={unit} disabled={assetFile.name.toLowerCase().endsWith(".glb") && unit !== "m"}>{unit}</SelectItem>)}</SelectContent></Select></Field><Button size="sm" className="w-full" onClick={() => void uploadProduct()} disabled={!!busy}>Upload & place model</Button></div>}
               <div className="my-3 flex items-center gap-2"><span className="h-px flex-1 bg-[#ddd9d0]" /><ArtworkAssetPicker onImage={uploadImage} /><span className="h-px flex-1 bg-[#ddd9d0]" /></div><p className="-mt-2 mb-3 text-[10px] leading-4 text-[#77766e]">Furniture photos are appearance guides only; use 3D model assets to place actual furniture.</p>
              <div className="space-y-3">{manifest.assets.map((asset, index) => <article key={asset.id} className="rounded-lg border border-[#ddd9d0] p-3">
                <div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-[#e8e4da] text-xs font-semibold">{String(index + 1).padStart(2, "0")}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{asset.name}</p><p className="text-[10px] uppercase tracking-widest text-[#87857c]">{asset.kind} · {asset.units}</p></div><button onClick={() => editAsset(asset.id, { visible: !asset.visible })} title={asset.visible ? "Hide object" : "Show object"}>{asset.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button><button onClick={() => updateManifest(current => ({ ...current, assets: current.assets.filter(item => item.id !== asset.id) }))} aria-label={`Remove ${asset.name}`}><Trash2 className="h-4 w-4 text-[#9d4e39]" /></button></div>
                <div className="mt-3 grid grid-cols-3 gap-2">{(["x","y","z"] as const).map((axis, axisIndex) => <Field key={axis} label={`Position ${axis}`}><Input aria-label={`${asset.name} position ${axis}`} type="number" step="0.01" value={asset.position[axisIndex]} onChange={event => editAsset(asset.id, { position: asset.position.map((value, index) => index === axisIndex ? Number(event.target.value) : value) as [number,number,number] })} /></Field>)}</div>
                <div className="mt-2 grid grid-cols-4 gap-2"><Field label="Scale"><Input aria-label={`${asset.name} uniform scale`} type="number" min=".001" step=".01" value={asset.scale} onChange={event => editAsset(asset.id, { scale: Math.max(.001, Number(event.target.value)) })} /></Field>{(["X","Y","Z"] as const).map((axis, axisIndex) => <Field key={axis} label={`Rot ${axis}°`}><Input aria-label={`${asset.name} rotation ${axis}`} type="number" step="1" value={asset.rotation[axisIndex]} onChange={event => editAsset(asset.id, { rotation: asset.rotation.map((value, index) => index === axisIndex ? Number(event.target.value) : value) as [number,number,number] })} /></Field>)}</div>
                {asset.kind === "model" && assetDimensions[asset.id] && <p className="mt-2 text-[11px] text-[#6d7167]">Current dimensions {assetDimensions[asset.id].map(value => value.toFixed(3)).join(" × ")} m · uniform scale applied</p>}
                {asset.kind === "artwork" && <div className="mt-2 grid grid-cols-2 gap-2"><Field label="Artwork width · m"><Input type="number" min=".001" step=".01" value={asset.widthMeters} onChange={event => editArtworkDimension(asset.id, "widthMeters", Math.max(.001, Number(event.target.value)))} /></Field><Field label="Artwork height · m"><Input type="number" min=".001" step=".01" value={asset.heightMeters} onChange={event => editArtworkDimension(asset.id, "heightMeters", Math.max(.001, Number(event.target.value)))} /></Field><p className="col-span-2 text-[11px] text-[#6d7167]">Image ratio locked to source: {((asset.widthMeters || 1) / (asset.heightMeters || 1)).toFixed(4)} : 1</p></div>}
                {asset.kind === "model" && !asset.material && <Button size="sm" variant="outline" className="mt-2 h-7 text-[11px]" onClick={() => editAsset(asset.id, { material: { color: "#c8c3b8", roughness: .72, metalness: 0 } })}>Add material override</Button>}
                {asset.kind === "model" && asset.material && <><div className="mt-3 grid grid-cols-[auto_1fr_1fr] items-end gap-2"><Field label="Color"><input type="color" value={asset.material.color} onChange={event => editAsset(asset.id, { material: { ...asset.material!, color: event.target.value } })} className="h-9 w-10 rounded border" /></Field><Field label={`Rough ${asset.material.roughness.toFixed(2)}`}><Slider min={0} max={1} step={.01} value={[asset.material.roughness]} onValueChange={value => editAsset(asset.id, { material: { ...asset.material!, roughness: value[0] } })} /><Input className="mt-1 h-7 text-xs" aria-label={`${asset.name} roughness value`} type="number" min="0" max="1" step=".01" value={asset.material.roughness} onChange={event => editAsset(asset.id, { material: { ...asset.material!, roughness: Math.min(1, Math.max(0, Number(event.target.value))) } })} /></Field><Field label={`Metal ${asset.material.metalness.toFixed(2)}`}><Slider min={0} max={1} step={.01} value={[asset.material.metalness]} onValueChange={value => editAsset(asset.id, { material: { ...asset.material!, metalness: value[0] } })} /><Input className="mt-1 h-7 text-xs" aria-label={`${asset.name} metalness value`} type="number" min="0" max="1" step=".01" value={asset.material.metalness} onChange={event => editAsset(asset.id, { material: { ...asset.material!, metalness: Math.min(1, Math.max(0, Number(event.target.value))) } })} /></Field></div><div className="mt-2 flex items-end gap-2"><label className="flex-1 cursor-pointer rounded-md border border-[#d5d1c7] px-3 py-2 text-xs">{asset.material.textureFileId ? "Replace texture image" : "Add texture image"}<input className="hidden" type="file" accept="image/*" onChange={event => { const file = event.target.files?.[0]; if (file) void uploadMaterialTexture(asset.id, file); event.target.value = ""; }} /></label>{asset.material.textureFileId && <Field label="Repeat metres"><Input type="number" min=".01" step=".01" value={asset.material.repeatMeters || 1} onChange={event => editAsset(asset.id, { material: { ...asset.material!, repeatMeters: Math.max(.01, Number(event.target.value)) } })} /></Field>}</div></>}
                <Button size="sm" variant="ghost" className="mt-2 h-7 px-2 text-[11px]" onClick={() => addInstance(asset)} disabled={manifest.assets.length >= RENDER_LIMITS.instances}><Copy className="mr-1.5 h-3.5 w-3.5" />Duplicate instance</Button>
              </article>)}</div>
            </div>}
            {panel === "measure" && <div className="space-y-4 p-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#a24e35]">Physical verification</p><h3 className="font-serif text-2xl">Measure the source</h3><p className="text-xs leading-5 text-[#73746d]">Click two points on original structural geometry. Furniture is excluded. Enter the independently confirmed physical length and unit; endpoints remain metre coordinates.</p><div className="rounded-lg bg-[#ece9e1] p-3 text-sm">Picked points <b>{pendingMeasurement.length} / 2</b><button onClick={() => setPendingMeasurement([])} className="float-right text-xs text-[#a24e35]">Reset points</button></div><Field label="Measurement label"><Input value={measureLabel} onChange={event => setMeasureLabel(event.target.value)} placeholder="e.g. North wall" /></Field><div className="grid grid-cols-[1fr_90px] gap-2"><Field label="Confirmed length"><Input type="number" min="0" step="any" value={measureLength} onChange={event => setMeasureLength(event.target.value)} /></Field><Field label="Unit"><Select value={measureUnit} onValueChange={value => setMeasureUnit(value as RenderUnits)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{units.map(unit => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></Field></div><Button onClick={addMeasurement} disabled={pendingMeasurement.length !== 2 || !measureLabel.trim() || Number(measureLength) <= 0} className="w-full">Confirm measurement</Button><div className="space-y-2">{manifest.measurements.map((measurement, index) => { const actual = Math.hypot(...measurement.start.map((v,i) => v - measurement.end[i])); const allowed = Math.max(.001, measurement.expectedMeters * .001); return <div key={`${measurement.label}-${index}`} className="rounded-lg border border-[#ddd9d0] p-3"><div className="flex justify-between gap-2"><b className="text-sm">{measurement.label}</b><button onClick={() => updateManifest(current => ({ ...current, measurements: current.measurements.filter((_, i) => i !== index) }))}><X className="h-4 w-4" /></button></div><p className="mt-1 text-xs">Actual {actual.toFixed(4)} m · confirmed {measurement.expectedMeters.toFixed(4)} m</p><p className={`mt-1 text-xs ${Math.abs(actual-measurement.expectedMeters) <= allowed ? "text-[#58704f]" : "text-[#a24e35]"}`}>{Math.abs(actual-measurement.expectedMeters) <= allowed ? "Within tolerance" : "Mismatch — correct units or endpoints; never scale geometry"}</p></div>; })}</div></div>}
            {panel === "camera" && <div className="space-y-4 p-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#a24e35]">Saved view</p><h3 className="font-serif text-2xl">Camera match</h3><p className="text-xs text-[#73746d]">Orbit to frame the same view as your screenshot reference, or enter the saved camera vectors exactly.</p>
              <Field label="Projection"><Select value={manifest.camera.type} onValueChange={value => updateManifest(current => ({ ...current, camera: { ...current.camera, type: value as "perspective" | "orthographic" } }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="perspective">Perspective</SelectItem><SelectItem value="orthographic">Orthographic</SelectItem></SelectContent></Select></Field>
              <Field label="Imported model camera"><Select value={selectedImportedCamera} onValueChange={value => { const imported = importedCameras[Number(value)]; if (!imported) return; setSelectedImportedCamera(value); updateManifest(current => ({ ...current, camera: { ...current.camera, type: imported.type, position: imported.position, target: imported.target, up: imported.up, fov: imported.fov, orthoHeight: imported.orthoHeight, aspect: imported.aspect } })); }}><SelectTrigger><SelectValue placeholder={importedCameras.length ? "Choose imported camera" : "No model cameras"} /></SelectTrigger><SelectContent>{importedCameras.map((camera, index) => <SelectItem key={`${camera.name}-${index}`} value={String(index)}>{camera.name} · {camera.type}</SelectItem>)}</SelectContent></Select></Field>
              <VectorFields label="Position · metres" value={manifest.camera.position} onChange={position => updateManifest(current => ({ ...current, camera: { ...current.camera, position } }))} />
              <VectorFields label="Target · metres" value={manifest.camera.target} onChange={target => updateManifest(current => ({ ...current, camera: { ...current.camera, target } }))} />
              <VectorFields label="Up vector" value={manifest.camera.up} step={.001} onChange={up => updateManifest(current => ({ ...current, camera: { ...current.camera, up } }))} />
              <Field label={`Field of view · ${manifest.camera.fov}°`}><Slider min={5} max={150} value={[manifest.camera.fov]} onValueChange={value => updateManifest(current => ({ ...current, camera: { ...current.camera, fov: value[0] } }))} /><Input aria-label="Camera field of view" type="number" min="5" max="150" step=".1" value={manifest.camera.fov} onChange={event => updateManifest(current => ({ ...current, camera: { ...current.camera, fov: Math.min(150, Math.max(5, Number(event.target.value))) } }))} /></Field>
              <Field label={`Orthographic height · ${manifest.camera.orthoHeight.toFixed(2)} m`}><Slider min={.1} max={80} step={.1} value={[manifest.camera.orthoHeight]} onValueChange={value => updateManifest(current => ({ ...current, camera: { ...current.camera, orthoHeight: value[0] } }))} /><Input aria-label="Orthographic height" type="number" min=".1" step=".01" value={manifest.camera.orthoHeight} onChange={event => updateManifest(current => ({ ...current, camera: { ...current.camera, orthoHeight: Math.max(.1, Number(event.target.value)) } }))} /></Field>
              <Field label={`Aspect ratio · ${manifest.camera.aspect.toFixed(3)}`}><Input aria-label="Camera aspect ratio" type="number" min=".25" max="4" step=".01" value={manifest.camera.aspect} onChange={event => updateManifest(current => ({ ...current, camera: { ...current.camera, aspect: Math.min(4, Math.max(.25, Number(event.target.value))) } }))} /></Field>
              {manifest.screenshotFileId && <div><p className="mb-2 text-xs text-[#59714e]">Reference screenshot attached · compare visually, then orbit to match.</p><img src={sceneFiles.find(file => file.id === manifest.screenshotFileId)?.url} alt="Uploaded reference view for camera matching" className="max-h-48 w-full rounded-lg border object-contain bg-[#e9e6df]" /></div>}</div>}
            {panel === "light" && <div className="space-y-5 p-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#a24e35]">Physical light rig</p><h3 className="font-serif text-2xl">Material & light</h3><Field label={`Exposure · ${manifest.lighting.exposure.toFixed(2)}`}><Slider min={.1} max={5} step={.05} value={[manifest.lighting.exposure]} onValueChange={value => updateManifest(current => ({ ...current, lighting: { ...current.lighting, exposure: value[0] } }))} /></Field><Field label={`Ambient fill · ${manifest.lighting.ambient.toFixed(2)}`}><Slider min={0} max={5} step={.05} value={[manifest.lighting.ambient]} onValueChange={value => updateManifest(current => ({ ...current, lighting: { ...current.lighting, ambient: value[0] } }))} /></Field><Field label={`Sun intensity · ${manifest.lighting.sunIntensity.toFixed(2)}`}><Slider min={0} max={10} step={.05} value={[manifest.lighting.sunIntensity]} onValueChange={value => updateManifest(current => ({ ...current, lighting: { ...current.lighting, sunIntensity: value[0] } }))} /></Field><Field label="Backdrop"><input type="color" value={manifest.lighting.background} onChange={event => updateManifest(current => ({ ...current, lighting: { ...current.lighting, background: event.target.value } }))} className="h-10 w-full rounded border border-[#d5d1c7]" /></Field><p className="text-xs text-[#77766e]">Physically based materials, ACES exposure, soft shadows, ambient fill.</p></div>}
            {panel === "history" && <div className="p-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#a24e35]">Revision branches</p><h3 className="mb-4 mt-1 font-serif text-2xl">Scene history</h3>{revisions.length ? <div className="space-y-2">{[...revisions].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(revision => <div key={revision.id} className="rounded-lg border border-[#ddd9d0] p-3"><div className="flex items-center justify-between gap-2"><span className={`rounded px-2 py-1 text-[10px] uppercase tracking-wider ${revision.status === "accepted" ? "bg-[#e2e9dc] text-[#4d6447]" : revision.status === "candidate" ? "bg-[#f3e2ce] text-[#81532d]" : "bg-[#ece9e1] text-[#77766e]"}`}>{revision.status}</span><span className="text-[10px] text-[#85837b]">{new Date(revision.createdAt).toLocaleString()}</span></div><p className="mt-2 text-sm font-semibold">{revision.label}</p><p className="mt-1 text-[11px] text-[#77766e]">{revision.parentId ? "Branched from prior revision" : "Root revision"} · {revision.manifest.mode}</p><div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => { if (revision.manifest.mode === "scene") { setManifest(revision.manifest); setCandidateId(revision.status === "candidate" ? revision.id : null); setCandidateParentId(revision.status === "accepted" ? revision.id : revision.parentId); } }}>Preview</Button>{revision.status === "candidate" && <Button size="sm" onClick={() => void acceptCandidate(revision)}>Accept</Button>}{revision.status === "accepted" && revision.id !== detail.headId && <Button size="sm" variant="outline" onClick={() => void restoreRevision(revision)}>Restore branch</Button>}</div></div>)}</div> : <div className="rounded-lg border border-dashed border-[#c8c3b8] p-6 text-sm text-[#77766e]">Save a candidate after verifying source units and measurements. Accepted revisions remain immutable.</div>}</div>}
            {verification.length > 0 && <div className="mx-4 mb-4 rounded-lg bg-[#f4e3d9] p-3 text-xs text-[#843f2c]"><b>Export held</b><ul className="mt-1 list-disc space-y-1 pl-4">{verification.map((issue,index) => <li key={index}>{issue}</li>)}</ul></div>}
          </aside>
        </div>
      </div> : <div className="mx-auto max-w-2xl rounded-xl border border-[#d5d1c7] bg-[#f8f7f3] p-8"><h2 className="font-serif text-2xl">This document has no accepted scene revision.</h2><p className="mt-2 text-sm text-[#77766e]">Open a workspace with a saved source model or create a new one.</p><Button className="mt-4" onClick={() => { setDetail(null); setManifest(null); }}>Return to project scenes</Button></div>}
    </div>
  </main>;
}
