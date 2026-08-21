export function resolveClientPortalProjectId(
  selectedProjectId: string,
  accessibleProjectIds: readonly string[],
): string {
  if (selectedProjectId && accessibleProjectIds.includes(selectedProjectId)) {
    return selectedProjectId;
  }

  return accessibleProjectIds[0] ?? "";
}