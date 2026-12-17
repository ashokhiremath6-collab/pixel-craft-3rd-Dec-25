import { useState, useEffect } from "react";
import { Building2, Users, BarChart3, Settings, Home, FileText, Upload, Map, UserCheck, ImageIcon, PenTool, Sparkles, GanttChart, DollarSign, Wallet, BookOpen, Calendar, FileSignature, Wand2, Camera, BrainCircuit, User, Receipt, ClipboardList, Lightbulb, PackageCheck, ChevronDown, Check, MessageSquare, HelpCircle, Bug } from "lucide-react";
import { BugReportDialog } from "@/components/BugReportDialog";
import { FeatureHint } from "@/components/FeatureHint";
import { useFeatureHints } from "@/hooks/useFeatureHints";
import { Switch } from "@/components/ui/switch";
import type { FeatureHintKey } from "@/lib/featureHelpContent";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLocation, Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { BOQ_ESTIMATION_READY } from "@shared/boqEstimation";
import { apiRequest } from "@/lib/queryClient";
import { useProjectFeatureAccess } from "@/hooks/useProjectFeatureAccess";
import type { ProjectFeatureKey } from "@shared/projectFeatures";

interface NavigationItem {
  title: string;
  url: string;
  icon: typeof Home;
  /** Feature key — if set, item is filtered by allowedFeatures. */
  feature?: ProjectFeatureKey;
  /** Optional explicit FeatureHint key when no project feature key applies. */
  hintKey?: FeatureHintKey;
}

/**
 * All project-area navigation entries with their corresponding feature keys.
 * Non-project items (Account, Settings, User Guide) have no feature key and
 * are always shown.
 */
const mainItems: NavigationItem[] = [
  { title: "Dashboard",            url: "/",                  icon: Home,          feature: "dashboard" },
  { title: "Projects",             url: "/projects",          icon: Building2,     feature: "projects" },
  { title: "Project Cost",         url: "/project-cost",      icon: Receipt,       feature: "project_cost" },
  ...(BOQ_ESTIMATION_READY ? [{ title: "BOQ & Cost Estimation", url: "/boq-estimation", icon: ClipboardList, feature: "boq_estimation" as const }] : []),
  { title: "Project scheduling",   url: "/gantt-chart",       icon: GanttChart,    feature: "project_scheduling" },
  { title: "Moodboards",           url: "/moodboards",        icon: ImageIcon,     feature: "moodboards" },
  { title: "Renders",              url: "/renders",           icon: Sparkles,      feature: "renders" },
  { title: "Concept Drawings",     url: "/concept-drawings",  icon: Lightbulb,     feature: "concept_drawings" },
  { title: "Working Drawings",     url: "/working-drawings",  icon: PenTool,       feature: "working_drawings" },
  { title: "Permission drawings",  url: "/permission-drawings", icon: PenTool,       feature: "permission_drawings" },
  { title: "Vendors by Category",  url: "/vendors",           icon: Users,         feature: "vendors" },
  { title: "Comparative Quotes",   url: "/quotes",            icon: BarChart3,     feature: "comparative_quotes" },
  { title: "Unit Rate Quotes",     url: "/unit-rates",        icon: DollarSign,    feature: "unit_rate_quotes" },
  { title: "Import Quotes",        url: "/import",            icon: Upload,        feature: "import_quotes" },
  { title: "Quote Templates",      url: "/templates",         icon: FileText,      feature: "quote_templates" },
  { title: "Works Orders",         url: "/works-orders",      icon: FileSignature, feature: "works_orders" },
  { title: "Accounts",             url: "/accounts",          icon: Wallet,        feature: "accounts" },
  { title: "SOPs",                 url: "/sops",              icon: BookOpen,      feature: "sops" },
  { title: "Chat",                 url: "/chat",              icon: MessageSquare, feature: "chat" },
  { title: "Design Intelligence",  url: "/ai-assistant",      icon: BrainCircuit,  feature: "design_intelligence" },
  { title: "AI Renders",           url: "/ai-renders",        icon: Wand2,         feature: "ai_renders" },
  { title: "Asset Ingestion",      url: "/asset-ingestion",   icon: Camera,        feature: "asset_ingestion" },
  { title: "Catalogues",           url: "/catalogue",         icon: BookOpen,      feature: "catalogues" },
  { title: "Specifications",       url: "/specifications",    icon: FileText,      feature: "specifications" },
  { title: "Accessories Checklist",url: "/accessories-checklist", icon: PackageCheck, feature: "accessories_checklist" },
  { title: "Meeting Minutes",      url: "/meeting-minutes",   icon: Calendar,      feature: "meeting_minutes" },
  { title: "Progress Reports",     url: "/progress-reports",  icon: ClipboardList, feature: "progress_reports" },
];

/** Project Brief — separate group, feature-gated */
const projectBriefItem: NavigationItem = {
  title: "Briefs & Proposals",
  url: "/project-brief",
  icon: FileText,
  feature: "project_brief",
};

/** Settings — admin/designer only, no feature key */
const settingsItems: NavigationItem[] = [
  { title: "Settings", url: "/settings", icon: Settings, hintKey: "settings" },
];

/** Account, User Guide — always visible, no feature key */
const accountItems: NavigationItem[] = [
  { title: "Account",    url: "/account",    icon: User,       hintKey: "account" },
  { title: "User Guide", url: "/user-guide", icon: HelpCircle, hintKey: "user_guide" },
];

interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
}

export function AppSidebar({
  previewRole,
  readOnlyPreview = false,
}: {
  previewRole?: string;
  readOnlyPreview?: boolean;
} = {}) {
  const [location] = useLocation();
  const [, navigate] = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  const { user } = useAuth();
  const [logoError, setLogoError] = useState(false);
  const [bugReportOpen, setBugReportOpen] = useState(false);
  const { enabled: hintsEnabled, setEnabled: setHintsEnabled } = useFeatureHints();
  const queryClient = useQueryClient();

  const role = previewRole || ((user as any)?.role as string | undefined);
  const orgId = (user as any)?.orgId as string | undefined;
  const userId = (user as any)?.id as string | undefined;

  // Member previews use the selected member's server-resolved feature response.
  const { canAccess } = useProjectFeatureAccess();

  // Poll unread message count every 60 seconds (server computes from DB read receipts)
  const { data: unreadData, refetch: refetchUnread } = useQuery<{ total: number; byProject: { projectId: string; projectName: string; count: number }[] }>({
    queryKey: ["/api/messages/unread"],
    queryFn: () => fetch("/api/messages/unread", { credentials: "include" }).then(r => r.json()),
    enabled: !!userId && canAccess("chat"),
    refetchInterval: 60_000,
    staleTime: 0,
  });

  // Re-fetch when user visits Chat page (fires "chatRead" event)
  useEffect(() => {
    const onChatRead = () => refetchUnread();
    window.addEventListener("chatRead", onChatRead);
    return () => window.removeEventListener("chatRead", onChatRead);
  }, [refetchUnread]);

  const unreadChatCount = unreadData?.total ?? 0;

  const { data: org } = useQuery<{ name: string; logoUrl?: string | null }>({
    queryKey: ["/api/organisations", orgId],
    queryFn: () => fetch(`/api/organisations/${orgId}`).then(r => r.json()),
    enabled: !!orgId,
  });

  const { data: userOrgs = [] } = useQuery<OrgSummary[]>({
    queryKey: ["/api/user/orgs"],
    enabled: !!(user as any)?.id && !readOnlyPreview,
  });

  const switchOrgMutation = useMutation({
    mutationFn: (targetOrgId: string) =>
      apiRequest("POST", "/api/user/switch-org", { orgId: targetOrgId }),
    onSuccess: () => {
      queryClient.clear();
      navigate("/");
      window.location.reload();
    },
  });

  const multiOrg = !readOnlyPreview && userOrgs.length > 1;

  // Reset error state whenever the logo URL changes (e.g. after upload)
  useEffect(() => {
    setLogoError(false);
  }, [org?.logoUrl]);

  const isAdminOrDesigner = role === 'admin' || role === 'designer';

  // Poll for client_paid payment requests — same cadence as PaymentAlertsPanel
  const { data: paymentAlerts = [] } = useQuery<unknown[]>({
    queryKey: ["/api/dashboard/payment-alerts"],
    refetchInterval: 60_000,
    enabled: !readOnlyPreview && isAdminOrDesigner && canAccess("accounts"),
  });

  const pendingPaymentCount = paymentAlerts.length;

  // Close mobile sidebar when a link is clicked
  const handleLinkClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const navBadgeCounts: Record<string, number> = {};
  if (isAdminOrDesigner && pendingPaymentCount > 0) navBadgeCounts["/accounts"] = pendingPaymentCount;
  if (unreadChatCount > 0) navBadgeCounts["/chat"] = unreadChatCount;

  const renderMenuItems = (items: NavigationItem[], badgeCounts: Record<string, number> = {}) =>
    items.map((item) => {
      const badge = badgeCounts[item.url] ?? 0;
      const hintId = item.hintKey ?? item.feature;
      const button = (
        <SidebarMenuButton
          asChild
          data-active={location === item.url}
          data-testid={`sidebar-link-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
        >
          <Link href={item.url} onClick={handleLinkClick}>
            <item.icon />
            <span className="flex-1">{item.title}</span>
            {badge > 0 && (
              <span
                className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground"
                data-testid={`badge-${item.url.replace(/\//g, '')}-count`}
              >
                {badge > 99 ? "99+" : badge}
              </span>
            )}
          </Link>
        </SidebarMenuButton>
      );
      return (
        <SidebarMenuItem key={item.title}>
          {hintId ? (
            <FeatureHint id={hintId} side="right" className="flex items-center w-full" onGuideNavigate={handleLinkClick}>
              {button}
            </FeatureHint>
          ) : (
            button
          )}
        </SidebarMenuItem>
      );
    });

  /**
   * Filter a list of navigation items by the user's allowedFeatures.
   * Items without a feature key are always shown.
   */
  const filterByFeature = (items: NavigationItem[]) =>
    items.filter(item => !item.feature || canAccess(item.feature));

  const visibleMainItems = filterByFeature(mainItems);
  const showProjectBrief = canAccess(projectBriefItem.feature!);

  const orgLogo = org?.logoUrl && !logoError ? (
    <img
      src={`/api/organisations/${orgId}/logo`}
      alt={org.name}
      title={org.name}
      className="shrink-0 rounded-md object-contain group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8 group-data-[collapsible=icon]:max-w-[32px]"
      style={{ height: 72, width: "auto", maxWidth: 180, boxShadow: "0 1px 6px 0 rgba(0,0,0,0.18)" }}
      onError={() => setLogoError(true)}
    />
  ) : (
    <div
      className="shrink-0 rounded-md bg-primary flex items-center justify-center text-primary-foreground font-extrabold group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8"
      style={{ height: 72, width: 72, fontSize: "1.8rem" }}
      title={org?.name || "Studio"}
    >
      {(org?.name || "S").charAt(0).toUpperCase()}
    </div>
  );

  return (
    <Sidebar data-testid="sidebar-main">
      <SidebarHeader className="px-3 py-3 border-b">
        {multiOrg ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2.5 w-full text-left rounded-md hover-elevate focus:outline-none">
                {orgLogo}
                <div className="flex flex-col min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold leading-snug truncate" style={{ fontSize: "0.85rem" }}>
                      {org?.name || "Studio"}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                  </div>
                  <span className="text-muted-foreground" style={{ fontSize: "0.68rem" }}>Switch workspace</span>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="bottom" align="start" className="w-56">
              {userOrgs.map(o => (
                <DropdownMenuItem
                  key={o.id}
                  onClick={() => { if (o.id !== orgId) switchOrgMutation.mutate(o.id); }}
                  className="flex items-center gap-2 cursor-pointer"
                >
                  <span className="flex-1 truncate">{o.name}</span>
                  {o.id === orgId && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="flex items-center gap-2.5">
            {orgLogo}
            <div className="flex flex-col min-w-0 group-data-[collapsible=icon]:hidden">
              <span className="font-extrabold leading-snug" style={{ fontSize: "0.85rem" }}>
                {org?.name || "Studio"}
              </span>
              <span className="text-muted-foreground" style={{ fontSize: "0.68rem" }}>Interior Design</span>
            </div>
          </div>
        )}
      </SidebarHeader>
      <SidebarContent className="pb-4">
        {showProjectBrief && (
          <SidebarGroup>
            <SidebarGroupLabel className="flex items-center gap-1.5">
              <ClipboardList className="h-3.5 w-3.5" />
              Project Brief
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <FeatureHint id="project_brief" side="right" className="flex items-center w-full" onGuideNavigate={handleLinkClick}>
                    <SidebarMenuButton asChild data-active={location === "/project-brief"} data-testid="sidebar-link-project-brief">
                      <Link href="/project-brief" onClick={handleLinkClick}>
                        <FileText />
                        <span>Briefs &amp; Proposals</span>
                      </Link>
                    </SidebarMenuButton>
                  </FeatureHint>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {renderMenuItems(visibleMainItems, navBadgeCounts)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Administration — admin/designer only, not feature-gated */}
        {isAdminOrDesigner && !readOnlyPreview && (
          <SidebarGroup>
            <SidebarGroupLabel>Administration</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <FeatureHint id="client_access" side="right" className="flex items-center w-full" onGuideNavigate={handleLinkClick}>
                    <SidebarMenuButton
                      asChild
                      data-active={location === "/client-access"}
                      data-testid="sidebar-link-client-access"
                    >
                      <Link href="/client-access" onClick={handleLinkClick}>
                        <UserCheck />
                        <span>Client Access</span>
                      </Link>
                    </SidebarMenuButton>
                  </FeatureHint>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <div
              className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden"
              data-testid="sidebar-feature-hints-toggle"
            >
              <label htmlFor="sidebar-hints-switch" className="flex items-center gap-2 cursor-pointer select-none">
                <Lightbulb className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span>Feature Hints</span>
              </label>
              <Switch
                id="sidebar-hints-switch"
                checked={hintsEnabled}
                onCheckedChange={setHintsEnabled}
                aria-label="Toggle Feature Hints"
                className="scale-90"
              />
            </div>
          </SidebarMenuItem>
          {renderMenuItems(accountItems)}
          {isAdminOrDesigner && !readOnlyPreview && renderMenuItems(settingsItems)}
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => setBugReportOpen(true)}
              className="text-muted-foreground hover:text-destructive"
              data-testid="sidebar-bug-report"
            >
              <Bug className="h-4 w-4" />
              <span>Report a bug</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <BugReportDialog open={bugReportOpen} onOpenChange={setBugReportOpen} />
    </Sidebar>
  );
}
