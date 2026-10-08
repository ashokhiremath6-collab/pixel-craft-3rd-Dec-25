import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import type { ProjectFeatureKey } from "@shared/projectFeatures";
import { ALL_PROJECT_FEATURES } from "@shared/projectFeatures";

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
 * If the API fails, access fails closed so the UI never implies broader access
 * than the saved server-side selections.
 *
 * During a member preview, the server exposes the selected member as the
 * effective user, so this hook always consumes the authoritative API response.
 */
export function useProjectFeatureAccess() {
  const { user } = useAuth();

  const effectiveRole = user?.role || "";

  // Admin always has full access — no network call needed.
  const isAdmin = effectiveRole === "admin";

  const {
    data,
    isLoading,
    isError,
  } = useQuery<FeatureAccessResponse>({
    queryKey: ["/api/project-feature-access/me"],
    enabled: !!user && !isAdmin,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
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

  if (isLoading || !user) {
    return {
      loading: true,
      allowedFeatures: [] as ProjectFeatureKey[],
      projectFeatures: {} as Record<string, ProjectFeatureKey[]>,
      canAccess: (_feature: ProjectFeatureKey) => false,
    };
  }

  if (isError || !data) {
    // Fail closed when access cannot be loaded. Server authorization remains
    // authoritative, and the UI must not imply broader role-default access.
    return {
      loading: false,
      allowedFeatures: [] as ProjectFeatureKey[],
      projectFeatures: {} as Record<string, ProjectFeatureKey[]>,
      canAccess: (_feature: ProjectFeatureKey) => false,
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
