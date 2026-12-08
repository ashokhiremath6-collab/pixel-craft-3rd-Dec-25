import type { BoqLine, BoqQuote } from "@shared/boqEstimation";
import { calculateBoqLine, comparableBoqQuote, selectedBoqQuotes, selectedBoqRate } from "@shared/boqEstimation";
import type { Vendor, VendorCategory } from "@shared/schema";
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown, Trash2, X } from "lucide-react";

const money = (value: number | null) => value == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const DEFAULT_COST_TYPES = ["material", "labour", "transport", "other"];
type Props = {
  item: BoqLine;
  index: number;
  categories: VendorCategory[];
  vendors: Vendor[];
  quotes: BoqQuote[];
  customCostTypes?: string[];
  canDelete: boolean;
  onChange: (line: BoqLine) => void;
  onDelete: () => void;
  onRequestCreateCategory?: () => void;
  onRequestCreateSubcategory?: () => void;
  onRequestCreateCostType?: () => void;
};
const quoteKey = (quote: BoqQuote) => `${quote.quoteId}:${quote.quoteItemId ?? ""}`;
export function BoqItemEditor({
  item,
  index,
  categories,
  quotes,
  customCostTypes = [],
  canDelete,
  onChange,
  onDelete,
  onRequestCreateCategory,
  onRequestCreateSubcategory,
  onRequestCreateCostType,
}: Props) {
  const change = (patch: Partial<BoqLine>) => onChange({ ...item, ...patch });
  const value = calculateBoqLine(item);
  const valid = item.quotes.filter(q => comparableBoqQuote(item, q));
  const selectedOffers = selectedBoqQuotes(item);
  const preferredQuoteKey = item.preferredQuoteKey;
  const preferredVendorOffers = valid.filter(quote => quote.vendorId === item.preferredVendorId);
  const chosenPreferred = preferredQuoteKey
    ? valid.find(quote => quoteKey(quote) === preferredQuoteKey && quote.vendorId === item.preferredVendorId)
    : preferredVendorOffers.length === 1 ? preferredVendorOffers[0] : undefined;
  const preferredOfferUnavailable = item.rateSource === "preferred" && !chosenPreferred;
  const selectable = quotes.filter(q => !item.quotes.some(existing => existing.quoteId === q.quoteId && existing.quoteItemId === q.quoteItemId));
  const parentCats = categories.filter(c => !c.parentId);
  const subs = categories.filter(c => c.parentId === item.categoryId);
  const costTypeOptions = Array.from(new Set([...DEFAULT_COST_TYPES, ...customCostTypes, item.costType].filter(Boolean)));
  const updateQuote = (quote: BoqQuote, patch: Partial<BoqQuote>) => change({ quotes: item.quotes.map(q => q.quoteId === quote.quoteId && q.quoteItemId === quote.quoteItemId ? { ...q, ...patch } : q) });
  const previewSource = selectedBoqRate(item);
  const rateSourceLabel = item.rateSource === "preferred"
    ? selectedOffers.map(q => `${q.vendorName} · ${q.reference || "no reference"} · ${q.itemNumber || q.description}`).join(", ") || "Exact preferred quotation unavailable"
    : item.rateSource === "lowest"
      ? `Lowest reviewed offer${selectedOffers.length ? ` · ${selectedOffers.map(q => `${q.vendorName} (${q.reference || "no ref"})`).join(", ")}` : ""}`
      : item.rateSource === "average"
        ? `Average of ${valid.length} comparable offer${valid.length === 1 ? "" : "s"}${selectedOffers.length ? ` · ${selectedOffers.map(q => `${q.vendorName} (${q.reference || "no ref"})`).join(", ")}` : ""}`
        : item.rateSource === "designer" ? "Designer estimate · provisional"
          : item.rateSource === "manual" ? "Manual entry · provisional"
            : "Not selected";
  return <article className="overflow-hidden rounded-lg border bg-background">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/35 px-3 py-2"><div className="flex items-center gap-2"><Badge variant="outline">{item.itemNumber || `Line ${index + 1}`}</Badge><span className="text-xs text-muted-foreground">{item.kind === "lump_sum" ? "Lump sum" : "Measured item"}</span>{item.rateSource !== "none" && <Badge variant={value.quotationBased ? "default" : "secondary"}>{value.quotationBased ? "Quotation-based" : "Provisional"}</Badge>}</div><Button size="icon" variant="ghost" disabled={!canDelete} title={!canDelete ? "A BOQ requires at least one line. Add another line before removing this one." : "Remove from edited revision"} aria-label={`Delete ${item.description || `line ${index + 1}`} from edited revision`} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button></div>
    <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
      <Field label="Item number"><Input value={item.itemNumber} onChange={e => change({ itemNumber: e.target.value })} /></Field>
      <Field label="Description" wide><Input value={item.description} onChange={e => change({ description: e.target.value })} /></Field>
      <Field label="Detailed specifications" wide><Textarea rows={2} value={item.specifications} onChange={e => change({ specifications: e.target.value })} /></Field>
      <Field label="Brand / model"><Input value={item.brand} onChange={e => change({ brand: e.target.value })} /></Field>
      <Field label="Room / location"><Input value={item.room} onChange={e => change({ room: e.target.value })} /></Field>
      <Field label="Category"><Select value={item.categoryId || "none"} onValueChange={v => { if (v === "__create_new__") { onRequestCreateCategory?.(); return; } change({ categoryId: v === "none" ? "" : v, subcategoryId: "" }); }}><SelectTrigger><SelectValue placeholder="Choose category" /></SelectTrigger><SelectContent><SelectItem value="none">Unclassified</SelectItem>{parentCats.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}{onRequestCreateCategory && <SelectItem value="__create_new__">+ Create new category…</SelectItem>}</SelectContent></Select></Field>
      <Field label="Subcategory"><Select value={item.subcategoryId || "none"} onValueChange={v => { if (v === "__create_new__") { onRequestCreateSubcategory?.(); return; } change({ subcategoryId: v === "none" ? "" : v }); }}><SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger><SelectContent><SelectItem value="none">None</SelectItem>{subs.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}{onRequestCreateSubcategory && <SelectItem value="__create_new__">+ Create new subcategory…</SelectItem>}</SelectContent></Select></Field>
      <Field label="Unit"><Input value={item.unit} onChange={e => change({ unit: e.target.value })} placeholder="sqft, each, m…" /></Field>
      <Field label="Line type"><Select value={item.kind} onValueChange={v => change({ kind: v as BoqLine["kind"], ...(v === "lump_sum" ? { quantity: 1 } : {}) })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="item">Measured item</SelectItem><SelectItem value="lump_sum">Lump sum</SelectItem></SelectContent></Select></Field>
      <Field label="Cost type"><Select value={item.costType} onValueChange={v => { if (v === "__create_new__") { onRequestCreateCostType?.(); return; } change({ costType: v }); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{costTypeOptions.map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}{onRequestCreateCostType && <SelectItem value="__create_new__">+ Create custom cost type…</SelectItem>}</SelectContent></Select></Field>
      <Field label="Quantity"><Input type="number" min="0" step="any" value={item.quantity ?? ""} onChange={e => change({ quantity: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Not specified" /></Field>
      <Field label="Designer estimated unit rate"><Input type="number" min="0" step="any" value={item.designerRate ?? ""} onChange={e => change({ designerRate: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Not specified" /></Field>
      <Field label="Rate source"><Select value={item.rateSource} onValueChange={v => change({ rateSource: v as BoqLine["rateSource"] })}><SelectTrigger aria-label="Rate source"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No selected rate</SelectItem><SelectItem value="designer">Designer estimate</SelectItem><SelectItem value="lowest">Lowest comparable offer</SelectItem><SelectItem value="average">Average comparable offers</SelectItem><SelectItem value="preferred">Preferred vendor</SelectItem><SelectItem value="manual">Manual provisional rate</SelectItem></SelectContent></Select></Field>
      {item.rateSource === "manual" && <Field label="Manual provisional unit rate"><Input type="number" min="0" step="any" value={item.manualRate ?? ""} onChange={e => change({ manualRate: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Not specified" /></Field>}
      {item.rateSource === "preferred" && <Field label="Preferred quotation"><Select value={preferredQuoteKey || "none"} onValueChange={key => {
        const quote = valid.find(candidate => quoteKey(candidate) === key);
        if (quote) change({ preferredVendorId: quote.vendorId, preferredQuoteKey: key });
        else change({ preferredVendorId: "", preferredQuoteKey: "" });
      }}><SelectTrigger><SelectValue placeholder="Choose exact reviewed quotation" /></SelectTrigger><SelectContent><SelectItem value="none">Choose exact quotation</SelectItem>{valid.map(quote => <SelectItem key={quoteKey(quote)} value={quoteKey(quote)}>{quote.vendorName} · {quote.reference || "No reference"} · {quote.itemNumber || quote.description}{quote.quoteItemId ? ` · Item ref ${quote.quoteItemId}` : ""}</SelectItem>)}</SelectContent></Select>{preferredOfferUnavailable && <p className="text-xs font-medium text-amber-700">The exact preferred offer is unavailable or unreviewed. Select a reviewed quotation; no offer will be inferred from vendor alone.</p>}{!preferredOfferUnavailable && !preferredQuoteKey && <p className="text-xs text-muted-foreground">One reviewed offer resolves uniquely. Select it to record the exact quotation reference in this revision.</p>}</Field>}
      <Field label="GST (%)"><Input type="number" min="0" max="100" step="any" value={item.gstPercent ?? ""} onChange={e => change({ gstPercent: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Not specified" /></Field>
      <Field label="Discount (%)"><Input type="number" min="0" max="100" step="any" value={item.discountPercent} onChange={e => change({ discountPercent: Number(e.target.value) })} /></Field>
      <Field label="Discount amount"><Input type="number" min="0" step="any" value={item.discountAmount} onChange={e => change({ discountAmount: Number(e.target.value) })} /></Field>
      <Field label="Remarks"><Input value={item.remarks} onChange={e => change({ remarks: e.target.value })} /></Field>
    </div>
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t bg-muted/20 px-3 py-3 text-xs sm:grid-cols-4">
      <div><p className="text-muted-foreground">Selected rate / unit</p><p className="mt-0.5 font-semibold tabular-nums">{money(value.rate)}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{rateSourceLabel}</p></div>
      <div><p className="text-muted-foreground">Basic amount</p><p className="mt-0.5 font-semibold tabular-nums">{money(value.priced ? value.basic : null)}</p></div>
      <div><p className="text-muted-foreground">GST amount</p><p className="mt-0.5 font-semibold tabular-nums">{money(value.priced ? value.gst : null)}{item.gstPercent == null ? <span className="ml-1 font-normal text-amber-700">rate missing</span> : null}</p></div>
      <div><p className="text-muted-foreground">Total incl. GST</p><p className="mt-0.5 font-semibold tabular-nums">{money(value.priced ? value.total : null)}</p></div>
    </div>
    <details className="border-t">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium"><span>Quotation comparison <span className="ml-1 text-xs font-normal text-muted-foreground">{valid.length} reviewed comparable / {item.quotes.length} linked</span></span><ChevronDown className="h-4 w-4 text-muted-foreground" /></summary>
      <div className="space-y-2 px-3 pb-3">
        {item.quotes.length === 0 ? <p className="text-xs text-muted-foreground">No existing quotation linked to this line.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-xs"><thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3">Vendor / reference</th><th className="py-2 pr-3">Quoted item / specification</th><th className="py-2 pr-3">Quantity / unit</th><th className="py-2 pr-3 text-right">Quoted total / rate</th><th className="py-2 pr-3">Price basis</th><th className="py-2 pr-3">Technical review</th><th className="py-2 pr-3">Differences accepted</th><th className="py-2 pr-3 text-right">Comparable</th><th /></tr></thead><tbody>{item.quotes.map((q,i)=>{const ok=comparableBoqQuote(item,q);const selected=selectedOffers.some(offer=>quoteKey(offer)===quoteKey(q));return <tr key={`${q.quoteId}-${q.quoteItemId}-${i}`} className={`border-b last:border-0 ${selected?"bg-primary/5":""}`}><td className="py-2 pr-3"><strong>{q.vendorName}</strong><div className="text-muted-foreground">{q.reference}</div>{selected && <Badge variant="secondary" className="mt-1">Selected rate source</Badge>}</td><td className="max-w-[260px] py-2 pr-3"><span className="font-medium">{q.itemNumber || "No quote item number"}</span><div>{q.description}</div><div className="truncate text-muted-foreground">{q.specifications}</div></td><td className="py-2 pr-3">{q.quantity ?? "—"} {q.unit}{q.lumpSum && <div className="text-amber-700">Lump sum</div>}</td><td className="py-2 pr-3 text-right tabular-nums">{money(q.rate)}</td><td className="py-2 pr-3">{q.lumpSum ? <div className="space-y-1"><Select value={q.priceBasis} onValueChange={v=>updateQuote(q,{priceBasis:v as BoqQuote["priceBasis"]})}><SelectTrigger aria-label={`Price basis for ${q.vendorName} lump-sum quote`} className="h-8 min-w-[150px]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unconfirmed">Confirm price basis…</SelectItem><SelectItem value="exclusive">Excluding GST</SelectItem><SelectItem value="inclusive" disabled={item.gstPercent == null}>Including GST</SelectItem></SelectContent></Select>{q.priceBasis === "inclusive" && item.gstPercent == null && <span className="text-amber-700">Specify BOQ GST first.</span>}</div> : <span className={q.priceBasis === "exclusive" ? "text-muted-foreground" : "text-amber-700"}>{q.priceBasis === "exclusive" ? "Exclusive of GST" : "Basis unconfirmed"}</span>}</td><td className="py-2 pr-3"><label className="flex items-center gap-1.5"><Checkbox checked={q.technicallyCompliant} onCheckedChange={v=>updateQuote(q,{technicallyCompliant:v===true})} /><span className="sr-only">Confirm technical compliance</span><span>{q.technicallyCompliant?"Reviewed":"Review"}</span></label></td><td className="py-2 pr-3"><label className="flex items-center gap-1.5"><Checkbox checked={q.differencesAccepted} onCheckedChange={v=>updateQuote(q,{differencesAccepted:v===true})} /><span className="sr-only">Accept quotation differences</span><span>{q.differencesAccepted?"Accepted":"Review"}</span></label></td><td className="py-2 pr-3 text-right">{ok?<span className="font-semibold text-emerald-700">Yes</span>:<span className="text-amber-700">No</span>}</td><td className="py-2"><Button size="icon" variant="ghost" aria-label={`Unlink ${q.vendorName} offer`} onClick={()=>change({quotes:item.quotes.filter((_,qi)=>qi!==i)})}><X className="h-3.5 w-3.5" /></Button></td></tr>})}</tbody></table></div>}
        {selectable.length > 0 && <Field label="Link existing workspace quotation (does not apply its rate)"><Select onValueChange={value => { const q=selectable.find(x=>`${x.quoteId}::${x.quoteItemId ?? ""}`===value); if(q) change({ quotes:[...item.quotes,q] }); }}><SelectTrigger><SelectValue placeholder="Choose quotation to compare" /></SelectTrigger><SelectContent>{selectable.map((q,i)=><SelectItem key={`${q.quoteId}-${q.quoteItemId}-${i}`} value={`${q.quoteId}::${q.quoteItemId ?? ""}`}>{q.vendorName} · {q.itemNumber ? `${q.itemNumber} · ` : ""}{q.description} · {q.unit}</SelectItem>)}</SelectContent></Select></Field>}
        <p className="text-xs text-muted-foreground">Selected unit rate: {money(previewSource)}. An estimate rate selection is not a purchase approval.</p>
      </div>
    </details>
  </article>;
}
function Field({label,children,wide}:{label:string;children:ReactNode;wide?:boolean}) { return <label className={`block space-y-1 text-xs font-medium text-muted-foreground ${wide?"sm:col-span-2":""}`}><span>{label}</span>{children}</label>; }
