import type { LengthUnit, Point } from "./elevationGeometry";

export type ArtworkDraftItem = {
  id: string;
  fileName: string;
  fileType: string;
  lastModified: number;
  width: number;
  height: number;
  unit: LengthUnit;
  center?: Point;
};

export type ElevationArtworkDraftMetadata = {
  projectId: string;
  wallWidth: number;
  wallHeight: number;
  wallUnit: LengthUnit;
  elevationPoints: Point[];
  roomPoints: Point[];
  elevationFile?: { fileName: string; fileType: string; lastModified: number };
  roomFile?: { fileName: string; fileType: string; lastModified: number };
  artworks: ArtworkDraftItem[];
  initialRoomInstructions: string;
};

const DB_NAME = "ai-render-artwork-drafts";
const STORE_NAME = "images";
const DB_VERSION = 1;
const metadataKey = (scope: string) => `ai-render-artwork-draft:${scope}`;
const blobKey = (scope: string, id: string) => `${scope}:${id}`;

/** Unit dropdowns label/reinterpret an entered measurement; they never mutate its number. */
export function reinterpretMeasurementUnit(value: number, unit: LengthUnit): { value: number; unit: LengthUnit } {
  return { value, unit };
}

export function saveDraftMetadata(scope: string, draft: ElevationArtworkDraftMetadata): void {
  localStorage.setItem(metadataKey(scope), JSON.stringify(draft));
}

export function parseDraftMetadata(stored: string | null): ElevationArtworkDraftMetadata | null {
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored);
    if (!parsed || !Array.isArray(parsed.artworks) || !Array.isArray(parsed.elevationPoints) || !Array.isArray(parsed.roomPoints)) return null;
    return {
      ...parsed,
      initialRoomInstructions: typeof parsed.initialRoomInstructions === "string"
        ? parsed.initialRoomInstructions
        : (typeof parsed.photorealInstructions === "string" ? parsed.photorealInstructions : ""),
    } as ElevationArtworkDraftMetadata;
  } catch {
    return null;
  }
}

export function loadDraftMetadata(scope: string): ElevationArtworkDraftMetadata | null {
  return parseDraftMetadata(localStorage.getItem(metadataKey(scope)));
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open artwork draft storage."));
  });
}

export async function putDraftBlob(scope: string, id: string, blob: Blob): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(blob, blobKey(scope, id));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

export async function getDraftBlob(scope: string, id: string): Promise<Blob | null> {
  const database = await openDatabase();
  const result = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(blobKey(scope, id));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  database.close();
  return result || null;
}

export async function deleteDraftBlob(scope: string, id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(blobKey(scope, id));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

export async function clearArtworkDraft(scope: string): Promise<void> {
  localStorage.removeItem(metadataKey(scope));
  const database = await openDatabase();
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    keys.filter(key => String(key).startsWith(`${scope}:`)).forEach(key => store.delete(key));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}