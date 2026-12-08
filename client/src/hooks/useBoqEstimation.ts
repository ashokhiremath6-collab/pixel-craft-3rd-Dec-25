import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { BoqDocumentInput, BoqDocumentView, BoqQuote, BoqRevision, BoqSettings, BoqSummary, BoqLine } from "@shared/boqEstimation";
import type { Vendor, VendorCategory } from "@shared/schema";

export type BoqTenderFile = {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number | null;
  quotedAmount: number | null;
  uploadedAt: string;
};

export type BoqTenderRevision = {
  projectVendorId: string;
  revisionNumber: number;
  label: string;
  quotationName: string;
  quotedAmount: number | null;
  gstPercent: number | null;
  dateOfQuotation: string | null;
  status: string;
  isNegotiated: boolean;
  notes: string;
  portalSubmittedAt: string | null;
  submittedAt: string | null;
  files: BoqTenderFile[];
};

export type BoqTenderVendorSummary = {
  vendorId: string;
  vendorName: string;
  vendorCategoryId: string | null;
  vendorEmail: string | null;
  vendorPhone: string | null;
  invitedOnly: boolean;
  latestRevision: BoqTenderRevision | null;
  selectedRevision: BoqTenderRevision | null;
  revisions: BoqTenderRevision[];
};

export type BoqUnlinkedQuote = {
  projectVendorId: string;
  vendorId: string;
  vendorName: string;
  categoryId: string | null;
  quotationName: string;
  quotedAmount: number | null;
  status: string;
  portalSubmittedAt: string | null;
  submittedAt: string | null;
  fileCount: number;
};

export type BoqDocumentTenderSummary = {
  documentId: string;
  vendors: BoqTenderVendorSummary[];
  unlinkedQuotes: BoqUnlinkedQuote[];
  invitedCount: number;
  quotedVendorCount: number;
  lowestLatestAmount: number | null;
  selectedVendorId: string | null;
  selectedProjectVendorId: string | null;
  selectedAmount: number | null;
};

export type BoqWorkspace = {
  project: { id: string; projectName: string };
  documents: BoqDocumentView[];
  categories: VendorCategory[];
  vendors: Vendor[];
  quotations: BoqQuote[];
  settings: BoqSettings;
  settingsVersion: number;
  suggestedMatches: Array<{ documentId: string; quoteId: string; score: number }>;
  canSendRfq: boolean;
  summary: BoqSummary;
  snapshots: Array<{ id: string; title: string; authorName: string; createdAt: string; payload: { summary: BoqSummary } }>;
  tenders?: Record<string, BoqDocumentTenderSummary>;
};

export function useBoqEstimation(projectId: string) {
  const queryClient = useQueryClient();
  const base = `/api/boq-estimation/projects/${projectId}`;
  const queryKey = ["/api/boq-estimation", projectId];
  const workspace = useQuery<BoqWorkspace>({
    queryKey, enabled: !!projectId, queryFn: async () => (await apiRequest("GET", base)).json(),
  });
  async function invalidateQuotesAndWorkspace() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: ["/api/project-vendors"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/project-vendors/project", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["/api/vendor-categories"] }),
    ]);
  }
  async function send<T>(path: string, body: unknown, method = "POST", alsoInvalidateQuotes = false): Promise<T> {
    const result = await (await apiRequest(method, `${base}${path}`, body)).json();
    if (alsoInvalidateQuotes) await invalidateQuotesAndWorkspace();
    else await queryClient.invalidateQueries({ queryKey });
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
    createCategory: (name: string, parentId?: string | null) =>
      send<VendorCategory>("/categories", { name, parentId: parentId ?? null }, "POST", true),
    linkVendor: (documentId: string, vendorId: string) =>
      send(`/documents/${documentId}/vendors`, { vendorId }, "POST", true),
    uploadQuoteRevision: async (
      documentId: string,
      payload: {
        vendorId: string;
        quotedAmount: number;
        gstPercent?: number | null;
        dateOfQuotation?: string;
        notes?: string;
        categoryId?: string;
        file?: File | null;
      },
    ) => {
      const form = new FormData();
      form.append("vendorId", payload.vendorId);
      form.append("quotedAmount", String(payload.quotedAmount));
      if (payload.gstPercent !== undefined && payload.gstPercent !== null) {
        form.append("gstPercent", String(payload.gstPercent));
      }
      if (payload.dateOfQuotation) form.append("dateOfQuotation", payload.dateOfQuotation);
      if (payload.notes) form.append("notes", payload.notes);
      if (payload.categoryId) form.append("categoryId", payload.categoryId);
      if (payload.file) form.append("file", payload.file);
      const response = await fetch(`${base}/documents/${documentId}/quotes`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Could not save vendor quote revision.");
      }
      const result = await response.json();
      await invalidateQuotesAndWorkspace();
      return result;
    },
    linkExistingQuote: (documentId: string, projectVendorId: string) =>
      send(`/documents/${documentId}/link-quote`, { projectVendorId }, "POST", true),
    selectQuote: (documentId: string, projectVendorId: string, selected: boolean) =>
      send(`/documents/${documentId}/select-quote`, { projectVendorId, selected }, "POST", true),
    quoteFileUrl: (fileId: string) => `${base}/quote-files/${fileId}/download`,
    sourceUrl: (id: string) => `${base}/documents/${id}/source`,
    exportUrl: (format: "xlsx" | "pdf", mode: "priced" | "unpriced" | "comparison" | "category" | "room" | "consolidated" | "variance" | "awaiting", options: { documentId?: string; revision?: number; snapshotId?: string } = {}) => {
      const params = new URLSearchParams({ format, mode });
      Object.entries(options).forEach(([key, value]) => { if (value !== undefined) params.set(key, String(value)); });
      return `${base}/export?${params}`;
    },
  };
}
