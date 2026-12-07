import { useEffect, useState } from "react";
import type { BoqDocumentInput, BoqQuote } from "@shared/boqEstimation";
import { comparableBoqQuote } from "@shared/boqEstimation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Check, Link2Off } from "lucide-react";

type Proposal = { lineId: string; quote: BoqQuote; score: number; warnings: string[] };
function normalizeBasis(quote: BoqQuote): BoqQuote {
  return {
    ...quote,
    priceBasis: quote.lumpSum
      ? quote.priceBasis === "exclusive" || quote.priceBasis === "inclusive" ? quote.priceBasis : "unconfirmed"
      : "exclusive",
  };
}
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposals: Proposal[];
  draft: BoqDocumentInput | null;
  quotations: BoqQuote[];
  onAccept: (proposal: Proposal, technicallyCompliant: boolean, differencesAccepted: boolean) => void;
};
export function BoqQuoteReview({ open, onOpenChange, proposals, draft, quotations, onAccept }: Props) {
  const [reviews, setReviews] = useState<Record<string, { technical: boolean; differences: boolean }>>({});
  const [manualLine, setManualLine] = useState<Record<string,string>>({});
  const [mappedLine, setMappedLine] = useState<Record<string,string>>({});
  const [priceBasis, setPriceBasis] = useState<Record<string,BoqQuote["priceBasis"]>>({});
  const keyOf = (p: Proposal) => `${p.lineId}:${p.quote.quoteId}:${p.quote.quoteItemId ?? ""}`;
  const line = (id: string) => draft?.items.find(item => item.id === id);
  const unmatched = quotations.filter(q => !proposals.some(p => p.quote.quoteId === q.quoteId && p.quote.quoteItemId === q.quoteItemId));
  useEffect(() => {
    setReviews({});
    setManualLine({});
    setMappedLine({});
    setPriceBasis({});
  }, [open, proposals]);
  function review(p: Proposal, technical: boolean, differences: boolean) {
    const key = keyOf(p);
    setReviews(prev => ({ ...prev, [key]: { technical, differences } }));
    if (line(p.lineId)) onAccept(p, technical, differences);
  }
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>Quotation match review</DialogTitle><DialogDescription>Proposed links are suggestions only. Review specifications, quantity and units; no quote selects its own estimation rate.</DialogDescription></DialogHeader>
    <div className="space-y-3">
      {proposals.length === 0 && <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No proposed matches found. You can map existing offers manually below.</div>}
      {proposals.map((p,index) => {
        const normalizedProposal={...p,quote:normalizeBasis(p.quote)};
        const targetLineId=mappedLine[keyOf(p)] ?? p.lineId;
        const item=line(targetLineId);
        const basis=priceBasis[keyOf(p)] ?? normalizedProposal.quote.priceBasis;
        const target={...normalizedProposal,lineId:targetLineId,quote:{...normalizedProposal.quote,priceBasis:basis}};
        const key=keyOf(target), reviewState=reviews[key] ?? {technical:false,differences:false};
        const basisReady=!p.quote.lumpSum || (basis !== "unconfirmed" && (basis !== "inclusive" || item?.gstPercent !== null && item?.gstPercent !== undefined));
        const compatible=item ? comparableBoqQuote(item,{...target.quote,technicallyCompliant:true,differencesAccepted:true}) : false;
        return <article key={`${key}-${index}`} className="rounded-lg border p-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold">{item?.itemNumber || item?.description || "BOQ line unavailable"} <span className="font-normal text-muted-foreground">matched to</span> {p.quote.vendorName}</p><p className="mt-1 text-xs text-muted-foreground">{p.quote.itemNumber ? `${p.quote.itemNumber} · ` : ""}{p.quote.description}</p><label className="mt-2 block text-xs text-muted-foreground">Map to BOQ line<select value={target.lineId} onChange={e=>setMappedLine(prev=>({...prev,[keyOf(p)]:e.target.value}))} className="ml-2 h-8 max-w-full rounded-md border bg-background px-2 text-foreground">{draft?.items.map(candidate=><option key={candidate.id} value={candidate.id}>{candidate.itemNumber || candidate.description}</option>)}</select></label></div><Badge variant={compatible ? "secondary" : "outline"}>Match confidence {Math.round(p.score <= 1 ? p.score * 100 : p.score)}%</Badge></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="rounded bg-muted/40 p-2 text-xs"><strong>BOQ line</strong><p className="mt-1">{item?.specifications || "No detailed specification"} · {item?.quantity ?? "Quantity missing"} {item?.unit || "unit missing"}</p></div><div className="rounded bg-muted/40 p-2 text-xs"><strong>Offer</strong><p className="mt-1">{p.quote.specifications || "No offer specification"} · {p.quote.quantity ?? "Quantity missing"} {p.quote.unit || "unit missing"} · {p.quote.rate.toLocaleString()}{p.quote.lumpSum ? " lump-sum total" : " / unit"}</p></div></div>
          {p.quote.lumpSum && <div className="mt-3 max-w-sm space-y-1"><label className="text-xs font-medium">Lump-sum price basis — required</label><Select value={basis} onValueChange={v=>{const nextBasis=v as BoqQuote["priceBasis"];setPriceBasis(prev=>({...prev,[keyOf(p)]:nextBasis}));if(reviewState.technical&&reviewState.differences)onAccept({...target,quote:{...target.quote,priceBasis:nextBasis}},true,true);}}><SelectTrigger aria-label="Select lump-sum price basis"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unconfirmed">Select basis…</SelectItem><SelectItem value="exclusive">Total excludes GST</SelectItem><SelectItem value="inclusive" disabled={item?.gstPercent == null}>Total includes GST</SelectItem></SelectContent></Select>{basis === "unconfirmed" && <p className="text-xs text-amber-700">A raw lump-sum total is never assumed exclusive. Choose its GST basis before technical confirmation.</p>}{basis === "inclusive" && item?.gstPercent == null && <p className="text-xs text-amber-700">Enter the BOQ line GST rate before confirming an inclusive total.</p>}</div>}
          {p.warnings.length > 0 && <div className="mt-2 text-xs text-amber-800"><AlertTriangle className="mr-1 inline h-3.5 w-3.5" />{p.warnings.join(" ")}</div>}
          {p.quote.lumpSum && <p className="mt-2 text-xs text-amber-800">Lump-sum offers may only be compared with a lump-sum BOQ line of quantity 1.</p>}
          {!compatible && <p className="mt-2 text-xs text-destructive">Unit or lump-sum form is incompatible. This offer cannot supply a selected rate.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex items-center gap-2 text-xs"><Checkbox disabled={!basisReady} checked={reviewState.technical} onCheckedChange={v=>review(target,v===true,reviewState.differences)} />I reviewed technical compliance</label>
            <label className="flex items-center gap-2 text-xs"><Checkbox disabled={!basisReady} checked={reviewState.differences} onCheckedChange={v=>review(target,reviewState.technical,v===true)} />Differences are understood and accepted</label>
            {reviewState.technical && reviewState.differences && compatible && <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><Check className="h-3.5 w-3.5" />Added to working comparison</span>}
          </div>
        </article>;
      })}
      {unmatched.length > 0 && <section className="space-y-2 border-t pt-3"><h3 className="text-sm font-semibold">Unmatched existing offers</h3><p className="text-xs text-muted-foreground">Map manually only after checking the offer. Lump-sum basis must be explicit before this review can be linked.</p>{unmatched.map((rawQuote,i)=>{
        const q=normalizeBasis(rawQuote);
        const quoteKey=`${q.quoteId}:${q.quoteItemId}`;
        const lineId=manualLine[quoteKey] ?? "";
        const targetLine=line(lineId);
        const basis=priceBasis[quoteKey] ?? q.priceBasis;
        const reviewedQuote={...q,priceBasis:basis};
        const basisReady=!q.lumpSum || (basis !== "unconfirmed" && (basis !== "inclusive" || targetLine?.gstPercent != null));
        const proposal:Proposal={lineId,quote:reviewedQuote,score:1,warnings:["Manually mapped; verify item number, specification, quantity and unit."]};
        const reviewState=reviews[keyOf(proposal)] ?? {technical:false,differences:false};
        return <div key={`${q.quoteId}-${q.quoteItemId}-${i}`} className="space-y-2 rounded border p-2">
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr]"><div className="text-sm"><strong>{q.vendorName}</strong><p className="text-xs text-muted-foreground">{q.itemNumber ? `${q.itemNumber} · ` : ""}{q.description} · {q.unit} · {q.rate}{q.lumpSum ? " lump-sum total" : ""}</p></div><select className="h-9 rounded-md border bg-background px-2 text-sm" value={lineId} onChange={e=>setManualLine(prev=>({...prev,[quoteKey]:e.target.value}))}><option value="">Map to BOQ line…</option>{draft?.items.map(item=><option key={item.id} value={item.id}>{item.itemNumber || item.description}</option>)}</select></div>
          {q.lumpSum && <div className="max-w-sm space-y-1"><label className="text-xs font-medium">Lump-sum price basis — required</label><Select value={basis} onValueChange={v=>{const nextBasis=v as BoqQuote["priceBasis"];setPriceBasis(prev=>({...prev,[quoteKey]:nextBasis}));if(reviewState.technical&&reviewState.differences)review({...proposal,quote:{...reviewedQuote,priceBasis:nextBasis}},true,true);}}><SelectTrigger aria-label="Select unmatched lump-sum price basis"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unconfirmed">Select basis…</SelectItem><SelectItem value="exclusive">Total excludes GST</SelectItem><SelectItem value="inclusive" disabled={targetLine?.gstPercent == null}>Total includes GST</SelectItem></SelectContent></Select>{basis === "unconfirmed" && <p className="text-xs text-amber-700">Never assume a raw lump-sum total excludes GST.</p>}{basis === "inclusive" && targetLine?.gstPercent == null && <p className="text-xs text-amber-700">This BOQ line needs a GST rate to accept an inclusive total.</p>}</div>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="flex items-center gap-2 text-xs"><Checkbox disabled={!lineId || !basisReady} checked={reviewState.technical} onCheckedChange={v=>review(proposal,v===true,reviewState.differences)} />I reviewed technical compliance</label>
            <label className="flex items-center gap-2 text-xs"><Checkbox disabled={!lineId || !basisReady} checked={reviewState.differences} onCheckedChange={v=>review(proposal,reviewState.technical,v===true)} />Differences are understood and accepted</label>
            {reviewState.technical && reviewState.differences && basisReady && <span className="text-xs font-medium text-emerald-700">Added to working comparison</span>}
            <Button variant="outline" size="sm" disabled={!lineId || !basisReady || !reviewState.technical || !reviewState.differences} onClick={()=>review(proposal,true,true)}><Link2Off className="mr-1.5 h-4 w-4" />Confirm mapping</Button>
          </div>
        </div>;
      })}</section>}
    </div><DialogFooter><Button variant="outline" onClick={()=>onOpenChange(false)}>Done</Button></DialogFooter></DialogContent></Dialog>;
}
