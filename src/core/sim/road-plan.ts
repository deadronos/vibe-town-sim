import {
  BRIDGE_COST,
  roadConflict,
  roadLength,
  segmentElevation,
  snap,
  streets,
  type Node,
  type Road,
  type RoadClass,
} from "../network/roads.ts";
import { contains, distance, height, landId, mix, type Point } from "../world/terrain.ts";
import { zones, type Facility, type Parcel } from "./development.ts";

export interface RoadSite {
  seed: number;
  cash: number;
  land: string[];
  nodes: Node[];
  roads: Road[];
  parcels: Parcel[];
  facilities: Facility[];
}

export interface RoadRejection {
  tile: string;
  at: Point;
  reason: string;
}

export interface RoadBuild {
  points: Point[];
  cost: number;
  rejected: RoadRejection[];
}

export interface RoadPlan extends RoadBuild {
  /** Length of the accepted prefix; the preview draws exactly this geometry. */
  length: number;
  /** What the whole gesture would cost if every tile were accepted. */
  fullLength: number;
  fullCost: number;
  grade: number;
  error?: string;
}

const DISCONTIGUOUS = "Road would not be contiguous";

/**
 * Plans a road stroke as the longest contiguous, legal and affordable prefix.
 * Hover previews and command execution both call this, so displayed geometry,
 * cost and rejections are exactly what a commit builds. Tiles beyond the first
 * rejection are reported as non-contiguous rather than silently dropped.
 */
export function planRoad(
  site: RoadSite,
  rawPoints: Point[],
  kind: RoadClass,
  bridge: boolean,
): RoadPlan {
  const empty = (error: string): RoadPlan => ({
    points: [],
    length: 0,
    cost: 0,
    fullLength: 0,
    fullCost: 0,
    grade: 0,
    rejected: [],
    error,
  });
  if (
    !Array.isArray(rawPoints) ||
    rawPoints.length < 2 ||
    rawPoints.length > 100 ||
    !rawPoints.every(validPoint) ||
    !Object.hasOwn(streets, kind)
  )
    return empty("Invalid road gesture");
  const points = rawPoints.map((point, index) =>
    index === 0 || index === rawPoints.length - 1
      ? snap({ nodes: site.nodes, roads: site.roads, nextId: 0 }, point)
      : point,
  );
  const fullLength = roadLength(points);
  if (
    fullLength < 18 ||
    fullLength > 3_000 ||
    points.some((point, index) => index > 0 && distance(point, points[index - 1]) < 1)
  )
    return empty("Road must span 18 to 3,000 m");
  if (distance(points[0], points.at(-1)!) < 1) return empty("Road endpoints must differ");

  const unit = streets[kind].cost + (bridge ? BRIDGE_COST : 0);
  const accepted: Point[] = [points[0]];
  const rejected = new Map<string, RoadRejection>();
  let acceptedLength = 0;
  let grade = 0;
  let blocked: string | undefined;

  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1];
    const end = points[i];
    const samples = Math.max(1, Math.ceil(distance(start, end) / 12));
    let segment: Point | undefined;
    for (let j = 1; j <= samples; j++) {
      const previous = mix(start, end, (j - 1) / samples);
      const point = mix(start, end, j / samples);
      const step = distance(previous, point);
      grade = Math.max(
        grade,
        Math.abs(
          segmentElevation(site.seed, points, i, j / samples, bridge) -
            segmentElevation(site.seed, points, i, (j - 1) / samples, bridge),
        ) / step,
      );
      let local: string | undefined;
      if (!blocked) {
        local =
          siteReason(site, previous, point, kind, bridge, accepted) ??
          (grade > 0.19 ? "Road grade exceeds 19%" : undefined);
        if (!local && Math.round((acceptedLength + step) * unit) > site.cash)
          local = "Insufficient construction funds";
        if (!local) {
          acceptedLength += step;
          segment = point;
          continue;
        }
        blocked = local;
      }
      const tile = landId(point);
      if (!rejected.has(tile))
        rejected.set(tile, { tile, at: point, reason: local ?? DISCONTIGUOUS });
    }
    if (segment) accepted.push(segment);
  }

  const length = roadLength(accepted);
  if (accepted.length < 2 || length < 18) {
    const first = [...rejected.values()][0]?.reason;
    return {
      ...empty(first ?? "Road must span 18 to 3,000 m"),
      grade,
      fullLength,
      fullCost: Math.round(fullLength * unit),
    };
  }
  return {
    points: accepted,
    length,
    cost: Math.round(length * unit),
    fullLength,
    fullCost: Math.round(fullLength * unit),
    grade,
    rejected: [...rejected.values()],
  };
}

function validPoint(point: unknown): point is Point {
  if (!point || typeof point !== "object") return false;
  const value = point as Point;
  return Number.isFinite(value.x) && Number.isFinite(value.z) && contains(value);
}

function siteReason(
  site: RoadSite,
  previous: Point,
  point: Point,
  kind: RoadClass,
  bridge: boolean,
  accepted: Point[],
): string | undefined {
  if (!site.land.includes(landId(point)) || !site.land.includes(landId(previous)))
    return "Purchase this land first";
  if (!bridge && (height(site.seed, point) < 1 || height(site.seed, previous) < 1))
    return "A bridge is required over water";
  const half = streets[kind].width / 2;
  for (const parcel of site.parcels) {
    if (!parcel.built) continue;
    const gap = distance(parcel, closest(parcel, previous, point));
    if (gap < half + zones[parcel.zone].size / 2) return "Occupied lot";
  }
  for (const facility of site.facilities) {
    const gap = distance(facility, closest(facility, previous, point));
    if (gap < half + 7) return "Facility in the way";
  }
  const existing = roadConflict([previous, point], site.roads);
  if (existing) return existing;
  return roadConflict([...accepted, point], []);
}

function closest(point: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const part = ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1);
  return mix(a, b, Math.max(0, Math.min(1, part)));
}
