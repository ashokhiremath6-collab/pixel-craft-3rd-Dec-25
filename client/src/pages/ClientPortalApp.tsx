import { useState, useEffect, useRef } from "react";
import { applicable, normalizedStatus, STATUS_LABELS } from "@shared/scheduling";
import { PaymentEmailSearch } from "@/components/PaymentEmailSearch";
import { GpayQrImage } from "@/components/GpayQrImage";
import { PaymentOptionsPanel } from "@/components/PaymentOptionsPanel";
import { FeatureHint } from "@/components/FeatureHint";
import { useFeatureHints } from "@/hooks/useFeatureHints";
import { Switch } from "@/components/ui/switch";
import type { ClientPortalHintKey } from "@/lib/featureHelpContent";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import type { ClientBrief, Proposal } from "@shared/schema";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  LogOut,
  Calendar,
  FileText,
  Image,
  PenTool,
  LayoutDashboard,
  Clock,
  BookOpen,
  Download,
  Eye,
  Sparkles,
  CheckCircle2,
  CheckCircle,
  Circle,
  AlertCircle,
  Loader2,
  Users,
  MapPin,
  FileImage,
  File,
  ChevronRight,
  ChevronDown,
  ArrowLeft,
  Receipt,
  SendHorizonal,
  CreditCard,
  Building2,
  TrendingUp,
  IndianRupee,
  Banknote,
  X,
  Search,
  ClipboardList,
  DollarSign,
  Phone,
  Mail,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { displayPaymentReference } from "@/lib/paymentReference";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileViewerModal } from "@/components/FileViewerModal";
import { differenceInHours } from "date-fns";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import type { Project, Moodboard, Specification, MeetingMinutes, Task, VendorCategory, Drawing, DrawingRevision, Room, ProgressReport, CatalogueItem, HandoverItem, WorksOrder } from "@shared/schema";
import { formatCurrencyCompact } from "@/lib/currencyUtils";
import { resolveClientPortalProjectId } from "@/lib/clientPortalSelection";

type PortalDrawing = Drawing & { latestRevision: DrawingRevision | null; room: Room | null };
type PortalProgressReport = ProgressReport & {
  attachments: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    fileSize: string;
    downloadUrl: string;
  }>;
};

interface PortalProjectVendor {
  id: string;
  name: string;
  categoryName: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  quoteCount: number;
  hasSelectedQuote: boolean;
}

interface PortalWorksOrder extends WorksOrder {
  vendorName?: string | null;
  category?: string | null;
}

interface PortalBoqDocument {
  id: string;
  number: string;
  title: string;
  status: string;
  currentRevision: number;
  room?: string;
  items: Array<{
    id?: string;
    itemNumber?: string;
    description?: string;
    specifications?: string;
    quantity?: number | null;
    unit?: string;
    designerRate?: number | null;
    manualRate?: number | null;
    gstPercent?: number | null;
  }>;
  updatedAt?: string;
}

interface PortalData {
  project: Project;
  renders: Moodboard[];
  moodboards: Moodboard[];
  conceptDrawings?: PortalDrawing[];
  workingDrawings: PortalDrawing[];
  permissionDrawings?: PortalDrawing[];
  projectVendors?: PortalProjectVendor[];
  worksOrders?: PortalWorksOrder[];
  boqDocuments?: PortalBoqDocument[];
  catalogueItems?: CatalogueItem[];
  specifications: Specification[];
  accessoriesChecklist?: HandoverItem[];
  meetingMinutes: MeetingMinutes[];
  tasks: Task[];
  progressReports: PortalProgressReport[];
  orgName?: string;
}

const ONBOARDING_TABS = [
  { id: "brief", label: "Project Brief", icon: ClipboardList },
  { id: "proposal", label: "Proposal", icon: FileText },
];

const PROJECT_TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "timeline", label: "Timeline", icon: Clock },
  { id: "project-cost", label: "Project Cost", icon: Receipt },
  { id: "boq-estimation", label: "BOQ & Cost Estimation", icon: DollarSign },
  { id: "payments", label: "Accounts", icon: CreditCard },
  { id: "concept-drawings", label: "Concept Drawings", icon: BookOpen },
  { id: "renders", label: "Renders", icon: Sparkles },
  { id: "moodboards", label: "Moodboards", icon: Image },
  { id: "drawings", label: "Working Drawings", icon: PenTool },
  { id: "permission-drawings", label: "Permission Drawings", icon: PenTool },
  { id: "vendors", label: "Vendors", icon: Users },
  { id: "comparative-quotes", label: "Comparative Quotes", icon: TrendingUp },
  { id: "unit-rate-quotes", label: "Unit Rate Quotes", icon: IndianRupee },
  { id: "works-orders", label: "Works Orders", icon: FileText },
  { id: "catalogues", label: "Catalogues", icon: Building2 },
  { id: "specifications", label: "Specifications", icon: File },
  { id: "accessories-checklist", label: "Accessories Checklist", icon: CheckCircle2 },
  { id: "minutes", label: "Meeting Minutes", icon: Calendar },
  { id: "progress-reports", label: "Progress Reports", icon: ClipboardList },
  { id: "chat", label: "Chat", icon: SendHorizonal },
];

const ALL_TABS = [...ONBOARDING_TABS, ...PROJECT_TABS];

// ── Brief / Proposal types & helpers ─────────────────────────────────────────
interface ProposalPhase {
  id: string;
  name: string;
  description: string;
  fee: number;
  timeline: string;
  deliverables: { id: string; title: string }[];
}

interface BriefAndProposalData {
  brief: ClientBrief | null;
  proposal: Proposal | null;
  isUnlocked: boolean;
}

const ROOM_OPTIONS = ["Living room", "Dining area", "Kitchen", "Master bedroom", "Bedroom", "Bathroom / en-suite", "Powder room", "Study / office", "Children's room", "Terrace / balcony", "Laundry / utility", "Pooja room"];
const WORK_TYPES = ["New construction", "Renovation", "Furnishing only", "Partial renovation"];
const STYLE_OPTIONS = ["Minimalist", "Contemporary", "Transitional", "Modern classic", "Maximalist", "Japandi", "Industrial", "Traditional / ethnic", "Eclectic", "Biophilic"];
const PROPOSAL_STATUS_COLOR: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  sent: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  accepted: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  rejected: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
};

function fmtCurrency(amount: number | string | null | undefined, currency = "INR") {
  const n = Number(amount) || 0;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

// ── Pill toggle (for brief form) ──────────────────────────────────────────────
function PillToggle({ label, selected, onToggle }: { label: string; selected: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={[
        "px-3 py-1 rounded-full text-sm border transition-colors",
        selected
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-background text-foreground border-border hover-elevate",
      ].join(" ")}
    >
      {label}
    </button>
  );
}

// ── Brief form schema ─────────────────────────────────────────────────────────
const briefFormSchema = z.object({
  clientName: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  projectType: z.string().optional(),
  propertyAddress: z.string().optional(),
  scopeOfWork: z.string().optional(),
  timeline: z.string().optional(),
  stylePreferences: z.string().optional(),
  mustHaves: z.string().optional(),
  mustAvoids: z.string().optional(),
  inspirationNotes: z.string().optional(),
});
type BriefFormValues = z.infer<typeof briefFormSchema>;

// ── Q label helper ────────────────────────────────────────────────────────────
function QLabel({ number, label, hint }: { number: number; label: string; hint?: string }) {
  return (
    <div className="flex items-baseline gap-2.5 mb-3">
      <span className="text-xs font-bold text-muted-foreground/60 w-5 shrink-0 text-right">{number}</span>
      <div>
        <p className="text-sm font-medium text-foreground">{label}</p>
        {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
      </div>
    </div>
  );
}

// ── Brief Section ─────────────────────────────────────────────────────────────
function BriefSection({ projectId, brief, onSaved }: { projectId: string; brief: ClientBrief | null; onSaved: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();

  // Quick-select states
  const [isEntireFlat, setIsEntireFlat] = useState(true);
  const [selectedRooms, setSelectedRooms] = useState<Set<string>>(new Set());
  const [workType, setWorkType] = useState("");
  const [bedroomCount, setBedroomCount] = useState("");
  const [childBedroomCount, setChildBedroomCount] = useState("");
  const [occupants, setOccupants] = useState("");
  const [occupantAges, setOccupantAges] = useState("");
  const [selectedStyles, setSelectedStyles] = useState<Set<string>>(new Set());

  const form = useForm<BriefFormValues>({
    resolver: zodResolver(briefFormSchema),
    defaultValues: {
      clientName: brief?.clientName ?? "",
      phone: brief?.phone ?? "",
      projectType: brief?.projectType ?? "",
      propertyAddress: brief?.propertyAddress ?? "",
      scopeOfWork: "",
      timeline: brief?.timeline ?? "",
      stylePreferences: "",
      mustHaves: brief?.mustHaves ?? "",
      mustAvoids: brief?.mustAvoids ?? "",
      inspirationNotes: brief?.inspirationNotes ?? "",
    },
  });

  const saveMut = useMutation({
    mutationFn: async (data: BriefFormValues) => {
      const scopeParts: string[] = [];
      scopeParts.push(isEntireFlat ? "Scope: Entire flat" : "Scope: Specific rooms");
      if (workType) scopeParts.push(`Work type: ${workType}`);
      if (selectedRooms.size > 0) scopeParts.push(`Rooms: ${Array.from(selectedRooms).join(", ")}`);
      if (bedroomCount.trim()) scopeParts.push(`Bedrooms: ${bedroomCount.trim()}`);
      if (childBedroomCount.trim()) scopeParts.push(`Children's bedrooms: ${childBedroomCount.trim()}`);
      if (occupants.trim()) scopeParts.push(`Occupants: ${occupants.trim()}`);
      if (occupantAges.trim()) scopeParts.push(`Ages: ${occupantAges.trim()}`);
      if (data.scopeOfWork?.trim()) scopeParts.push(data.scopeOfWork.trim());

      const styleParts: string[] = [];
      if (selectedStyles.size > 0) styleParts.push(`Style direction: ${Array.from(selectedStyles).join(", ")}`);
      if (data.stylePreferences?.trim()) styleParts.push(data.stylePreferences.trim());

      const payload = {
        ...data,
        scopeOfWork: scopeParts.join("\n") || null,
        stylePreferences: styleParts.join("\n") || null,
        projectType: data.projectType || null,
        timeline: data.timeline || null,
        phone: data.phone || null,
        propertyAddress: data.propertyAddress || null,
        mustHaves: data.mustHaves || null,
        mustAvoids: data.mustAvoids || null,
        inspirationNotes: data.inspirationNotes || null,
      };
      const res = await apiRequest("POST", `/api/client-portal/${projectId}/brief`, payload);
      if (!res.ok) throw new Error("Failed to save");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/client-portal", projectId, "brief-and-proposal"] });
      toast({ title: "Brief submitted", description: "Your designer has been notified." });
      onSaved();
    },
    onError: () => toast({ title: "Error", description: "Could not save your brief. Please try again.", variant: "destructive" }),
  });

  // If brief already exists, show read-only view
  if (brief) {
    const rows: { label: string; value: string | null | undefined; icon?: React.ElementType }[] = [
      { label: "Property address", value: brief.propertyAddress, icon: MapPin },
      { label: "Project type", value: brief.projectType },
      { label: "Phone", value: brief.phone, icon: Phone },
      { label: "Scope of work", value: brief.scopeOfWork },
      { label: "Timeline", value: brief.timeline },
      { label: "Style preferences", value: brief.stylePreferences },
      { label: "Must-haves", value: brief.mustHaves },
      { label: "Must-avoids", value: brief.mustAvoids },
      { label: "Inspiration", value: brief.inspirationNotes },
    ].filter(r => r.value);

    return (
      <div className="max-w-2xl space-y-6">
        <div>
          <h2 className="text-xl font-semibold">Project Brief</h2>
          <p className="text-sm text-muted-foreground mt-1">Your requirements as submitted. Your designer refers to this throughout the project.</p>
        </div>
        <Card>
          <CardContent className="pt-5 space-y-4">
            {rows.map(r => (
              <div key={r.label} className="grid grid-cols-3 gap-3 text-sm">
                <p className="text-muted-foreground font-medium">{r.label}</p>
                <p className="col-span-2 whitespace-pre-line">{r.value}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    );
  }

  // New brief — show the intake form
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Project Brief</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Help your designer understand your vision. Answer what you can — every detail shapes the design.
        </p>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(d => saveMut.mutate(d))} className="space-y-8">

          {/* A — About you */}
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">A — About you</p>
            <div className="grid grid-cols-2 gap-3">
              <FormField control={form.control} name="clientName" render={({ field }) => (
                <FormItem><FormLabel>Your name *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem><FormLabel>Phone</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
            <FormField control={form.control} name="propertyAddress" render={({ field }) => (
              <FormItem><FormLabel>Property address</FormLabel><FormControl><Input placeholder="City / locality is fine if full address is not yet known" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
          </div>

          <Separator />

          {/* B — Scope */}
          <div className="space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">B — Scope of work</p>
            <div className="space-y-3">
              <QLabel number={1} label="Is the scope the entire flat?" />
              <div className="flex flex-wrap gap-2">
                <PillToggle label="Entire flat" selected={isEntireFlat} onToggle={() => setIsEntireFlat(true)} />
                <PillToggle label="Specific rooms only" selected={!isEntireFlat} onToggle={() => setIsEntireFlat(false)} />
              </div>
              <p className="text-xs text-muted-foreground">{isEntireFlat ? "Which rooms does the flat include?" : "Which rooms are in scope?"} Select all that apply.</p>
              <div className="flex flex-wrap gap-2">
                {ROOM_OPTIONS.map(r => (
                  <PillToggle key={r} label={r} selected={selectedRooms.has(r)} onToggle={() => setSelectedRooms(prev => { const n = new Set(prev); n.has(r) ? n.delete(r) : n.add(r); return n; })} />
                ))}
              </div>
            </div>
            <div>
              <QLabel number={2} label="What type of work is required?" />
              <div className="flex flex-wrap gap-2">
                {WORK_TYPES.map(w => (
                  <PillToggle key={w} label={w} selected={workType === w} onToggle={() => setWorkType(prev => prev === w ? "" : w)} />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <QLabel number={3} label="How many bedrooms?" />
                <Input type="number" min={1} value={bedroomCount} onChange={e => setBedroomCount(e.target.value)} placeholder="e.g. 3" />
              </div>
              <div>
                <QLabel number={4} label="Children's bedrooms?" />
                <Input type="number" min={0} value={childBedroomCount} onChange={e => setChildBedroomCount(e.target.value)} placeholder="e.g. 1" />
              </div>
            </div>
            <div>
              <QLabel number={5} label="Who will be living in the home?" hint="e.g. Couple, 2 adults + 2 children, elderly parent" />
              <Input value={occupants} onChange={e => setOccupants(e.target.value)} placeholder="e.g. Couple + 2 children + elderly parent" />
            </div>
            <div>
              <QLabel number={6} label="Ages of the occupants" hint="Helps tailor storage, accessibility, and room design" />
              <Input value={occupantAges} onChange={e => setOccupantAges(e.target.value)} placeholder="e.g. Adults: 38, 35 — Children: 9, 6 — Parent: 68" />
            </div>
            <FormField control={form.control} name="scopeOfWork" render={({ field }) => (
              <FormItem>
                <QLabel number={7} label="Additional scope details" hint="Size, special requirements, anything not listed above." />
                <FormControl><Textarea rows={3} placeholder="e.g. 2,800 sq ft 3-BHK. Custom joinery throughout." {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>

          <Separator />

          {/* C — Design direction */}
          <div className="space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">C — Design direction</p>
            <div>
              <QLabel number={8} label="Which style directions resonate with you?" hint="Select one or more" />
              <div className="flex flex-wrap gap-2">
                {STYLE_OPTIONS.map(s => (
                  <PillToggle key={s} label={s} selected={selectedStyles.has(s)} onToggle={() => setSelectedStyles(prev => { const n = new Set(prev); n.has(s) ? n.delete(s) : n.add(s); return n; })} />
                ))}
              </div>
            </div>
            <FormField control={form.control} name="stylePreferences" render={({ field }) => (
              <FormItem>
                <QLabel number={9} label="Describe the feel in your own words" hint="Materials, colours, mood, lighting — anything goes." />
                <FormControl><Textarea rows={3} placeholder="e.g. Warm and earthy — oak veneer, sage green accents. Natural light is a priority." {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <div className="grid grid-cols-2 gap-3">
              <FormField control={form.control} name="mustHaves" render={({ field }) => (
                <FormItem>
                  <QLabel number={10} label="Must-haves" hint="Non-negotiables" />
                  <FormControl><Textarea rows={4} placeholder="e.g. Walk-in wardrobe, home office nook, Italian marble in bathrooms." {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="mustAvoids" render={({ field }) => (
                <FormItem>
                  <QLabel number={11} label="Must-avoids" hint="Things to stay away from" />
                  <FormControl><Textarea rows={4} placeholder="e.g. No dark walls, no brass, avoid heavy drapes." {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
            <FormField control={form.control} name="inspirationNotes" render={({ field }) => (
              <FormItem>
                <QLabel number={12} label="Inspiration sources" hint="Hotels, Instagram handles, Pinterest boards, magazine references — links welcome." />
                <FormControl><Textarea rows={2} placeholder="e.g. Soho House Mumbai, Studio Lotus projects, AD India Jan 2024." {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>

          <Button type="submit" disabled={saveMut.isPending} className="w-full">
            {saveMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle className="h-4 w-4 mr-2" />}
            Submit Brief
          </Button>
        </form>
      </Form>
    </div>
  );
}

// ── Proposal iframe — renders the branded HTML proposal view ─────────────────
function ProposalIframe({ proposalId }: { proposalId: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);

  function handleLoad() {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (doc) {
        const h = doc.documentElement.scrollHeight || doc.body.scrollHeight;
        if (h > 200) setHeight(h + 32);
      }
    } catch {
      // cross-origin fallback — keep default height
    }
  }

  return (
    <div className="rounded-lg border overflow-hidden bg-white">
      <iframe
        ref={iframeRef}
        src={`/api/proposals/${proposalId}/view?embed=1`}
        title="Proposal"
        width="100%"
        height={height}
        style={{ border: "none", display: "block" }}
        onLoad={handleLoad}
      />
    </div>
  );
}

// ── Proposal Section ──────────────────────────────────────────────────────────
function ProposalSection({ projectId, proposal, brief, onAccepted }: { projectId: string; proposal: Proposal | null; brief: ClientBrief | null; onAccepted: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const acceptMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/client-portal/${projectId}/proposals/${proposal!.id}/accept`, {});
      if (!res.ok) throw new Error("Failed to accept");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/client-portal", projectId, "brief-and-proposal"] });
      toast({ title: "Proposal accepted", description: "Your project is now active. All sections are now available." });
      setConfirming(false);
      onAccepted();
    },
    onError: () => toast({ title: "Error", description: "Could not record acceptance. Please try again.", variant: "destructive" }),
  });

  if (!proposal) {
    return (
      <div className="max-w-2xl">
        <div className="mb-6">
          <h2 className="text-xl font-semibold">Proposal</h2>
          <p className="text-sm text-muted-foreground mt-1">Your designer's fee proposal will appear here once it's ready.</p>
        </div>
        <EmptyState
          icon={FileText}
          title="Proposal in progress"
          description="Your designer is preparing a proposal for this project. You'll be able to review and accept it here."
        />
      </div>
    );
  }

  const phases = (proposal.phases as ProposalPhase[]) ?? [];
  const currency = proposal.currency ?? "INR";
  const isAccepted = proposal.status === "accepted";
  const feeStructure = (proposal as any).feeStructure ?? "flat_fee";
  const percentageRate = (proposal as any).percentageRate;
  const hourlyRate = (proposal as any).hourlyRate;
  const totalFeeNum = Number((proposal as any).totalFee) || 0;

  function feeSummaryLabel(): string {
    if (feeStructure === "percentage" && percentageRate) return `${percentageRate}% of project cost`;
    if (feeStructure === "hourly" && hourlyRate) return `${fmtCurrency(hourlyRate, currency)}/hr`;
    if (totalFeeNum > 0) return fmtCurrency(totalFeeNum, currency);
    return "";
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Proposal</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {isAccepted
            ? `You accepted this proposal on ${proposal.acceptedAt ? format(new Date(proposal.acceptedAt), "dd MMM yyyy") : "—"}.`
            : "Review your designer's proposal below. Accept to formally kick off the project."}
        </p>
      </div>

      {/* Branded proposal document in iframe */}
      <ProposalIframe proposalId={proposal.id} />

      {/* Accept button */}
      {!isAccepted && proposal.status === "sent" && (
        <div className="border-t pt-4">
          {!confirming ? (
            <Button className="w-full" onClick={() => setConfirming(true)}>
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Accept Proposal
            </Button>
          ) : (
            <div className="space-y-3 p-4 rounded-md border bg-muted/30">
              <p className="text-sm font-medium">Confirm acceptance</p>
              <p className="text-sm text-muted-foreground">
                By accepting, you confirm that you have reviewed this proposal and agree to the scope and terms above. This action formally kicks off the project.
              </p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setConfirming(false)} className="flex-1">Cancel</Button>
                <Button onClick={() => acceptMut.mutate()} disabled={acceptMut.isPending} className="flex-1">
                  {acceptMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                  Yes, Accept
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface ClientPaymentRequest {
  id: string;
  vendorId: string;
  vendorName: string;
  paymentMethod?: string | null;
  gpayNumber?: string | null;
  bankName?: string | null;
  accountHolderName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  branch?: string | null;
  amount: string;
  description: string;
  status: string;
  requestedAt: string;
  clientPaidAt?: string | null;
  clientUtr?: string | null;
}

// ── Interfaces for ledger data ────────────────────────────────────────────────
interface LedgerVendor { id: string; name: string; }
interface LedgerInvoice { id: string; invoiceNumber: string; invoiceDate: string; description: string; amount: string; }
interface LedgerPayment { id: string; paymentDate: string; paymentReference: string; amount: string; paymentMethod: string; notes?: string | null; }
interface SummaryPayment { id: string; vendorId: string; vendorName: string; paymentDate: string; paymentReference: string; amount: string; paymentMethod: string; notes?: string | null; }

const fmtInr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── Vendor Ledger Tab ─────────────────────────────────────────────────────────
export function VendorLedgerTab({ projectId }: { projectId: string }) {
  const [selectedVendorId, setSelectedVendorId] = useState("");
  const { user } = useAuth();

  const { data: vendors = [], isLoading: vendorsLoading, isError: vendorsError, refetch: reloadVendors } = useQuery<LedgerVendor[]>({
    queryKey: ['/api/client-portal', projectId, 'vendors-for-ledger', user?.orgId, user?.id],
    queryFn: () => apiRequest("GET", `/api/client-portal/${projectId}/vendors-for-ledger`).then(r => r.json()),
  });

  const vendorIsAvailable = vendors.some(vendor => vendor.id === selectedVendorId);
  const { data: ledgerData, isLoading: ledgerLoading, isError: ledgerError, refetch: reloadLedger } = useQuery<{ invoices: LedgerInvoice[]; payments: LedgerPayment[] }>({
    queryKey: ['/api/client-portal', projectId, 'vendor-ledger', selectedVendorId, user?.orgId, user?.id],
    queryFn: () => apiRequest("GET", `/api/client-portal/${projectId}/vendor-ledger/${selectedVendorId}`).then(r => r.json()),
    enabled: !!selectedVendorId && vendorIsAvailable && !vendorsError,
  });

  const invoices: LedgerInvoice[] = vendorIsAvailable && !ledgerError ? ledgerData?.invoices ?? [] : [];
  const payments: LedgerPayment[] = vendorIsAvailable && !ledgerError ? ledgerData?.payments ?? [] : [];

  // Build running balance entries
  type LedgerRow = { id: string; date: Date; type: 'invoice' | 'payment'; reference: string; description: string; debit: number; credit: number; balance: number; };
  const entries: LedgerRow[] = [];
  invoices.forEach(inv => entries.push({ id: inv.id, date: new Date(inv.invoiceDate), type: 'invoice', reference: inv.invoiceNumber, description: inv.description, debit: Number(inv.amount), credit: 0, balance: 0 }));
  payments.forEach(pay => entries.push({ id: pay.id, date: new Date(pay.paymentDate), type: 'payment', reference: displayPaymentReference(pay.paymentReference), description: pay.notes || 'Payment', debit: 0, credit: Number(pay.amount), balance: 0 }));
  entries.sort((a, b) => a.date.getTime() - b.date.getTime());
  let running = 0;
  entries.forEach(e => { running += e.debit - e.credit; e.balance = running; });

  const totalInvoices = invoices.reduce((s, i) => s + Number(i.amount), 0);
  const totalPayments = payments.reduce((s, p) => s + Number(p.amount), 0);
  const outstanding = totalInvoices - totalPayments;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="p-4 pb-3">
          <CardTitle className="text-base">Select Vendor</CardTitle>
          <CardDescription className="text-sm">Choose a vendor to view their ledger</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {vendorsError ? (
            <div role="alert" className="text-sm text-destructive">Unable to load vendors for this project. <Button variant="outline" size="sm" onClick={() => reloadVendors()}>Retry</Button></div>
          ) : vendorsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading vendors…</div>
          ) : vendors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vendor transactions recorded yet.</p>
          ) : (
            <Select value={selectedVendorId} onValueChange={setSelectedVendorId}>
              <SelectTrigger><SelectValue placeholder="Select a vendor…" /></SelectTrigger>
              <SelectContent>
                {vendors.map(v => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>

      {selectedVendorId && vendorIsAvailable && !vendorsError && (
        <>
          {ledgerError ? (
            <div role="alert" className="text-sm text-destructive">Unable to load the ledger for this project. <Button variant="outline" size="sm" onClick={() => reloadLedger()}>Retry</Button></div>
          ) : ledgerLoading ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 p-3 pb-1.5">
                    <CardTitle className="text-sm font-medium">Total Invoices</CardTitle>
                    <FileText className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent className="p-3 pt-0">
                    <div className="text-xl font-bold">{fmtInr(totalInvoices)}</div>
                    <p className="text-xs text-muted-foreground">{invoices.length} invoice(s)</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 p-3 pb-1.5">
                    <CardTitle className="text-sm font-medium">Total Payments</CardTitle>
                    <IndianRupee className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent className="p-3 pt-0">
                    <div className="text-xl font-bold">{fmtInr(totalPayments)}</div>
                    <p className="text-xs text-muted-foreground">{payments.length} payment(s)</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 p-3 pb-1.5">
                    <CardTitle className="text-sm font-medium">Outstanding Balance</CardTitle>
                    <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent className="p-3 pt-0">
                    <div className={`text-xl font-bold ${outstanding > 0 ? 'text-destructive' : 'text-green-600'}`}>{fmtInr(Math.abs(outstanding))}</div>
                    <p className="text-xs text-muted-foreground">{outstanding > 0 ? 'Pending' : outstanding < 0 ? 'Overpaid' : 'Settled'}</p>
                  </CardContent>
                </Card>
              </div>

              {entries.length === 0 ? (
                <Card><CardContent className="py-8 text-center text-muted-foreground text-sm">No transactions yet.</CardContent></Card>
              ) : (
                <Card>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead>Reference</TableHead>
                            <TableHead>Description</TableHead>
                            <TableHead className="text-right">Debit (₹)</TableHead>
                            <TableHead className="text-right">Credit (₹)</TableHead>
                            <TableHead className="text-right">Balance (₹)</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {entries.map(e => (
                            <TableRow key={e.id}>
                              <TableCell className="whitespace-nowrap text-sm">{format(e.date, 'dd MMM yyyy')}</TableCell>
                              <TableCell>
                                <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${e.type === 'invoice' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'}`}>
                                  {e.type === 'invoice' ? 'Invoice' : 'Payment'}
                                </span>
                              </TableCell>
                              <TableCell className="font-mono text-xs">{e.reference}</TableCell>
                              <TableCell className="text-sm max-w-[200px] truncate">{e.description}</TableCell>
                              <TableCell className="text-right text-sm">{e.debit > 0 ? fmtInr(e.debit) : '—'}</TableCell>
                              <TableCell className="text-right text-sm text-green-600">{e.credit > 0 ? fmtInr(e.credit) : '—'}</TableCell>
                              <TableCell className={`text-right text-sm font-medium ${e.balance > 0 ? 'text-destructive' : 'text-green-600'}`}>{fmtInr(Math.abs(e.balance))}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

// ── Payments Summary Tab ──────────────────────────────────────────────────────
export function PaymentsSummaryTab({ projectId }: { projectId: string }) {
  const [openVendors, setOpenVendors] = useState<Set<string>>(new Set());
  const { user } = useAuth();

  const { data: allPayments = [], isLoading, isError, refetch } = useQuery<SummaryPayment[]>({
    queryKey: ['/api/client-portal', projectId, 'payments-summary', user?.orgId, user?.id],
    queryFn: () => apiRequest("GET", `/api/client-portal/${projectId}/payments-summary`).then(r => r.json()),
  });

  const vendorMap = allPayments.reduce((acc, p) => {
    if (!acc[p.vendorId]) acc[p.vendorId] = { vendorName: p.vendorName, payments: [], total: 0 };
    acc[p.vendorId].payments.push(p);
    acc[p.vendorId].total += Number(p.amount);
    return acc;
  }, {} as Record<string, { vendorName: string; payments: SummaryPayment[]; total: number }>);

  const sortedVendors = Object.entries(vendorMap).sort((a, b) => b[1].total - a[1].total);
  const grandTotal = allPayments.reduce((s, p) => s + Number(p.amount), 0);

  const toggle = (id: string) => setOpenVendors(prev => {
    const s = new Set(prev);
    s.has(id) ? s.delete(id) : s.add(id);
    return s;
  });

  if (isError) return <div role="alert" className="text-sm text-destructive">Unable to load payments for this project. <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button></div>;
  if (isLoading) return <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 p-3 pb-1.5">
            <CardTitle className="text-sm font-medium">Total Payments</CardTitle>
            <IndianRupee className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-xl font-bold">{fmtInr(grandTotal)}</div>
            <p className="text-xs text-muted-foreground">{allPayments.length} transaction(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 p-3 pb-1.5">
            <CardTitle className="text-sm font-medium">Active Vendors</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-xl font-bold">{sortedVendors.length}</div>
            <p className="text-xs text-muted-foreground">Vendors with payments</p>
          </CardContent>
        </Card>
      </div>

      {sortedVendors.length === 0 ? (
        <Card><CardContent className="p-4 text-center text-muted-foreground text-sm">No payment records yet.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {sortedVendors.map(([vendorId, { vendorName, payments, total }]) => {
            const isOpen = openVendors.has(vendorId);
            return (
              <Card key={vendorId}>
                <Collapsible open={isOpen} onOpenChange={() => toggle(vendorId)}>
                  <CollapsibleTrigger asChild>
                    <CardHeader className="cursor-pointer hover-elevate p-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {isOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                          <div>
                            <CardTitle className="text-base">{vendorName}</CardTitle>
                            <CardDescription className="text-sm">{payments.length} payment(s)</CardDescription>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-base font-bold">{fmtInr(total)}</div>
                          <p className="text-xs text-muted-foreground">Total paid</p>
                        </div>
                      </div>
                    </CardHeader>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <CardContent className="p-3 pt-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Reference</TableHead>
                            <TableHead>Method</TableHead>
                            <TableHead>Notes</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {payments.map(p => (
                            <TableRow key={p.id}>
                              <TableCell className="text-sm whitespace-nowrap">{formatDate(p.paymentDate)}</TableCell>
                              <TableCell className="font-mono text-xs">{displayPaymentReference(p.paymentReference)}</TableCell>
                              <TableCell className="text-sm capitalize">{p.paymentMethod?.replace('_', ' ')}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">{p.notes || '—'}</TableCell>
                              <TableCell className="text-right text-sm font-medium">{fmtInr(Number(p.amount))}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </CollapsibleContent>
                </Collapsible>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Payment Requests Tab ──────────────────────────────────────────────────────
function PaymentRequestsTab({ projectId }: { projectId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [markPaidId, setMarkPaidId] = useState<string | null>(null);
  const [utr, setUtr] = useState("");

  const { data: requests = [], isLoading } = useQuery<ClientPaymentRequest[]>({
    queryKey: ['/api/client-portal', projectId, 'payment-requests'],
    queryFn: () => fetch(`/api/client-portal/${projectId}/payment-requests`).then(r => r.json()),
  });

  const acknowledgeMutation = useMutation({
    mutationFn: (id: string) => apiRequest('PATCH', `/api/payment-requests/${id}/client-acknowledge`, {}),
    onSuccess: () => {
      toast({ title: "Request acknowledged", description: "The designer has been notified." });
      queryClient.invalidateQueries({ queryKey: ['/api/client-portal', projectId, 'payment-requests'] });
    },
    onError: () => { toast({ variant: "destructive", title: "Failed to acknowledge" }); },
  });

  const markPaidMutation = useMutation({
    mutationFn: ({ id, clientUtr }: { id: string; clientUtr: string }) =>
      apiRequest('PATCH', `/api/payment-requests/${id}/client-confirm`, { clientUtr }),
    onSuccess: () => {
      toast({ title: "Payment submitted", description: "The designer has been alerted and will confirm receipt." });
      setMarkPaidId(null); setUtr("");
      queryClient.invalidateQueries({ queryKey: ['/api/client-portal', projectId, 'payment-requests'] });
    },
    onError: () => { toast({ variant: "destructive", title: "Failed to submit payment" }); },
  });

  if (isLoading) return <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  const pending = requests.filter(r => r.status === 'pending');
  const acknowledged = requests.filter(r => r.status === 'acknowledged');
  const awaitingAction = [...pending, ...acknowledged];
  const clientPaid = requests.filter(r => r.status === 'client_paid');
  const confirmed = requests.filter(r => r.status === 'confirmed');
  const totalRequested = requests.reduce((s, r) => s + Number(r.amount), 0);
  const totalPaid = confirmed.reduce((s, r) => s + Number(r.amount), 0);
  const totalPending = awaitingAction.reduce((s, r) => s + Number(r.amount), 0) + clientPaid.reduce((s, r) => s + Number(r.amount), 0);

  function PaymentCard({ pr, showAcknowledge }: { pr: ClientPaymentRequest; showAcknowledge: boolean }) {
    return (
      <Card>
        <CardContent className="pt-5 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="font-semibold">{pr.vendorName}</div>
              <div className="text-sm text-muted-foreground mt-0.5">{pr.description}</div>
              <PaymentEmailSearch requestId={pr.id} />
            </div>
            <div className="text-right flex-shrink-0">
              <div className="text-lg font-bold">₹{Number(pr.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
              <div className="text-xs text-muted-foreground">Requested {formatDate(pr.requestedAt)}</div>
            </div>
          </div>
          <PaymentOptionsPanel
            vendorName={pr.vendorName}
            amount={pr.amount}
            description={pr.description}
            bankName={pr.bankName}
            accountHolderName={pr.accountHolderName}
            accountNumber={pr.accountNumber}
            ifscCode={pr.ifscCode}
            branch={pr.branch}
            paymentMethod={pr.paymentMethod}
            gpayNumber={pr.gpayNumber}
            gpayQrUrl={`/api/client-portal/${encodeURIComponent(projectId)}/payment-requests/${encodeURIComponent(pr.id)}/gpay-qr`}
          />
          <div className="flex gap-2">
            {showAcknowledge && (
              <Button variant="outline" className="flex-1" disabled={acknowledgeMutation.isPending} onClick={() => acknowledgeMutation.mutate(pr.id)}>
                <CheckCircle2 className="h-4 w-4 mr-2" /> Acknowledge
              </Button>
            )}
            <Button className="flex-1" onClick={() => { setMarkPaidId(pr.id); setUtr(""); }}>
              <CreditCard className="h-4 w-4 mr-2" /> Made Payment
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {requests.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <Card><CardContent className="pt-4 pb-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Total Requested</p>
            <p className="text-lg font-bold">{fmtInr(totalRequested)}</p>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Total Paid</p>
            <p className="text-lg font-bold text-green-600 dark:text-green-400">{fmtInr(totalPaid)}</p>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Outstanding</p>
            <p className="text-lg font-bold text-amber-600 dark:text-amber-400">{fmtInr(totalPending)}</p>
          </CardContent></Card>
        </div>
      )}

      {requests.length === 0 && (
        <Card><CardContent className="py-12 text-center text-muted-foreground">No payment requests yet.</CardContent></Card>
      )}

      {awaitingAction.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Action Required</h3>
          {pending.map(pr => <PaymentCard key={pr.id} pr={pr} showAcknowledge={true} />)}
          {acknowledged.map(pr => <PaymentCard key={pr.id} pr={pr} showAcknowledge={false} />)}
        </div>
      )}

      {clientPaid.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Awaiting Confirmation</h3>
          {clientPaid.map(pr => (
            <Card key={pr.id} className="opacity-75">
              <CardContent className="pt-5">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="font-medium">{pr.vendorName}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{pr.description}</div>
                    <PaymentEmailSearch requestId={pr.id} />
                    {pr.clientUtr && <div className="text-xs mt-1">{pr.paymentMethod === "gpay" ? "GPay transaction ID" : "UTR"}: <span className="font-mono">{pr.clientUtr}</span></div>}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="font-bold">₹{Number(pr.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
                    <div className="flex items-center gap-1 text-xs text-orange-600 mt-1"><Clock className="h-3 w-3" /> Payment submitted — awaiting confirmation</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {confirmed.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Paid</h3>
          {confirmed.map(pr => (
            <Card key={pr.id} className="opacity-70">
              <CardContent className="pt-5">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="font-medium">{pr.vendorName}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{pr.description}</div>
                    <PaymentEmailSearch requestId={pr.id} />
                    {pr.clientUtr && <div className="text-xs mt-1">{pr.paymentMethod === "gpay" ? "GPay transaction ID" : "UTR"}: <span className="font-mono">{pr.clientUtr}</span></div>}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="font-bold">₹{Number(pr.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
                    <div className="flex items-center gap-1 text-xs text-green-600 dark:text-green-400 mt-1"><CheckCircle2 className="h-3 w-3" /> Paid</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!markPaidId} onOpenChange={open => !open && setMarkPaidId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Confirm Payment</DialogTitle>
            <DialogDescription>{requests.find(r => r.id === markPaidId)?.paymentMethod === "gpay"
              ? "Enter the transaction ID shown in your Google Pay payment details. The designer will be alerted immediately."
              : "Enter your bank UTR / transaction reference number. The designer will be alerted immediately."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor="utr-input">{requests.find(r => r.id === markPaidId)?.paymentMethod === "gpay" ? "GPay transaction ID" : "UTR / Reference Number"}</Label>
            <Input id="utr-input" value={utr} onChange={e => setUtr(e.target.value)} maxLength={120}
              placeholder={requests.find(r => r.id === markPaidId)?.paymentMethod === "gpay" ? "Transaction ID shown in Google Pay" : "e.g. HDFC000123456789"} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMarkPaidId(null)}>Cancel</Button>
            <Button onClick={() => markPaidId && markPaidMutation.mutate({ id: markPaidId, clientUtr: utr })} disabled={markPaidMutation.isPending || !utr.trim()}>
              {markPaidMutation.isPending ? "Submitting…" : "Submit Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Main Payments Section (3 tabs) ────────────────────────────────────────────
function PaymentsSection({ projectId }: { projectId: string }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold mb-1">Accounts</h2>
        <p className="text-sm text-muted-foreground">View vendor ledgers, payment history, and manage payment requests to your designer.</p>
      </div>
      <Tabs defaultValue="ledger" className="space-y-4">
        <TabsList>
          <TabsTrigger value="ledger">Vendor Ledger</TabsTrigger>
          <TabsTrigger value="summary">Payments Summary</TabsTrigger>
          <TabsTrigger value="requests">Payment Requests</TabsTrigger>
        </TabsList>
        <TabsContent value="ledger"><VendorLedgerTab key={projectId} projectId={projectId} /></TabsContent>
        <TabsContent value="summary"><PaymentsSummaryTab key={projectId} projectId={projectId} /></TabsContent>
        <TabsContent value="requests"><PaymentRequestsTab projectId={projectId} /></TabsContent>
      </Tabs>
    </div>
  );
}

function getFileUrl(filePath?: string | null, fileName?: string | null): string | null {
  if (!fileName) return null;
  if (filePath && filePath.startsWith('/objects/')) return filePath;
  // Legacy files stored on disk are served at /uploads/moodboards/:filename
  if (fileName) return `/uploads/moodboards/${encodeURIComponent(fileName)}`;
  return null;
}

function formatDate(d?: string | null): string {
  if (!d) return "—";
  try { return format(parseISO(d), "dd MMM yyyy"); } catch { return d; }
}

function isImageFile(fileName?: string | null): boolean {
  const ext = (fileName || "").split(".").pop()?.toLowerCase();
  return ["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(ext || "");
}

// ── OVERVIEW ────────────────────────────────────────────────────────────────
interface VendorAlertClient {
  id: string;
  vendor_name: string;
  project_name: string;
  category_name: string | null;
  quotation_name: string;
  quotation_value: string | null;
  notes: string | null;
  portal_submitted_at: string;
}

function OverviewSection({ project, data, vendorAlerts = [] }: { project?: Project; data?: PortalData; vendorAlerts?: VendorAlertClient[] }) {
  if (!project) return null;

  const scheduleTasks = (data?.tasks || []).filter(applicable);
  const completedTasks = scheduleTasks.filter(t => normalizedStatus(t) === "completed").length;
  const totalTasks = scheduleTasks.length;
  const avgProgress = totalTasks > 0
    ? Math.round(scheduleTasks.reduce((sum, t) => sum + (Number(t.progressPercentage) || 0), 0) / totalTasks)
    : 0;

  const stats = [
    { label: "Renders", value: data?.renders.length ?? 0, icon: Sparkles },
    { label: "Moodboards", value: data?.moodboards.length ?? 0, icon: Image },
    { label: "Working Drawings", value: data?.workingDrawings.length ?? 0, icon: PenTool },
    { label: "Specifications", value: data?.specifications.length ?? 0, icon: BookOpen },
    { label: "Meeting Minutes", value: data?.meetingMinutes.length ?? 0, icon: Calendar },
    { label: "Progress Reports", value: data?.progressReports.length ?? 0, icon: ClipboardList },
    { label: "Schedule Tasks", value: totalTasks, icon: Clock },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold">{project.projectName}</h1>
        <p className="text-muted-foreground mt-1">Welcome to your project portal. Everything about your project is here.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-5">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Client</p>
            <p className="font-semibold">{project.clientName}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Start Date</p>
            <p className="font-semibold">{formatDate(project.startDate)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Expected Completion</p>
            <p className="font-semibold">{formatDate(project.endDate)}</p>
          </CardContent>
        </Card>
      </div>

      {totalTasks > 0 && (
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-medium">Overall Progress</p>
              <span className="text-sm font-semibold">{avgProgress}%</span>
            </div>
            <div className="h-2.5 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all"
                style={{ width: `${avgProgress}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {completedTasks} of {totalTasks} tasks completed
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {stats.map(s => (
          <Card key={s.label}>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                  <s.icon className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <p className="text-xl font-bold leading-none">{s.value}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{s.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {vendorAlerts.length > 0 && (
        <Card>
          <CardHeader className="pb-3 flex flex-row items-center gap-3 flex-wrap">
            <div className="flex items-center justify-center w-8 h-8 rounded-full shrink-0" style={{ background: "#f59e0b" }}>
              <SendHorizonal className="h-3.5 w-3.5 text-white" />
            </div>
            <div>
              <CardTitle className="text-base">Vendor quotes received</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {vendorAlerts.length} vendor{vendorAlerts.length !== 1 ? "s" : ""} submitted {vendorAlerts.length !== 1 ? "quotes" : "a quote"}
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 pt-0">
            {vendorAlerts.map(alert => {
              const amount = alert.quotation_value
                ? Number(alert.quotation_value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : null;
              const h = differenceInHours(new Date(), new Date(alert.portal_submitted_at));
              const when = h < 1 ? "just now" : h < 24 ? `${h}h ago` : format(new Date(alert.portal_submitted_at), "d MMM");
              return (
                <div
                  key={alert.id}
                  className="rounded-lg p-3 space-y-0.5"
                  style={{ background: "#fffbeb", border: "1px solid #fde68a" }}
                >
                  <p className="text-sm font-semibold" style={{ color: "#92400e" }}>{alert.vendor_name}</p>
                  <p className="text-xs" style={{ color: "#b45309" }}>
                    {alert.category_name || alert.quotation_name}
                  </p>
                  {amount && <p className="text-sm font-medium" style={{ color: "#111827" }}>Quoted: {amount}</p>}
                  {alert.notes && <p className="text-xs text-muted-foreground line-clamp-2">{alert.notes}</p>}
                  <p className="text-xs" style={{ color: "#a8a29e" }}>{when}</p>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ── TIMELINE ─────────────────────────────────────────────────────────────────
function TimelineSection({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) {
    return <EmptyState icon={Clock} title="No schedule yet" description="Your project schedule hasn't been published yet." />;
  }

  const displayTasks = tasks.filter(applicable).map(t => ({ ...t, status: STATUS_LABELS[normalizedStatus(t)] }));

  function statusIcon(status?: string | null) {
    if (status === "Completed") return <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />;
    if (status === "In Progress") return <Loader2 className="h-4 w-4 text-primary shrink-0" />;
    if (status === "On Hold") return <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />;
    return <Circle className="h-4 w-4 text-muted-foreground shrink-0" />;
  }

  function statusColor(status?: string | null) {
    if (status === "Completed") return "default";
    if (status === "In Progress") return "secondary";
    if (status === "On Hold") return "outline";
    return "outline";
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <h2 className="text-lg font-semibold">Project Schedule</h2>
      <div className="space-y-2">
        {displayTasks.map((task) => {
          const progress = Number(task.progressPercentage) || 0;
          return (
            <Card key={task.id}>
              <CardContent className="pt-4 pb-4">
                <div className="flex items-start gap-3">
                  {statusIcon(task.status)}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <p className="font-medium text-sm truncate">{task.name}</p>
                      <Badge variant={statusColor(task.status) as any} className="text-xs">
                        {task.status || "Not Started"}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mb-2">
                      {task.startDate && <span>Start: {formatDate(task.startDate)}</span>}
                      {task.endDate && <span>End: {formatDate(task.endDate)}</span>}
                    </div>
                    {progress > 0 && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{ width: `${Math.min(progress, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground w-8 text-right">{progress}%</span>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

// ── SHARED MEDIA CARD ────────────────────────────────────────────────────────
function MediaCard({ item, onClick }: { item: Moodboard; onClick: () => void }) {
  const url = getFileUrl(item.filePath, item.fileName);
  const isImg = isImageFile(item.fileName);
  return (
    <Card className="overflow-hidden hover-elevate cursor-pointer" onClick={onClick}>
      {url && isImg ? (
        <div className="aspect-video bg-muted overflow-hidden">
          <img src={url} alt={item.name} className="w-full h-full object-cover"
            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
        </div>
      ) : (
        <div className="aspect-video bg-muted flex items-center justify-center">
          <FileImage className="h-10 w-10 text-muted-foreground" />
        </div>
      )}
      <CardContent className="pt-3 pb-3">
        <p className="font-medium text-sm truncate">{item.name}</p>
        <div className="flex items-center justify-between mt-1">
          <p className="text-xs text-muted-foreground">{formatDate(item.uploadedAt?.toString())}</p>
          {url && (
            <a href={url} download={item.fileName || item.name}
              onClick={e => e.stopPropagation()} className="text-muted-foreground hover:text-foreground">
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
        {item.canvaLink && (
          <a href={item.canvaLink} target="_blank" rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
            className="mt-2 flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium">
            <ChevronRight className="h-3 w-3" /> Open in Canva
          </a>
        )}
      </CardContent>
    </Card>
  );
}

// ── RENDERS (grouped by room) ─────────────────────────────────────────────────
function RendersSection({ items }: { items: Moodboard[] }) {
  const [preview, setPreview] = useState<Moodboard | null>(null);

  if (items.length === 0) {
    return <EmptyState icon={Sparkles} title="No renders yet" description="Renders will appear here once your designer uploads them." />;
  }

  // Group by roomType; items without a roomType go under "General"
  const grouped: Record<string, Moodboard[]> = {};
  for (const item of items) {
    const room = item.roomType?.trim() || "General";
    if (!grouped[room]) grouped[room] = [];
    grouped[room].push(item);
  }
  const rooms = Object.keys(grouped).sort((a, b) =>
    a === "General" ? 1 : b === "General" ? -1 : a.localeCompare(b)
  );

  return (
    <div className="space-y-8">
      {rooms.map(room => (
        <div key={room} className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{room}</h3>
            <span className="text-xs text-muted-foreground">({grouped[room].length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {grouped[room].map(item => (
              <MediaCard key={item.id} item={item}
                onClick={() => { const url = getFileUrl(item.filePath, item.fileName); if (url && isImageFile(item.fileName)) setPreview(item); }} />
            ))}
          </div>
        </div>
      ))}

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <img src={getFileUrl(preview.filePath, preview.fileName) || ""}
            alt={preview.name} className="max-w-full max-h-full object-contain rounded-lg"
            onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

// ── MEDIA GRID (Moodboards — flat grid) ──────────────────────────────────────
function MediaSection({
  title,
  items,
}: {
  title: string;
  items: Moodboard[];
}) {
  const [preview, setPreview] = useState<Moodboard | null>(null);

  if (items.length === 0) {
    const icon = Image;
    return <EmptyState icon={icon} title={`No ${title.toLowerCase()} yet`} description={`${title} will appear here once your designer uploads them.`} />;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map(item => (
          <MediaCard key={item.id} item={item}
            onClick={() => { const url = getFileUrl(item.filePath, item.fileName); if (url && isImageFile(item.fileName)) setPreview(item); }} />
        ))}
      </div>

      {preview && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreview(null)}
        >
          <img
            src={getFileUrl(preview.filePath, preview.fileName) || ""}
            alt={preview.name}
            className="max-w-full max-h-[90vh] object-contain rounded-md"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

// ── WORKING DRAWINGS ──────────────────────────────────────────────────────────
function DrawingsSection({
  items,
  projectId,
  emptyTitle = "No working drawings yet",
  emptyDescription = "Floor plans, elevations and other drawings will appear here.",
}: {
  items: PortalDrawing[];
  projectId: string;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const [viewer, setViewer] = useState<{ url: string; name: string; isImg: boolean; downloadName: string } | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [approvalTarget, setApprovalTarget] = useState<{ revId: string; revLetter: string; drawingTitle: string } | null>(null);
  const [approvalComment, setApprovalComment] = useState("");
  const [approvalConfirmed, setApprovalConfirmed] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const approveMutation = useMutation({
    mutationFn: async ({ revId, comment }: { revId: string; comment: string }) => {
      const res = await apiRequest("POST", `/api/client-portal/${projectId}/drawings/${revId}/approve`, { comment });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to approve");
      }
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/client-portal", projectId, "summary"] });
      toast({ title: "Drawing approved", description: "Your approval has been recorded." });
      setApprovalTarget(null);
      setApprovalComment("");
      setApprovalConfirmed(false);
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const openFile = async (url: string, viewName: string, downloadName: string, isImg: boolean, download = false) => {
    if (!url) return;
    setChecking(url);
    try {
      const res = await fetch(url, { method: 'HEAD', credentials: 'include' });
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "File unavailable",
          description: "This file no longer exists in storage. Please ask your designer to re-upload it.",
        });
        return;
      }
      if (download) {
        const a = document.createElement('a');
        a.href = url;
        a.download = downloadName;
        a.click();
      } else {
        setViewer({ url, name: viewName, isImg, downloadName });
      }
    } catch {
      toast({
        variant: "destructive",
        title: "File unavailable",
        description: "Could not reach the file. Please try again or ask your designer to re-upload it.",
      });
    } finally {
      setChecking(null);
    }
  };

  const toggleRoom = (room: string) => setExpanded(prev => ({ ...prev, [room]: !prev[room] }));

  if (items.length === 0) {
    return <EmptyState icon={PenTool} title={emptyTitle} description={emptyDescription} />;
  }

  const q = search.trim().toLowerCase();
  const filtered = q
    ? items.filter(d => d.title.toLowerCase().includes(q) || d.category.toLowerCase().includes(q) || (d.room?.name || '').toLowerCase().includes(q))
    : items;

  const grouped: Record<string, PortalDrawing[]> = {};
  filtered.forEach(item => {
    const folder = item.room?.name || "General";
    if (!grouped[folder]) grouped[folder] = [];
    grouped[folder].push(item);
  });

  return (
    <>
      {/* Search bar */}
      <div className="relative max-w-sm mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search drawings…"
          className="pl-9"
        />
      </div>

      {filtered.length === 0 && (
        <p className="text-sm text-muted-foreground py-6 text-center">No drawings match "{search}"</p>
      )}

      <div className="space-y-2 max-w-3xl">
        {Object.entries(grouped).map(([folder, drawings]) => {
          const isOpen = !!expanded[folder];
          return (
            <Collapsible key={folder} open={isOpen} onOpenChange={() => toggleRoom(folder)}>
              <CollapsibleTrigger asChild>
                <button className="w-full flex items-center justify-between px-3 py-2.5 rounded-md bg-muted/50 hover-elevate text-left">
                  <span className="text-sm font-medium">{folder}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{drawings.length}</span>
                    <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                  </div>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mt-1 space-y-1 pl-1">
                  {drawings.map(item => {
                    const rev = item.latestRevision;
                    const url = getFileUrl(rev?.filePath, rev?.fileName);
                    const isImg = isImageFile(rev?.fileName);
                    const ext = (rev?.fileName || "").split(".").pop()?.toUpperCase() || "";
                    const isPdf = ext === "PDF";
                    const isChecking = checking === url;
                    const extColor = isPdf
                      ? "bg-red-50 text-red-600 border-red-200 dark:bg-red-950/50 dark:text-red-400 dark:border-red-800"
                      : isImg
                      ? "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-800"
                      : ext
                      ? "bg-muted text-muted-foreground border-border"
                      : "bg-muted/50 text-muted-foreground/50 border-border";
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center gap-3 px-3 py-2.5 rounded-md ${url && !isChecking ? 'hover-elevate cursor-pointer' : ''} ${isChecking ? 'opacity-60' : !url ? 'opacity-50' : ''}`}
                        onClick={() => { if (!url || isChecking) return; openFile(url, item.title, rev?.fileName || item.title, isImg); }}
                      >
                        <div className={`h-9 w-11 rounded-md border flex items-center justify-center shrink-0 ${extColor}`}>
                          <span className="text-[9px] font-bold leading-none tracking-wide">{ext ? ext.slice(0, 4) : "—"}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{item.title}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {item.category}{rev ? ` · Rev ${rev.revisionLetter} · ${formatDate(rev.uploadedAt?.toString())}` : ' · No file yet'}
                          </p>
                        </div>
                        {rev?.state === 'approved' && (
                          <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 shrink-0">
                            <CheckCircle2 className="h-3 w-3" /> Approved
                          </span>
                        )}
                        {rev?.state === 'for_review' && rev.id && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="shrink-0 text-xs"
                            onClick={e => {
                              e.stopPropagation();
                              setApprovalTarget({ revId: rev.id, revLetter: rev.revisionLetter, drawingTitle: item.title });
                              setApprovalComment("");
                              setApprovalConfirmed(false);
                            }}
                          >
                            Approve
                          </Button>
                        )}
                        {url && (
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={isChecking}
                            className="shrink-0"
                            onClick={e => { e.stopPropagation(); openFile(url, item.title, rev?.fileName || item.title, isImg, true); }}
                          >
                            <Download className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </div>

      {/* Approval confirmation dialog */}
      <Dialog open={!!approvalTarget} onOpenChange={open => { if (!open) { setApprovalTarget(null); setApprovalComment(""); setApprovalConfirmed(false); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Approve Drawing</DialogTitle>
            <DialogDescription>
              You are approving <strong>{approvalTarget?.drawingTitle}</strong> Rev {approvalTarget?.revLetter} for production. This action is permanent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="approval-comment">Comment (optional)</Label>
              <Textarea
                id="approval-comment"
                value={approvalComment}
                onChange={e => setApprovalComment(e.target.value)}
                placeholder="Any notes for the designer…"
                className="resize-none"
                rows={3}
              />
            </div>
            <div className="flex items-start gap-2.5">
              <Checkbox
                id="approval-confirm"
                checked={approvalConfirmed}
                onCheckedChange={v => setApprovalConfirmed(!!v)}
              />
              <Label htmlFor="approval-confirm" className="text-sm leading-snug cursor-pointer">
                I confirm I have reviewed this drawing and approve it for production.
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setApprovalTarget(null); setApprovalComment(""); setApprovalConfirmed(false); }}>
              Cancel
            </Button>
            <Button
              disabled={!approvalConfirmed || approveMutation.isPending}
              onClick={() => approvalTarget && approveMutation.mutate({ revId: approvalTarget.revId, comment: approvalComment })}
            >
              {approveMutation.isPending ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Approving…</> : <><CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> Confirm Approval</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* In-app viewer modal — all file types (PDFs via iframe, images inline) */}
      {viewer && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90" onClick={() => setViewer(null)}>
          {/* Toolbar */}
          <div
            className="flex items-center gap-3 px-4 py-2 bg-background border-b shrink-0"
            onClick={e => e.stopPropagation()}
          >
            <p className="text-sm font-medium truncate flex-1">{viewer.name}</p>
            <a href={viewer.url} download={viewer.downloadName} className="inline-flex shrink-0">
              <Button size="icon" variant="ghost">
                <Download className="h-4 w-4" />
              </Button>
            </a>
            <Button size="icon" variant="ghost" className="shrink-0" onClick={() => setViewer(null)}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-hidden" onClick={e => e.stopPropagation()}>
            {viewer.isImg ? (
              <div className="w-full h-full flex items-center justify-center p-4">
                <img src={viewer.url} alt={viewer.name} className="max-w-full max-h-full object-contain rounded" />
              </div>
            ) : (
              <iframe src={viewer.url} className="w-full h-full border-0" title={viewer.name} />
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ── SPECIFICATIONS ────────────────────────────────────────────────────────────
function SpecificationsSection({ items }: { items: Specification[] }) {
  if (items.length === 0) {
    return <EmptyState icon={BookOpen} title="No specifications yet" description="Finish and material specifications will be published here." />;
  }

  const grouped: Record<string, Specification[]> = {};
  items.forEach(item => {
    const cat = item.category || "General";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(item);
  });

  return (
    <div className="space-y-6 max-w-3xl">
      <h2 className="text-lg font-semibold">Specifications</h2>
      {Object.entries(grouped).map(([category, specs]) => (
        <div key={category}>
          <h3 className="text-sm font-medium text-muted-foreground mb-2 uppercase tracking-wide">{category}</h3>
          <div className="space-y-2">
            {specs.map(spec => {
              const url = getFileUrl(spec.filePath, spec.fileName);
              return (
                <Card key={spec.id}>
                  <CardContent className="pt-3 pb-3">
                    <div className="flex items-start gap-3">
                      <div className="h-9 w-9 rounded-md bg-muted flex items-center justify-center shrink-0 mt-0.5">
                        <FileText className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm">{spec.title}</p>
                        {spec.description && (
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{spec.description}</p>
                        )}
                        <p className="text-xs text-muted-foreground mt-1">{spec.fileName}</p>
                      </div>
                      {url && (
                        <a href={url} download={spec.fileName || spec.title} className="shrink-0">
                          <Button size="icon" variant="ghost">
                            <Download className="h-4 w-4" />
                          </Button>
                        </a>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── MEETING MINUTES ───────────────────────────────────────────────────────────
// ── Chat Section ──────────────────────────────────────────────────────────────
interface EnrichedMessage {
  id: string;
  projectId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  content: string;
  createdAt: string;
}

const PORTAL_ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  designer: "Designer",
  project_manager: "Project Manager",
  client: "Client",
};

const PORTAL_ROLE_COLORS: Record<string, string> = {
  admin: "bg-primary text-primary-foreground",
  designer: "bg-blue-500 text-white",
  project_manager: "bg-amber-500 text-white",
  client: "bg-emerald-500 text-white",
};

function getChatInitials(name: string) {
  return name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
}

function ChatSection({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { data: messages = [], isLoading } = useQuery<EnrichedMessage[]>({
    queryKey: ["/api/projects", projectId, "messages"],
    queryFn: () => fetch(`/api/projects/${projectId}/messages`).then(r => r.json()),
    refetchInterval: 30_000,
  });

  const sendMutation = useMutation({
    mutationFn: (content: string) =>
      apiRequest("POST", `/api/projects/${projectId}/messages`, { content }),
    onSuccess: () => {
      setDraft("");
      qc.invalidateQueries({ queryKey: ["/api/projects", projectId, "messages"] });
    },
    onError: () => toast({ variant: "destructive", title: "Failed to send message" }),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function handleSend() {
    const content = draft.trim();
    if (!content || sendMutation.isPending) return;
    sendMutation.mutate(content);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <div className="flex flex-col h-full min-h-[60vh]">
      <div className="flex-1 overflow-y-auto space-y-4 pb-4">
        {isLoading ? (
          <div className="flex items-center justify-center h-40">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : messages.length === 0 ? (
          <EmptyState
            icon={SendHorizonal}
            title="No messages yet"
            description="Use this thread to share remarks with your design team."
          />
        ) : (
          messages.map((msg) => {
            const isMe = msg.authorId === (user as any)?.id;
            return (
              <div key={msg.id} className={`flex gap-3 ${isMe ? "flex-row-reverse" : ""}`}>
                <div className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5 bg-muted text-muted-foreground`}>
                  {getChatInitials(msg.authorName)}
                </div>
                <div className={`flex flex-col gap-1 max-w-[70%] ${isMe ? "items-end" : "items-start"}`}>
                  <div className={`flex items-center gap-2 flex-wrap ${isMe ? "flex-row-reverse" : ""}`}>
                    <span className="text-sm font-medium">{isMe ? "You" : msg.authorName}</span>
                    <Badge className={`text-[10px] px-1.5 py-0 ${PORTAL_ROLE_COLORS[msg.authorRole] ?? "bg-muted text-muted-foreground"}`}>
                      {PORTAL_ROLE_LABELS[msg.authorRole] ?? msg.authorRole}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {formatDistanceToNow(new Date(msg.createdAt), { addSuffix: true })}
                    </span>
                  </div>
                  <div className={`rounded-md px-3 py-2 text-sm whitespace-pre-wrap break-words ${isMe ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
                    {msg.content}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>
      <div className="pt-4 border-t mt-4">
        <div className="flex gap-2 items-end">
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a remark… (Enter to send, Shift+Enter for new line)"
            className="resize-none min-h-[40px] max-h-32"
            rows={1}
          />
          <Button onClick={handleSend} disabled={!draft.trim() || sendMutation.isPending} size="icon">
            <SendHorizonal className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function MinutesSection({ items }: { items: MeetingMinutes[] }) {
  const [selected, setSelected] = useState<MeetingMinutes | null>(null);

  if (items.length === 0) {
    return <EmptyState icon={Calendar} title="No meeting minutes yet" description="Minutes from your design meetings and site visits will appear here." />;
  }

  function meetingTypeBadge(type?: string | null) {
    const map: Record<string, "default" | "secondary" | "outline"> = {
      "Client Meeting": "default",
      "Site Visit": "secondary",
      "Design Review": "secondary",
      "Internal Meeting": "outline",
      "Vendor Meeting": "outline",
    };
    return map[type || ""] || "outline";
  }

  const viewerUrl = selected ? getFileUrl(selected.filePath, selected.fileName) : null;
  const viewerIsImg = selected ? isImageFile(selected.fileName || "") : false;

  return (
    <>
      <div className="space-y-3 max-w-3xl">
        {items.map(item => {
          const url = getFileUrl(item.filePath, item.fileName);
          return (
            <Card key={item.id} className="hover-elevate cursor-pointer" onClick={() => setSelected(item)}>
              <CardContent className="pt-4 pb-4">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                    <Calendar className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <p className="font-semibold text-sm">{item.meetingTitle}</p>
                      {item.meetingType && (
                        <Badge variant={meetingTypeBadge(item.meetingType)} className="text-xs">
                          {item.meetingType}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mb-1.5">{formatDate(item.meetingDate)}</p>
                    {item.location && (
                      <div className="flex items-center gap-1 text-xs text-muted-foreground mb-1">
                        <MapPin className="h-3 w-3" /> {item.location}
                      </div>
                    )}
                    {item.attendees && (
                      <div className="flex items-center gap-1 text-xs text-muted-foreground mb-1">
                        <Users className="h-3 w-3" /> {item.attendees}
                      </div>
                    )}
                    {item.summary && (
                      <p className="text-xs text-muted-foreground mt-2 line-clamp-2 border-t pt-2">{item.summary}</p>
                    )}
                  </div>
                  {url && (
                    <a href={url} download={item.fileName || item.meetingTitle} className="shrink-0"
                      onClick={e => e.stopPropagation()}>
                      <Button size="icon" variant="ghost" title="Download minutes">
                        <Download className="h-4 w-4" />
                      </Button>
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* In-app minutes detail viewer */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/80 flex flex-col" onClick={() => setSelected(null)}>
          {/* Toolbar */}
          <div
            className="flex items-center justify-between px-4 py-2 bg-background/95 border-b shrink-0"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="h-4 w-4 text-primary shrink-0" />
              <p className="text-sm font-medium truncate">{selected.meetingTitle}</p>
              {selected.meetingType && (
                <Badge variant={meetingTypeBadge(selected.meetingType)} className="text-xs shrink-0">
                  {selected.meetingType}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {viewerUrl && (
                <a href={viewerUrl} download={selected.fileName || selected.meetingTitle} className="inline-flex">
                  <Button size="sm" variant="outline" className="gap-1.5">
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                </a>
              )}
              <Button size="icon" variant="ghost" onClick={() => setSelected(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Content */}
          <div className="flex flex-1 overflow-hidden" onClick={e => e.stopPropagation()}>
            {/* Meeting details panel */}
            <div className="w-80 shrink-0 bg-background border-r overflow-y-auto p-5 space-y-4">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Date</p>
                <p className="text-sm font-medium">{formatDate(selected.meetingDate)}</p>
              </div>
              {selected.location && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Location</p>
                  <div className="flex items-center gap-1.5 text-sm">
                    <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    {selected.location}
                  </div>
                </div>
              )}
              {selected.attendees && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Attendees</p>
                  <div className="flex items-start gap-1.5 text-sm">
                    <Users className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{selected.attendees}</span>
                  </div>
                </div>
              )}
              {selected.summary && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Discussion Points</p>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{selected.summary}</p>
                </div>
              )}
              {selected.actionItems && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Action Items</p>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{selected.actionItems}</p>
                </div>
              )}
              {!viewerUrl && (
                <p className="text-xs text-muted-foreground italic">No file attached to these minutes.</p>
              )}
            </div>

            {/* File viewer (PDF / image) */}
            {viewerUrl ? (
              <div className="flex-1 overflow-hidden">
                {viewerIsImg ? (
                  <div className="w-full h-full flex items-center justify-center p-4 bg-black/40">
                    <img src={viewerUrl} alt={selected.meetingTitle} className="max-w-full max-h-full object-contain rounded" />
                  </div>
                ) : (
                  <iframe src={viewerUrl} className="w-full h-full border-0" title={selected.meetingTitle} />
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center bg-muted/30">
                <p className="text-sm text-muted-foreground">No attachment for this meeting.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function ProgressReportsSection({ items }: { items: PortalProgressReport[] }) {
  const [viewerAttachment, setViewerAttachment] = useState<PortalProgressReport["attachments"][number] | null>(null);

  if (items.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="No progress reports shared yet"
        description="Progress reports will appear here when your project manager publishes an update."
      />
    );
  }

  const statusLabel: Record<string, string> = {
    on_track: "On track",
    at_risk: "At risk",
    delayed: "Delayed",
    completed: "Completed",
  };
  const statusClass: Record<string, string> = {
    on_track: "bg-emerald-50 text-emerald-700 border-emerald-200",
    at_risk: "bg-amber-50 text-amber-700 border-amber-200",
    delayed: "bg-red-50 text-red-700 border-red-200",
    completed: "bg-blue-50 text-blue-700 border-blue-200",
  };

  return (
    <>
      <div className="space-y-4 max-w-3xl">
        <div>
          <h2 className="text-xl font-semibold">Progress Reports</h2>
          <p className="text-sm text-muted-foreground mt-1">Published updates from your project team.</p>
        </div>
        {items.map(report => (
          <Card key={report.id}>
            <CardContent className="pt-5 pb-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{report.title}</h3>
                    <Badge variant="outline" className={statusClass[report.overallStatus] || ""}>
                      {statusLabel[report.overallStatus] || report.overallStatus}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{formatDate(report.reportDate)}</p>
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Progress summary</p>
                <p className="text-sm whitespace-pre-wrap">{report.summary}</p>
              </div>
              {(report.challenges || report.nextSteps) && (
                <div className="grid sm:grid-cols-2 gap-3">
                  {report.challenges && (
                    <div className="rounded-lg border bg-muted/30 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Challenges / delays</p>
                      <p className="text-sm whitespace-pre-wrap">{report.challenges}</p>
                    </div>
                  )}
                  {report.nextSteps && (
                    <div className="rounded-lg border bg-muted/30 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Next steps</p>
                      <p className="text-sm whitespace-pre-wrap">{report.nextSteps}</p>
                    </div>
                  )}
                </div>
              )}
              {report.attachments.length > 0 && (
                <div className="border-t pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Attachments</p>
                  <div className="flex flex-wrap gap-2">
                    {report.attachments.map(file => (
                      <Button key={file.id} variant="outline" size="sm" onClick={() => setViewerAttachment(file)}>
                        <FileText className="h-4 w-4 mr-2" />
                        <span className="max-w-52 truncate">{file.fileName}</span>
                        <Eye className="h-3.5 w-3.5 ml-2" />
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      <FileViewerModal
        isOpen={!!viewerAttachment}
        onClose={() => setViewerAttachment(null)}
        fileUrl={viewerAttachment?.downloadUrl || ""}
        fileName={viewerAttachment?.fileName}
        subtitle="Progress report attachment"
      />
    </>
  );
}

// ── PROJECT COST ──────────────────────────────────────────────────────────────
interface CostQuotation {
  id: string;
  vendorName: string;
  category: string;
  quotationName?: string | null;
  quotationValue: string | null | undefined;
  gstPercent?: string | null;
  dateOfQuotation?: string | null;
  status: "Quoted" | "Selected" | "Rejected";
  quotationFile?: string | null;
  quoteFilePath?: string | null;
  quoteFileName?: string | null;
  notes?: string | null;
  isNegotiated?: boolean | null;
  unitRateSubtype?: string | null;
}

function VendorsSection({ vendors }: { vendors: PortalProjectVendor[] }) {
  const [search, setSearch] = useState("");
  if (vendors.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title="No vendors assigned yet"
        description="Vendors working on this project will appear here once your designer links them."
      />
    );
  }
  const q = search.trim().toLowerCase();
  const filtered = q
    ? vendors.filter(
        v =>
          v.name.toLowerCase().includes(q) ||
          v.categoryName.toLowerCase().includes(q) ||
          (v.contactPerson || "").toLowerCase().includes(q)
      )
    : vendors;

  const grouped = new Map<string, PortalProjectVendor[]>();
  for (const v of filtered) {
    const list = grouped.get(v.categoryName) || [];
    list.push(v);
    grouped.set(v.categoryName, list);
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search vendors or categories…"
          className="pl-9"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">No vendors match "{search}"</p>
      ) : (
        Array.from(grouped.entries()).map(([category, items]) => (
          <Card key={category}>
            <CardHeader className="py-3 px-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold">{category}</CardTitle>
                <Badge variant="secondary" className="text-xs">
                  {items.length} {items.length === 1 ? "vendor" : "vendors"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-0 px-4 pb-3">
              <div className="divide-y">
                {items.map(v => (
                  <div key={v.id} className="py-3 first:pt-1 last:pb-1 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{v.name}</span>
                        {v.hasSelectedQuote && (
                          <Badge className="bg-emerald-600 text-white text-[11px] hover:bg-emerald-600">
                            Selected
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {v.contactPerson && <span>{v.contactPerson}</span>}
                        {v.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {v.phone}
                          </span>
                        )}
                        {v.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {v.email}
                          </span>
                        )}
                      </div>
                    </div>
                    <Badge variant="outline" className="text-xs shrink-0">
                      {v.quoteCount} {v.quoteCount === 1 ? "quote" : "quotes"}
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}

function ComparativeQuotesSection({
  quotations,
  emptyTitle = "No comparative quotes yet",
  emptyDescription = "Vendor quotations and comparative statements will appear here once your designer uploads them.",
}: {
  quotations: CostQuotation[];
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const [search, setSearch] = useState("");
  const [viewer, setViewer] = useState<{ url: string; name: string; isImg: boolean; downloadName: string } | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const { toast } = useToast();

  const openFile = async (url: string, viewName: string, downloadName: string, isImg: boolean, download = false) => {
    if (!url) return;
    setChecking(url);
    try {
      const res = await fetch(url, { method: "HEAD", credentials: "include" });
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "File unavailable",
          description: "This quotation file is not available right now. Please ask your designer.",
        });
        return;
      }
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = downloadName;
        a.click();
      } else {
        setViewer({ url, name: viewName, isImg, downloadName });
      }
    } catch {
      toast({
        variant: "destructive",
        title: "File unavailable",
        description: "Could not reach the file. Please try again.",
      });
    } finally {
      setChecking(null);
    }
  };

  if (quotations.length === 0) {
    return (
      <EmptyState
        icon={TrendingUp}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  const q = search.trim().toLowerCase();
  const filtered = q
    ? quotations.filter(
        item =>
          item.vendorName.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.quotationName || "").toLowerCase().includes(q)
      )
    : quotations;

  const grouped = new Map<string, CostQuotation[]>();
  for (const item of filtered) {
    const cat = item.category || "Uncategorized";
    const list = grouped.get(cat) || [];
    list.push(item);
    grouped.set(cat, list);
  }

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search vendor, category or quote…"
          className="pl-9"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">No quotes match "{search}"</p>
      ) : (
        Array.from(grouped.entries()).map(([category, items]) => (
          <Card key={category}>
            <CardHeader className="py-3 px-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold">{category}</CardTitle>
                <Badge variant="secondary" className="text-xs">
                  {items.length} {items.length === 1 ? "quote" : "quotes"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-0 px-4 pb-3 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vendor</TableHead>
                    <TableHead>Quotation</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">File</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item, idx) => {
                    const rawPath = item.quoteFilePath || item.quotationFile || null;
                    const fileName = item.quoteFileName || (rawPath ? rawPath.split("/").pop() || "quote" : null);
                    const fileUrl = getFileUrl(rawPath, fileName);
                    const isImg = isImageFile(fileName);
                    const isChecking = checking === fileUrl;
                    const amt = item.quotationValue != null && item.quotationValue !== "" ? Number(item.quotationValue) : null;
                    return (
                      <TableRow key={`${item.id}-${idx}`}>
                        <TableCell className="font-medium text-sm">
                          <div>{item.vendorName}</div>
                          {item.dateOfQuotation && (
                            <div className="text-xs text-muted-foreground">{item.dateOfQuotation}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          <div>{item.quotationName || "Quotation"}</div>
                          {item.notes && (
                            <div className="text-xs text-muted-foreground line-clamp-1">{item.notes}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium text-sm whitespace-nowrap">
                          {amt != null && Number.isFinite(amt) ? fmtCurrency(amt) : "—"}
                          {item.gstPercent && (
                            <div className="text-[11px] font-normal text-muted-foreground">+{item.gstPercent}% GST</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge
                              variant={item.status === "Selected" ? "default" : item.status === "Rejected" ? "destructive" : "secondary"}
                              className={item.status === "Selected" ? "bg-emerald-600 text-white hover:bg-emerald-600" : ""}
                            >
                              {item.status}
                            </Badge>
                            {item.isNegotiated && (
                              <Badge variant="outline" className="text-[10px]">Revised</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {fileUrl ? (
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isChecking}
                                onClick={() => void openFile(fileUrl, item.quotationName || item.vendorName, fileName || "quotation", isImg, false)}
                              >
                                {isChecking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5 mr-1" />}
                                View
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={isChecking}
                                aria-label="Download quote file"
                                onClick={() => void openFile(fileUrl, item.quotationName || item.vendorName, fileName || "quotation", isImg, true)}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ))
      )}

      {viewer && (
        <FileViewerModal
          isOpen={!!viewer}
          onClose={() => setViewer(null)}
          fileUrl={viewer.url}
          fileName={viewer.name}
          fileType={viewer.isImg ? "image" : "pdf"}
          downloadFileName={viewer.downloadName}
        />
      )}
    </div>
  );
}

function ProjectCostSection({
  projectId,
  categories,
  quotations,
}: {
  projectId: string;
  categories: VendorCategory[];
  quotations: CostQuotation[];
}) {
  const rootCategories = [...categories]
    .filter((c) => !c.parentId)
    .sort((a, b) => a.name.localeCompare(b.name));

  const vendorQuotes = quotations.filter(
    (q) => (q.unitRateSubtype === null || q.unitRateSubtype === undefined) && q.status !== "Rejected"
  );

  const quotedCatNames = new Set(vendorQuotes.map((q) => q.category));
  const quotedCount = rootCategories.filter((cat) => {
    if (quotedCatNames.has(cat.name)) return true;
    return categories
      .filter((c) => c.parentId === cat.id)
      .some((child) => quotedCatNames.has(child.name));
  }).length;

  const getQuotesForCat = (cat: VendorCategory): CostQuotation[] => {
    const childNames = new Set(
      categories.filter((c) => c.parentId === cat.id).map((c) => c.name)
    );
    return vendorQuotes.filter(
      (q) => q.status === "Selected" && (q.category === cat.name || childNames.has(q.category))
    );
  };

  const rows = rootCategories.map((cat, idx) => {
    const catQuotes = getQuotesForCat(cat);
    const catTotal = catQuotes.reduce((s, q) => s + parseFloat(q.quotationValue || "0"), 0);
    const vendorNames = [...new Set(catQuotes.map((q) => q.vendorName))];
    return { cat, catQuotes, catTotal, vendorNames, idx: idx + 1 };
  });

  const total = rows.reduce((sum, r) => sum + r.catTotal, 0);

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center justify-between border rounded-md px-4 py-3 bg-muted/30">
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
            Total Project Cost
          </p>
          <p className="text-xl font-bold tabular-nums mt-0.5">
            {total > 0 ? formatCurrencyCompact(total) : "—"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Categories covered</p>
          <p className="text-sm font-semibold">
            {quotedCount}{" "}
            <span className="text-muted-foreground font-normal">
              / {rootCategories.length}
            </span>
          </p>
        </div>
      </div>

      <div className="border rounded-md overflow-hidden">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-muted/50 border-b">
              <th className="text-left px-3 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-10">
                Sr.
              </th>
              <th className="text-left px-3 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground">
                Category
              </th>
              <th className="text-left px-3 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground">
                Vendor
              </th>
              <th className="text-right px-3 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-32">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ cat, catTotal, vendorNames, idx }) => (
              <tr key={cat.id} className="border-b last:border-b-0 hover:bg-muted/20">
                <td className="px-3 py-2.5 text-muted-foreground text-xs">{idx}</td>
                <td className="px-3 py-2.5 font-medium">{cat.name}</td>
                <td className="px-3 py-2.5 text-muted-foreground">
                  {vendorNames.length > 0 ? vendorNames.join(", ") : (
                    <span className="italic text-muted-foreground/50 text-xs">No quote yet</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums font-medium">
                  {catTotal > 0
                    ? formatCurrencyCompact(catTotal)
                    : <span className="text-muted-foreground/40">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-muted/40 border-t-2">
              <td className="px-3 py-3" />
              <td colSpan={2} className="px-3 py-3 font-bold text-xs uppercase tracking-wide">
                Total Project Cost
              </td>
              <td className="px-3 py-3 text-right font-bold tabular-nums">
                {total > 0 ? formatCurrencyCompact(total) : "—"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// ── EMPTY STATE ───────────────────────────────────────────────────────────────
function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="h-14 w-14 rounded-full bg-muted flex items-center justify-center mb-4">
        <Icon className="h-6 w-6 text-muted-foreground" />
      </div>
      <p className="font-semibold text-base mb-1">{title}</p>
      <p className="text-sm text-muted-foreground max-w-xs">{description}</p>
    </div>
  );
}

// ── MAIN PORTAL APP ───────────────────────────────────────────────────────────
function WorksOrdersSection({ items }: { items: PortalWorksOrder[] }) {
  const [viewer, setViewer] = useState<{ url: string; name: string; isImg: boolean; downloadName: string } | null>(null);
  if (items.length === 0) {
    return <EmptyState icon={FileText} title="No works orders yet" description="Issued works orders for this project will appear here." />;
  }
  return (
    <div className="space-y-3 max-w-4xl">
      {items.map(wo => {
        const path = wo.signedFilePath || wo.draftFilePath;
        const name = wo.signedFileName || wo.draftFileName || wo.orderNumber || "works-order.pdf";
        const url = getFileUrl(path, name);
        const isImg = isImageFile(name);
        return (
          <Card key={wo.id}>
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm">{wo.orderNumber || "Works Order"}</span>
                  {wo.status && <Badge variant="secondary" className="text-xs capitalize">{wo.status}</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">
                  {[wo.vendorName, wo.category, wo.totalAmount ? fmtCurrency(wo.totalAmount) : null].filter(Boolean).join(" · ")}
                </p>
              </div>
              {url && (
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => setViewer({ url, name: wo.orderNumber || name, isImg, downloadName: name })}>
                    <Eye className="h-3.5 w-3.5 mr-1" />View
                  </Button>
                  <Button size="icon" variant="ghost" asChild aria-label="Download works order">
                    <a href={url} download={name}><Download className="h-3.5 w-3.5" /></a>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
      {viewer && (
        <FileViewerModal
          isOpen={!!viewer}
          onClose={() => setViewer(null)}
          fileUrl={viewer.url}
          fileName={viewer.name}
          fileType={viewer.isImg ? "image" : "pdf"}
          downloadFileName={viewer.downloadName}
        />
      )}
    </div>
  );
}

function BoqSection({ documents }: { documents: PortalBoqDocument[] }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  if (documents.length === 0) {
    return <EmptyState icon={DollarSign} title="No BOQs yet" description="Bills of Quantities and cost estimates for this project will appear here." />;
  }
  return (
    <div className="space-y-3 max-w-5xl">
      {documents.map(doc => {
        const isOpen = !!expanded[doc.id];
        return (
          <Card key={doc.id}>
            <Collapsible open={isOpen} onOpenChange={() => setExpanded(prev => ({ ...prev, [doc.id]: !prev[doc.id] }))}>
              <CollapsibleTrigger asChild>
                <button type="button" className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-muted/30 transition-colors">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{doc.title}</span>
                      <Badge variant="outline" className="text-xs">{doc.number}</Badge>
                      <Badge variant="secondary" className="text-xs capitalize">{doc.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Rev {doc.currentRevision} · {doc.items.length} {doc.items.length === 1 ? "line item" : "line items"}
                      {doc.room ? ` · ${doc.room}` : ""}
                    </p>
                  </div>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="px-4 pb-4 overflow-x-auto border-t pt-3">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead>Qty / Unit</TableHead>
                        <TableHead className="text-right">Rate</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {doc.items.map((item, idx) => {
                        const rate = item.manualRate ?? item.designerRate ?? null;
                        const qty = item.quantity ?? null;
                        const amount = rate != null && qty != null ? rate * qty : null;
                        return (
                          <TableRow key={item.id || idx}>
                            <TableCell className="text-sm">
                              <div className="font-medium">{item.itemNumber ? `${item.itemNumber} · ` : ""}{item.description || "—"}</div>
                              {item.specifications && <div className="text-xs text-muted-foreground">{item.specifications}</div>}
                            </TableCell>
                            <TableCell className="text-sm whitespace-nowrap">{qty != null ? `${qty} ${item.unit || ""}` : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums text-sm whitespace-nowrap">{rate != null ? fmtCurrency(rate) : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums font-medium text-sm whitespace-nowrap">{amount != null ? fmtCurrency(amount) : "—"}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </Card>
        );
      })}
    </div>
  );
}

function CataloguesSection({ items }: { items: CatalogueItem[] }) {
  const [search, setSearch] = useState("");
  const [viewer, setViewer] = useState<{ url: string; name: string; isImg: boolean; downloadName: string } | null>(null);
  if (items.length === 0) {
    return <EmptyState icon={Building2} title="No catalogues yet" description="Product catalogues shared by your designer will appear here." />;
  }
  const q = search.trim().toLowerCase();
  const filtered = q
    ? items.filter(it =>
        (it.name || "").toLowerCase().includes(q) ||
        it.mainCategory.toLowerCase().includes(q) ||
        it.subcategory.toLowerCase().includes(q) ||
        (it.vendorBrand || "").toLowerCase().includes(q)
      )
    : items;

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search catalogues…" className="pl-9" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map(item => {
          const url = getFileUrl(item.filePath || item.aiImagePath, item.fileName || (item.filePath || item.aiImagePath || "").split("/").pop());
          const isImg = isImageFile(item.fileName || item.filePath || item.aiImagePath);
          return (
            <Card key={item.id} className="overflow-hidden flex flex-col">
              {url && isImg && (
                <div className="aspect-video bg-muted overflow-hidden cursor-pointer" onClick={() => setViewer({ url, name: item.name || item.subcategory, isImg: true, downloadName: item.fileName || "catalogue.jpg" })}>
                  <img src={url} alt={item.name || item.subcategory} className="w-full h-full object-cover" />
                </div>
              )}
              <CardContent className="p-4 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex flex-wrap gap-1 mb-1">
                    <Badge variant="secondary" className="text-[11px]">{item.mainCategory}</Badge>
                    <Badge variant="outline" className="text-[11px]">{item.subcategory}</Badge>
                  </div>
                  <p className="font-medium text-sm">{item.name || item.subcategory}</p>
                  {item.vendorBrand && <p className="text-xs text-muted-foreground">{item.vendorBrand}</p>}
                  {item.description && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{item.description}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {url && (
                    <Button size="sm" variant="outline" onClick={() => setViewer({ url, name: item.name || item.subcategory, isImg, downloadName: item.fileName || "catalogue" })}>
                      <Eye className="h-3.5 w-3.5 mr-1" />View
                    </Button>
                  )}
                  {item.catalogueUrl && (
                    <Button size="sm" variant="ghost" asChild>
                      <a href={item.catalogueUrl} target="_blank" rel="noopener noreferrer">Open link</a>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      {viewer && (
        <FileViewerModal
          isOpen={!!viewer}
          onClose={() => setViewer(null)}
          fileUrl={viewer.url}
          fileName={viewer.name}
          fileType={viewer.isImg ? "image" : "pdf"}
          downloadFileName={viewer.downloadName}
        />
      )}
    </div>
  );
}

function AccessoriesChecklistSection({ items }: { items: HandoverItem[] }) {
  if (items.length === 0) {
    return <EmptyState icon={CheckCircle2} title="No accessories checklist items yet" description="Accessories and handover checklist items for this project will appear here." />;
  }
  const grouped = new Map<string, HandoverItem[]>();
  for (const item of items) {
    const cat = item.category || "General";
    const list = grouped.get(cat) || [];
    list.push(item);
    grouped.set(cat, list);
  }
  return (
    <div className="space-y-4 max-w-4xl">
      {Array.from(grouped.entries()).map(([category, list]) => (
        <Card key={category}>
          <CardHeader className="py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-semibold">{category}</CardTitle>
              <Badge variant="secondary" className="text-xs">{list.length}</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-0 px-4 pb-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map(item => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium text-sm">{item.name}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{item.quantity} {item.unit}</TableCell>
                    <TableCell>
                      <Badge variant={item.status === "installed" ? "default" : "secondary"} className={item.status === "installed" ? "bg-emerald-600 text-white hover:bg-emerald-600 capitalize" : "capitalize"}>
                        {item.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{item.notes || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export default function ClientPortalApp({
  previewMode = false,
  onExitPreview,
}: {
  previewMode?: boolean;
  onExitPreview?: () => void;
} = {}) {
  const { user, logout } = useAuth();
  const { enabled: hintsEnabled, setEnabled: setHintsEnabled } = useFeatureHints();
  const [logoError, setLogoError] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    if (previewMode && typeof window !== 'undefined') {
      return localStorage.getItem('_portal_preview_project') || "";
    }
    return "";
  });
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      // Only allow onboarding tabs from URL at init time — lock state is unknown.
      // The useEffect below will re-allow project tabs once isUnlocked is confirmed.
      if (tab && ONBOARDING_TABS.some(t => t.id === tab)) return tab;
    }
    return "brief";
  });

  const { data: projects = [], isLoading: projectsLoading } = useQuery<Project[]>({
    queryKey: ["/api/client-portal/projects"],
    staleTime: 5 * 60 * 1000,
  });

  const effectiveProjectId = resolveClientPortalProjectId(
    selectedProjectId,
    projects.map(project => project.id),
  );

  // A project remembered from another workspace or an older access grant must
  // never be queried in the current portal. Replace it with the first project
  // the client can currently access.
  useEffect(() => {
    if (projectsLoading || !selectedProjectId || selectedProjectId === effectiveProjectId) return;

    setSelectedProjectId(effectiveProjectId);
    setActiveTab("brief");
    if (previewMode) {
      if (effectiveProjectId) {
        localStorage.setItem("_portal_preview_project", effectiveProjectId);
      } else {
        localStorage.removeItem("_portal_preview_project");
      }
    }
  }, [effectiveProjectId, previewMode, projectsLoading, selectedProjectId]);

  const { data: portalData, isLoading: dataLoading } = useQuery<PortalData>({
    queryKey: ["/api/client-portal", effectiveProjectId, "summary"],
    queryFn: async () => {
      const res = await fetch(`/api/client-portal/${effectiveProjectId}/summary`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch portal data");
      return res.json();
    },
    enabled: !!effectiveProjectId,
    staleTime: 2 * 60 * 1000,
  });

  // Fetch org name directly from user's orgId — reliable regardless of whether project has orgId set
  const { data: orgData } = useQuery<{ id: string; name: string; logoUrl?: string | null }>({
    queryKey: ["/api/organisations", (user as any)?.orgId],
    queryFn: () => fetch(`/api/organisations/${(user as any)?.orgId}`, { credentials: "include" }).then(r => r.json()),
    enabled: !!(user as any)?.orgId,
    staleTime: 10 * 60 * 1000,
  });

  const studioName = orgData?.name || portalData?.orgName || "";

  const { data: vendorAlertsData = [] } = useQuery<VendorAlertClient[]>({
    queryKey: ["/api/dashboard/vendor-alerts"],
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    enabled: activeTab === "overview",
  });

  const { data: costCategories = [] } = useQuery<VendorCategory[]>({
    queryKey: ["/api/vendor-categories/tree"],
    enabled: activeTab === "project-cost" || activeTab === "comparative-quotes" || activeTab === "unit-rate-quotes",
  });

  const { data: costQuotationsData } = useQuery<{ projects: Project[]; quotations: Record<string, CostQuotation[]> }>({
    queryKey: ["/api/quotations"],
    enabled: (activeTab === "project-cost" || activeTab === "comparative-quotes" || activeTab === "unit-rate-quotes") && !!effectiveProjectId,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: briefAndProposal, isLoading: bapLoading } = useQuery<BriefAndProposalData>({
    queryKey: ["/api/client-portal", effectiveProjectId, "brief-and-proposal"],
    queryFn: async () => {
      const res = await fetch(`/api/client-portal/${effectiveProjectId}/brief-and-proposal`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
    enabled: !!effectiveProjectId,
    staleTime: 30 * 1000,
  });

  const costQuotations = costQuotationsData?.quotations?.[effectiveProjectId] ?? [];
  const selectedProject = portalData?.project || projects.find(p => p.id === effectiveProjectId);

  // Gate logic: server-authoritative unlock flag (any accepted proposal = unlocked),
  // OR legacy auto-unlock when no brief/proposal system was ever used (project already has content)
  // Fallback unlock: only renders and working drawings are reliable per-project
  // indicators. Other collections (specs, minutes) may include cross-project data.
  const hasContent = !bapLoading && (
    (portalData?.renders?.length ?? 0) > 0 ||
    (portalData?.workingDrawings?.length ?? 0) > 0 ||
    (portalData?.conceptDrawings?.length ?? 0) > 0 ||
    (portalData?.permissionDrawings?.length ?? 0) > 0
  );
  const noProposal = !bapLoading && !briefAndProposal?.proposal;
  const isUnlocked = (briefAndProposal?.isUnlocked ?? false) || (noProposal && hasContent);

  const visibleTabs = isUnlocked ? ALL_TABS : ONBOARDING_TABS;
  const activeTabMeta = ALL_TABS.find(t => t.id === activeTab) ?? ALL_TABS[0];
  const initializedProjectIdRef = useRef("");
  const hasExplicitTabRef = useRef(
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("tab"),
  );

  // Existing projects that are already unlocked should open on the normal
  // Overview instead of looking like they are still waiting at onboarding.
  useEffect(() => {
    if (bapLoading || !effectiveProjectId || initializedProjectIdRef.current === effectiveProjectId) return;

    initializedProjectIdRef.current = effectiveProjectId;
    if (isUnlocked && !hasExplicitTabRef.current && ONBOARDING_TABS.some(tab => tab.id === activeTab)) {
      setActiveTab("overview");
    }
  }, [activeTab, bapLoading, effectiveProjectId, isUnlocked]);

  // Redirect to "brief" if current tab is not accessible in locked state
  useEffect(() => {
    if (!bapLoading && !isUnlocked && !ONBOARDING_TABS.some(t => t.id === activeTab)) {
      setActiveTab("brief");
    }
  }, [isUnlocked, bapLoading, activeTab]);

  const sidebarStyle = {
    "--sidebar-width": "14rem",
    "--sidebar-width-icon": "3.25rem",
  } as React.CSSProperties;

  const LoadingScreen = () => (
    <SidebarProvider style={sidebarStyle}>
      <div className="flex h-screen w-full bg-background items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    </SidebarProvider>
  );

  if (projectsLoading) return <LoadingScreen />;

  if (projects.length === 0) {
    return (
      <SidebarProvider style={sidebarStyle}>
        <div className="flex h-screen w-full bg-background items-center justify-center p-6">
          <div className="text-center max-w-sm">
            <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
              <LayoutDashboard className="h-7 w-7 text-muted-foreground" />
            </div>
            <h2 className="text-lg font-semibold mb-2">No projects assigned</h2>
            <p className="text-sm text-muted-foreground">
              {previewMode
                ? "This is how the client portal looks before a project is assigned."
                : "Your client account is signed in, but no projects have been assigned yet. Please contact your studio."}
            </p>
            {!previewMode && user && (
              <div className="mt-5 rounded-lg border bg-card px-4 py-3 text-left">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Signed in as</p>
                <p className="mt-1 text-sm font-medium">{[user.firstName, user.lastName].filter(Boolean).join(" ") || "Client"}</p>
                <p className="text-xs text-muted-foreground">{user.email}</p>
                <Button variant="outline" className="mt-4 w-full" onClick={() => logout()}>
                  <LogOut className="mr-2 h-4 w-4" />Sign out
                </Button>
              </div>
            )}
            {previewMode && <Button variant="outline" className="mt-5" onClick={onExitPreview}><ArrowLeft className="mr-2 h-4 w-4" />Exit preview</Button>}
          </div>
        </div>
      </SidebarProvider>
    );
  }

  return (
    <SidebarProvider style={sidebarStyle}>
      <div className="flex h-screen w-full bg-background overflow-hidden">

        {/* ── SIDEBAR ── */}
        <Sidebar collapsible="icon">
          <SidebarHeader className="px-3 py-3 border-b">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Studio logo */}
              {orgData?.logoUrl && !logoError ? (
                <img
                  src={`/api/organisations/${(user as any)?.orgId}/logo`}
                  alt={studioName || "Studio"}
                  title={studioName || "Studio"}
                  className="shrink-0 rounded-sm bg-white object-contain group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8 group-data-[collapsible=icon]:max-w-[32px]"
                  style={{ height: 44, width: "auto", maxWidth: 150 }}
                  onError={() => setLogoError(true)}
                />
              ) : (
                <div
                  className="shrink-0 rounded-sm bg-muted flex items-center justify-center text-muted-foreground font-semibold group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8"
                  style={{ height: 44, width: 44, fontSize: "1.1rem" }}
                  title={studioName || "Studio"}
                >
                  {(studioName || "S").charAt(0).toUpperCase()}
                </div>
              )}
              <div className="flex flex-col min-w-0 group-data-[collapsible=icon]:hidden">
                <span
                  className="font-semibold leading-snug"
                  style={{ fontSize: "0.72rem" }}
                >
                  {studioName || "Client Portal"}
                </span>
                <span className="text-muted-foreground" style={{ fontSize: "0.62rem" }}>
                  Client Portal
                </span>
              </div>
            </div>
          </SidebarHeader>

          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visibleTabs.map(tab => (
                    <SidebarMenuItem key={tab.id}>
                      <FeatureHint
                        id={`client_${tab.id}` as ClientPortalHintKey}
                        side="right"
                        hideGuideLink
                        className="flex items-center w-full"
                      >
                        <SidebarMenuButton
                          isActive={activeTab === tab.id}
                          onClick={() => setActiveTab(tab.id)}
                          tooltip={tab.label}
                          className="cursor-pointer"
                        >
                          <tab.icon />
                          <span>{tab.label}</span>
                        </SidebarMenuButton>
                      </FeatureHint>
                    </SidebarMenuItem>
                  ))}
                  {!isUnlocked && (
                    <SidebarMenuItem>
                      <div className="px-2 py-3 mt-2 border-t">
                        <p className="text-xs text-muted-foreground leading-snug">
                          All project sections unlock once your proposal is accepted.
                        </p>
                      </div>
                    </SidebarMenuItem>
                  )}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter className="border-t px-3 py-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
              <label htmlFor="client-hints-switch" className="cursor-pointer select-none">
                Feature Hints
              </label>
              <Switch
                id="client-hints-switch"
                checked={hintsEnabled}
                onCheckedChange={setHintsEnabled}
                aria-label="Toggle Feature Hints"
                className="scale-90"
              />
            </div>
            {projects.length > 1 && (
              <Select
                value={effectiveProjectId}
                onValueChange={v => {
                  setSelectedProjectId(v);
                  setActiveTab("brief");
                  if (previewMode) localStorage.setItem('_portal_preview_project', v);
                }}
              >
                <SelectTrigger className="w-full group-data-[collapsible=icon]:hidden">
                  <SelectValue placeholder="Select project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.projectName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </SidebarFooter>
        </Sidebar>

        {/* ── MAIN AREA ── */}
        <div className="flex flex-col flex-1 min-w-0 overflow-hidden">

          {/* Preview banner */}
          {previewMode && (
            <div className="bg-amber-50 dark:bg-amber-950 border-b border-amber-200 dark:border-amber-800 px-4 py-2 flex items-center justify-between gap-3 shrink-0 flex-wrap">
              <p className="text-xs text-amber-800 dark:text-amber-200 font-medium shrink-0">
                Admin Preview — viewing as client
              </p>
              {projects.length > 1 && (
                <Select
                  value={effectiveProjectId}
                  onValueChange={v => {
                    setSelectedProjectId(v);
                    setActiveTab("brief");
                    localStorage.setItem('_portal_preview_project', v);
                  }}
                >
                  <SelectTrigger className="h-7 text-xs w-44 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100">
                    <SelectValue placeholder="Select project" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map(p => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">{p.projectName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Button size="sm" variant="outline" onClick={onExitPreview} className="text-xs gap-1.5 shrink-0">
                <ArrowLeft className="h-3 w-3" />
                Exit Preview
              </Button>
            </div>
          )}

          {/* Header */}
          <header className="border-b bg-background px-4 py-3 flex items-center justify-between shrink-0 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <SidebarTrigger />
              <div className="h-5 w-px bg-border hidden sm:block" />
              <div className="flex items-center gap-2 min-w-0">
                <activeTabMeta.icon className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="font-semibold text-sm truncate">{activeTabMeta.label}</span>
              </div>
              {projects.length === 1 && selectedProject && (
                <span className="text-xs text-muted-foreground truncate hidden sm:block">
                  — {selectedProject.projectName}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Badge variant="secondary" className="hidden sm:flex text-xs">
                Client Portal
              </Badge>
              {user && !previewMode && (
                <span className="text-sm text-muted-foreground hidden md:block">
                  {user.firstName ? `Hi, ${user.firstName}` : user.email}
                </span>
              )}
              {previewMode ? (
                <Button variant="ghost" size="icon" onClick={onExitPreview} title="Exit Preview">
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              ) : (
                <Button variant="ghost" size="icon" onClick={() => logout()} title="Logout">
                  <LogOut className="h-4 w-4" />
                </Button>
              )}
            </div>
          </header>

          {/* Page content */}
          <main className="flex-1 overflow-auto p-6">
            {dataLoading ? (
              <div className="flex items-center justify-center h-48">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                {/* ── Onboarding tabs — always accessible ── */}
                {activeTab === "brief" && effectiveProjectId && (
                  <BriefSection
                    projectId={effectiveProjectId}
                    brief={briefAndProposal?.brief ?? null}
                    onSaved={() => {}}
                  />
                )}
                {activeTab === "proposal" && effectiveProjectId && (
                  <ProposalSection
                    projectId={effectiveProjectId}
                    proposal={briefAndProposal?.proposal ?? null}
                    brief={briefAndProposal?.brief ?? null}
                    onAccepted={() => setActiveTab("overview")}
                  />
                )}
                {/* ── Project tabs — only rendered after portal is unlocked ── */}
                {isUnlocked && activeTab === "overview" && (
                  <OverviewSection project={selectedProject} data={portalData} vendorAlerts={vendorAlertsData} />
                )}
                {isUnlocked && activeTab === "timeline" && (
                  <TimelineSection tasks={portalData?.tasks || []} />
                )}
                {isUnlocked && activeTab === "project-cost" && (
                  <ProjectCostSection
                    projectId={effectiveProjectId}
                    categories={costCategories}
                    quotations={costQuotations}
                  />
                )}
                {isUnlocked && activeTab === "boq-estimation" && (
                  <BoqSection documents={portalData?.boqDocuments || []} />
                )}
                {isUnlocked && activeTab === "payments" && effectiveProjectId && (
                  <PaymentsSection projectId={effectiveProjectId} />
                )}
                {isUnlocked && activeTab === "concept-drawings" && (
                  <DrawingsSection
                    items={portalData?.conceptDrawings || []}
                    projectId={effectiveProjectId}
                    emptyTitle="No concept drawings yet"
                    emptyDescription="Concept layouts, floor plans, and design sketches will appear here once uploaded."
                  />
                )}
                {isUnlocked && activeTab === "renders" && (
                  <RendersSection items={portalData?.renders || []} />
                )}
                {isUnlocked && activeTab === "moodboards" && (
                  <MediaSection title="Moodboards" items={portalData?.moodboards || []} />
                )}
                {isUnlocked && activeTab === "drawings" && (
                  <DrawingsSection items={portalData?.workingDrawings || []} projectId={effectiveProjectId} />
                )}
                {isUnlocked && activeTab === "permission-drawings" && (
                  <DrawingsSection
                    items={portalData?.permissionDrawings || []}
                    projectId={effectiveProjectId}
                    emptyTitle="No permission drawings yet"
                    emptyDescription="Statutory and permission drawings for this project will appear here once uploaded."
                  />
                )}
                {isUnlocked && activeTab === "vendors" && (
                  <VendorsSection vendors={portalData?.projectVendors || []} />
                )}
                {isUnlocked && activeTab === "comparative-quotes" && (
                  <ComparativeQuotesSection
                    quotations={costQuotations.filter(q => q.unitRateSubtype !== "quote")}
                  />
                )}
                {isUnlocked && activeTab === "unit-rate-quotes" && (
                  <ComparativeQuotesSection
                    quotations={costQuotations.filter(q => q.unitRateSubtype === "quote")}
                    emptyTitle="No unit rate quotes yet"
                    emptyDescription="Unit rate vendor quotations for this project will appear here once uploaded."
                  />
                )}
                {isUnlocked && activeTab === "works-orders" && (
                  <WorksOrdersSection items={portalData?.worksOrders || []} />
                )}
                {isUnlocked && activeTab === "catalogues" && (
                  <CataloguesSection items={portalData?.catalogueItems || []} />
                )}
                {isUnlocked && activeTab === "specifications" && (
                  <SpecificationsSection items={portalData?.specifications || []} />
                )}
                {isUnlocked && activeTab === "accessories-checklist" && (
                  <AccessoriesChecklistSection items={portalData?.accessoriesChecklist || []} />
                )}
                {isUnlocked && activeTab === "minutes" && (
                  <MinutesSection items={portalData?.meetingMinutes || []} />
                )}
                {isUnlocked && activeTab === "progress-reports" && (
                  <ProgressReportsSection items={portalData?.progressReports || []} />
                )}
                {isUnlocked && activeTab === "chat" && effectiveProjectId && (
                  <ChatSection projectId={effectiveProjectId} />
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
