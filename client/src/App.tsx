import { useState, useEffect, lazy, Suspense } from "react";
import { Switch, Route, useLocation } from "wouter";
import { queryClient, apiRequest } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { useToast } from "@/hooks/use-toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { Logo } from "@/components/Logo";
import ThemeToggle from "@/components/ThemeToggle";
import NotFound from "@/pages/not-found";
import PaymentRequestPublicPage from "@/pages/PaymentRequestPublicPage";
import LoginPage from "@/pages/LoginPage";
import LandingPage from "@/pages/LandingPage";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";
import SignUpPage from "@/pages/SignUpPage";
import InviteAcceptPage from "@/pages/InviteAcceptPage";
import OrgEntryPage from "@/pages/OrgEntryPage";
import UserGuidePage from "@/pages/UserGuidePage";
import OnboardingWizard from "@/components/OnboardingWizard";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LogOut, Shield, User, Crown, Eye, AlertTriangle, X, ChevronDown, Briefcase, RefreshCw } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { BILLING_VISIBLE_ROLES } from "@shared/schema";
import { FeatureAccessGate } from "@/components/FeatureAccessGate";
import { AccessDenied } from "@/components/AccessDenied";
import { ExternalAgencyHome } from "@/components/ExternalAgencyHome";
const BoqEstimationPage = lazy(() => import("@/pages/BoqEstimationPage"));
import { BOQ_ESTIMATION_READY } from "@shared/boqEstimation";

const TRIAL_BANNER_DISMISS_KEY = "trial_expiry_banner_dismissed_until";
const TRIAL_WARNING_DAYS = 3;

const ELEVATED_ROLES = ['admin', 'designer', 'project_manager'];

// Download feature screens only when visited, not before the app can open.
const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const AccessoriesChecklistPage = lazy(() => import("@/pages/AccessoriesChecklistPage"));
const SuperAdminPage = lazy(() => import("@/pages/SuperAdminPage"));
const VendorsPage = lazy(() => import("@/pages/VendorsPage"));
const ProjectsPage = lazy(() => import("@/pages/ProjectsPage"));
const GanttChartPage = lazy(() => import("@/pages/GanttChartPage"));
const QuotesPage = lazy(() => import("@/pages/QuotesPage"));
const UnitRatesPage = lazy(() => import("@/pages/UnitRatesPage"));
const TemplatesPage = lazy(() => import("@/pages/TemplatesPage"));
const TemplateViewPage = lazy(() => import("@/pages/TemplateViewPage"));
const ImportPage = lazy(() => import("@/pages/ImportPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const AccountPage = lazy(() => import("@/pages/AccountPage"));
const ClientAccessPage = lazy(() => import("@/pages/ClientAccessPage"));
const MoodboardsPage = lazy(() => import("@/pages/MoodboardsPage"));
const WorkingDrawingsPage = lazy(() => import("@/pages/WorkingDrawingsPage"));
const ConceptDrawingsPage = lazy(() => import("@/pages/ConceptDrawingsPage"));
const PermissionDrawingsPage = lazy(() => import("@/pages/PermissionDrawingsPage"));
const RendersPage = lazy(() => import("@/pages/RendersPage"));
const AccountsPage = lazy(() => import("@/pages/AccountsPage"));
const CataloguePage = lazy(() => import("@/pages/CataloguePage"));
const SpecificationsPage = lazy(() => import("@/pages/SpecificationsPage"));
const SOPsPage = lazy(() => import("@/pages/SOPsPage"));
const ProjectChatPage = lazy(() => import("@/pages/ProjectChatPage"));
const MeetingMinutesPage = lazy(() => import("@/pages/MeetingMinutesPage"));
const ProgressReportsPage = lazy(() => import("@/pages/ProgressReportsPage"));
const WorksOrdersPage = lazy(() => import("@/pages/WorksOrdersPage"));
const ClientPortalApp = lazy(() => import("@/pages/ClientPortalApp"));
const VendorPortalApp = lazy(() => import("@/pages/VendorPortalApp"));
const AIRendersPage = lazy(() => import("@/pages/AIRendersPage"));
const ProjectCostPage = lazy(() => import("@/pages/ProjectCostPage"));
const AssetIngestionPage = lazy(() => import("@/pages/AssetIngestionPage"));
const AIAssistantPage = lazy(() => import("@/pages/AIAssistantPage"));
const ProjectBriefPage = lazy(() => import("@/pages/ProjectBriefPage"));

function PageLoading() {
  return <div className="p-6 text-sm text-muted-foreground" role="status">Loading page…</div>;
}

export function Router({ previewRole, readOnlyPreview = false }: { previewRole?: string; readOnlyPreview?: boolean }) {
  const { user } = useAuth();
  const externalAgency = user?.role === "external_agency";
  return (
    <Suspense fallback={<PageLoading />}>
    <Switch>
      {/* Project feature routes — wrapped with FeatureAccessGate */}
      <Route path="/" component={() => (
        externalAgency
          ? <ExternalAgencyHome />
          : <FeatureAccessGate feature="dashboard" previewRole={previewRole}><DashboardPage /></FeatureAccessGate>
      )} />
      <Route path="/projects" component={() => (
        <FeatureAccessGate feature="projects" previewRole={previewRole}><ProjectsPage /></FeatureAccessGate>
      )} />
      <Route path="/project-cost" component={() => (
        <FeatureAccessGate feature="project_cost" previewRole={previewRole}><ProjectCostPage /></FeatureAccessGate>
      )} />
      {BOQ_ESTIMATION_READY && <Route path="/boq-estimation" component={() => (
        <FeatureAccessGate feature="boq_estimation" previewRole={previewRole}><BoqEstimationPage /></FeatureAccessGate>
      )} />}
      <Route path="/gantt-chart" component={() => (
        <FeatureAccessGate feature="project_scheduling" previewRole={previewRole}><GanttChartPage /></FeatureAccessGate>
      )} />
      <Route path="/gantt" component={() => (
        <FeatureAccessGate feature="project_scheduling" previewRole={previewRole}><GanttChartPage /></FeatureAccessGate>
      )} />
      <Route path="/schedule" component={() => (
        <FeatureAccessGate feature="project_scheduling" previewRole={previewRole}><GanttChartPage /></FeatureAccessGate>
      )} />
      <Route path="/floor-plans" component={() => { window.location.replace('/working-drawings'); return null; }} />
      <Route path="/vendors" component={() => (
        <FeatureAccessGate feature="vendors" previewRole={previewRole}><VendorsPage /></FeatureAccessGate>
      )} />
      <Route path="/quotes" component={() => (
        <FeatureAccessGate feature="comparative_quotes" previewRole={previewRole}><QuotesPage /></FeatureAccessGate>
      )} />
      <Route path="/unit-rates" component={() => (
        <FeatureAccessGate feature="unit_rate_quotes" previewRole={previewRole}><UnitRatesPage /></FeatureAccessGate>
      )} />
      <Route path="/templates" component={() => (
        <FeatureAccessGate feature="quote_templates" previewRole={previewRole}><TemplatesPage /></FeatureAccessGate>
      )} />
      <Route path="/templates/:id" component={() => (
        <FeatureAccessGate feature="quote_templates" previewRole={previewRole}><TemplateViewPage /></FeatureAccessGate>
      )} />
      <Route path="/import" component={() => (
        <FeatureAccessGate feature="import_quotes" previewRole={previewRole}><ImportPage /></FeatureAccessGate>
      )} />
      <Route path="/accounts" component={() => (
        <FeatureAccessGate feature="accounts" previewRole={previewRole}><AccountsPage /></FeatureAccessGate>
      )} />
      <Route path="/catalogue" component={() => (
        <FeatureAccessGate feature="catalogues" previewRole={previewRole}><CataloguePage /></FeatureAccessGate>
      )} />
      <Route path="/specifications" component={() => (
        <FeatureAccessGate feature="specifications" previewRole={previewRole}><SpecificationsPage /></FeatureAccessGate>
      )} />
      <Route path="/meeting-minutes" component={() => (
        <FeatureAccessGate feature="meeting_minutes" previewRole={previewRole}><MeetingMinutesPage /></FeatureAccessGate>
      )} />
      <Route path="/progress-reports" component={() => (
        <FeatureAccessGate feature="progress_reports" previewRole={previewRole}><ProgressReportsPage /></FeatureAccessGate>
      )} />
      <Route path="/works-orders" component={() => (
        <FeatureAccessGate feature="works_orders" previewRole={previewRole}><WorksOrdersPage /></FeatureAccessGate>
      )} />
      <Route path="/moodboards" component={() => (
        <FeatureAccessGate feature="moodboards" previewRole={previewRole}><MoodboardsPage /></FeatureAccessGate>
      )} />
      <Route path="/working-drawings" component={() => (
        <FeatureAccessGate feature="working_drawings" previewRole={previewRole}><WorkingDrawingsPage /></FeatureAccessGate>
      )} />
      <Route path="/permission-drawings" component={() => (
        <FeatureAccessGate feature="permission_drawings" previewRole={previewRole}><PermissionDrawingsPage /></FeatureAccessGate>
      )} />
      <Route path="/concept-drawings" component={() => (
        <FeatureAccessGate feature="concept_drawings" previewRole={previewRole}><ConceptDrawingsPage /></FeatureAccessGate>
      )} />
      <Route path="/renders" component={() => (
        <FeatureAccessGate feature="renders" previewRole={previewRole}><RendersPage /></FeatureAccessGate>
      )} />
      <Route path="/ai-renders" component={() => (
        <FeatureAccessGate feature="ai_renders" previewRole={previewRole}><AIRendersPage /></FeatureAccessGate>
      )} />
      <Route path="/asset-ingestion" component={() => (
        <FeatureAccessGate feature="asset_ingestion" previewRole={previewRole}><AssetIngestionPage /></FeatureAccessGate>
      )} />
      <Route path="/ai-assistant" component={() => (
        <FeatureAccessGate feature="design_intelligence" previewRole={previewRole}><AIAssistantPage /></FeatureAccessGate>
      )} />
      <Route path="/project-brief" component={() => (
        <FeatureAccessGate feature="project_brief" previewRole={previewRole}><ProjectBriefPage /></FeatureAccessGate>
      )} />
      <Route path="/sops" component={() => (
        <FeatureAccessGate feature="sops" previewRole={previewRole}><SOPsPage /></FeatureAccessGate>
      )} />
      <Route path="/chat" component={() => (
        <FeatureAccessGate feature="chat" previewRole={previewRole}><ProjectChatPage /></FeatureAccessGate>
      )} />
      <Route path="/accessories-checklist" component={() => (
        <FeatureAccessGate feature="accessories_checklist" previewRole={previewRole}><AccessoriesChecklistPage /></FeatureAccessGate>
      )} />
      {/* Non-feature-gated routes — governed by existing role rules */}
      <Route path="/client-access" component={() => (
        readOnlyPreview || externalAgency
          ? <AccessDenied message="Administration pages are not available during a team member preview." />
          : <ClientAccessPage />
      )} />
      <Route path="/user-guide" component={UserGuidePage} />
      <Route path="/settings" component={() => (
        readOnlyPreview || previewRole === "project_manager" || externalAgency
          ? <AccessDenied message="Workspace Settings are not available during a team member preview." />
          : <SettingsPage />
      )} />
      <Route path="/account" component={AccountPage} />
      <Route path="/superadmin" component={() => (
        readOnlyPreview
          ? <AccessDenied message="Administration pages are not available during a team member preview." />
          : <SuperAdminPage />
      )} />
      <Route component={NotFound} />
    </Switch>
    </Suspense>
  );
}

interface BillingStatus {
  plan: string;
  planStatus: string;
  currentPeriodEnd: string | null;
  hasStripeCustomer: boolean;
}

interface PreviewMember {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
}

function getPreviewMemberName(member: PreviewMember): string {
  return [member.firstName, member.lastName].filter(Boolean).join(" ") || member.email || "Team member";
}

export function AuthenticatedApp({
  onPreviewClientPortal,
  onExitMemberPreview,
}: {
  onPreviewClientPortal: () => void;
  onExitMemberPreview: () => void;
}) {
  const { logout, user } = useAuth();
  const [, navigate] = useLocation();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { toast } = useToast();

  function handleGlobalRefresh() {
    setIsRefreshing(true);
    // Full page reload picks up new code from any recent deployment.
    // Cache-Control: no-cache on the HTML means the browser revalidates and
    // gets the latest JS chunk URLs without needing Shift+Cmd+R.
    // React Query's refetchOnMount:'always' re-fetches all data on the new page load.
    window.location.reload();
  }

  const style = {
    "--sidebar-width": "14rem",
    "--sidebar-width-icon": "3rem",
  };

  const effectiveRole = user?.role || '';
  const isMemberPreview = !!user?._memberPreview;
  const canPreviewPortal = !isMemberPreview && ELEVATED_ROLES.includes(user?.role || '');
  const canPreviewMember = user?.role === 'admin' && !isMemberPreview && !user?._impersonating;
  const isProjectManager = effectiveRole === 'project_manager';

  const isAdmin = effectiveRole === 'admin';
  const canSeeBilling =
    !isMemberPreview &&
    (BILLING_VISIBLE_ROLES as readonly string[]).includes(user?.role || '');
  const { data: previewMembers = [], isLoading: previewMembersLoading } = useQuery<PreviewMember[]>({
    queryKey: ["/api/member-preview/members"],
    enabled: canPreviewMember,
  });
  const startMemberPreview = useMutation({
    mutationFn: (userId: string) =>
      apiRequest("POST", "/api/member-preview/start", { userId }),
    onSuccess: () => {
      queryClient.clear();
      window.location.assign("/");
    },
    onError: (error: Error) => {
      toast({
        title: "Could not start preview",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  const { data: billingStatus } = useQuery<BillingStatus>({
    queryKey: ["/api/billing/status"],
    enabled: canSeeBilling && !!user?.orgId,
  });

  const daysUntilTrialEnd = (() => {
    if (!billingStatus?.currentPeriodEnd) return null;
    const end = new Date(billingStatus.currentPeriodEnd);
    const now = new Date();
    const diffMs = end.getTime() - now.getTime();
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  })();

  const trialExpiryDismissKey = billingStatus?.currentPeriodEnd
    ? `${TRIAL_BANNER_DISMISS_KEY}_${billingStatus.currentPeriodEnd}`
    : null;
  const [trialBannerDismissed, setTrialBannerDismissed] = useState<boolean>(false);

  // Fetch server-side snooze preference (source of truth across devices)
  const { data: serverSnoozeData, isLoading: snoozeQueryLoading } = useQuery<{ snoozedUntil: number | null; snoozeDuration: string | null }>({
    queryKey: ["/api/billing/trial-banner-snooze"],
    enabled: canSeeBilling && !!user?.orgId,
  });

  // Merge server-side and localStorage snooze — take the latest (most-snoozed) value.
  // While the server query is still loading we hold the banner hidden to avoid flicker.
  useEffect(() => {
    if (snoozeQueryLoading) {
      setTrialBannerDismissed(true);
      return;
    }
    let localSnoozedUntil: number | null = null;
    if (trialExpiryDismissKey) {
      const raw = localStorage.getItem(trialExpiryDismissKey);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          localSnoozedUntil = typeof parsed === 'object' ? parsed.snoozedUntil : parsed;
        } catch {
          localSnoozedUntil = parseInt(raw, 10);
        }
      }
    }
    const serverSnoozedUntil = serverSnoozeData?.snoozedUntil ?? null;
    // Use whichever snooze expires later (server or local cache)
    const effectiveSnoozedUntil = Math.max(localSnoozedUntil ?? 0, serverSnoozedUntil ?? 0);
    setTrialBannerDismissed(Date.now() < effectiveSnoozedUntil);
  }, [trialExpiryDismissKey, serverSnoozeData, snoozeQueryLoading]);

  const dismissTrialBanner = async (days: number | 'forever') => {
    let snoozedUntil: number;
    if (days === 'forever') {
      // Far-future date: year 9999
      snoozedUntil = new Date(9999, 11, 31).getTime();
    } else {
      // Exact duration from now: "1 day" means reappear after 24 h, not after end-of-day+1
      snoozedUntil = Date.now() + days * 24 * 60 * 60 * 1000;
    }
    const snoozeDuration = String(days);
    // Write to localStorage as a fast-read cache
    if (trialExpiryDismissKey) {
      localStorage.setItem(
        trialExpiryDismissKey,
        JSON.stringify({ snoozedUntil, snoozeDuration }),
      );
    }
    // Immediately update UI state
    setTrialBannerDismissed(true);
    // Persist to server so the preference syncs across devices
    try {
      await apiRequest("POST", "/api/billing/trial-banner-snooze", { snoozedUntil, snoozeDuration });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/trial-banner-snooze"] });
    } catch {
      // Non-critical: localStorage already covers this session
    }
  };

  const showTrialExpiryBanner =
    canSeeBilling &&
    !!user?.orgId &&
    !!billingStatus &&
    billingStatus.planStatus === 'trialing' &&
    daysUntilTrialEnd !== null &&
    daysUntilTrialEnd >= 0 &&
    daysUntilTrialEnd <= TRIAL_WARNING_DAYS &&
    !trialBannerDismissed;

  const showUrgentBillingBanner =
    canSeeBilling &&
    !!user?.orgId &&
    !!billingStatus &&
    (billingStatus.planStatus === 'past_due' ||
     billingStatus.planStatus === 'cancelled');

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full overflow-hidden">
        <AppSidebar readOnlyPreview={isMemberPreview} />
        <div className="flex flex-col flex-1 min-w-0">
          <header className="flex items-center justify-between p-2 sm:p-4 border-b bg-background shrink-0 gap-2">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <SidebarTrigger data-testid="button-sidebar-toggle" />
              <div className="flex items-center gap-2 min-w-0">
                <Logo className="h-7 w-7 shrink-0 text-primary" />
                <h1 className="text-sm sm:text-base font-semibold truncate hidden sm:block" data-testid="heading-app-title">
                  Pixelcraft Designs
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-3 shrink-0">
              {user && isProjectManager && (
                <button
                  onClick={() => navigate("/account")}
                  className="flex items-center gap-2 rounded-md px-2 py-1 hover-elevate active-elevate-2 transition-colors"
                  data-testid="button-account-link"
                  title="Go to Account settings"
                >
                  <Avatar className="h-7 w-7">
                    <AvatarFallback className="text-xs">
                      {user.firstName && user.lastName
                        ? `${user.firstName[0]}${user.lastName[0]}`.toUpperCase()
                        : user.firstName
                        ? user.firstName[0].toUpperCase()
                        : (user.email?.[0] ?? "U").toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden sm:inline text-sm font-medium text-foreground">
                    {user.firstName && user.lastName
                      ? `${user.firstName} ${user.lastName}`
                      : user.firstName || user.email}
                  </span>
                </button>
              )}
              {user && (
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      user.role === 'admin' ? 'destructive' :
                      user.role === 'designer' ? 'default' :
                      'secondary'
                    }
                    className="capitalize flex items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 text-xs"
                    data-testid="badge-user-role"
                  >
                    {user.role === 'admin' && <Crown className="h-3 w-3" />}
                    {user.role === 'designer' && <Shield className="h-3 w-3" />}
                    {user.role === 'client' && <User className="h-3 w-3" />}
                    <span className="hidden sm:inline">{user.role === "external_agency" ? "External agency" : user.role}</span>
                  </Badge>
                </div>
              )}
              {canPreviewPortal && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onPreviewClientPortal}
                  title="Preview Client Portal"
                  data-testid="button-preview-client-portal"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              )}
              {canPreviewMember && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Preview a team member"
                      data-testid="button-preview-team-member"
                    >
                      <Briefcase className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72">
                    <div className="px-2 py-1.5">
                      <p className="text-sm font-medium">Preview team member access</p>
                      <p className="text-xs text-muted-foreground">
                        Select an accepted designer or project manager.
                      </p>
                    </div>
                    {previewMembersLoading ? (
                      <DropdownMenuItem disabled>Loading team members…</DropdownMenuItem>
                    ) : previewMembers.length === 0 ? (
                      <DropdownMenuItem disabled>No accepted project team members</DropdownMenuItem>
                    ) : (
                      previewMembers.map(member => (
                        <DropdownMenuItem
                          key={member.id}
                          disabled={startMemberPreview.isPending}
                          onSelect={() => startMemberPreview.mutate(member.id)}
                          data-testid={`preview-member-${member.id}`}
                        >
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate">{getPreviewMemberName(member)}</span>
                            <span className="text-xs capitalize text-muted-foreground">
                              {member.role.replace("_", " ")}
                            </span>
                          </div>
                        </DropdownMenuItem>
                      ))
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={handleGlobalRefresh}
                disabled={isRefreshing}
                title="Refresh all data"
                data-testid="button-global-refresh"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
              </Button>
              {!isMemberPreview && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => logout()}
                  data-testid="button-logout"
                  title="Logout"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              )}
              <ThemeToggle />
            </div>
          </header>
          {isMemberPreview && user && (
            <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm shrink-0 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-300 border-b border-blue-200 dark:border-blue-800">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 shrink-0" />
                <span>
                  Previewing <strong>{getPreviewMemberName(user)}</strong>
                  {" "}as {user.role.replace("_", " ")} — read-only
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={onExitMemberPreview}
                data-testid="button-exit-member-preview"
              >
                Exit preview
              </Button>
            </div>
          )}
          {/* Impersonation banner — shown when a super-admin is acting as another user */}
          {user?._impersonating && (
            <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm shrink-0 bg-orange-100 dark:bg-orange-950/40 text-orange-900 dark:text-orange-300 border-b border-orange-200 dark:border-orange-800">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 shrink-0" />
                <span>Impersonating <strong>{user?.email}</strong> — you are viewing the app as this user.</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    await apiRequest("POST", "/api/superadmin/impersonate/exit");
                    queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
                    setTimeout(() => window.location.reload(), 400);
                  } catch {
                    window.location.reload();
                  }
                }}
              >
                Exit impersonation
              </Button>
            </div>
          )}
          {showTrialExpiryBanner && (
            <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm shrink-0 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-b border-amber-200 dark:border-amber-800">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {daysUntilTrialEnd === 0
                    ? 'The free trial expires today.'
                    : daysUntilTrialEnd === 1
                    ? 'The free trial expires tomorrow.'
                    : `The free trial expires in ${daysUntilTrialEnd} days.`}{' '}
                  {isAdmin
                    ? 'Upgrade to keep access to all features.'
                    : 'Please ask your workspace admin to upgrade.'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => window.location.href = '/settings'}
                    data-testid="button-trial-banner-upgrade"
                  >
                    Upgrade now
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="flex items-center gap-1"
                      data-testid="button-trial-banner-dismiss"
                    >
                      <X className="h-3.5 w-3.5" />
                      <ChevronDown className="h-3 w-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => dismissTrialBanner(1)}>
                      Remind me tomorrow
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => dismissTrialBanner(3)}>
                      Remind me in 3 days
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => dismissTrialBanner('forever')}>
                      Don't show again
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          )}
          {showUrgentBillingBanner && (
            <div className={`flex items-center justify-between gap-3 px-4 py-2 text-sm shrink-0 border-b ${billingStatus?.planStatus === 'past_due' ? 'bg-destructive/10 text-destructive border-destructive/20' : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'}`}>
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {isAdmin
                  ? (billingStatus?.planStatus === 'past_due'
                    ? 'Your payment is past due. Please update your billing details to avoid service interruption.'
                    : 'Your subscription has been cancelled. Resubscribe to restore full access.')
                  : (billingStatus?.planStatus === 'past_due'
                    ? 'Payment is past due. Please ask your workspace admin to update billing details.'
                    : 'The subscription has been cancelled. Please ask your workspace admin to resubscribe.')}
              </div>
              {isAdmin && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => window.location.href = '/settings'}
                >
                  {billingStatus?.planStatus === 'past_due' ? 'Fix billing' : 'Resubscribe'}
                </Button>
              )}
            </div>
          )}
          <main className="flex-1 overflow-auto p-4 sm:p-6 bg-background min-w-0">
            <Router readOnlyPreview={isMemberPreview} />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function AppContent() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const [location] = useLocation();
  const [previewingPortal, setPreviewingPortal] = useState(false);

  const exitMemberPreview = async () => {
    try {
      await apiRequest("POST", "/api/member-preview/exit");
    } finally {
      queryClient.clear();
      window.location.assign("/");
    }
  };

  // Public routes — always accessible regardless of auth state
  if (location === "/forgot-password") return <ForgotPasswordPage />;
  if (location.startsWith("/reset-password")) return <ResetPasswordPage />;
  if (location === "/signup") return <SignUpPage />;
  if (location === "/login") return <LoginPage />;
  if (location.startsWith("/invite/")) return <InviteAcceptPage />;
  if (location.startsWith("/pay/")) return <PaymentRequestPublicPage />;
  if (location.startsWith("/org/")) return <OrgEntryPage />;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <h2 className="text-lg font-semibold mb-2">Loading...</h2>
          <p className="text-muted-foreground">Checking authentication status</p>
        </div>
      </div>
    );
  }

  // All unauthenticated visitors see the public landing page
  if (!isAuthenticated) return <LandingPage />;

  if (isAuthenticated && user) {
    // Elevated roles (admin, designer, project_manager) always stay in the admin view.
    // The client portal is only shown automatically for pure client accounts,
    // or when an elevated user explicitly previews it.
    //
    // IMPORTANT: when a super-admin is impersonating, always render AuthenticatedApp
    // regardless of the impersonated user's role so the impersonation banner and
    // "Exit impersonation" control are always visible and reachable.
    const isElevated = ELEVATED_ROLES.includes(user?.role || '');
    const isImpersonating = !!user?._impersonating;

    if (!isImpersonating && previewingPortal && isElevated) {
      return <ClientPortalApp previewMode onExitPreview={() => setPreviewingPortal(false)} />;
    }

    // Super-admins always use AuthenticatedApp regardless of business role,
    // so /superadmin remains accessible even when their role is set to 'client'.
    if (!isImpersonating && !isElevated && user?.role === 'client' && !user?.isSuperAdmin) {
      return <ClientPortalApp />;
    }

    if (!isImpersonating && user?.role === 'vendor' && !user?.isSuperAdmin) {
      return <VendorPortalApp />;
    }

    // Onboarding wizard: only for admins who have never completed it
    // AND whose org was just created (no projects yet indicates a brand-new org).
    // Replit-OAuth logins always self-heal via upsertUser, so this is a safety net only.
    const showOnboarding = false;

    return (
      <>
        <AuthenticatedApp
          onPreviewClientPortal={() => setPreviewingPortal(true)}
          onExitMemberPreview={exitMemberPreview}
        />
        {showOnboarding && (
          <OnboardingWizard orgId={user.orgId!} />
        )}
      </>
    );
  } else {
    return <LoginPage />;
  }
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Suspense fallback={<PageLoading />}>
          <AppContent />
        </Suspense>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
