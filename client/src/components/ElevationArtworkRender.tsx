import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Upload, Plus, Trash2, RotateCcw, Wand2, Loader2 } from "lucide-react";
import { aspectPreservingArtworkQuad, clampArtworkCenterToWall, convertLength, physicalArtworkQuad, projectPoint, quadFitsWithinWall, rectangleQuad, solveHomography, type LengthUnit, type Point, type Quad } from "@/lib/elevationGeometry";
import { clearArtworkDraft, deleteDraftBlob, getDraftBlob, loadDraftMetadata, putDraftBlob, reinterpretMeasurementUnit, saveDraftMetadata } from "@/lib/elevationArtworkDraft";
import { sortProjectsForDropdown } from "@/lib/projectSort";
import type { Project } from "@shared/schema";

type Artwork = {
  id: string;
  file: File;
  url: string;
  width: number;
  height: number;
  unit: "cm" | "in";
  center?: Point;
};

type Props = {
  projects: Project[];
  projectId: string;
  draftScope: string;
  onProjectChange: (id: string) => void;
  onPreview: (render: { imageData: string; mimeType: string; styleId: string; styleName: string }) => void;
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("An uploaded image could not be read."));
    image.src = url;
  });
}

function eventPoint(event: React.MouseEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement): Point {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - bounds.left) * canvas.width / bounds.width,
    y: (event.clientY - bounds.top) * canvas.height / bounds.height,
  };
}

function affineTriangle(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  source: [Point, Point, Point],
  target: [Point, Point, Point],
) {
  const [s0, s1, s2] = source;
  const [d0, d1, d2] = target;
  const det = s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(det) < 1e-8) return;
  const coefficients = (v0: number, v1: number, v2: number) => [
    (v0 * (s1.y - s2.y) + v1 * (s2.y - s0.y) + v2 * (s0.y - s1.y)) / det,
    (v0 * (s2.x - s1.x) + v1 * (s0.x - s2.x) + v2 * (s1.x - s0.x)) / det,
    (v0 * (s1.x * s2.y - s2.x * s1.y) + v1 * (s2.x * s0.y - s0.x * s2.y) + v2 * (s0.x * s1.y - s1.x * s0.y)) / det,
  ];
  const x = coefficients(d0.x, d1.x, d2.x);
  const y = coefficients(d0.y, d1.y, d2.y);
  context.save();
  context.beginPath();
  context.moveTo(d0.x, d0.y);
  context.lineTo(d1.x, d1.y);
  context.lineTo(d2.x, d2.y);
  context.closePath();
  context.clip();
  context.transform(x[0], y[0], x[1], y[1], x[2], y[2]);
  context.drawImage(image, 0, 0);
  context.restore();
}

function drawPerspective(context: CanvasRenderingContext2D, image: HTMLImageElement, quad: Quad) {
  const source: Quad = [{ x: 0, y: 0 }, { x: image.width, y: 0 }, { x: image.width, y: image.height }, { x: 0, y: image.height }];
  const transform = solveHomography(source, quad);
  const divisions = 18;
  const at = (x: number, y: number) => projectPoint(transform, { x, y });
  for (let row = 0; row < divisions; row++) {
    for (let col = 0; col < divisions; col++) {
      const x0 = image.width * col / divisions, x1 = image.width * (col + 1) / divisions;
      const y0 = image.height * row / divisions, y1 = image.height * (row + 1) / divisions;
      const s00 = { x: x0, y: y0 }, s10 = { x: x1, y: y0 }, s11 = { x: x1, y: y1 }, s01 = { x: x0, y: y1 };
      const d00 = at(x0, y0), d10 = at(x1, y0), d11 = at(x1, y1), d01 = at(x0, y1);
      affineTriangle(context, image, [s00, s10, s11], [d00, d10, d11]);
      affineTriangle(context, image, [s00, s11, s01], [d00, d11, d01]);
    }
  }
}

export function ElevationArtworkRender({ projects, projectId, draftScope, onProjectChange, onPreview }: Props) {
  const elevationCanvas = useRef<HTMLCanvasElement>(null);
  const roomCanvas = useRef<HTMLCanvasElement>(null);
  const canvasDrawRevision = useRef(0);
  const [elevation, setElevation] = useState<{ file: File; url: string } | null>(null);
  const [room, setRoom] = useState<{ file: File; url: string } | null>(null);
  const [elevationPoints, setElevationPoints] = useState<Point[]>([]);
  const [roomPoints, setRoomPoints] = useState<Point[]>([]);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [activeArtwork, setActiveArtwork] = useState<string>("");
  const [wallWidth, setWallWidth] = useState(0);
  const [wallHeight, setWallHeight] = useState(0);
  const [wallUnit, setWallUnit] = useState<LengthUnit>("cm");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [showClearDraft, setShowClearDraft] = useState(false);
  const [initialRoomInstructions, setInitialRoomInstructions] = useState("");
  const [stageOneDataUrl, setStageOneDataUrl] = useState<string | null>(null);
  const [elevationCanvasSize, setElevationCanvasSize] = useState({ width: 1, height: 1 });
  const inputRevisionRef = useRef(0);
  const clearingDraftRef = useRef(false);
  const imagesRef = useRef<{ elevation: typeof elevation; room: typeof room; artworks: Artwork[] }>({ elevation: null, room: null, artworks: [] });

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const draft = loadDraftMetadata(draftScope);
      if (!draft) {
        if (!cancelled) setDraftReady(true);
        return;
      }
      const [elevationBlob, roomBlob, ...artworkBlobs] = await Promise.all([
        getDraftBlob(draftScope, "elevation"),
        getDraftBlob(draftScope, "room"),
        ...draft.artworks.map(item => getDraftBlob(draftScope, `artwork:${item.id}`)),
      ]);
      if (cancelled) return;
      if (draft.elevationFile && elevationBlob) {
        const file = new File([elevationBlob], draft.elevationFile.fileName, { type: draft.elevationFile.fileType, lastModified: draft.elevationFile.lastModified });
        setElevation({ file, url: URL.createObjectURL(file) });
      }
      if (draft.roomFile && roomBlob) {
        const file = new File([roomBlob], draft.roomFile.fileName, { type: draft.roomFile.fileType, lastModified: draft.roomFile.lastModified });
        setRoom({ file, url: URL.createObjectURL(file) });
      }
      setArtworks(draft.artworks.flatMap((item, index) => {
        const blob = artworkBlobs[index];
        if (!blob) return [];
        const file = new File([blob], item.fileName, { type: item.fileType, lastModified: item.lastModified });
        return [{ id: item.id, file, url: URL.createObjectURL(file), width: item.width, height: item.height, unit: item.unit, center: item.center }];
      }));
      setActiveArtwork(draft.artworks[0]?.id || "");
      setWallWidth(draft.wallWidth);
      setWallHeight(draft.wallHeight);
      setWallUnit(draft.wallUnit);
      setElevationPoints(draft.elevationPoints);
      setRoomPoints(draft.roomPoints);
      setInitialRoomInstructions(draft.initialRoomInstructions);
      if (draft.projectId) onProjectChange(draft.projectId);
      setDraftReady(true);
    };
    void restore().catch(() => setDraftReady(true));
    return () => { cancelled = true; };
  // Restore once for the authenticated user's scoped draft.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftScope]);

  useEffect(() => {
    if (!draftReady || clearingDraftRef.current) return;
    try {
      saveDraftMetadata(draftScope, {
        projectId,
        wallWidth,
        wallHeight,
        wallUnit,
        elevationPoints,
        roomPoints,
        elevationFile: elevation ? { fileName: elevation.file.name, fileType: elevation.file.type, lastModified: elevation.file.lastModified } : undefined,
        roomFile: room ? { fileName: room.file.name, fileType: room.file.type, lastModified: room.file.lastModified } : undefined,
        artworks: artworks.map(item => ({
          id: item.id, fileName: item.file.name, fileType: item.file.type, lastModified: item.file.lastModified,
          width: item.width, height: item.height, unit: item.unit, center: item.center,
        })),
        initialRoomInstructions,
      });
    } catch {
      setError("Could not save artwork draft metadata in this browser.");
    }
  }, [draftReady, draftScope, projectId, wallWidth, wallHeight, wallUnit, elevationPoints, roomPoints, elevation, room, artworks, initialRoomInstructions]);

  useEffect(() => {
    inputRevisionRef.current += 1;
    setStageOneDataUrl(null);
  }, [projectId, wallWidth, wallHeight, wallUnit, elevationPoints, roomPoints, elevation, room, artworks, initialRoomInstructions]);

  useEffect(() => {
    imagesRef.current = { elevation, room, artworks };
  }, [elevation, room, artworks]);

  useEffect(() => () => {
    const current = imagesRef.current;
    if (current.elevation) URL.revokeObjectURL(current.elevation.url);
    if (current.room) URL.revokeObjectURL(current.room.url);
    current.artworks.forEach(item => URL.revokeObjectURL(item.url));
  }, []);

  const upload = (kind: "elevation" | "room", setter: typeof setElevation) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setter(previous => {
      if (previous) URL.revokeObjectURL(previous.url);
      return { file, url: URL.createObjectURL(file) };
    });
    void putDraftBlob(draftScope, kind, file).catch(() => setError("Could not store this image draft in your browser."));
    setElevationPoints([]);
    setRoomPoints([]);
    setError("");
  };

  useEffect(() => {
    const revision = ++canvasDrawRevision.current;
    const draw = async (canvas: HTMLCanvasElement | null, source: { url: string } | null, points: Point[]) => {
      if (!canvas || !source) return;
      const image = await loadImage(source.url);
      if (revision !== canvasDrawRevision.current) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      if (canvas === elevationCanvas.current) {
        setElevationCanvasSize({ width: image.naturalWidth, height: image.naturalHeight });
      }
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      points.forEach((point, index) => {
        context.beginPath();
        context.arc(point.x, point.y, Math.max(6, canvas.width / 100), 0, Math.PI * 2);
        context.fillStyle = "#ef4444";
        context.fill();
        context.fillStyle = "white";
        context.font = `bold ${Math.max(12, canvas.width / 60)}px sans-serif`;
        context.fillText(String(index + 1), point.x - 4, point.y + 5);
      });
    };
    void draw(elevationCanvas.current, elevation, elevationPoints);
    void draw(roomCanvas.current, room, roomPoints);
  }, [elevation, room, elevationPoints, roomPoints]);

  const addArtwork = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    const added = files.map(file => ({
      id: `${Date.now()}-${file.name}-${Math.random()}`,
      file,
      url: URL.createObjectURL(file),
      width: 0,
      height: 0,
      unit: "cm" as const,
    }));
    setArtworks(previous => [...previous, ...added]);
    added.forEach(item => void putDraftBlob(draftScope, `artwork:${item.id}`, item.file).catch(() => setError("Could not store an artwork image draft in your browser.")));
    if (!activeArtwork && added[0]) setActiveArtwork(added[0].id);
    event.target.value = "";
  };

  const updateArtworkMeasurement = (
    artworkId: string,
    update: Partial<Pick<Artwork, "width" | "height" | "unit">>,
  ) => {
    setArtworks(items => items.map(item => {
      if (item.id !== artworkId) return item;
      const next = { ...item, ...update };
      if (!next.center || wallWidth <= 0 || wallHeight <= 0 || next.width <= 0 || next.height <= 0) return next;
      try {
        return {
          ...next,
          center: clampArtworkCenterToWall(
            next.center,
            convertLength(next.width, next.unit, wallUnit),
            convertLength(next.height, next.unit, wallUnit),
            wallWidth,
            wallHeight,
          ),
        };
      } catch {
        return next;
      }
    }));
  };

  const elevationClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = elevationCanvas.current!;
    const point = eventPoint(event, canvas);
    if (elevationPoints.length < 4) {
      setElevationPoints(previous => [...previous, point]);
      return;
    }
    if (!activeArtwork) return;
    if (wallWidth <= 0 || wallHeight <= 0) {
      setError("Enter positive physical wall width and height before placing artwork.");
      return;
    }
    try {
      const elevationToCanonical = solveHomography(
        elevationPoints as Quad,
        rectangleQuad(0, 0, wallWidth, wallHeight),
      );
      const requestedCenter = projectPoint(elevationToCanonical, point);
      const artwork = artworks.find(item => item.id === activeArtwork)!;
      const width = convertLength(artwork.width, artwork.unit, wallUnit);
      const height = convertLength(artwork.height, artwork.unit, wallUnit);
      const center = clampArtworkCenterToWall(requestedCenter, width, height, wallWidth, wallHeight);
      const wasAdjusted = Math.abs(center.x - requestedCenter.x) > 1e-6 || Math.abs(center.y - requestedCenter.y) > 1e-6;
      setError(wasAdjusted ? `${artwork.file.name} was moved slightly to keep it within the physical wall.` : "");
      setArtworks(items => items.map(item => item.id === activeArtwork ? { ...item, center } : item));
      const nextUnplacedArtwork = artworks.find(item => item.id !== activeArtwork && !item.center);
      if (nextUnplacedArtwork) setActiveArtwork(nextUnplacedArtwork.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not place artwork on this wall.");
    }
  };

  const roomClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (roomPoints.length < 4) setRoomPoints(previous => [...previous, eventPoint(event, roomCanvas.current!)]);
  };

  const createArtworkRender = async () => {
    setError("");
    if (!projectId || !elevation || !room || wallWidth <= 0 || wallHeight <= 0) return setError("Choose a project, upload both images, and enter positive physical wall dimensions.");
    if (elevationPoints.length !== 4 || roomPoints.length !== 4) return setError("Mark all four matching wall corners in both images.");
    if (!artworks.length) return setError("Add at least one artwork image.");
    const missingDimensions = artworks.filter(item => item.width <= 0 || item.height <= 0);
    if (missingDimensions.length) {
      return setError(`Add dimensions for: ${missingDimensions.map(item => item.file.name).join(", ")}.`);
    }
    const missingPlacements = artworks.filter(item => !item.center);
    if (missingPlacements.length) {
      return setError(`Select and click the centre position on the elevation for: ${missingPlacements.map(item => item.file.name).join(", ")}.`);
    }
    const inputRevision = inputRevisionRef.current;
    try {
      setCreating(true);
      const originalRoomImage = await loadImage(room.url);
      let preparedRoomUrl = room.url;
      if (initialRoomInstructions.trim()) {
        const body = new FormData();
        body.append("image", room.file, room.file.name);
        body.append("mode", "initial-room-edit");
        body.append("instructions", initialRoomInstructions.trim());
        const response = await fetch("/api/ai-renders/photoreal", { method: "POST", body, credentials: "include" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Initial room edit failed.");
        preparedRoomUrl = `data:${result.mimeType};base64,${result.imageData}`;
      }
      const roomImage = preparedRoomUrl === room.url ? originalRoomImage : await loadImage(preparedRoomUrl);
      const canvas = document.createElement("canvas");
      canvas.width = roomImage.naturalWidth;
      canvas.height = roomImage.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(roomImage, 0, 0);
      const scaleX = roomImage.naturalWidth / originalRoomImage.naturalWidth;
      const scaleY = roomImage.naturalHeight / originalRoomImage.naturalHeight;
      const preparedRoomPoints = roomPoints.map(point => ({ x: point.x * scaleX, y: point.y * scaleY })) as Quad;
      const canonicalToRoom = solveHomography(rectangleQuad(0, 0, wallWidth, wallHeight), preparedRoomPoints);
      for (const artwork of artworks) {
        const image = await loadImage(artwork.url);
        const width = convertLength(artwork.width, artwork.unit, wallUnit);
        const height = convertLength(artwork.height, artwork.unit, wallUnit);
        const physicalQuad = physicalArtworkQuad(artwork.center!, width, height);
        if (!quadFitsWithinWall(physicalQuad, wallWidth, wallHeight)) throw new Error(`${artwork.file.name} does not fit within the physical wall.`);
        const target = aspectPreservingArtworkQuad(canonicalToRoom, artwork.center!, width, height);
        drawPerspective(context, image, target);
      }
      const dataUrl = canvas.toDataURL("image/png");
      if (inputRevision !== inputRevisionRef.current) throw new Error("Inputs changed while creating. Run Create artwork render again.");
      setStageOneDataUrl(dataUrl);
      const [header, imageData] = dataUrl.split(",");
      onPreview({
        imageData,
        mimeType: header.match(/data:(.*);base64/)?.[1] || "image/png",
        styleId: "elevation-locked",
        styleName: "Elevation Artwork · Arranged",
      });
    } catch (cause) {
      setStageOneDataUrl(null);
      setError(cause instanceof Error ? cause.message : "Could not create the artwork render.");
    } finally {
      setCreating(false);
    }
  };

  const finishPhotoreal = async () => {
    if (!stageOneDataUrl) return;
    setError("");
    setFinishing(true);
    const inputRevision = inputRevisionRef.current;
    try {
      const blob = await (await fetch(stageOneDataUrl)).blob();
      const body = new FormData();
      body.append("image", blob, "arranged-artwork-render.png");
      body.append("preservePlacement", "true");
      body.append("mode", "final-artwork-finish");
      const response = await fetch("/api/ai-renders/photoreal", { method: "POST", body, credentials: "include" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Final photoreal conversion failed.");
      if (inputRevision !== inputRevisionRef.current) throw new Error("Inputs changed during conversion. Recreate the artwork render before finishing.");
      onPreview({
        imageData: result.imageData,
        mimeType: result.mimeType,
        styleId: "elevation-photoreal",
        styleName: "Elevation Artwork · Final Photoreal",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not complete final photoreal conversion.");
    } finally {
      setFinishing(false);
    }
  };

  const resetCalibration = () => {
    setElevationPoints([]);
    setRoomPoints([]);
    setArtworks(items => items.map(item => ({ ...item, center: undefined })));
    setError("");
  };

  const changeWallUnit = (unit: LengthUnit) => {
    if (unit === wallUnit) return;
    setWallWidth(value => reinterpretMeasurementUnit(value, unit).value);
    setWallHeight(value => reinterpretMeasurementUnit(value, unit).value);
    setWallUnit(reinterpretMeasurementUnit(wallWidth, unit).unit);
    setArtworks(items => items.map(item => ({ ...item, center: undefined })));
    setError("");
  };

  const confirmClearDraft = async () => {
    clearingDraftRef.current = true;
    if (elevation) URL.revokeObjectURL(elevation.url);
    if (room) URL.revokeObjectURL(room.url);
    artworks.forEach(item => URL.revokeObjectURL(item.url));
    setElevation(null);
    setRoom(null);
    setElevationPoints([]);
    setRoomPoints([]);
    setArtworks([]);
    setActiveArtwork("");
    setWallWidth(0);
    setWallHeight(0);
    setWallUnit("cm");
    setInitialRoomInstructions("");
    setStageOneDataUrl(null);
    setError("");
    onProjectChange("");
    setShowClearDraft(false);
    try {
      await clearArtworkDraft(draftScope);
    } finally {
      window.setTimeout(() => { clearingDraftRef.current = false; }, 0);
    }
  };

  const elevationArtworkOverlay = () => {
    if (elevationPoints.length !== 4 || wallWidth <= 0 || wallHeight <= 0) return null;
    try {
      const canonicalToElevation = solveHomography(
        rectangleQuad(0, 0, wallWidth, wallHeight),
        elevationPoints as Quad,
      );
      return (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox={`0 0 ${elevationCanvasSize.width} ${elevationCanvasSize.height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {artworks.map((artwork, index) => {
            if (!artwork.center) return null;
            const width = convertLength(artwork.width, artwork.unit, wallUnit);
            const height = convertLength(artwork.height, artwork.unit, wallUnit);
            const quad = aspectPreservingArtworkQuad(
              canonicalToElevation,
              artwork.center,
              width,
              height,
              { x: wallWidth / 2, y: wallHeight / 2 },
            );
            const centre = projectPoint(canonicalToElevation, artwork.center);
            const radius = Math.max(7, elevationCanvasSize.width / 90);
            return (
              <g key={artwork.id}>
                <polygon
                  points={quad.map(point => `${point.x},${point.y}`).join(" ")}
                  fill="none"
                  stroke="#f97316"
                  strokeWidth={Math.max(3, elevationCanvasSize.width / 300)}
                />
                <circle cx={centre.x} cy={centre.y} r={radius} fill="#f97316" />
                <path
                  d={`M ${centre.x - radius / 2} ${centre.y} H ${centre.x + radius / 2} M ${centre.x} ${centre.y - radius / 2} V ${centre.y + radius / 2}`}
                  fill="none"
                  stroke="white"
                  strokeWidth={Math.max(2, elevationCanvasSize.width / 500)}
                />
                <text
                  x={quad[0].x + 5}
                  y={quad[0].y + 22}
                  fill="#f97316"
                  fontSize={Math.max(14, elevationCanvasSize.width / 45)}
                  fontWeight="bold"
                >
                  {index + 1}
                </text>
              </g>
            );
          })}
        </svg>
      );
    } catch {
      return null;
    }
  };

  return <div className="space-y-4">
    <div>
      <Label>Project</Label>
      <Select value={projectId} onValueChange={onProjectChange}>
        <SelectTrigger className="mt-2"><SelectValue placeholder="Select project" /></SelectTrigger>
        <SelectContent>{sortProjectsForDropdown(projects).map(project => <SelectItem key={project.id} value={project.id}>{project.projectName}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="grid grid-cols-2 gap-3">
      <label className="border rounded-md p-3 cursor-pointer text-sm"><Upload className="h-4 w-4 inline mr-2" />Scale elevation<input hidden type="file" accept="image/*" onChange={upload("elevation", setElevation)} /></label>
      <label className="border rounded-md p-3 cursor-pointer text-sm"><Upload className="h-4 w-4 inline mr-2" />Current room<input hidden type="file" accept="image/*" onChange={upload("room", setRoom)} /></label>
    </div>
    <div>
      <Label>Physical wall size from elevation <span className="text-destructive">*</span></Label>
      <div className="mt-2 flex gap-2 items-end">
        <div className="flex-1">
          <Label className="text-xs">Width</Label>
          <Input aria-label="Wall width" type="number" min="0.1" placeholder="Width" value={wallWidth || ""} onChange={event => { setWallWidth(Number(event.target.value)); setArtworks(items => items.map(item => ({ ...item, center: undefined }))); }} />
        </div>
        <span className="pb-2">×</span>
        <div className="flex-1">
          <Label className="text-xs">Height</Label>
          <Input aria-label="Wall height" type="number" min="0.1" placeholder="Height" value={wallHeight || ""} onChange={event => { setWallHeight(Number(event.target.value)); setArtworks(items => items.map(item => ({ ...item, center: undefined }))); }} />
        </div>
        <Select value={wallUnit} onValueChange={changeWallUnit}>
          <SelectTrigger className="w-20"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="cm">cm</SelectItem><SelectItem value="in">in</SelectItem></SelectContent>
        </Select>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Enter the actual width and height of the wall represented by the four marked elevation corners.</p>
    </div>
    <p className="text-xs text-muted-foreground">Mark corners in this order on both images: top-left, top-right, bottom-right, bottom-left. Points remaining: elevation {4 - elevationPoints.length}, room {4 - roomPoints.length}.</p>
    <div className="grid grid-cols-1 gap-3">
      {elevation && <div><Label>Elevation {elevationPoints.length === 4 && "— select artwork, then click its centre"}</Label><div className="relative mt-1 inline-block max-w-full"><canvas ref={elevationCanvas} onClick={elevationClick} className="block h-auto w-auto max-h-72 max-w-full border rounded cursor-crosshair bg-muted" />{elevationArtworkOverlay()}</div></div>}
      {room && <div><Label>Room wall</Label><canvas ref={roomCanvas} onClick={roomClick} className="mt-1 block h-auto w-auto max-h-72 max-w-full border rounded cursor-crosshair bg-muted" /></div>}
    </div>
    <label className="inline-flex items-center cursor-pointer text-sm font-medium"><Plus className="h-4 w-4 mr-1" />Add artwork images<input hidden multiple type="file" accept="image/*" onChange={addArtwork} /></label>
    {artworks.map((artwork, index) => <div key={artwork.id} className={`border rounded-md p-2 ${activeArtwork === artwork.id ? "border-primary" : ""}`} onClick={() => setActiveArtwork(artwork.id)}>
      <div className="flex gap-2 items-center">
        <img src={artwork.url} className="h-12 w-12 object-contain bg-muted rounded" alt="" />
        <div className="flex-1 min-w-0">
          <div className="text-xs truncate mb-1">{index + 1}. {artwork.file.name} {artwork.center ? "✓ placed" : "— select, then click its centre on elevation"}</div>
          <div className="flex gap-1 items-end">
            <div className="flex-1">
              <Label className="text-[11px]">Width</Label>
              <Input
                aria-label="Artwork width"
                type="number"
                min="0.1"
                placeholder="Width"
                value={artwork.width || ""}
                onFocus={event => event.currentTarget.select()}
                onChange={e => {
                  const width = e.target.value === "" ? 0 : Number(e.target.value);
                  if (artwork.width !== width) updateArtworkMeasurement(artwork.id, { width });
                }}
              />
            </div>
            <span className="pb-2">×</span>
            <div className="flex-1">
              <Label className="text-[11px]">Height</Label>
              <Input
                aria-label="Artwork height"
                type="number"
                min="0.1"
                placeholder="Height"
                value={artwork.height || ""}
                onFocus={event => event.currentTarget.select()}
                onChange={e => {
                  const height = e.target.value === "" ? 0 : Number(e.target.value);
                  if (artwork.height !== height) updateArtworkMeasurement(artwork.id, { height });
                }}
              />
            </div>
            <Select value={artwork.unit} onValueChange={(unit: "cm" | "in") => {
              if (artwork.unit !== unit) updateArtworkMeasurement(artwork.id, { unit: reinterpretMeasurementUnit(artwork.width, unit).unit });
            }}><SelectTrigger className="w-20"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="cm">cm</SelectItem><SelectItem value="in">in</SelectItem></SelectContent></Select>
            <Button size="icon" variant="ghost" onClick={event => { event.stopPropagation(); URL.revokeObjectURL(artwork.url); void deleteDraftBlob(draftScope, `artwork:${artwork.id}`).catch(() => setError("Could not remove the stored artwork draft.")); setArtworks(items => items.filter(item => item.id !== artwork.id)); }}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>
      </div>
    </div>)}
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    <div>
      <Label htmlFor="artwork-initial-room-instructions">Initial room-edit instructions (optional)</Label>
      <Textarea
        id="artwork-initial-room-instructions"
        value={initialRoomInstructions}
        maxLength={2000}
        onChange={event => setInitialRoomInstructions(event.target.value)}
        className="mt-2 min-h-[90px]"
        placeholder="E.g. Remove the current painting and frame, reconstruct the blank wall, and preserve all architecture, furniture, materials, lighting setup, and the exact camera angle."
      />
      <p className="mt-1 text-xs text-muted-foreground">Stage 1 prepares the room from these instructions, then places your artwork at its locked calibrated size and position. Stage 2 only integrates shadows, frame depth, and lighting.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button disabled={creating || finishing} onClick={() => void createArtworkRender()}>{creating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Wand2 className="h-4 w-4 mr-2" />}{creating ? "Creating artwork render…" : "Create artwork render"}</Button>
      <Button variant="secondary" disabled={!stageOneDataUrl || creating || finishing} onClick={() => void finishPhotoreal()}>{finishing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Wand2 className="h-4 w-4 mr-2" />}{finishing ? "Converting…" : "Final photoreal conversion"}</Button>
      <Button variant="outline" onClick={resetCalibration}><RotateCcw className="h-4 w-4 mr-2" />Reset marks</Button>
      <Button variant="destructive" onClick={() => setShowClearDraft(true)}><Trash2 className="h-4 w-4 mr-2" />Clear draft</Button>
    </div>
    <p className="text-xs text-muted-foreground">Artwork dimensions are converted to the wall unit and used as absolute physical size. Click a selected artwork's centre to reposition it; placements outside the wall are rejected.</p>
    <Dialog open={showClearDraft} onOpenChange={setShowClearDraft}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Clear artwork draft?</DialogTitle>
          <DialogDescription>This permanently removes the uploaded images, dimensions, calibration marks, and placements stored in this browser. This cannot be undone.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowClearDraft(false)}>Cancel</Button>
          <Button variant="destructive" onClick={() => void confirmClearDraft()}>Clear draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}