import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { BoqDocumentInput, BoqDocumentView, BoqQuote, BoqRevision, BoqSettings, BoqSummary, BoqLine } from "@shared/boqEstimation";
import type { Vendor, VendorCategory } from "@shared/schema";

export type BoqWorkspace = {
  project: { id: string; projectName: string };
  documents: BoqDocumentView[]; categories: VendorCategory[]; vendors: Vendor[];
  quotations: BoqQuote[]; settings: BoqSettings; settingsVersion: number;
  suggestedMatches: Array<{ documentId: string; quoteId: string; score: number }>;
  canSendRfq: boolean;
  summary: BoqSummary;
  snapshots: Array<{ id: string; title: string; authorName: string; createdAt: string; payload: { summary: BoqSummary } }>;
};
export function useBoqEstimation(projectId: string) {
  const queryClient = useQueryClient();
  const base = `/api/boq-estimation/projects/${projectId}`;
  const queryKey = ["/api/boq-estimation", projectId];
  const workspace = useQuery<BoqWorkspace>({
    queryKey, enabled: !!projectId, queryFn: async () => (await apiRequest("GET", base)).json(),
  });
  async function send<T>(path: string, body: unknown, method = "POST"): Promise<T> {
    const result = await (await apiRequest(method, `${base}${path}`, body)).json();
    await queryClient.invalidateQueries({ queryKey });
    return result;
  }
  return {
    ...workspace,
    saveDocument: (document: BoqDocumentInput) => send<BoqDocumentView>("/documents", document),
    saveSettings: (settings: BoqSettings) => send<BoqSettings>("/settings", settings, "PUT"),
    createSnapshot: (title: string) => {
      if (!workspace.data) return Promise.reject(new Error("Load the estimate before approving a snapshot."));
      return send<{ id: string }>("/snapshots", {
        title, expectedSettingsVersion: workspace.data.settingsVersion,
        expectedRevisions: Object.fromEntries(workspace.data.documents.map(doc => [doc.id, doc.currentRevision])),
      });
    },
    getRevisions: async (id: string): Promise<BoqRevision[]> => (await apiRequest("GET", `${base}/documents/${id}/revisions`)).json(),
    matchQuotations: (id: string, quoteIds: string[]) => send<{
      proposals: Array<{ lineId: string; quote: BoqQuote; score: number; warnings: string[] }>;
      unmatched: BoqQuote[];
    }>(`/documents/${id}/matches`, { quoteIds }),
    generateRfq: (id: string, itemIds: string[]) => send<{ path: string; name: string; projectId: string }>(`/documents/${id}/rfq`, {
      itemIds, expectedRevision: workspace.data?.documents.find(doc => doc.id === id)?.currentRevision,
    }),
    downloadRfq: async (id: string, itemIds: string[]) => (await apiRequest("POST", `${base}/documents/${id}/rfq?download=1`, {
      itemIds, expectedRevision: workspace.data?.documents.find(doc => doc.id === id)?.currentRevision,
    })).blob(),
    upload: async (file: File): Promise<{ sourceToken: string; sourceName: string; items: BoqLine[]; warnings: string[] }> => {
      const form = new FormData(); form.append("file", file);
      const response = await fetch(`${base}/upload`, { method: "POST", credentials: "include", body: form });
      if (!response.ok) throw new Error((await response.json()).error || "Upload failed");
      return response.json();
    },
    sourceUrl: (id: string) => `${base}/documents/${id}/source`,
    exportUrl: (format: "xlsx" | "pdf", mode: "priced" | "unpriced" | "comparison" | "category" | "room" | "consolidated" | "variance" | "awaiting", options: { documentId?: string; revision?: number; snapshotId?: string } = {}) => {
      const params = new URLSearchParams({ format, mode });
      Object.entries(options).forEach(([key, value]) => { if (value !== undefined) params.set(key, String(value)); });
      return `${base}/export?${params}`;
    },
  };
}
