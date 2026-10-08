import { describe, expect, it } from "vitest";
import { paymentsForProject } from "../shared/vendorPaymentScope";

describe("payment summary project attribution", () => {
  const links = [
    { vendorId: "contractor", projectId: "shamrock" },
    { vendorId: "contractor", projectId: "delville" },
    { vendorId: "nursery", projectId: "delville" },
  ];
  const payments = [
    { id: "large", vendorId: "contractor", projectId: "delville", amount: 21800000 },
    { id: "historic", vendorId: "contractor", projectId: "shamrock", amount: 10344100 },
    { id: "plants", vendorId: "nursery", projectId: "delville", amount: 100000 },
  ];

  it("excludes Delville's ₹2,18,00,000 from Shamrock despite the shared vendor", () => {
    const result = paymentsForProject(payments, "shamrock", links);
    expect(result.map(p => p.id)).toEqual(["historic"]);
    expect(result.reduce((sum, p) => sum + p.amount, 0)).toBe(10344100);
  });

  it("retains Delville's two payments and ₹2,19,00,000 total", () => {
    const result = paymentsForProject(payments, "delville", links);
    expect(result.map(p => p.id)).toEqual(["large", "plants"]);
    expect(result.reduce((sum, p) => sum + p.amount, 0)).toBe(21900000);
    expect(payments).toHaveLength(3);
  });

  it("does not infer a legacy payment across multiple linked projects", () => {
    const legacy = [{ vendorId: "contractor", projectId: null }];
    expect(paymentsForProject(legacy, "shamrock", links)).toEqual([]);
    expect(paymentsForProject(legacy, "delville", links)).toEqual([]);
  });

  it("includes a legacy payment only in the vendor's sole project", () => {
    const legacy = [{ vendorId: "nursery", projectId: null }];
    expect(paymentsForProject(legacy, "delville", links)).toEqual(legacy);
    expect(paymentsForProject(legacy, "shamrock", links)).toEqual([]);
  });

  it("does not infer unlinked payments", () => {
    expect(paymentsForProject([{ vendorId: "unknown" }], "delville", links)).toEqual([]);
  });

  it("uses distinct links and ignores missing vendor IDs", () => {
    const legacy = [{ vendorId: "nursery", projectId: null }];
    expect(paymentsForProject(legacy, "delville", [
      ...links, links[2], { vendorId: null, projectId: "shamrock" },
    ])).toEqual(legacy);
  });

  it("honours explicit assignment even without a vendor-project link", () => {
    expect(paymentsForProject(payments, "delville", []).map(p => p.id)).toEqual(["large", "plants"]);
  });
});
