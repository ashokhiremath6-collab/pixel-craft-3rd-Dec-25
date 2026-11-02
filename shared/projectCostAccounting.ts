import { paymentsForProject } from "./vendorPaymentScope";

type MoneyEntry = { id: string; vendorId: string; projectId: string | null; amount: string; paymentReference?: string | null };
type Vendor = { id: string; name: string; categoryId: string | null };
type Category = { id: string; name: string; parentId: string | null };
type Link = { vendorId: string | null; projectId: string; categoryId?: string | null; category?: string | null };

export function projectCostAccounting(
  projectId: string,
  payments: MoneyEntry[],
  invoices: MoneyEntry[],
  vendors: Vendor[],
  categories: Category[],
  links: Link[],
) {
  const seen = new Set<string>();
  const uniquePayments = payments.filter(payment => {
    const key = payment.paymentReference
      ? `${payment.vendorId}:${payment.paymentReference}` : payment.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const vendorMap = new Map(vendors.map(vendor => [vendor.id, vendor]));
  const categoryMap = new Map(categories.map(category => [category.id, category]));
  const totals = new Map<string, { paid: number; invoiced: number; invoiceCount: number }>();
  const add = (entries: MoneyEntry[], field: "paid" | "invoiced") => {
    for (const entry of paymentsForProject(entries, projectId, links)) {
      if (!vendorMap.has(entry.vendorId)) continue;
      const amount = Number(entry.amount);
      if (!Number.isFinite(amount)) throw new Error("Invalid recorded account amount");
      const total = totals.get(entry.vendorId) ?? { paid: 0, invoiced: 0, invoiceCount: 0 };
      total[field] += Math.round(amount * 100);
      if (field === "invoiced") total.invoiceCount += 1;
      totals.set(entry.vendorId, total);
    }
  };
  add(uniquePayments, "paid");
  add(invoices, "invoiced");

  const groups = new Map<string, {
    categoryName: string; totalPaid: number; totalInvoiced: number;
    totalAccountedCost: number; vendorNames: string[];
    missingInvoiceVendors: Array<{
      vendorId: string; vendorName: string; paidAmount: number;
      invoicedAmount: number; uncoveredAmount: number; invoiceCount: number;
    }>;
  }>();
  for (const [vendorId, total] of Array.from(totals.entries())) {
    const vendor = vendorMap.get(vendorId)!;
    const link = links.find(item => item.vendorId === vendorId && item.projectId === projectId);
    let category = categoryMap.get(link?.categoryId ?? vendor.categoryId ?? "");
    if (!category && link?.category) {
      category = categories.find(item => item.name.toLowerCase() === link.category!.toLowerCase());
    }
    const visited = new Set<string>();
    while (category?.parentId && !visited.has(category.id)) {
      visited.add(category.id);
      const parent = categoryMap.get(category.parentId);
      if (!parent) break;
      category = parent;
    }
    const name = category?.name ?? link?.category ?? "Uncategorised";
    const key = name.toLowerCase();
    const group = groups.get(key) ?? {
      categoryName: name, totalPaid: 0, totalInvoiced: 0,
      totalAccountedCost: 0, vendorNames: [], missingInvoiceVendors: [],
    };
    group.totalPaid += total.paid;
    group.totalInvoiced += total.invoiced;
    // A payment settles an invoice; adding the two would count the same cost twice.
    group.totalAccountedCost += Math.max(total.paid, total.invoiced);
    group.vendorNames.push(vendor.name);
    if (total.paid > total.invoiced) {
      group.missingInvoiceVendors.push({
        vendorId, vendorName: vendor.name, paidAmount: total.paid / 100,
        invoicedAmount: total.invoiced / 100,
        uncoveredAmount: (total.paid - total.invoiced) / 100,
        invoiceCount: total.invoiceCount,
      });
    }
    groups.set(key, group);
  }
  const rows = Array.from(groups.values()).map(group => ({
    ...group,
    totalPaid: group.totalPaid / 100,
    totalInvoiced: group.totalInvoiced / 100,
    totalAccountedCost: group.totalAccountedCost / 100,
  }));
  return {
    paymentsByCategory: rows.map(({ totalInvoiced: _, ...row }) => row),
    invoicesByCategory: rows.filter(row => row.totalInvoiced > 0).map(row => ({
      categoryName: row.categoryName, totalInvoiced: row.totalInvoiced,
      vendorNames: row.vendorNames,
    })),
  };
}
