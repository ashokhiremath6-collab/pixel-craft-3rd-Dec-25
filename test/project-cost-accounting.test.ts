import { describe, expect, it } from "vitest";
import { projectCostAccounting } from "../shared/projectCostAccounting";

describe("project cost recorded spending", () => {
  const vendors = [
    { id: "contractor", name: "Contractor", categoryId: "civil" },
    { id: "nursery", name: "Nursery", categoryId: "plants" },
    { id: "other", name: "Other Vendor", categoryId: null },
  ];
  const categories = [
    { id: "civil", name: "Civil", parentId: null },
    { id: "landscape", name: "Landscaping", parentId: null },
    { id: "plants", name: "Plants", parentId: "landscape" },
  ];
  const links = [
    { vendorId: "contractor", projectId: "shamrock" },
    { vendorId: "contractor", projectId: "delville" },
  ];
  const payments = [
    { id: "large", vendorId: "contractor", projectId: "delville", amount: "21800000", paymentReference: "UTR123456" },
    { id: "plants", vendorId: "nursery", projectId: "delville", amount: "100000", paymentReference: "PLANTS" },
  ];
  const calculate = (invoices: typeof payments = []) =>
    projectCostAccounting("delville", payments, invoices, vendors, categories, links);

  it("includes unquoted/unlinked payments with no invoice and alerts each vendor", () => {
    const result = calculate();
    expect(result.paymentsByCategory.reduce((sum, row) => sum + row.totalPaid, 0)).toBe(21900000);
    expect(result.paymentsByCategory.reduce((sum, row) => sum + row.totalAccountedCost, 0)).toBe(21900000);
    expect(result.paymentsByCategory.flatMap(row => row.missingInvoiceVendors)).toHaveLength(2);
    expect(result.invoicesByCategory).toEqual([]);
  });

  it("rolls child categories up so payments cannot disappear from the category table", () => {
    expect(calculate().paymentsByCategory.find(row => row.categoryName === "Landscaping")?.totalPaid).toBe(100000);
  });

  it("does not count a payment and its invoice twice, and removes fully covered alerts", () => {
    const result = calculate(payments.map(payment => ({ ...payment, id: `${payment.id}-invoice` })));
    expect(result.paymentsByCategory.reduce((sum, row) => sum + row.totalAccountedCost, 0)).toBe(21900000);
    expect(result.paymentsByCategory.flatMap(row => row.missingInvoiceVendors)).toEqual([]);
  });

  it("keeps the remainder alert for partial invoice coverage", () => {
    const result = calculate([{ ...payments[0], id: "partial", amount: "18000000" }]);
    expect(result.paymentsByCategory[0].missingInvoiceVendors[0].uncoveredAmount).toBe(3800000);
    expect(result.paymentsByCategory[0].missingInvoiceVendors[0].invoiceCount).toBe(1);
  });

  it("distinguishes a recorded zero-value invoice from no invoice", () => {
    const result = calculate([{ ...payments[0], id: "zero-invoice", amount: "0" }]);
    const reminders = result.paymentsByCategory.flatMap(row => row.missingInvoiceVendors);
    expect(reminders.find(vendor => vendor.vendorId === "contractor")?.invoiceCount).toBe(1);
    expect(reminders.find(vendor => vendor.vendorId === "nursery")?.invoiceCount).toBe(0);
  });

  it("does not count another project's invoices toward this project's reminders", () => {
    const result = calculate([{ ...payments[0], id: "other-project", projectId: "shamrock" }]);
    const reminder = result.paymentsByCategory.flatMap(row => row.missingInvoiceVendors)
      .find(vendor => vendor.vendorId === "contractor");
    expect(reminder).toMatchObject({ invoiceCount: 0, invoicedAmount: 0, uncoveredAmount: 21800000 });
  });

  it("does not let another vendor's invoice conceal missing invoices in the same category", () => {
    const result = projectCostAccounting("delville", payments, [
      { ...payments[0], vendorId: "other", id: "unrelated-invoice", amount: "21800000" },
    ], vendors.map(vendor => vendor.id === "other" ? { ...vendor, categoryId: "civil" } : vendor), categories, links);
    const civil = result.paymentsByCategory.find(row => row.categoryName === "Civil")!;
    expect(civil.totalAccountedCost).toBe(43600000);
    expect(civil.missingInvoiceVendors[0].vendorId).toBe("contractor");
  });

  it("retains separate legitimate equal-amount payments, deduplicating only bank references", () => {
    const result = projectCostAccounting("delville", [
      payments[1], { ...payments[1], id: "copy" },
      { ...payments[1], id: "second", paymentReference: "PLANTS-2" },
    ], [], vendors, categories, links);
    expect(result.paymentsByCategory[0].totalPaid).toBe(200000);
  });

  it("never includes Delville's payment in Shamrock", () => {
    expect(projectCostAccounting("shamrock", payments, [], vendors, categories, links).paymentsByCategory).toEqual([]);
  });

  it("retains an uncategorised vendor and invoice-only cost", () => {
    const result = projectCostAccounting("delville", [], [
      { ...payments[0], id: "invoice", vendorId: "other", amount: "1200.55" },
    ], vendors, categories, links);
    expect(result.paymentsByCategory[0]).toMatchObject({
      categoryName: "Uncategorised", totalPaid: 0, totalAccountedCost: 1200.55, missingInvoiceVendors: [],
    });
  });
});
