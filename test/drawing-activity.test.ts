import { describe, expect, it } from "vitest";
import { drawingActivityDestination } from "../client/src/lib/drawingActivity";

describe("dashboard drawing destinations", () => {
  it("keeps permission drawing activity separate from working drawings", () => {
    expect(drawingActivityDestination("project", { drawingType: "permission", drawingId: "drawing" }))
      .toEqual({ label: "Permission Drawing", path: "/permission-drawings?projectId=project&drawingId=drawing" });
  });
  it("opens Little Gibbs concept uploads in Concept Drawings", () => {
    expect(drawingActivityDestination("little-gibbs", { drawingType: "concept", drawingId: "elevation" }))
      .toEqual({ label: "Concept Drawing", path: "/concept-drawings?projectId=little-gibbs&drawingId=elevation" });
  });
  it("keeps working and legacy uploads in Working Drawings", () => {
    expect(drawingActivityDestination("project", { drawingId: "drawing" }).path)
      .toBe("/working-drawings?projectId=project&drawingId=drawing");
    expect(drawingActivityDestination("project", { drawingType: "working", moodboardId: "legacy" }).path)
      .toBe("/working-drawings?projectId=project&drawingId=legacy");
  });
  it("opens the correct section without a drawing or project", () => {
    expect(drawingActivityDestination("project", { drawingType: "concept" }).path)
      .toBe("/concept-drawings?projectId=project");
    expect(drawingActivityDestination(null, { drawingType: "concept" }).path)
      .toBe("/concept-drawings");
  });
});