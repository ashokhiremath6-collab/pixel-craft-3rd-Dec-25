import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useBoqEstimation } from "@/hooks/useBoqEstimation";
import type { BoqDocumentInput, BoqDocumentView, BoqLine, BoqQuote, BoqRevision, BoqSettings } from "@shared/boqEstimation";
import { calculateBoqEstimate, comparableBoqQuote, newBoqLine } from "@shared/boqEstimation";
import type { Vendor } from "@shared/schema";
import InviteVendorDialog from "@/components/InviteVendorDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, Archive, ArrowDownToLine, ArrowRightLeft, Clock3, FileSpreadsheet, FileText, Layers3, Plus, RefreshCw, Save, Search, Send, Settings2, Upload, X } from "lucide-react";
import { BoqItemEditor } from "@/components/boq-estimation/BoqItemEditor";
import { BoqQuoteReview } from "@/components/boq-estimation/BoqQuoteReview";
import { BoqHistoryDialog } from "@/components/boq-estimation/BoqHistoryDialog";
import { Checkbox } from "@/components/ui/checkbox";

type ProjectOption = { id: string; projectName: string; clientName?: string };
type MatchProposal = { lineId: string; quote: BoqQuote; score: number; warnings: string[] };
type ExportMode = "priced" | "unpriced" | "comparison" | "category" | "room" | "consolidated" | "variance" | "awaiting";
const BoqInviteDialog = InviteVendorDialog as ComponentType<{ vendor: Vendor; open: boolean; onOpenChange: (open: boolean) => void; initialProjectId: string; initialDocument: { path: string; name: string } }>;
const money = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
const number = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
const blankSettings = (): BoqSettings => ({ budget: null, contingencyPercent: 0, charges: [] });
function normalizeQuotePriceBasis(quote: BoqQuote): BoqQuote {
  const priceBasis = quote.lumpSum
    ? quote.priceBasis === "exclusive" || quote.priceBasis === "inclusive" ? quote.priceBasis : "unconfirmed"
    : "exclusive";
  return { ...quote, quantity: quote.quantity ?? null, gstPercent: quote.gstPercent ?? null, priceBasis };
}
function normalizeLineQuotes(line: BoqLine): BoqLine {
  return { ...line, quantity: line.quantity ?? null, gstPercent: line.gstPercent ?? null, quotes: line.quotes.map(normalizeQuotePriceBasis) };
}
function normalizeDocument(document: BoqDocumentView): BoqDocumentView {
  const normalizeRevision = (revision: BoqRevision): BoqRevision => ({
    ...revision,
    payload: { ...revision.payload, items: revision.payload.items.map(normalizeLineQuotes) },
  });
  return {
    ...document,
    current: normalizeRevision(document.current),
    ...(document.initial ? { initial: normalizeRevision(document.initial) } : {}),
  };
}

export default function BoqEstimationPage() {
  const projectQuery = useQuery<ProjectOption[]>({
    queryKey: ["/api/projects", "feature=boq_estimation"],
    queryFn: async () => (await apiRequest("GET", "/api/projects?feature=boq_estimation")).json(),
  });
  const projects = projectQuery.data ?? [];
  const [projectId, setProjectId] = useState("");
  useEffect(() => { if (!projectId && projects.length) setProjectId(projects[0].id); }, [projectId, projects]);
  const boq = useBoqEstimation(projectId);
  const workspace = boq.data;
  const documents = useMemo(() => (workspace?.documents ?? []).map(normalizeDocument), [workspace?.documents]);
  const existingQuotations = useMemo(() => (workspace?.quotations ?? []).map(normalizeQuotePriceBasis), [workspace?.quotations]);
  const [selectedId, setSelectedId] = useState("");
  const selectedDoc = documents.find(d => d.id === selectedId) ?? null;
  const [draft, setDraft] = useState<BoqDocumentInput | null>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [roomFilter, setRoomFilter] = useState("all");
  const [authorFilter, setAuthorFilter] = useState("all");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [revisionFilter, setRevisionFilter] = useState("all");
  const [exportDocumentId, setExportDocumentId] = useState("project");
  const [viewMode, setViewMode] = useState<"category" | "room" | "consolidated">("category");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<BoqSettings>(blankSettings());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<BoqRevision[]>([]);
  const [comparePair, setComparePair] = useState<[number, number] | null>(null);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [matchOpen, setMatchOpen] = useState(false);
  const [proposals, setProposals] = useState<MatchProposal[]>([]);
  const [inviteVendor, setInviteVendor] = useState<Vendor | null>(null);
  const [rfqDocument, setRfqDocument] = useState<{ path: string; name: string } | null>(null);
  const [rfqItems, setRfqItems] = useState<string[]>([]);
  const [rfqVendorChoice, setRfqVendorChoice] = useState("");
  const [exportMode, setExportMode] = useState<ExportMode>("consolidated");
  const [exportFormat, setExportFormat] = useState<"xlsx" | "pdf">("xlsx");
  const [exportSnapshot, setExportSnapshot] = useState("");

  useEffect(() => {
    if (selectedDoc) setDraft({ ...structuredClone(selectedDoc.current.payload), id: selectedDoc.id });
  }, [selectedDoc?.id, selectedDoc?.currentRevision]);
  useEffect(() => { setRfqItems([]); }, [selectedDoc?.id, selectedDoc?.currentRevision]);
  useEffect(() => {
    setSelectedId("");
    setDraft(null);
    setNotice("");
    setMatchOpen(false);
    setProposals([]);
    setRfqDocument(null);
    setRfqVendorChoice("");
    setRfqItems([]);
    setInviteVendor(null);
    setHistory([]);
    setHistoryOpen(false);
    setComparePair(null);
    setSettingsOpen(false);
    setSettingsDraft(blankSettings());
    setExportDocumentId("project");
    setExportSnapshot("");
    setQuery("");
    setCategoryFilter("all");
    setRoomFilter("all");
    setAuthorFilter("all");
    setVendorFilter("all");
    setStatusFilter("all");
    setRevisionFilter("all");
  }, [projectId]);
  useEffect(() => { if (workspace) setSettingsDraft({ ...workspace.settings, charges: workspace.settings.charges.map(c => ({ ...c })) }); }, [projectId, workspace?.project.id, workspace?.settingsVersion]);

  const categories = workspace?.categories ?? [];
  const categoryName = (id: string) => categories.find(c => c.id === id)?.name ?? (id ? "Unknown category" : "Uncategorised");
  const categoryChildren = (id: string) => categories.filter(c => c.parentId === id);
  const savedItems = documents.flatMap(doc => doc.current.payload.items.map(line => ({ ...line, doc })));
  const savedPayloadForCompare = (payload: BoqDocumentInput) => {
    const stablePayload = { ...payload };
    delete stablePayload.id;
    delete stablePayload.expectedRevision;
    return JSON.stringify(stablePayload);
  };
  const hasUnsavedDocumentEdits = !!draft && (!selectedDoc ||
    savedPayloadForCompare(draft) !== savedPayloadForCompare(selectedDoc.current.payload));
  const filteredDocs = documents.filter(doc => {
    const text = `${doc.number} ${doc.title} ${doc.current.payload.items.map(i => `${i.description} ${i.specifications} ${i.room}`).join(" ")}`.toLowerCase();
    return text.includes(query.toLowerCase()) &&
      (categoryFilter === "all" || doc.current.payload.items.some(i => i.categoryId === categoryFilter || i.subcategoryId === categoryFilter)) &&
      (roomFilter === "all" || doc.current.payload.items.some(i => i.room === roomFilter)) &&
      (authorFilter === "all" || doc.current.authorName === authorFilter) &&
      (vendorFilter === "all" || doc.current.payload.items.some(i => i.quotes.some(q => q.vendorId === vendorFilter))) &&
      (statusFilter === "all" || doc.status === statusFilter) &&
      (revisionFilter === "all" || String(doc.currentRevision) === revisionFilter);
  });
  const summary = workspace?.summary;
  const preview = useMemo(() => {
    if (!workspace) return summary;
    try {
      const estimateDocuments = documents
        .filter(document => !draft || document.id !== draft.id)
        .map(document => ({ id: document.id, status: document.status, items: document.current.payload.items, originalItems: document.initial?.payload.items }));
      if (draft) estimateDocuments.push({
        id: draft.id || "draft",
        status: draft.status,
        items: draft.items.map(normalizeLineQuotes),
        originalItems: selectedDoc?.initial?.payload.items,
      });
      return calculateBoqEstimate(estimateDocuments, workspace.settings);
    } catch { return null; }
  }, [workspace, documents, draft, selectedDoc, summary]);
  const rooms = Array.from(new Set(savedItems.map(x => x.room).filter(Boolean))).sort();

  async function guarded<T>(key: string, run: () => Promise<T>, success?: (result: T) => void) {
    setBusy(key); setNotice("");
    try { const result = await run(); success?.(result); return result; }
    catch (error) { setNotice(error instanceof Error ? error.message : "The request could not be completed. Your edits are still here."); return undefined; }
    finally { setBusy(""); }
  }
  function updateDraft(patch: Partial<BoqDocumentInput>) { setDraft(current => current ? { ...current, ...patch } : current); }
  function updateItem(index: number, item: BoqLine) {
    setDraft(current => current ? { ...current, items: current.items.map((line, i) => i === index ? item : line) } : current);
  }
  function saveRevision() {
    if (!draft) return;
    const payload = { ...draft, ...(selectedDoc ? { id: selectedDoc.id, expectedRevision: selectedDoc.currentRevision } : {}) };
    guarded("save", () => boq.saveDocument(payload), result => { setSelectedId(result.id); setNotice("Revision saved. This records your reviewed quantities and rates; it does not approve a purchase."); });
  }
  async function startUpload(file?: File) {
    if (!file) return;
    const result = await guarded("upload", () => boq.upload(file), extraction => {
      const next: BoqDocumentInput = {
        number: `BOQ-${new Date().getFullYear()}-${String(documents.length + 1).padStart(3, "0")}`,
        title: file.name.replace(/\.[^.]+$/, ""), status: "draft", categoryId: "", subcategoryId: "", room: "",
        sourceToken: extraction.sourceToken, items: extraction.items.length ? extraction.items.map(normalizeLineQuotes) : [newBoqLine()],
      };
      setDraft(next); setSelectedId(""); setUploadWarnings(extraction.warnings); setNotice("Extraction is a draft. Review every line, then save a revision.");
    });
    return result;
  }
  function createBlank() {
    setSelectedId(""); setUploadWarnings([]);
    setDraft({ number: `BOQ-${new Date().getFullYear()}-${String(documents.length + 1).padStart(3, "0")}`, title: "Untitled BOQ", status: "draft", categoryId: "", subcategoryId: "", room: "", items: [newBoqLine()] });
  }
  async function openHistory(doc: BoqDocumentView) {
    const result = await guarded("history", () => boq.getRevisions(doc.id), revisions => { setHistory(revisions); setHistoryOpen(true); });
    if (result) setHistory(result);
  }
  async function doMatch() {
    if (!selectedDoc || !draft) return;
    if (hasUnsavedDocumentEdits) {
      setNotice("Save a revision before matching offers so review uses the current saved quantities and specifications.");
      return;
    }
    const quoteIds = Array.from(new Set(existingQuotations.map(q => q.quoteId)));
    await guarded("match", () => boq.matchQuotations(selectedDoc.id, quoteIds), result => { setProposals(result.proposals as MatchProposal[]); setMatchOpen(true); });
  }
  function acceptProposal(proposal: MatchProposal, technicallyCompliant: boolean, differencesAccepted: boolean) {
    if (!draft) return;
    const index = draft.items.findIndex(line => line.id === proposal.lineId);
    if (index < 0) return;
    const line = draft.items[index];
    const quote = {
      ...normalizeQuotePriceBasis(proposal.quote),
      technicallyCompliant,
      differencesAccepted,
    };
    const existing = line.quotes.find(q => q.quoteId === quote.quoteId && q.quoteItemId === quote.quoteItemId);
    if (!technicallyCompliant || !differencesAccepted) {
      if (existing) updateItem(index, { ...line, quotes: line.quotes.map(q => q === existing ? { ...q, technicallyCompliant, differencesAccepted } : q) });
      return;
    }
    if (!comparableBoqQuote(line, quote)) {
      if (existing) updateItem(index, { ...line, quotes: line.quotes.map(q => q === existing ? quote : q) });
      setNotice("This offer is not comparable yet. Confirm a valid price basis, technical compliance and accepted differences; incompatible units and lump sums remain unavailable.");
      return;
    }
    updateItem(index, { ...line, quotes: [...line.quotes.filter(q => q.quoteId !== quote.quoteId || q.quoteItemId !== quote.quoteItemId), quote] });
    setNotice("Offer added to the working comparison. Save a revision to record this change; quantities remain unchanged.");
  }
  async function generateRfq() {
    if (!selectedDoc) return;
    if (hasUnsavedDocumentEdits) {
      setNotice("Save a revision before generating an RFQ. RFQs must use reviewed, saved quantities.");
      return;
    }
    const ids = rfqItems.filter(id => draft?.items.some(item => item.id === id));
    if (!ids.length) { setNotice("Select at least one BOQ line before generating an RFQ."); return; }
    await guarded("rfq", () => boq.generateRfq(selectedDoc.id, ids), result => {
      setRfqDocument({ path: result.path, name: result.name });
      setRfqVendorChoice("");
      if (!workspace?.vendors.length) setNotice(`RFQ ${result.name} generated. Add a vendor to send it.`);
    });
  }
  function exportHref(mode: ExportMode, format: "xlsx" | "pdf", documentId?: string, revision?: number, snapshotId?: string) {
    return boq.exportUrl(format, mode, { ...(documentId ? { documentId } : {}), ...(revision ? { revision } : {}), ...(snapshotId ? { snapshotId } : {}) });
  }
  const documentOptions = workspace?.documents.filter(d => d.status !== "archived") ?? [];

  if (projectQuery.isLoading) return <div className="p-6 space-y-4" aria-label="Loading projects"><div className="h-8 w-56 animate-pulse rounded bg-muted" /><div className="h-32 animate-pulse rounded-lg bg-muted" /><div className="h-64 animate-pulse rounded-lg bg-muted" /></div>;
  if (projectQuery.isError) return <div className="p-6"><Alert variant="destructive"><AlertDescription className="flex items-center justify-between">Projects could not be loaded.<Button variant="outline" size="sm" onClick={() => projectQuery.refetch()}>Retry</Button></AlertDescription></Alert></div>;
  if (!projects.length) return <div className="p-6"><Card><CardContent className="py-12 text-center"><Layers3 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" /><h2 className="font-semibold">No BOQ projects available</h2><p className="mt-1 text-sm text-muted-foreground">Create or assign a project to build its estimate.</p></CardContent></Card></div>;

  return <div className="mx-auto max-w-[1500px] space-y-5 p-4 md:p-6">
    <header className="flex flex-col justify-between gap-4 border-b pb-4 md:flex-row md:items-end">
      <div><div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-[.16em] text-muted-foreground"><Layers3 className="h-3.5 w-3.5" /> Pixelcraft / Cost planning</div><h1 className="text-2xl font-semibold tracking-tight">BOQ &amp; cost estimation</h1><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Review quantities. Compare real offers. Keep estimates separate from purchase approval.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={projectId} onValueChange={setProjectId}><SelectTrigger className="w-full sm:w-64" aria-label="Project"><SelectValue placeholder="Choose project" /></SelectTrigger><SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.projectName}</SelectItem>)}</SelectContent></Select>
        <Button variant="outline" onClick={() => { setSettingsDraft(workspace?.settings ?? blankSettings()); setSettingsOpen(true); }} disabled={!workspace}><Settings2 className="mr-2 h-4 w-4" />Estimate settings</Button>
      </div>
    </header>
    {notice && <Alert variant={notice.toLowerCase().includes("could not") || notice.toLowerCase().includes("failed") ? "destructive" : "default"}><AlertDescription className="flex items-start justify-between gap-3"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")}><X className="h-4 w-4" /></button></AlertDescription></Alert>}
    {boq.isLoading && <div className="space-y-3" role="status"><div className="h-28 animate-pulse rounded-lg bg-muted" /><div className="h-80 animate-pulse rounded-lg bg-muted" /></div>}
    {boq.isError && <Alert variant="destructive"><AlertDescription className="flex items-center justify-between">The BOQ workspace could not be loaded.<Button variant="outline" size="sm" onClick={() => boq.refetch()}>Retry</Button></AlertDescription></Alert>}
    {workspace && <>
      <section aria-label="Project estimate" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Projected total" value={money(preview?.total)} note={preview?.variance == null ? "Budget not set" : `${preview.variance > 0 ? "+" : ""}${money(preview.variance)} against budget`} emphasis />
        <Metric label="Designer baseline" value={money(preview?.designerEstimate)} note="Using reviewed designer rates" />
        <Metric label="Quotation-based" value={money(preview?.quotationEstimate)} note={`${number(preview?.coverageByCount)}% item coverage`} />
        <Metric label="Awaiting offers" value={money(preview?.awaitingQuotations)} note={`${number(preview?.coverageByValue)}% value coverage`} />
        <Metric label="Provisional estimates" value={money(preview?.provisional)} note="Not a vendor appointment" />
        <Metric label="GST" value={money(preview?.gst)} note={`${preview?.unpricedCount ?? 0} unpriced line(s)`} />
        <Metric label="Contingency" value={money(preview?.contingency)} note={`${number(workspace.settings.contingencyPercent)}% provision`} />
        <Metric label="Budget" value={money(preview?.budget)} note={`${preview?.unvaluedCount ?? 0} unvalued line(s)`} />
      </section>
      {draft && !preview && <Alert variant="destructive"><AlertDescription>The draft estimate cannot be calculated. Review line items for duplicate lump-sum offers or invalid amounts. Your edits are retained.</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="flex items-center gap-2"><span className="text-sm font-semibold">{workspace.project.projectName}</span><Badge variant="secondary">{documents.filter(d => d.status !== "archived").length} active BOQs</Badge><span className="hidden text-xs text-muted-foreground sm:inline">{workspace.categories.length} shared vendor categories</span></div>
        <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => { const title = window.prompt("Name this estimate snapshot")?.trim(); if (title) void guarded("snapshot", () => boq.createSnapshot(title), () => setNotice("Immutable estimate snapshot created.")); }}><Clock3 className="mr-1.5 h-4 w-4" />Save snapshot</Button>
          <Button variant="outline" size="sm" onClick={() => selectedDoc ? void openHistory(selectedDoc) : setNotice("Select a BOQ to inspect its revision history.")} disabled={!documents.length}><RefreshCw className="mr-1.5 h-4 w-4" />Revisions</Button>
        </div>
      </div>
      {preview?.warnings?.length ? <details className="rounded-lg border border-amber-300/70 bg-amber-50/50 p-3 text-sm text-amber-950 dark:bg-amber-950/20 dark:text-amber-100"><summary className="cursor-pointer font-medium"><AlertTriangle className="mr-2 inline h-4 w-4" />Calculation notes ({preview.warnings.length})</summary><ul className="mt-2 list-disc space-y-1 pl-6">{preview.warnings.map((warning, i) => <li key={`${warning}-${i}`}>{warning}</li>)}</ul></details> : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,370px)_minmax(0,1fr)]">
        <section className="space-y-3 rounded-lg border bg-card p-3 md:p-4">
          <div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">Project BOQ library</h2><p className="text-xs text-muted-foreground">Search and filter reviewed documents</p></div><Button size="sm" onClick={createBlank}><Plus className="mr-1.5 h-4 w-4" />New</Button></div>
          <label className="relative block"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search title, item or specification" className="pl-9" /></label>
          <div className="grid grid-cols-2 gap-2"><Select value={categoryFilter} onValueChange={setCategoryFilter}><SelectTrigger aria-label="Filter by category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem>{categories.map(c => <SelectItem key={c.id} value={c.id}>{c.parentId ? `↳ ${c.name}` : c.name}</SelectItem>)}</SelectContent></Select><Select value={roomFilter} onValueChange={setRoomFilter}><SelectTrigger aria-label="Filter by room"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All rooms</SelectItem>{rooms.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select><Select value={authorFilter} onValueChange={setAuthorFilter}><SelectTrigger aria-label="Filter by designer"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All designers</SelectItem>{Array.from(new Set(documents.map(d=>d.current.authorName))).map(author=><SelectItem key={author} value={author}>{author}</SelectItem>)}</SelectContent></Select><Select value={vendorFilter} onValueChange={setVendorFilter}><SelectTrigger aria-label="Filter by vendor"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All vendors</SelectItem>{workspace.vendors.map(v=><SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent></Select><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Filter by status"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["draft","review","approved","archived"].map(s=><SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select><Select value={revisionFilter} onValueChange={setRevisionFilter}><SelectTrigger aria-label="Filter by revision"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All revisions</SelectItem>{Array.from(new Set(documents.map(d=>String(d.currentRevision)))).sort((a,b)=>Number(b)-Number(a)).map(revision=><SelectItem key={revision} value={revision}>Revision {revision}</SelectItem>)}</SelectContent></Select></div>
          <div className="flex flex-wrap gap-1 rounded-md bg-muted/60 p-1" role="group" aria-label="Estimate view">{(["category", "room", "consolidated"] as const).map(mode => <button key={mode} onClick={() => setViewMode(mode)} className={`flex-1 rounded px-2 py-1.5 text-xs capitalize ${viewMode === mode ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}>{mode}</button>)}</div>
          {documents.length === 0 ? <div className="rounded-md border border-dashed p-6 text-center"><FileText className="mx-auto mb-2 h-6 w-6 text-muted-foreground" /><p className="text-sm font-medium">No BOQs yet</p><p className="mt-1 text-xs text-muted-foreground">Upload a quantity schedule or start a reviewed document.</p></div> : filteredDocs.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No documents match these filters.</p> : <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">{filteredDocs.map(doc => <button key={doc.id} onClick={() => setSelectedId(doc.id)} className={`w-full rounded-md border p-3 text-left transition-colors hover:bg-muted/50 ${selectedId === doc.id ? "border-primary/50 bg-primary/5" : "bg-background"}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold">{doc.title}</p><p className="mt-0.5 text-xs text-muted-foreground">{doc.number} · Rev {doc.currentRevision}</p></div><Badge variant={doc.status === "approved" ? "default" : "secondary"}>{doc.status}</Badge></div><div className="mt-3 flex justify-between gap-2 text-xs text-muted-foreground"><span>{doc.current.payload.items.length} lines · {doc.current.authorName}</span><span>{money(calculateBoqEstimate([{ id: doc.id, status: doc.status, items: doc.current.payload.items, originalItems: doc.initial?.payload.items }], workspace.settings).total)}</span></div></button>)}</div>}
          <div className="grid grid-cols-2 gap-2 border-t pt-3">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted"><Upload className="h-4 w-4" />Upload BOQ<input type="file" accept=".xlsx,.xls,.csv,.pdf,.doc,.docx" className="sr-only" onChange={e => { void startUpload(e.target.files?.[0]); e.currentTarget.value = ""; }} /></label>
            <Button variant="outline" onClick={() => document.getElementById("boq-reports")?.scrollIntoView({ behavior: "smooth", block: "start" })}><FileSpreadsheet className="mr-2 h-4 w-4" />Exports</Button>
          </div>
        </section>

        <main className="min-w-0 space-y-4">
          {draft ? <section className="space-y-4 rounded-lg border bg-card p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{selectedDoc ? `Revision ${selectedDoc.currentRevision} · ${selectedDoc.current.authorName} · ${new Date(selectedDoc.current.createdAt).toLocaleDateString()}` : "New reviewed BOQ"}</p><h2 className="mt-1 text-lg font-semibold">{selectedDoc?.title ?? "Review and edit BOQ"}</h2><p className="text-xs text-muted-foreground">Draft edits are local until you explicitly save a revision.</p></div><div className="flex flex-wrap gap-2">{selectedDoc?.sourceName && <a className="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-muted" href={boq.sourceUrl(selectedDoc.id)}><ArrowDownToLine className="mr-2 h-4 w-4" />Original</a>}{selectedDoc && <Button variant="outline" onClick={() => void openHistory(selectedDoc)}><RefreshCw className="mr-2 h-4 w-4" />History</Button>}{selectedDoc && <Button variant="outline" disabled={hasUnsavedDocumentEdits} title={hasUnsavedDocumentEdits ? "Save the edit or discard it before archiving" : "Archive document in a new revision"} onClick={() => guarded("archive", () => boq.saveDocument({ ...selectedDoc.current.payload, id: selectedDoc.id, expectedRevision: selectedDoc.currentRevision, status: "archived" }), () => { setSelectedId(""); setDraft(null); setNotice("Document archived. Its revisions remain available."); })}><Archive className="mr-2 h-4 w-4" />Archive</Button>}<Button onClick={saveRevision} disabled={!!busy || !draft.title.trim() || !draft.number.trim()}><Save className="mr-2 h-4 w-4" />{busy === "save" ? "Saving…" : "Save revision"}</Button></div></div>
            {uploadWarnings.length > 0 && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription><strong>Extraction needs review</strong><ul className="mt-1 list-disc pl-5">{uploadWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul></AlertDescription></Alert>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="BOQ number"><Input value={draft.number} onChange={e => updateDraft({ number: e.target.value })} /></Field>
              <Field label="Title"><Input value={draft.title} onChange={e => updateDraft({ title: e.target.value })} /></Field>
              <Field label="Status"><Select value={draft.status} onValueChange={value => updateDraft({ status: value as BoqDocumentInput["status"] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["draft", "review", "approved", "archived"].map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="Category"><Select value={draft.categoryId || "none"} onValueChange={v => updateDraft({ categoryId: v === "none" ? "" : v, subcategoryId: "" })}><SelectTrigger><SelectValue placeholder="Choose from vendor master" /></SelectTrigger><SelectContent><SelectItem value="none">Not classified</SelectItem>{categories.filter(c => !c.parentId).map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="Subcategory"><Select value={draft.subcategoryId || "none"} onValueChange={v => updateDraft({ subcategoryId: v === "none" ? "" : v })}><SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger><SelectContent><SelectItem value="none">None</SelectItem>{categoryChildren(draft.categoryId).map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="Room / area"><Input value={draft.room} onChange={e => updateDraft({ room: e.target.value })} placeholder="e.g. Living room" /></Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3"><div><h3 className="font-semibold">Line items <span className="text-muted-foreground">({draft.items.length})</span></h3><p className="text-xs text-muted-foreground">Rates and totals preview from the shared calculation engine. Missing values stay blank.</p>{selectedDoc && hasUnsavedDocumentEdits && <p className="mt-1 text-xs font-medium text-amber-700">Save this revision before matching quotations or generating an RFQ.</p>}</div><div className="flex flex-wrap gap-2">{selectedDoc && <><Button variant="outline" size="sm" onClick={() => void generateRfq()} disabled={!!busy || hasUnsavedDocumentEdits || !rfqItems.length} title={hasUnsavedDocumentEdits ? "Save revision before generating the RFQ" : "Generate from the selected saved lines"}><Send className="mr-1.5 h-4 w-4" />RFQ selected ({rfqItems.length})</Button><Button variant="ghost" size="sm" onClick={() => { setRfqItems(draft.items.map(i => i.id)); }} disabled={rfqItems.length === draft.items.length}>Select all lines</Button></>}{selectedDoc && <Button variant="outline" size="sm" onClick={() => void doMatch()} disabled={!!busy || hasUnsavedDocumentEdits || !existingQuotations.length}><ArrowRightLeft className="mr-1.5 h-4 w-4" />Match offers</Button>}<Button size="sm" variant="outline" onClick={() => setDraft(current => current ? { ...current, items: [...current.items, newBoqLine()] } : current)}><Plus className="mr-1.5 h-4 w-4" />Add line</Button></div></div>
            <div className="space-y-3">{draft.items.map((item, index) => <div key={item.id} className="space-y-2"><label className="inline-flex cursor-pointer items-center gap-2 px-1 text-xs text-muted-foreground"><Checkbox checked={rfqItems.includes(item.id)} onCheckedChange={checked => setRfqItems(current => checked ? Array.from(new Set(current.concat(item.id))) : current.filter(id=>id!==item.id))} />Include in RFQ</label><BoqItemEditor item={item} index={index} categories={categories} vendors={workspace.vendors} quotes={existingQuotations} canDelete={draft.items.length>1} onChange={line => updateItem(index, line)} onDelete={() => setDraft(current => current ? { ...current, items: current.items.filter((_, i) => i !== index) } : current)} /></div>)}</div>
            <div className="flex flex-wrap justify-between gap-3 border-t pt-3 text-sm"><span className="text-muted-foreground">Working project total (incl. GST)</span><strong className="tabular-nums">{money(preview?.total)}</strong></div>
          </section> : <Card><CardContent className="py-12 text-center"><FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" /><h2 className="font-semibold">Choose a BOQ to review</h2><p className="mt-1 text-sm text-muted-foreground">Select a saved document, upload a source, or create a blank BOQ.</p><Button className="mt-4" variant="outline" onClick={createBlank}><Plus className="mr-2 h-4 w-4" />Create BOQ</Button></CardContent></Card>}

          <section className="rounded-lg border bg-card p-4"><div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold capitalize">{viewMode} estimate</h2><p className="text-xs text-muted-foreground">Active document lines only. Archived BOQs are excluded.</p></div><Badge variant="outline">{preview?.itemCount ?? 0} lines</Badge></div>
            {viewMode === "consolidated" ? <div className="grid gap-4 md:grid-cols-2"><Breakdown title="By category" values={preview?.groups.category ?? {}} labelFor={categoryName} /><Breakdown title="By room" values={preview?.groups.room ?? {}} /></div> : <div className="space-y-2">{Object.entries(preview?.groups[viewMode] ?? {}).length ? Object.entries(preview?.groups[viewMode] ?? {}).sort((a,b) => b[1]-a[1]).map(([key,value]) => { const label = viewMode === "category" ? categoryName(key) : key; const lines = (preview?.rows ?? []).filter(line => viewMode === "category" ? (line.subcategoryId || line.categoryId || "Uncategorised") === key : (line.room || "Unspecified") === key); const covered = lines.filter(line => line.quotes.some(quote => comparableBoqQuote(line, quote))).length; const docCount = Array.from(new Set(lines.map(line => line.documentId))).length; return <div key={key} className="flex justify-between gap-3 border-b py-2 text-sm last:border-0"><div className="min-w-0"><p className="truncate">{label}</p><p className="text-xs text-muted-foreground">{docCount} BOQ{docCount === 1 ? "" : "s"} · {covered}/{lines.length} lines covered</p></div><strong className="shrink-0 tabular-nums">{money(value)}</strong></div>; }) : <p className="py-5 text-center text-sm text-muted-foreground">No categorized estimate lines.</p>}</div>}
          </section>

          <section id="boq-reports" className="scroll-mt-4 rounded-lg border bg-card p-4"><div className="mb-3"><h2 className="font-semibold">Reports &amp; immutable snapshots</h2><p className="text-xs text-muted-foreground">Export a live report or an exact historical summary.</p></div><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_140px_120px_1fr_auto]">
            <Select value={exportMode} onValueChange={v => setExportMode(v as ExportMode)}><SelectTrigger aria-label="Export report type"><SelectValue /></SelectTrigger><SelectContent>{(["priced","unpriced","comparison","category","room","consolidated","variance","awaiting"] as ExportMode[]).map(m => <SelectItem key={m} value={m}>{m.replace(/^./, x => x.toUpperCase())}</SelectItem>)}</SelectContent></Select>
            <Select value={exportFormat} onValueChange={v => setExportFormat(v as "xlsx"|"pdf")}><SelectTrigger aria-label="Export format"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="xlsx">Excel (.xlsx)</SelectItem><SelectItem value="pdf">PDF</SelectItem></SelectContent></Select>
            <Select value={exportDocumentId} onValueChange={setExportDocumentId}><SelectTrigger aria-label="Export scope"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="project">Whole project</SelectItem>{documentOptions.map(d => <SelectItem key={d.id} value={d.id}>{d.number} · {d.title}</SelectItem>)}</SelectContent></Select>
            <Select value={exportSnapshot || "live"} onValueChange={v => setExportSnapshot(v === "live" ? "" : v)}><SelectTrigger aria-label="Snapshot"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="live">Current live estimate</SelectItem>{workspace.snapshots.map(s => <SelectItem key={s.id} value={s.id}>{s.title} · {new Date(s.createdAt).toLocaleDateString()}</SelectItem>)}</SelectContent></Select>
            <Button asChild><a href={exportHref(exportMode, exportFormat, exportSnapshot ? undefined : (exportDocumentId !== "project" ? exportDocumentId : undefined), exportSnapshot ? undefined : documentOptions.find(d=>d.id===exportDocumentId)?.currentRevision, exportSnapshot || undefined)}><ArrowDownToLine className="mr-2 h-4 w-4" />Export</a></Button>
          </div>{workspace.snapshots.length > 0 && <div className="mt-3 divide-y rounded-md border">{workspace.snapshots.map(s => <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span><strong>{s.title}</strong><span className="ml-2 text-xs text-muted-foreground">{s.authorName} · {new Date(s.createdAt).toLocaleString()}</span></span><span className="font-medium tabular-nums">{money(s.payload.summary.total)}</span></div>)}</div>}</section>
        </main>
      </div>
    </>}

    <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={settingsDraft} setSettings={setSettingsDraft} onSave={() => guarded("settings", () => boq.saveSettings({ ...settingsDraft, expectedVersion: workspace?.settingsVersion }), () => { setSettingsOpen(false); setNotice("Estimate settings saved."); })} />
    <BoqHistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} revisions={history} settings={workspace?.settings} originalItems={selectedDoc?.initial?.payload.items} comparePair={comparePair} setComparePair={setComparePair} exportRevision={(revision,format)=>boq.exportUrl(format,"priced",{documentId:history[0]?.documentId,revision})} />
    <BoqQuoteReview key={projectId} open={matchOpen} onOpenChange={setMatchOpen} proposals={proposals} draft={draft} quotations={existingQuotations} onAccept={acceptProposal} />
    {inviteVendor && rfqDocument && <BoqInviteDialog vendor={inviteVendor} open={!!inviteVendor} onOpenChange={open => { if (!open) { setInviteVendor(null); setRfqDocument(null); } }} initialProjectId={projectId} initialDocument={rfqDocument} />}
    <Dialog open={!!rfqDocument && !inviteVendor} onOpenChange={open => { if (!open) setRfqDocument(null); }}><DialogContent><DialogHeader><DialogTitle>RFQ ready to send</DialogTitle><DialogDescription>{rfqDocument?.name} has been generated from the selected BOQ lines. Choose a vendor to open the existing invitation workflow.</DialogDescription></DialogHeader><Select value={rfqVendorChoice} onValueChange={setRfqVendorChoice}><SelectTrigger><SelectValue placeholder="Choose vendor" /></SelectTrigger><SelectContent>{workspace?.vendors.map(v=><SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent></Select><DialogFooter><Button variant="outline" onClick={()=>setRfqDocument(null)}>Close</Button><Button disabled={!rfqVendorChoice} onClick={()=>{const vendor=workspace?.vendors.find(v=>v.id===rfqVendorChoice);if(vendor)setInviteVendor(vendor);}}>Continue to invite</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}

function Metric({ label, value, note, emphasis }: { label: string; value: string; note: string; emphasis?: boolean }) {
  return <Card className={emphasis ? "border-primary/25 bg-primary/[.035]" : ""}><CardContent className="p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className={`mt-1 text-xl font-semibold tabular-nums ${emphasis ? "text-primary" : ""}`}>{value}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></CardContent></Card>;
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block space-y-1.5 text-xs font-medium text-muted-foreground"><span>{label}</span>{children}</label>; }
function Breakdown({ title, values, labelFor }: { title: string; values: Record<string, number>; labelFor?: (key: string) => string }) {
  return <div><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3><div className="space-y-2">{Object.entries(values).sort((a,b)=>b[1]-a[1]).map(([k,v])=><div key={k} className="flex justify-between gap-3 text-sm"><span className="truncate">{labelFor?.(k) ?? k}</span><span className="tabular-nums">{money(v)}</span></div>)}</div></div>;
}

function SettingsDialog({ open, onOpenChange, settings, setSettings, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; settings: BoqSettings; setSettings: (s: BoqSettings) => void; onSave: () => void }) {
  const [chargeLabel, setChargeLabel] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");
  const [chargeType, setChargeType] = useState<"material"|"labour"|"transport"|"other"|"discount">("other");
  const updateCharge = (id: string, patch: Partial<BoqSettings["charges"][number]>) => setSettings({ ...settings, charges: settings.charges.map(c => c.id === id ? { ...c, ...patch } : c) });
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Estimate settings</DialogTitle><DialogDescription>These settings affect the live project estimate only. Saving an estimate snapshot preserves its current summary.</DialogDescription></DialogHeader>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Original budget (INR)"><Input type="number" min="0" value={settings.budget ?? ""} onChange={e => setSettings({ ...settings, budget: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Not set" /></Field><Field label="Contingency (%)"><Input type="number" min="0" max="100" value={settings.contingencyPercent} onChange={e => setSettings({ ...settings, contingencyPercent: Number(e.target.value) })} /></Field></div>
    <div className="space-y-2 border-t pt-3"><h3 className="text-sm font-semibold">Additional charges and discounts</h3>{settings.charges.map(c => <div key={c.id} className="grid grid-cols-[1fr_105px_82px_auto] gap-2"><Input aria-label="Charge label" value={c.label} onChange={e => updateCharge(c.id, { label: e.target.value })} /><Input aria-label="Charge amount" type="number" min="0" value={c.amount} onChange={e => updateCharge(c.id, { amount: Number(e.target.value) })} /><Input aria-label="GST percent" type="number" min="0" max="100" value={c.gstPercent} onChange={e => updateCharge(c.id, { gstPercent: Number(e.target.value) })} /><Button size="icon" variant="ghost" aria-label={`Remove ${c.label}`} onClick={() => setSettings({ ...settings, charges: settings.charges.filter(x => x.id !== c.id) })}><X className="h-4 w-4" /></Button></div>)}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_120px_130px_auto]"><Input placeholder="Charge name" value={chargeLabel} onChange={e => setChargeLabel(e.target.value)} /><Input placeholder="Amount" type="number" min="0" value={chargeAmount} onChange={e => setChargeAmount(e.target.value)} /><Select value={chargeType} onValueChange={v => setChargeType(v as typeof chargeType)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["material","labour","transport","other","discount"].map(t=><SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select><Button variant="outline" disabled={!chargeLabel.trim() || !chargeAmount} onClick={() => { setSettings({ ...settings, charges: [...settings.charges, { id: crypto.randomUUID(), label: chargeLabel.trim(), amount: Number(chargeAmount), gstPercent: 0, type: chargeType }] }); setChargeLabel(""); setChargeAmount(""); }}><Plus className="h-4 w-4" /></Button></div></div>
    <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={onSave}>Save settings</Button></DialogFooter></DialogContent></Dialog>;
}
