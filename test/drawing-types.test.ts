import { describe, expect, it } from "vitest";
import { drawingFeatureForType, parseDrawingType } from "../shared/drawingTypes";
import { ALL_PROJECT_FEATURES, defaultProjectFeaturesForRole, isProjectFeatureKey } from "../shared/projectFeatures";

describe("drawing section types", () => {
  it("keeps permission drawings a distinct valid feature", () => {
    expect(isProjectFeatureKey("permission_drawings")).toBe(true);
    expect(ALL_PROJECT_FEATURES).toContain("permission_drawings");
    expect(defaultProjectFeaturesForRole("designer")).toContain("permission_drawings");
    expect(defaultProjectFeaturesForRole("project_manager")).toContain("permission_drawings");
    expect(drawingFeatureForType("permission")).toBe("permission_drawings");
    expect(drawingFeatureForType("working")).toBe("working_drawings");
    expect(drawingFeatureForType("concept")).toBe("concept_drawings");
  });
  it("rejects unsupported types instead of silently saving them as working drawings", () => {
    expect(parseDrawingType(undefined)).toBe("working");
    expect(parseDrawingType("permission")).toBe("permission");
    expect(parseDrawingType("typo")).toBeNull();
    expect(parseDrawingType(["permission"])).toBeNull();
    expect(() => drawingFeatureForType("typo")).toThrow();
  });
});
