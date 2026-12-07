import { useMemo } from "react";
import type { BoqLine, BoqQuote, BoqRevision, BoqSettings } from "@shared/boqEstimation";
import { calculateBoqEstimate } from "@shared/boqEstimation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowRightLeft, Clock3 } from "lucide-react";

const money = (n:number) => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
function normalizeLineBasis(line:BoqLine):BoqLine {
  return {...line,quotes:line.quotes.map((quote:BoqQuote)=>({...quote,priceBasis:quote.lumpSum
    ? quote.priceBasis==="exclusive"||quote.priceBasis==="inclusive"?quote.priceBasis:"unconfirmed"
    : "exclusive"}))};
}
type Props = { open:boolean; onOpenChange:(open:boolean)=>void; revisions:BoqRevision[]; settings?:BoqSettings; originalItems?:BoqLine[]; comparePair:[number,number]|null; setComparePair:(pair:[number,number]|null)=>void; exportRevision:(revision:number,format:"xlsx"|"pdf")=>string };
export function BoqHistoryDialog({open,onOpenChange,revisions,settings,originalItems,comparePair,setComparePair,exportRevision}:Props) {
  const ordered=[...revisions].sort((a,b)=>a.revision-b.revision);
  const first=ordered.find(r=>r.revision===comparePair?.[0]) ?? ordered[0];
  const second=ordered.find(r=>r.revision===comparePair?.[1]) ?? ordered[ordered.length-1];
  const comparison=useMemo(()=>{
    if(!first||!second) return null;
    const before=new Map(first.payload.items.map(i=>[i.id,i]));
    const after=new Map(second.payload.items.map(i=>[i.id,i]));
    const ids=Array.from(new Set(Array.from(before.keys()).concat(Array.from(after.keys()))));
    const changes=ids.flatMap(id=>{
      const a=before.get(id),b=after.get(id);
      if(!a) return [{id,line:b!,kind:"Added",change:"Added to revision"}];
      if(!b) return [{id,line:a,kind:"Removed",change:"Removed from revision"}];
      const changes:string[]=[];
      if(a.quantity!==b.quantity) changes.push(`Quantity ${a.quantity??"—"} → ${b.quantity??"—"}`);
       if(a.unit!==b.unit) changes.push(`Unit ${a.unit||"—"} → ${b.unit||"—"}`);
       if(a.kind!==b.kind) changes.push(`Line type ${a.kind} → ${b.kind}`);
      if(a.description!==b.description) changes.push("Description changed");
      if(a.specifications!==b.specifications) changes.push("Specifications changed");
       if(a.itemNumber!==b.itemNumber) changes.push("Item number changed");
       if(a.brand!==b.brand) changes.push("Brand / model changed");
       if(a.categoryId!==b.categoryId||a.subcategoryId!==b.subcategoryId) changes.push("Category changed");
       if(a.room!==b.room) changes.push("Room / location changed");
       if(a.costType!==b.costType) changes.push("Cost type changed");
       if(a.gstPercent!==b.gstPercent) changes.push(`GST ${a.gstPercent??"—"}% → ${b.gstPercent??"—"}%`);
       if(a.discountPercent!==b.discountPercent||a.discountAmount!==b.discountAmount) changes.push("Line discount changed");
       if(a.designerRate!==b.designerRate||a.manualRate!==b.manualRate||a.rateSource!==b.rateSource) changes.push("Estimate rate changed");
       if(a.preferredVendorId!==b.preferredVendorId||a.preferredQuoteKey!==b.preferredQuoteKey) changes.push("Preferred vendor / exact quotation changed");
       if(JSON.stringify(a.quotes)!==JSON.stringify(b.quotes)) changes.push("Linked quotations or review state changed");
      return changes.length?[{id,line:b,kind:"Changed",change:changes.join(" · ")}]:[];
    });
    const estimate=(r:BoqRevision)=>calculateBoqEstimate([{id:r.documentId,status:r.payload.status,items:r.payload.items.map(normalizeLineBasis),originalItems}],settings??{budget:null,contingencyPercent:0,charges:[]});
    const beforeTotal=estimate(first).total, afterTotal=estimate(second).total;
    return {changes,beforeTotal,afterTotal,impact:afterTotal-beforeTotal};
  },[first,second,settings,originalItems]);
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>Revision history</DialogTitle><DialogDescription>Revision records are retained. Compare the saved payloads and calculated financial impact; this does not change the current BOQ.</DialogDescription></DialogHeader>
    {revisions.length===0?<div className="rounded-md border border-dashed p-8 text-center"><Clock3 className="mx-auto mb-2 h-6 w-6 text-muted-foreground" /><p className="text-sm font-medium">Select a document to view revision history.</p></div>:<>
      <div className="space-y-2">{[...ordered].reverse().map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"><div><div className="flex items-center gap-2"><Badge variant="outline">Revision {r.revision}</Badge><strong className="text-sm">{r.payload.title}</strong></div><p className="mt-1 text-xs text-muted-foreground">{r.authorName} · {new Date(r.createdAt).toLocaleString()} · {r.payload.items.length} lines · {r.payload.status}</p></div><div className="flex items-center gap-2"><p className="hidden text-xs text-muted-foreground sm:block">{r.payload.number}</p><Button variant="outline" size="sm" asChild><a href={exportRevision(r.revision,"xlsx")}><span>Excel</span></a></Button><Button variant="ghost" size="sm" asChild><a href={exportRevision(r.revision,"pdf")}><span>PDF</span></a></Button></div></div>)}</div>
      {ordered.length>1&&<section className="space-y-3 border-t pt-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><ArrowRightLeft className="h-4 w-4" />Compare revisions</h3><div className="grid gap-2 sm:grid-cols-2"><Select value={String(comparePair?.[0]??ordered[0].revision)} onValueChange={v=>setComparePair([Number(v),comparePair?.[1]??ordered[ordered.length-1].revision])}><SelectTrigger aria-label="Earlier revision"><SelectValue /></SelectTrigger><SelectContent>{ordered.map(r=><SelectItem key={r.id} value={String(r.revision)}>Revision {r.revision} · {new Date(r.createdAt).toLocaleDateString()}</SelectItem>)}</SelectContent></Select><Select value={String(comparePair?.[1]??ordered[ordered.length-1].revision)} onValueChange={v=>setComparePair([comparePair?.[0]??ordered[0].revision,Number(v)])}><SelectTrigger aria-label="Later revision"><SelectValue /></SelectTrigger><SelectContent>{ordered.map(r=><SelectItem key={r.id} value={String(r.revision)}>Revision {r.revision} · {new Date(r.createdAt).toLocaleDateString()}</SelectItem>)}</SelectContent></Select></div>
      {comparison&&<><div className="grid gap-2 sm:grid-cols-3"><div className="rounded-md bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Earlier estimate</p><strong>{money(comparison.beforeTotal)}</strong></div><div className="rounded-md bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Later estimate</p><strong>{money(comparison.afterTotal)}</strong></div><div className="rounded-md bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Financial impact</p><strong className={comparison.impact>0?"text-amber-700":comparison.impact<0?"text-emerald-700":""}>{comparison.impact>0?"+":""}{money(comparison.impact)}</strong></div></div><div className="max-h-56 overflow-y-auto rounded border">{comparison.changes.length?comparison.changes.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 border-b px-3 py-2 text-xs last:border-0"><span><Badge variant="outline" className="mr-2">{c.kind}</Badge>{c.line.itemNumber||c.line.description}</span><span className="text-right text-muted-foreground">{c.change}</span></div>):<p className="p-4 text-center text-sm text-muted-foreground">No item changes between these revisions.</p>}</div></>}</section>}
    </>}<DialogFooter><Button onClick={()=>onOpenChange(false)}>Close</Button></DialogFooter></DialogContent></Dialog>;
}
