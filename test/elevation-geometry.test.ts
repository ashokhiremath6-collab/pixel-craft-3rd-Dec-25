import { describe, expect, it } from "vitest";
import {
  clampArtworkCenterToWall,
  projectPoint,
  physicalArtworkQuad,
  aspectPreservingArtworkQuad,
  rectangleQuad,
  solveHomography,
  convertLength,
  type Quad,
} from "../client/src/lib/elevationGeometry";
import { parseDraftMetadata, reinterpretMeasurementUnit } from "../client/src/lib/elevationArtworkDraft";

describe("elevation geometry", () => {
  it("clamps a slightly inaccurate artwork centre inside the wall", () => {
    expect(clampArtworkCenterToWall({ x: 140, y: 90 }, 33, 43, 145, 99)).toEqual({
      x: 128.5,
      y: 77.5,
    });
  });

  it("rejects artwork that is genuinely larger than the wall", () => {
    expect(() => clampArtworkCenterToWall({ x: 50, y: 50 }, 146, 43, 145, 99))
      .toThrow(/exceed/);
  });

  it("maps all four calibration corners exactly", () => {
    const source: Quad = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const target: Quad = [
      { x: 20, y: 10 },
      { x: 180, y: 30 },
      { x: 150, y: 190 },
      { x: 40, y: 160 },
    ];
    const matrix = solveHomography(source, target);

    source.forEach((point, index) => {
      const mapped = projectPoint(matrix, point);
      expect(mapped.x).toBeCloseTo(target[index].x, 6);
      expect(mapped.y).toBeCloseTo(target[index].y, 6);
    });
  });

  it("preserves affine coordinates for a rectangular wall", () => {
    const source: Quad = rectangleQuad(0, 0, 100, 50);
    const target: Quad = rectangleQuad(10, 20, 200, 100);
    const mapped = projectPoint(
      solveHomography(source, target),
      { x: 25, y: 25 },
    );

    expect(mapped.x).toBeCloseTo(60, 8);
    expect(mapped.y).toBeCloseTo(70, 8);
  });

  it("rejects degenerate calibration points", () => {
    const line: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ];
    expect(() => solveHomography(line, line)).toThrow(/valid wall plane/);
  });

  it("normalizes artwork units and sizes its physical quad from its centre", () => {
    expect(convertLength(10, "in", "cm")).toBeCloseTo(25.4, 8);
    expect(convertLength(254, "cm", "in")).toBeCloseTo(100, 8);
    expect(physicalArtworkQuad({ x: 150, y: 100 }, 80, 40)).toEqual([
      { x: 110, y: 80 },
      { x: 190, y: 80 },
      { x: 190, y: 120 },
      { x: 110, y: 120 },
    ]);
  });

  it("preserves artwork proportions on an elevation with unequal axis scales", () => {
    const transform = solveHomography(
      rectangleQuad(0, 0, 145, 99),
      rectangleQuad(0, 0, 290, 99),
    );
    const quad = aspectPreservingArtworkQuad(transform, { x: 72.5, y: 49.5 }, 33, 43);
    const displayedWidth = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    const displayedHeight = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
    expect(displayedWidth / displayedHeight).toBeCloseTo(33 / 43, 8);
  });

  it("uses one elevation scale so different artwork heights compare accurately", () => {
    const transform = solveHomography(
      rectangleQuad(0, 0, 145, 99),
      [
        { x: 0, y: 0 },
        { x: 300, y: 10 },
        { x: 260, y: 120 },
        { x: 20, y: 100 },
      ],
    );
    const reference = { x: 72.5, y: 49.5 };
    const garima = aspectPreservingArtworkQuad(transform, { x: 45, y: 50 }, 39, 53, reference);
    const vipeksha = aspectPreservingArtworkQuad(transform, { x: 105, y: 50 }, 33, 43, reference);
    const garimaHeight = Math.hypot(garima[3].x - garima[0].x, garima[3].y - garima[0].y);
    const vipekshaHeight = Math.hypot(vipeksha[3].x - vipeksha[0].x, vipeksha[3].y - vipeksha[0].y);
    expect(vipekshaHeight / garimaHeight).toBeCloseTo(43 / 53, 8);
  });

  it("preserves artwork proportions in the composed room image", () => {
    const transform = solveHomography(
      rectangleQuad(0, 0, 145, 99),
      rectangleQuad(100, 50, 580, 198),
    );
    const quad = aspectPreservingArtworkQuad(transform, { x: 72.5, y: 49.5 }, 33, 43);
    const renderedWidth = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    const renderedHeight = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
    expect(renderedWidth / renderedHeight).toBeCloseTo(33 / 43, 8);
  });

  it("relabels measurements without changing user-entered numbers", () => {
    expect(reinterpretMeasurementUnit(145, "in")).toEqual({ value: 145, unit: "in" });
    expect(reinterpretMeasurementUnit(99, "cm")).toEqual({ value: 99, unit: "cm" });
  });

  it("parses valid lightweight draft metadata and rejects malformed storage", () => {
    const draft = {
      projectId: "project-1", wallWidth: 145, wallHeight: 99, wallUnit: "in" as const,
      elevationPoints: [], roomPoints: [], artworks: [], initialRoomInstructions: "Remove old artwork",
    };
    expect(parseDraftMetadata(JSON.stringify(draft))).toEqual(draft);
    expect(parseDraftMetadata("{bad json")).toBeNull();
    expect(parseDraftMetadata(JSON.stringify({ projectId: "missing arrays" }))).toBeNull();
  });

  it("restores older drafts without initial room instructions using an empty default", () => {
    const oldDraft = {
      projectId: "project-1", wallWidth: 145, wallHeight: 99, wallUnit: "in",
      elevationPoints: [], roomPoints: [], artworks: [],
    };
    expect(parseDraftMetadata(JSON.stringify(oldDraft))?.initialRoomInstructions).toBe("");
  });

  it("migrates the previous draft instruction field into initial room instructions", () => {
    const previousDraft = {
      projectId: "project-1", wallWidth: 145, wallHeight: 99, wallUnit: "in",
      elevationPoints: [], roomPoints: [], artworks: [], photorealInstructions: "Remove old frame",
    };
    expect(parseDraftMetadata(JSON.stringify(previousDraft))?.initialRoomInstructions).toBe("Remove old frame");
  });
});