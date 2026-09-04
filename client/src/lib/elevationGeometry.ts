export type Point = { x: number; y: number };
export type Quad = [Point, Point, Point, Point];

/** Solves the projective transform which maps four source points to four target points. */
export function solveHomography(source: Quad, target: Quad): number[] {
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = source[i];
    const { x: u, y: v } = target[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    if (Math.abs(a[col][col]) < 1e-10) throw new Error("Calibration points do not define a valid wall plane.");
    const divisor = a[col][col];
    for (let j = col; j < 9; j++) a[col][j] /= divisor;
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      for (let j = col; j < 9; j++) a[row][j] -= factor * a[col][j];
    }
  }
  return [...a.map(row => row[8]), 1];
}

export function projectPoint(matrix: number[], point: Point): Point {
  const denominator = matrix[6] * point.x + matrix[7] * point.y + matrix[8];
  if (Math.abs(denominator) < 1e-10) throw new Error("Point falls outside the calibrated wall plane.");
  return {
    x: (matrix[0] * point.x + matrix[1] * point.y + matrix[2]) / denominator,
    y: (matrix[3] * point.x + matrix[4] * point.y + matrix[5]) / denominator,
  };
}

export function rectangleQuad(x: number, y: number, width: number, height: number): Quad {
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

export type LengthUnit = "cm" | "in";

/** Convert a physical length while retaining its real-world size. */
export function convertLength(value: number, from: LengthUnit, to: LengthUnit): number {
  if (!Number.isFinite(value)) return NaN;
  if (from === to) return value;
  return from === "in" ? value * 2.54 : value / 2.54;
}

/** Returns an artwork quad in canonical wall coordinates from its centre and physical dimensions. */
export function physicalArtworkQuad(center: Point, width: number, height: number): Quad {
  return rectangleQuad(center.x - width / 2, center.y - height / 2, width, height);
}

/**
 * Projects an artwork onto a calibrated wall using one uniform local scale.
 * A general homography may stretch horizontal and vertical lengths differently
 * when the marked wall and entered wall dimensions have mismatched proportions.
 */
export function aspectPreservingArtworkQuad(
  canonicalToImage: number[],
  center: Point,
  width: number,
  height: number,
  scaleReference: Point = center,
): Quad {
  const projectedCenter = projectPoint(canonicalToImage, center);
  const projectedReference = projectPoint(canonicalToImage, scaleReference);
  const projectedReferenceX = projectPoint(canonicalToImage, { x: scaleReference.x + 1, y: scaleReference.y });
  const projectedReferenceY = projectPoint(canonicalToImage, { x: scaleReference.x, y: scaleReference.y + 1 });
  const projectedCenterX = projectPoint(canonicalToImage, { x: center.x + 1, y: center.y });
  const projectedCenterY = projectPoint(canonicalToImage, { x: center.x, y: center.y + 1 });
  const scaleXVector = { x: projectedReferenceX.x - projectedReference.x, y: projectedReferenceX.y - projectedReference.y };
  const scaleYVector = { x: projectedReferenceY.x - projectedReference.x, y: projectedReferenceY.y - projectedReference.y };
  const xVector = { x: projectedCenterX.x - projectedCenter.x, y: projectedCenterX.y - projectedCenter.y };
  const yVector = { x: projectedCenterY.x - projectedCenter.x, y: projectedCenterY.y - projectedCenter.y };
  const xScale = Math.hypot(xVector.x, xVector.y);
  const yScale = Math.hypot(yVector.x, yVector.y);
  const referenceXScale = Math.hypot(scaleXVector.x, scaleXVector.y);
  const referenceYScale = Math.hypot(scaleYVector.x, scaleYVector.y);
  if (xScale < 1e-10 || yScale < 1e-10 || referenceXScale < 1e-10 || referenceYScale < 1e-10) {
    throw new Error("Calibration does not define a usable elevation scale.");
  }
  const scale = Math.sqrt(referenceXScale * referenceYScale);
  const halfWidth = width * scale / 2;
  const halfHeight = height * scale / 2;
  const xAxis = { x: xVector.x / xScale, y: xVector.y / xScale };
  const yAxis = { x: yVector.x / yScale, y: yVector.y / yScale };
  const corner = (xSign: number, ySign: number): Point => ({
    x: projectedCenter.x + xSign * halfWidth * xAxis.x + ySign * halfHeight * yAxis.x,
    y: projectedCenter.y + xSign * halfWidth * xAxis.y + ySign * halfHeight * yAxis.y,
  });
  return [
    corner(-1, -1),
    corner(1, -1),
    corner(1, 1),
    corner(-1, 1),
  ];
}

export function quadFitsWithinWall(quad: Quad, wallWidth: number, wallHeight: number): boolean {
  return quad.every(point => point.x >= 0 && point.y >= 0 && point.x <= wallWidth && point.y <= wallHeight);
}

/** Keeps an artwork centre within the nearest valid position on the physical wall. */
export function clampArtworkCenterToWall(
  center: Point,
  artworkWidth: number,
  artworkHeight: number,
  wallWidth: number,
  wallHeight: number,
): Point {
  if (artworkWidth > wallWidth || artworkHeight > wallHeight) {
    throw new Error("Artwork dimensions exceed the physical wall dimensions.");
  }
  return {
    x: Math.min(Math.max(center.x, artworkWidth / 2), wallWidth - artworkWidth / 2),
    y: Math.min(Math.max(center.y, artworkHeight / 2), wallHeight - artworkHeight / 2),
  };
}
