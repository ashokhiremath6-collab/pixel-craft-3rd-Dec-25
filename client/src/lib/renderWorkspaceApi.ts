import type { RenderDocument, RenderDocumentDetail, RenderFile, RenderManifest, RenderRevision } from "@shared/renderWorkspace";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/render-workspaces${path}`, { credentials: "include", ...options });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || `Request failed (${response.status})`);
  return value;
}
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const renderWorkspaceApi = {
  list: (projectId: string, mode: "scene" | "concept") =>
    request<RenderDocument[]>(`?projectId=${encodeURIComponent(projectId)}&mode=${mode}`),
  create: (projectId: string, name: string, mode: "scene" | "concept") =>
    request<RenderDocument>("", json({ projectId, name, mode })),
  detail: (id: string) => request<RenderDocumentDetail>(`/${id}`),
  upload: (documentId: string, file: File, kind: "model" | "image" | "output" = "model") => {
    const data = new FormData(); data.append("file", file); data.append("kind", kind);
    return request<RenderFile>(`/${documentId}/files`, { method: "POST", body: data });
  },
  candidate: (documentId: string, manifest: RenderManifest, label: string, expectedVersion: number, parentId: string | null) =>
    request<RenderRevision>(`/${documentId}/revisions`, json({ manifest, label, expectedVersion, parentId })),
  accept: (documentId: string, revisionId: string, expectedVersion: number) =>
    request<RenderDocument>(`/${documentId}/revisions/${revisionId}/accept`, json({ expectedVersion })),
  discard: (documentId: string, revisionId: string) =>
    request<{ ok: true }>(`/${documentId}/revisions/${revisionId}/discard`, json({})),
  restore: (documentId: string, revisionId: string, expectedVersion: number) =>
    request<RenderDocument>(`/${documentId}/revisions/${revisionId}/restore`, json({ expectedVersion })),
  export: (documentId: string, revisionId: string, fileId: string, metadata?: { customName?: string; roomType?: string }) =>
    request<{ moodboardId: string; provenance: unknown }>(`/${documentId}/exports`, json({ revisionId, fileId, ...metadata })),
};
