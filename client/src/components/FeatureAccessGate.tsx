import type { ReactNode } from "react";
import type { ProjectFeatureKey } from "@shared/projectFeatures";
import { useProjectFeatureAccess } from "@/hooks/useProjectFeatureAccess";
import { AccessDenied } from "@/components/AccessDenied";

interface FeatureAccessGateProps {
  /** The feature key to check access for. */
  feature: ProjectFeatureKey;
  /** Content to render when access is granted. */
  children: ReactNode;
  /**
   * Kept for compatibility with older callers. Member previews now resolve
   * through the server's effective-user context rather than role defaults.
   */
  previewRole?: string;
}

/**
 * Wraps a page/route and shows <AccessDenied> when the current user
 * does not have access to the specified feature.
 *
 * While loading, nothing is rendered to avoid layout flicker.
 * Once resolved, if access is denied the AccessDenied component is shown.
 * Server authorization remains authoritative; this is a UI-level guard only.
 */
export function FeatureAccessGate({ feature, children, previewRole }: FeatureAccessGateProps) {
  const { loading, canAccess } = useProjectFeatureAccess();

  // While loading, render nothing (avoid flash of denied state).
  if (loading) return null;

  if (!canAccess(feature)) {
    return (
      <AccessDenied
        message={`You don't have access to this feature. Please contact your administrator to request access.`}
      />
    );
  }

  return <>{children}</>;
}
