export const PROJECT_FEATURE_GROUPS = [
  {
    id: "core",
    label: "Project",
    features: [
      { key: "dashboard", label: "Dashboard" },
      { key: "projects", label: "Projects" },
      { key: "project_brief", label: "Briefs & Proposals" },
      { key: "project_scheduling", label: "Project Scheduling" },
    ],
  },
  {
    id: "design",
    label: "Design & Drawings",
    features: [
      { key: "moodboards", label: "Moodboards" },
      { key: "renders", label: "Renders" },
      { key: "concept_drawings", label: "Concept Drawings" },
      { key: "working_drawings", label: "Working Drawings" },
      { key: "permission_drawings", label: "Permission drawings" },
      { key: "design_intelligence", label: "Design Intelligence" },
      { key: "ai_renders", label: "AI Renders" },
      { key: "asset_ingestion", label: "Asset Ingestion" },
    ],
  },
  {
    id: "procurement",
    label: "Procurement",
    features: [
      { key: "vendors", label: "Vendors by Category" },
      { key: "comparative_quotes", label: "Comparative Quotes" },
      { key: "unit_rate_quotes", label: "Unit Rate Quotes" },
      { key: "import_quotes", label: "Import Quotes" },
      { key: "quote_templates", label: "Quote Templates" },
      { key: "works_orders", label: "Works Orders" },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    features: [
      { key: "project_cost", label: "Project Cost" },
      { key: "boq_estimation", label: "BOQ & Cost Estimation" },
      { key: "accounts", label: "Accounts" },
    ],
  },
  {
    id: "documents",
    label: "Documents & Delivery",
    features: [
      { key: "sops", label: "SOPs" },
      { key: "catalogues", label: "Catalogues" },
      { key: "specifications", label: "Specifications" },
      { key: "accessories_checklist", label: "Accessories Checklist" },
    ],
  },
  {
    id: "communication",
    label: "Communication & Reporting",
    features: [
      { key: "chat", label: "Chat" },
      { key: "meeting_minutes", label: "Meeting Minutes" },
      { key: "progress_reports", label: "Progress Reports" },
    ],
  },
] as const;

export type ProjectFeatureKey =
  (typeof PROJECT_FEATURE_GROUPS)[number]["features"][number]["key"];

export const ALL_PROJECT_FEATURES: ProjectFeatureKey[] =
  PROJECT_FEATURE_GROUPS.flatMap(group => group.features.map(feature => feature.key));

const PROJECT_MANAGER_DEFAULTS: ProjectFeatureKey[] = [
  "dashboard",
  "projects",
  "project_scheduling",
  "working_drawings",
  "permission_drawings",
  "works_orders",
  "accounts",
  "sops",
  "meeting_minutes",
  "progress_reports",
];

export function defaultProjectFeaturesForRole(role?: string | null): ProjectFeatureKey[] {
  const normalizedRole = role?.toLowerCase();
  if (normalizedRole === "admin" || normalizedRole === "designer") {
    return [...ALL_PROJECT_FEATURES];
  }
  if (normalizedRole === "project_manager") {
    return [...PROJECT_MANAGER_DEFAULTS];
  }
  return [];
}

export function isProjectFeatureKey(value: unknown): value is ProjectFeatureKey {
  return typeof value === "string" && ALL_PROJECT_FEATURES.includes(value as ProjectFeatureKey);
}