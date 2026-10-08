import type { ProjectFeatureKey } from "./projectFeatures";

export const DRAWING_TYPES = ["working", "concept", "permission"] as const;
export type DrawingType = typeof DRAWING_TYPES[number];

export function parseDrawingType(value: unknown): DrawingType | null {
  if (value === undefined) return "working";
  return typeof value === "string" && DRAWING_TYPES.includes(value as DrawingType)
    ? value as DrawingType : null;
}

export function drawingFeatureForType(type: string): ProjectFeatureKey {
  switch (type) {
    case "working": return "working_drawings";
    case "concept": return "concept_drawings";
    case "permission": return "permission_drawings";
    default: throw new Error("Unsupported drawing type");
  }
}

export const DRAWING_FEATURES = ["working_drawings", "concept_drawings", "permission_drawings"] as const;
