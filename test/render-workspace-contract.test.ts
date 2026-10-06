import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { measuredScene } from "./fixtures/renderFixtures";
import { renderManifestSchema, METRES_PER_UNIT, sceneVerificationErrors, measurementDistance, camerasEquivalent } from "../shared/renderWorkspace";

describe("dimension-preserving render contract", () => {
  it("uses physical metres and preserves known width and height", () => {
    const scene = measuredScene();
    expect(renderManifestSchema.parse(scene)).toEqual(scene);
    expect(measurementDistance(scene.measurements[0])).toBe(6);
    expect(measurementDistance(scene.measurements[1])).toBe(2.8);
    expect(sceneVerificationErrors(scene)).toEqual([]);
    expect(METRES_PER_UNIT.in * 100).toBeCloseTo(2.54);
  });
  it("rejects wrong dimensions rather than stretching geometry", () => {
    const scene = measuredScene(); scene.measurements[0].expectedMeters = 5;
    expect(sceneVerificationErrors(scene)[0]).toMatch(/does not match/);
    expect(scene.measurements[0].end).toEqual([6, 0, 0]);
    scene.unitsConfirmed = false;
    expect(sceneVerificationErrors(scene)).toContain("Confirm model units before exporting.");
    scene.measurements = [];
    expect(sceneVerificationErrors(scene)).toContain("Verify at least two known measurements.");
  });
  it("permits 20 distinct files and reused instances; rejects 21 distinct files and duplicate IDs", () => {
    const scene = measuredScene();
    scene.assets = Array.from({ length: 20 }, () => ({ id: randomUUID(), fileId: randomUUID(), name: "Furniture", kind: "model",
      units: "m", position: [1, 0, 2], rotation: [0, 90, 0], scale: 1, visible: true }));
    expect(renderManifestSchema.safeParse(scene).success).toBe(true);
    scene.assets.push({ ...scene.assets[0], id: randomUUID() });
    expect(renderManifestSchema.safeParse(scene).success).toBe(true);
    scene.assets.push({ ...scene.assets[0], id: randomUUID(), fileId: randomUUID() });
    expect(renderManifestSchema.safeParse(scene).success).toBe(false);
    scene.assets = [scene.assets[0], scene.assets[0]];
    expect(renderManifestSchema.safeParse(scene).success).toBe(false);
  });
  it("supports numeric ortho camera and rejects corrupt transforms", () => {
    const scene = measuredScene(); scene.camera.type = "orthographic"; scene.camera.orthoHeight = 4;
    expect(renderManifestSchema.safeParse(scene).success).toBe(true);
    scene.camera.position[0] = NaN;
    expect(renderManifestSchema.safeParse(scene).success).toBe(false);
  });
  it("does not turn camera synchronization round-off into an unsaved edit", () => {
    const original = measuredScene().camera;
    const same = structuredClone(original); same.position[0] += 1e-12;
    expect(camerasEquivalent(original, same)).toBe(true);
    same.aspect = 1.4;
    expect(camerasEquivalent(original, same)).toBe(false);
    same.aspect = original.aspect; same.position[0] += .001;
    expect(camerasEquivalent(original, same)).toBe(false);
  });
});
