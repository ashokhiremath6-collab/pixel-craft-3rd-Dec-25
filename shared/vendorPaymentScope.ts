type ProjectPayment = { vendorId: string; projectId?: string | null };
type VendorProjectLink = { vendorId: string | null; projectId: string };

/** Explicit attribution wins; infer legacy ownership only from one distinct link. */
export function paymentsForProject<T extends ProjectPayment>(
  payments: T[],
  projectId: string,
  links: VendorProjectLink[],
): T[] {
  const projectsByVendor = new Map<string, Set<string>>();
  for (const link of links) {
    if (!link.vendorId) continue;
    const ids = projectsByVendor.get(link.vendorId) ?? new Set<string>();
    ids.add(link.projectId);
    projectsByVendor.set(link.vendorId, ids);
  }
  return payments.filter(payment => {
    if (payment.projectId) return payment.projectId === projectId;
    const ids = projectsByVendor.get(payment.vendorId);
    return ids?.size === 1 && ids.has(projectId);
  });
}
