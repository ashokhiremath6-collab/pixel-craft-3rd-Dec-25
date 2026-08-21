import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import type { ProjectFeatureKey } from "@shared/projectFeatures";
import { ALL_PROJECT_FEATURES, defaultProjectFeaturesForRole } from "@shared/projectFeatures";

interface FeatureAccessResponse {
  role: string;
  projectFeatures: Record<string, string[]>;
  allowedFeatures: string[];
}

/**
 * Hook that returns the current user's effective feature access.
 *
 * - `loading`           — true while the query is in-flight
 * - `allowedFeatures`  — flat list of features the user can access (across all projects)
 * - `projectFeatures`  — per-project feature map (projectId → feature[])
 * - `canAccess(key)`   — convenience predicate
 *
 * Admin users always receive full access without hitting the server.
 * If the API fails we fall back to the role-based defaults so the UI
 * degrades gracefully (server authorization remains authoritative).
 *
 * `previewRole` can be passed to apply role-based defaults when an
 * elevated user is previewing the app as a different role.
 */
export function useProjectFeatureAccess(previewRole?: string) {
  const { user } = useAuth();

  // Effective role: when previewing use the preview role, otherwise the real role.
  const effectiveRole = previewRole || user?.role || "";

  // Admin always has full access — no network call needed.
  const isAdmin = effectiveRole === "admin";

  const {
    data,
    isLoading,
    isError,
  } = useQuery<FeatureAccessResponse>({
    queryKey: ["/api/project-feature-access/me"],
    // Only fetch when the user is loaded and not admin (admin always gets everything).
    enabled: !!user && !isAdmin,
    staleTime: 2 * 60 * 1000, // 2-minute cache
    retry: false,
  });

  if (isAdmin) {
    return {
      loading: false,
      allowedFeatures: [...ALL_PROJECT_FEATURES] as ProjectFeatureKey[],
      projectFeatures: {} as Record<string, ProjectFeatureKey[]>,
      canAccess: (_feature: ProjectFeatureKey) => true,
    };
  }

  // While loading or on error, fall back to role-based defaults.
  const fallbackFeatures = defaultProjectFeaturesForRole(effectiveRole);

  if (isLoading || !user) {
    return {
      loading: true,
      allowedFeatures: fallbackFeatures,
      projectFeatures: {} as Record<string, ProjectFeatureKey[]>,
      canAccess: (feature: ProjectFeatureKey) => fallbackFeatures.includes(feature),
    };
  }

  if (isError || !data) {
    // Graceful degradation: use role defaults
    return {
      loading: false,
      allowedFeatures: fallbackFeatures,
      projectFeatures: {} as Record<string, ProjectFeatureKey[]>,
      canAccess: (feature: ProjectFeatureKey) => fallbackFeatures.includes(feature),
    };
  }

  const allowedFeatures = data.allowedFeatures as ProjectFeatureKey[];
  const projectFeatures = data.projectFeatures as Record<string, ProjectFeatureKey[]>;

  return {
    loading: false,
    allowedFeatures,
    projectFeatures,
    canAccess: (feature: ProjectFeatureKey) => allowedFeatures.includes(feature),
  };
}
