import { createHash } from "node:crypto";
import { referencedFileIds, type RenderRevision } from "@shared/renderWorkspace";
import type { StoredRenderFile, StoredResource } from "./renderWorkspaceStore";

export const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

// Stable JSON object ordering; arrays (including instance order) stay intact.
export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJSON(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function renderContentProvenance(
  revision: RenderRevision,
  files: StoredRenderFile[],
  output: StoredRenderFile,
  hashLegacyResource: (resource: StoredResource) => Promise<string>,
) {
  if (revision.status !== "accepted") throw new Error("Provenance requires an accepted revision.");
  const byId = new Map(files.map(file => [file.id, file]));
  const fingerprint = async (file: StoredRenderFile) => {
    const names = Object.keys(file.resources).sort();
    if (!names.length) throw new Error("Render input has no stored resources.");
    const resources: Record<string, string> = {};
    for (const name of names) {
      const resource = file.resources[name];
      // Older immutable uploads have no ingest-time digest. Hash their actual
      // stored bytes, never their URLs, IDs, or filenames.
      const digest = resource.sha256 ?? await hashLegacyResource(resource);
      if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid stored render digest.");
      resources[name] = digest;
    }
    return { fileId: file.id, format: file.descriptor.format, resources };
  };
  const inputs = [];
  for (const id of Array.from(new Set(referencedFileIds(revision.manifest))).sort()) {
    const file = byId.get(id);
    if (!file || file.document_id !== revision.documentId) throw new Error("Render provenance input is missing from this document.");
    inputs.push(await fingerprint(file));
  }
  if (output.document_id !== revision.documentId) throw new Error("Render output belongs to another document.");
  return {
    version: 1,
    algorithm: "sha256",
    manifestSerialization: "recursive-sorted-key-json-v1",
    manifestSha256: sha256(canonicalJSON(revision.manifest)),
    inputs,
    output: await fingerprint(output),
    hashMeaning: "Content identity only; hashes do not certify that the image was rendered from these inputs.",
  };
}
