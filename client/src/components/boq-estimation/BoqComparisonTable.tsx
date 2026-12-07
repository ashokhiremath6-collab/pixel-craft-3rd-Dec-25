import type { BoqQuote, BoqSummary } from "@shared/boqEstimation";
import { comparableBoqQuote, selectedBoqQuotes, selectedBoqRate } from "@shared/boqEstimation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, GitCompareArrows } from "lucide-react";

type SuggestedMatch = { documentId: string; quoteId: string; score: number };
type Props = {
  rows: BoqSummary["rows"];
  quotations: BoqQuote[];
  suggestedMatches?: SuggestedMatch[];
  documentNames: Record<string, string>;
  onOpenDocument: (documentId: string) => void;
};
const amount = (value: number | null) => value == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const quoteKey = (quote: BoqQuote) => `${quote.quoteId}::${quote.quoteItemId ?? ""}`;
const sourceLabel = (line: BoqSummary["rows"][number]) => {
  const selected = selectedBoqQuotes(line);
  if (line.rateSource === "designer") return "Designer estimate · provisional";
  if (line.rateSource === "manual") return "Manual entry · provisional";
  if (line.rateSource === "lowest") return `Lowest reviewed comparable${selected.length ? ` · ${selected.map(q => `${q.vendorName} (${q.reference || "no ref"})`).join(", ")}` : " · no available reviewed offer"}`;
  if (line.rateSource === "average") return `Average of ${selected.length} reviewed comparable offer${selected.length === 1 ? "" : "s"}${selected.length ? ` · ${selected.map(q => `${q.vendorName} (${q.reference || "no ref"})`).join(", ")}` : ""}`;
  if (line.rateSource === "preferred") return selected.length
    ? `Exact preferred quotation · ${selected.map(q => `${q.vendorName} (${q.reference || "no ref"}) · ${q.itemNumber || q.description}`).join(", ")}`
    : "Preferred quotation unavailable · choose exact offer";
  return "No rate selected";
};

export function BoqComparisonTable({ rows, quotations, suggestedMatches = [], documentNames, onOpenDocument }: Props) {
  const mappedQuotes = new Map<string, BoqQuote>();
  const mappedByDocument = new Map<string, Set<string>>();
  const mappedQuoteKeys = new Set<string>();
  rows.forEach(line => {
    line.quotes.forEach(quote => {
      const key = quoteKey(quote);
      mappedQuotes.set(key, quote);
      mappedQuoteKeys.add(key);
      if (!mappedByDocument.has(line.documentId)) mappedByDocument.set(line.documentId, new Set());
      mappedByDocument.get(line.documentId)!.add(key);
    });
  });
  const uniqueQuotes = Array.from(mappedQuotes.entries()).map(([key, quote]) => ({ key, quote }));
  const suggestionsFor = (documentId: string, quoteId: string) =>
    suggestedMatches.filter(match => match.documentId === documentId && match.quoteId === quoteId);
  const unmatched = quotations.filter(quote => !mappedQuoteKeys.has(quoteKey(quote)));

  return <details className="rounded-lg border bg-card">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
      <span className="flex items-center gap-2 text-sm font-semibold"><GitCompareArrows className="h-4 w-4 text-muted-foreground" />Side-by-side vendor comparison</span>
      <Badge variant="outline">{uniqueQuotes.length} linked offers</Badge>
    </summary>
    <div className="border-t p-3 md:p-4">
      <p className="mb-3 text-xs text-muted-foreground">Only reviewed, comparable offers can supply a selected rate. Change rate selection in the BOQ line editor, then save a revision; this matrix is read-only.</p>
      {rows.length === 0 ? <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No current BOQ lines to compare.</p> :
        <div className="overflow-x-auto rounded-md border" role="region" aria-label="BOQ lines and vendor offer comparison" tabIndex={0}>
          <table className="w-full min-w-[900px] border-collapse text-xs">
            <caption className="sr-only">Per-line side-by-side comparison of linked vendor quotations and current selected estimate rates.</caption>
            <thead><tr className="bg-muted/55 text-left">
              <th scope="col" className="sticky left-0 z-10 min-w-[230px] border-b bg-muted/90 px-3 py-2.5">BOQ line</th>
              <th scope="col" className="min-w-[110px] border-b px-3 py-2.5 text-right">Selected rate</th>
              {uniqueQuotes.map(({ key, quote }) => <th scope="col" key={key} className="min-w-[170px] border-b px-3 py-2.5 align-top">
                <p className="font-semibold">{quote.vendorName}</p>
                <p className="mt-0.5 font-normal text-muted-foreground">{quote.reference || "No quote reference"}</p>
                <p className="mt-0.5 font-normal text-muted-foreground">{quote.itemNumber ? `Item ${quote.itemNumber}` : quote.description}</p>
                {quote.lumpSum && <Badge variant={quote.priceBasis === "unconfirmed" ? "destructive" : "secondary"} className="mt-1">{quote.priceBasis === "inclusive" ? "Total incl. GST" : quote.priceBasis === "exclusive" ? "Total excl. GST" : "Basis unconfirmed"}</Badge>}
                {!quote.lumpSum && <p className="mt-1 font-normal text-muted-foreground">Rate / {quote.unit || "unit"} · GST {quote.gstPercent == null ? "not specified" : `${quote.gstPercent}%`}</p>}
              </th>)}
              {uniqueQuotes.length === 0 && <th scope="col" className="border-b px-3 py-2.5 text-muted-foreground">No linked offers yet</th>}
            </tr></thead>
            <tbody>
              {rows.map(line => {
                const lineSelectedRate = selectedBoqRate(line);
                const selectedKeys = new Set(selectedBoqQuotes(line).map(quoteKey));
                return <tr key={`${line.documentId}:${line.id}`} className="border-b last:border-0">
                  <th scope="row" className="sticky left-0 z-[1] bg-background px-3 py-2.5 text-left align-top">
                    <p className="font-semibold">{line.itemNumber || line.description}</p>
                    {line.itemNumber && <p className="mt-0.5 font-normal text-muted-foreground">{line.description}</p>}
                    <p className="mt-0.5 font-normal text-muted-foreground">{line.quantity ?? "—"} {line.unit || "unit missing"} · {line.room || "No room"}</p>
                    <p className="mt-1 font-normal text-muted-foreground">{line.specifications || "No detailed specification"}</p>
                    <Button size="sm" variant="ghost" className="mt-1 h-7 px-1.5" onClick={() => onOpenDocument(line.documentId)} disabled={line.documentId === "draft"} aria-label={`Open BOQ document ${documentNames[line.documentId] ?? "document"}`}>
                      {line.documentId === "draft" ? "Unsaved draft" : documentNames[line.documentId] ?? "Open BOQ"}{line.documentId !== "draft" && <ArrowUpRight className="ml-1 h-3 w-3" />}
                    </Button>
                  </th>
                  <td className="px-3 py-2.5 text-right align-top">
                    <p className="font-semibold tabular-nums">{amount(lineSelectedRate)}</p>
                    <p className="mt-1 text-muted-foreground">{sourceLabel(line)}</p>
                    <p className="mt-1 text-muted-foreground">{line.calculated.priced ? amount(line.calculated.total) : "Unpriced"} incl. GST</p>
                  </td>
                  {uniqueQuotes.map(({ key, quote }) => {
                    const linked = line.quotes.find(candidate => quoteKey(candidate) === key);
                    const valid = linked ? comparableBoqQuote(line, linked) : false;
                    const suggested = suggestionsFor(line.documentId, quote.quoteId);
                    const mappedElsewhere = !linked && mappedByDocument.size > 0 && Array.from(mappedQuotes.keys()).includes(key);
                    const selected = selectedKeys.has(key);
                    return <td key={key} className={`border-l px-3 py-2.5 align-top ${selected ? "bg-primary/5" : ""}`}>
                      {linked ? <>
                        <p className="font-semibold tabular-nums">{amount(linked.rate)}{linked.lumpSum ? " total" : ` / ${linked.unit}`}</p>
                        {linked.quantity != null && <p className="mt-0.5 text-muted-foreground">Qty {linked.quantity} {linked.unit}</p>}
                        {selected && <Badge variant="secondary" className="mt-1">Selected rate source</Badge>}
                        <Badge variant={valid ? "secondary" : "outline"} className="mt-1">{valid ? "Reviewed · compatible" : "Unreviewed / incompatible"}</Badge>
                        {linked.lumpSum && linked.priceBasis === "unconfirmed" && <p className="mt-1 text-amber-700">Confirm GST basis in line review</p>}
                      </> : suggested.length ? <div className="space-y-1"><Badge variant="outline">Suggestion only</Badge><p className="text-muted-foreground">Not mapped or approved</p><p className="text-muted-foreground">{mappedElsewhere ? "Offer mapped to another line" : `Match score ${Math.round(suggested[0].score <= 1 ? suggested[0].score * 100 : suggested[0].score)}%`}</p></div>
                        : mappedElsewhere ? <Badge variant="outline">Mapped to another line</Badge>
                          : <span className="text-muted-foreground">Not mapped</span>}
                    </td>;
                  })}
                  {uniqueQuotes.length === 0 && <td className="px-3 py-2.5 text-muted-foreground">Awaiting quotation</td>}
                </tr>;
              })}
            </tbody>
          </table>
        </div>}
      {unmatched.length > 0 && <section className="mt-4">
        <h3 className="mb-2 text-sm font-semibold">Unmatched workspace offers <span className="font-normal text-muted-foreground">({unmatched.length})</span></h3>
        <div className="overflow-x-auto rounded-md border" role="region" aria-label="Unmatched vendor offers" tabIndex={0}>
          <table className="w-full min-w-[680px] text-xs"><caption className="sr-only">Workspace quotations not linked to a current BOQ line.</caption><thead><tr className="bg-muted/55 text-left"><th scope="col" className="px-3 py-2">Vendor / reference</th><th scope="col" className="px-3 py-2">Quoted item</th><th scope="col" className="px-3 py-2">Quantity / unit</th><th scope="col" className="px-3 py-2 text-right">Rate / total</th><th scope="col" className="px-3 py-2">Review state</th></tr></thead><tbody>{unmatched.map((quote,i)=>{
            const suggested=suggestedMatches.filter(match=>match.quoteId===quote.quoteId);
            return <tr key={`${quoteKey(quote)}:${i}`} className="border-t"><td className="px-3 py-2"><strong>{quote.vendorName}</strong><div className="text-muted-foreground">{quote.reference || "No reference"}</div></td><td className="px-3 py-2"><strong>{quote.itemNumber || "No item number"}</strong><div>{quote.description}</div></td><td className="px-3 py-2">{quote.quantity ?? "—"} {quote.unit}</td><td className="px-3 py-2 text-right tabular-nums">{amount(quote.rate)}{quote.lumpSum ? " total" : ""}</td><td className="px-3 py-2"><div className="flex flex-wrap gap-1"><Badge variant={quote.technicallyCompliant && quote.differencesAccepted ? "secondary" : "outline"}>{quote.technicallyCompliant && quote.differencesAccepted ? "Reviewed" : "Review required"}</Badge>{quote.lumpSum && quote.priceBasis === "unconfirmed" && <Badge variant="destructive">Basis unconfirmed</Badge>}{suggested.map(match=><Badge key={`${match.documentId}:${match.quoteId}`} variant="outline">Suggestion only · {documentNames[match.documentId] ?? "BOQ"} · {Math.round(match.score <= 1 ? match.score*100 : match.score)}%</Badge>)}</div><p className="mt-1 text-[11px] text-muted-foreground">A suggestion does not map, approve, or select a rate.</p></td></tr>;
          })}</tbody></table>
        </div>
      </section>}
    </div>
  </details>;
}
