import type { ProjectFeatureKey } from "./projectFeatures";

// External contributors use project-bound document sections, never workspace
// administration, shared libraries, AI tools or financial mutations.
export const EXTERNAL_AGENCY_FEATURES: ProjectFeatureKey[] = [
  "projects", "moodboards", "renders", "concept_drawings",
  "working_drawings", "permission_drawings", "meeting_minutes", "progress_reports",
];

export function externalAgencyFeatures(features: readonly string[]): ProjectFeatureKey[] {
  return EXTERNAL_AGENCY_FEATURES.filter(feature => features.includes(feature));
}

export function isExternalAgencyUpload(method: string, path: string): boolean {
  return method === "POST" && [
    /^\/api\/moodboards(?:\/upload-url|\/register)?$/,
    /^\/api\/working-drawings\/upload-batch$/,
    /^\/api\/working-drawings\/[^/]+\/revisions$/,
    /^\/api\/meeting-minutes$/,
    /^\/api\/progress-reports(?:\/upload-urls)?$/,
  ].some(pattern => pattern.test(path));
}

export function isExternalAgencyRead(path: string): boolean {
  return [
    /^\/api\/auth\/user$/,
    /^\/api\/user\/orgs$/,
    /^\/api\/project-feature-access\/me$/,
    /^\/api\/projects$/,
    /^\/api\/moodboards(?:\/by-type\/[^/]+|\/[^/]+)?$/,
    /^\/api\/working-drawings(?:\/rooms|\/categories|\/[^/]+\/revisions|\/[^/]+\/view-url\/[^/]+)?$/,
    /^\/api\/meeting-minutes$/,
    /^\/api\/progress-reports(?:\/attachments\/[^/]+\/download)?$/,
    /^\/api\/office-to-pdf$/,
    /^\/objects\//,
    /^\/uploads\/moodboards\//,
  ].some(pattern => pattern.test(path));
}
