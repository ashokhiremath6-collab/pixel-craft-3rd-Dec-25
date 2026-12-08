import { useMemo, useState } from "react";
import type { BoqDocumentView } from "@shared/boqEstimation";
import type { Vendor, VendorCategory } from "@shared/schema";
import type {
  BoqDocumentTenderSummary,
  BoqTenderRevision,
  BoqTenderVendorSummary,
} from "@/hooks/useBoqEstimation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Link2,
  Mail,
  Plus,
  Send,
  Upload,
  UserPlus,
} from "lucide-react";

const money = (value: number | null | undefined) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

function varianceLabel(amount: number | null | undefined, estimate: number | null | undefined) {
  if (amount == null || !estimate || estimate <= 0) return null;
  const diff = amount - estimate;
  const pct = (diff / estimate) * 100;
  const sign = diff > 0 ? "+" : "";
  return {
    text: `${sign}${pct.toFixed(1)}% vs estimate`,
    over: diff > 0,
  };
}

type Props = {
  document: BoqDocumentView;
  estimateTotal: number;
  tender: BoqDocumentTenderSummary | undefined;
  categories: VendorCategory[];
  vendors: Vendor[];
  canSendRfq: boolean;
  busy: string;
  onLinkVendor: (vendorId: string) => Promise<void>;
  onUploadQuote: (payload: {
    vendorId: string;
    quotedAmount: number;
    gstPercent?: number | null;
    dateOfQuotation?: string;
    notes?: string;
    categoryId?: string;
    file?: File | null;
  }) => Promise<void>;
  onLinkExistingQuote: (projectVendorId: string) => Promise<void>;
  onSelectQuote: (projectVendorId: string, selected: boolean) => Promise<void>;
  onSendViaPortal: (vendor: Vendor) => Promise<void>;
  onDownloadUnpricedBoq: () => void;
  quoteFileUrl: (fileId: string) => string;
};

export function BoqTenderingPanel({
  document: doc,
  estimateTotal,
  tender,
  categories,
  vendors,
  canSendRfq,
  busy,
  onLinkVendor,
  onUploadQuote,
  onLinkExistingQuote,
  onSelectQuote,
  onSendViaPortal,
  onDownloadUnpricedBoq,
  quoteFileUrl,
}: Props) {
  const [selectedVendorToAdd, setSelectedVendorToAdd] = useState("__none__");
  const [showAllVendors, setShowAllVendors] = useState(false);
  const [expandedVendors, setExpandedVendors] = useState<Set<string>>(() => new Set());
  const [uploadModalVendor, setUploadModalVendor] = useState<BoqTenderVendorSummary | null>(null);
  const [quotedAmount, setQuotedAmount] = useState("");
  const [gstPercent, setGstPercent] = useState("18");
  const [quoteDate, setQuoteDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [quoteNotes, setQuoteNotes] = useState("");
  const [quoteFile, setQuoteFile] = useState<File | null>(null);

  const docCategoryId = doc.current.payload.categoryId || "";
  const categoryName = categories.find(c => c.id === docCategoryId)?.name ?? "Uncategorised";
  const linkedVendors = tender?.vendors ?? [];
  const linkedIds = useMemo(() => new Set(linkedVendors.map(v => v.vendorId)), [linkedVendors]);
  const unlinkedQuotes = tender?.unlinkedQuotes ?? [];

  const availableVendors = useMemo(() => {
    const unlinked = vendors.filter(v => !linkedIds.has(v.id));
    if (!docCategoryId || showAllVendors) return unlinked;
    const matched = unlinked.filter(v => v.categoryId === docCategoryId);
    return matched.length ? matched : unlinked;
  }, [vendors, linkedIds, docCategoryId, showAllVendors]);

  const hasCategoryMatches = useMemo(
    () => Boolean(docCategoryId) && vendors.some(v => !linkedIds.has(v.id) && v.categoryId === docCategoryId),
    [vendors, linkedIds, docCategoryId],
  );

  function openUploadModal(vendorSummary: BoqTenderVendorSummary) {
    setUploadModalVendor(vendorSummary);
    setQuotedAmount(vendorSummary.latestRevision?.quotedAmount != null ? String(vendorSummary.latestRevision.quotedAmount) : "");
    setGstPercent(vendorSummary.latestRevision?.gstPercent != null ? String(vendorSummary.latestRevision.gstPercent) : "18");
    setQuoteDate(new Date().toISOString().slice(0, 10));
    setQuoteNotes("");
    setQuoteFile(null);
  }

  async function submitUpload() {
    if (!uploadModalVendor) return;
    const amount = Number(quotedAmount);
    if (!Number.isFinite(amount) || amount < 0) return;
    await onUploadQuote({
      vendorId: uploadModalVendor.vendorId,
      quotedAmount: amount,
      gstPercent: gstPercent.trim() === "" ? null : Number(gstPercent),
      dateOfQuotation: quoteDate,
      notes: quoteNotes.trim() || undefined,
      categoryId: docCategoryId || uploadModalVendor.vendorCategoryId || undefined,
      file: quoteFile,
    });
    setUploadModalVendor(null);
  }

  function toggleHistory(vendorId: string) {
    setExpandedVendors(prev => {
      const next = new Set(prev);
      if (next.has(vendorId)) next.delete(vendorId);
      else next.add(vendorId);
      return next;
    });
  }

  const lowestVar = varianceLabel(tender?.lowestLatestAmount, estimateTotal);
  const selectedVendor = linkedVendors.find(v => v.selectedRevision);

  return (
    <section className="space-y-4" aria-label="Tendering and vendor quotes">
      <div className="rounded-lg border bg-card p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Tendering · {doc.number} · {categoryName}
            </p>
            <h2 className="mt-1 text-lg font-semibold">{doc.title}</h2>
            <p className="text-xs text-muted-foreground">
              Link vendors whenever you are ready, record returned quotes as Rev 0 / Rev 1 / Rev 2, and select the winner for Project Cost.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={onDownloadUnpricedBoq}>
            <ArrowDownToLine className="mr-1.5 h-4 w-4" />
            Download unpriced BOQ
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">BOQ estimate (incl. GST)</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{money(estimateTotal)}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Internal budget benchmark</p>
          </div>
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Vendors</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {tender?.invitedCount ?? 0} linked · {tender?.quotedVendorCount ?? 0} quoted
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Synced with Comparative Quotes</p>
          </div>
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Lowest latest quote</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{money(tender?.lowestLatestAmount)}</p>
            <p className={`mt-0.5 text-[11px] ${lowestVar?.over ? "text-amber-700" : "text-emerald-700"}`}>
              {lowestVar ? lowestVar.text : "Awaiting vendor quotes"}
            </p>
          </div>
          <div className={`rounded-md border p-3 ${selectedVendor ? "border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20" : "bg-muted/20"}`}>
            <p className="text-xs text-muted-foreground">Selected for Project Cost</p>
            <p className="mt-1 truncate text-lg font-semibold tabular-nums">
              {selectedVendor?.selectedRevision ? money(selectedVendor.selectedRevision.quotedAmount) : "None selected"}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {selectedVendor?.selectedRevision
                ? `${selectedVendor.vendorName} · ${selectedVendor.selectedRevision.label}`
                : "Select a quote revision below"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/15 p-3">
          <div className="flex flex-1 min-w-[220px] items-center gap-2">
            <Select value={selectedVendorToAdd} onValueChange={setSelectedVendorToAdd}>
              <SelectTrigger aria-label="Choose vendor to link">
                <SelectValue placeholder={availableVendors.length ? "Pick a vendor to link to this BOQ" : "All workspace vendors linked"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Pick a vendor to link…</SelectItem>
                {availableVendors.map(v => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                    {v.categoryId ? ` (${categories.find(c => c.id === v.categoryId)?.name ?? "Vendor"})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              disabled={selectedVendorToAdd === "__none__" || !!busy}
              onClick={async () => {
                if (selectedVendorToAdd === "__none__") return;
                await onLinkVendor(selectedVendorToAdd);
                setSelectedVendorToAdd("__none__");
              }}
            >
              <UserPlus className="mr-1.5 h-4 w-4" />
              Link vendor
            </Button>
          </div>
          {hasCategoryMatches && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowAllVendors(v => !v)}
            >
              {showAllVendors ? `Filter to ${categoryName}` : "Show all workspace vendors"}
            </Button>
          )}
        </div>
      </div>

      {unlinkedQuotes.length > 0 && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 dark:border-blue-900 dark:bg-blue-950/20">
          <p className="text-xs font-semibold text-blue-900 dark:text-blue-200">
            {unlinkedQuotes.length} existing project quote{unlinkedQuotes.length === 1 ? "" : "s"} found in this category (e.g. from Vendor Portal or Comparative Quotes)
          </p>
          <div className="mt-2 space-y-1.5">
            {unlinkedQuotes.map(uq => (
              <div key={uq.projectVendorId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="font-medium">{uq.vendorName}</span>
                  <span className="mx-1.5 text-muted-foreground">·</span>
                  <span className="text-muted-foreground">{uq.quotationName}</span>
                  {uq.portalSubmittedAt && <Badge variant="secondary" className="ml-2 text-[10px]">Portal</Badge>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums">{money(uq.quotedAmount)}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!busy}
                    onClick={() => void onLinkExistingQuote(uq.projectVendorId)}
                  >
                    <Link2 className="mr-1.5 h-3.5 w-3.5" />
                    Attach to this BOQ
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {linkedVendors.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <Send className="mx-auto mb-2.5 h-7 w-7 text-muted-foreground" />
            <h3 className="font-semibold">No vendors linked to this BOQ yet</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose one or more vendors above to send this BOQ (via Vendor Portal or externally) and track their quote revisions here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {linkedVendors.map(vSummary => {
            const latest = vSummary.latestRevision;
            const isSelected = Boolean(vSummary.selectedRevision);
            const variance = varianceLabel(latest?.quotedAmount, estimateTotal);
            const isHistoryOpen = expandedVendors.has(vSummary.vendorId);
            const fullVendor = vendors.find(v => v.id === vSummary.vendorId);
            const nextRevNumber = vSummary.revisions.length;

            return (
              <div
                key={vSummary.vendorId}
                className={`rounded-lg border bg-card p-4 transition-colors ${isSelected ? "border-emerald-400/80 ring-1 ring-emerald-400/30" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold">{vSummary.vendorName}</h3>
                      {isSelected ? (
                        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          Selected ({vSummary.selectedRevision?.label})
                        </Badge>
                      ) : vSummary.invitedOnly ? (
                        <Badge variant="outline">Invited · Awaiting Rev 0</Badge>
                      ) : (
                        <Badge variant="secondary">Latest: {latest?.label}</Badge>
                      )}
                      {latest?.portalSubmittedAt && (
                        <Badge variant="outline" className="text-[11px]">Vendor Portal</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {latest ? (
                        <>
                          {latest.dateOfQuotation ? `Dated ${latest.dateOfQuotation}` : "Quote recorded"}
                          {latest.gstPercent != null ? ` · GST ${latest.gstPercent}%` : ""}
                          {latest.notes ? ` · ${latest.notes}` : ""}
                        </>
                      ) : (
                        "Send the BOQ via Vendor Portal or share externally, then upload their returned quote as Rev 0."
                      )}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-lg font-semibold tabular-nums">
                      {latest ? money(latest.quotedAmount) : "—"}
                    </p>
                    {variance && (
                      <p className={`text-xs font-medium ${variance.over ? "text-amber-700" : "text-emerald-700"}`}>
                        {variance.text}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={vSummary.invitedOnly ? "default" : "outline"}
                      disabled={!!busy}
                      onClick={() => openUploadModal(vSummary)}
                    >
                      <Upload className="mr-1.5 h-3.5 w-3.5" />
                      {vSummary.invitedOnly ? "Upload Rev 0" : `Add Rev ${nextRevNumber}`}
                    </Button>
                    {fullVendor && canSendRfq && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!!busy}
                        onClick={() => void onSendViaPortal(fullVendor)}
                      >
                        <Mail className="mr-1.5 h-3.5 w-3.5" />
                        Send via Portal
                      </Button>
                    )}
                    {latest?.files.map(file => (
                      <a
                        key={file.id}
                        href={quoteFileUrl(file.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs hover:bg-muted"
                      >
                        <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="max-w-[160px] truncate">{file.fileName}</span>
                      </a>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {vSummary.revisions.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleHistory(vSummary.vendorId)}
                      >
                        {isHistoryOpen ? <ChevronDown className="mr-1 h-4 w-4" /> : <ChevronRight className="mr-1 h-4 w-4" />}
                        {vSummary.revisions.length} revisions
                      </Button>
                    )}
                    {latest && latest.quotedAmount != null && latest.quotedAmount > 0 && (
                      <Button
                        size="sm"
                        variant={latest.status === "Selected" ? "outline" : "default"}
                        disabled={!!busy}
                        onClick={() => void onSelectQuote(latest.projectVendorId, latest.status !== "Selected")}
                      >
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                        {latest.status === "Selected" ? "Deselect" : "Select for Project Cost"}
                      </Button>
                    )}
                  </div>
                </div>

                {isHistoryOpen && vSummary.revisions.length > 0 && (
                  <div className="mt-3 divide-y rounded-md border bg-muted/15">
                    {vSummary.revisions.map((rev: BoqTenderRevision) => {
                      const revVar = varianceLabel(rev.quotedAmount, estimateTotal);
                      return (
                        <div key={rev.projectVendorId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold">{rev.label}</span>
                            {rev.status === "Selected" && (
                              <Badge className="ml-2 bg-emerald-600 text-[10px] text-white hover:bg-emerald-600">Selected</Badge>
                            )}
                            <span className="ml-2 text-muted-foreground">
                              {rev.dateOfQuotation || "No date"}
                              {rev.gstPercent != null ? ` · GST ${rev.gstPercent}%` : ""}
                              {rev.notes ? ` · ${rev.notes}` : ""}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            {rev.files.map(file => (
                              <a
                                key={file.id}
                                href={quoteFileUrl(file.id)}
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                <ArrowDownToLine className="h-3 w-3" />
                                {file.fileName}
                              </a>
                            ))}
                            <span className="font-semibold tabular-nums">{money(rev.quotedAmount)}</span>
                            {revVar && (
                              <span className={revVar.over ? "text-amber-700" : "text-emerald-700"}>
                                ({revVar.text})
                              </span>
                            )}
                            {rev.quotedAmount != null && rev.quotedAmount > 0 && (
                              <Button
                                size="sm"
                                variant={rev.status === "Selected" ? "outline" : "ghost"}
                                className="h-7 px-2 text-xs"
                                disabled={!!busy}
                                onClick={() => void onSelectQuote(rev.projectVendorId, rev.status !== "Selected")}
                              >
                                {rev.status === "Selected" ? "Deselect" : "Select"}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!uploadModalVendor} onOpenChange={open => { if (!open) setUploadModalVendor(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Record {uploadModalVendor ? `Rev ${uploadModalVendor.revisions.length}` : "quote"} — {uploadModalVendor?.vendorName}
            </DialogTitle>
            <DialogDescription>
              {uploadModalVendor && uploadModalVendor.revisions.length > 0
                ? "Older revisions stay untouched and downloadable so you keep a complete negotiation trail."
                : "Save the vendor's initial quote (Rev 0). This syncs automatically with Comparative Quotes."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                <span>Quoted amount (INR)</span>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={quotedAmount}
                  onChange={e => setQuotedAmount(e.target.value)}
                  placeholder="e.g. 450000"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                <span>GST (%)</span>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={gstPercent}
                  onChange={e => setGstPercent(e.target.value)}
                  placeholder="18"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-muted-foreground">
              <span>Quote date</span>
              <Input type="date" value={quoteDate} onChange={e => setQuoteDate(e.target.value)} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted-foreground">
              <span>Revision notes (optional)</span>
              <Textarea
                rows={2}
                value={quoteNotes}
                onChange={e => setQuoteNotes(e.target.value)}
                placeholder="e.g. Negotiated 5% discount on hardware; excludes civil work"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted-foreground">
              <span>Returned quote file (PDF, Excel, Word, or image — optional)</span>
              <Input
                type="file"
                accept=".pdf,.xlsx,.xls,.csv,.doc,.docx,.png,.jpg,.jpeg,.webp"
                onChange={e => setQuoteFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadModalVendor(null)}>Cancel</Button>
            <Button
              disabled={!!busy || quotedAmount.trim() === "" || Number(quotedAmount) < 0}
              onClick={() => void submitUpload()}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Save Rev {uploadModalVendor?.revisions.length ?? 0}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
