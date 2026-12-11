import { hash, height, type Point } from "../core/world/terrain.ts";

// Foliage is laid out in fixed slots so an edit only rewrites the slots whose
// occupancy changed. Slots keep their index across updates, which lets the
// renderer upload just the affected instance ranges instead of the 3,200-slot
// buffers.
export const FOLIAGE_SLOTS = 3_200;

export interface FoliageSlot {
  x: number;
  z: number;
  y: number;
  size: number;
  cell: string;
  eligible: boolean;
}

export function cell(x: number, z: number): string {
  return `${Math.round(x / 21)},${Math.round(z / 21)}`;
}

export function foliageLayout(seed: number): FoliageSlot[] {
  const slots: FoliageSlot[] = [];
  for (let index = 0; index < FOLIAGE_SLOTS; index++) {
    const local = index < 2_400;
    const range = local ? 2_050 : 7_800;
    const x = hash(index * 5 + seed) * range - range / 2 - (local ? 520 : 0);
    const z = hash(index * 7 + seed + 1) * range - range / 2 - (local ? 670 : 0);
    const y = height(seed, { x, z });
    slots.push({
      x,
      z,
      y,
      size: 6 + hash(index * 11) * 11,
      cell: cell(x, z),
      eligible: y >= 4 && !(local && Math.sin(x / 85) * Math.sin(z / 93) < -0.25),
    });
  }
  return slots;
}

// Cells touched by a lot or by any point along a road. Foliage inside these
// cells is removed, so the same cells describe which slots an edit changes.
export function footprint(
  lots: readonly Point[],
  roads: readonly { points: Point[] }[],
): Set<string> {
  const cells = new Set<string>();
  for (const lot of lots) cells.add(cell(lot.x, lot.z));
  for (const road of roads) {
    for (let index = 1; index < road.points.length; index++) {
      const a = road.points[index - 1];
      const b = road.points[index];
      const pieces = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 10);
      for (let part = 0; part <= pieces; part++)
        cells.add(cell(a.x + ((b.x - a.x) * part) / pieces, a.z + ((b.z - a.z) * part) / pieces));
    }
  }
  return cells;
}

export function changedCells(
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
): Set<string> {
  const changed = new Set<string>();
  for (const id of next) if (!previous.has(id)) changed.add(id);
  for (const id of previous) if (!next.has(id)) changed.add(id);
  return changed;
}

export function dirtySlots(layout: readonly FoliageSlot[], changed: ReadonlySet<string>): number[] {
  const indices: number[] = [];
  for (let index = 0; index < layout.length; index++) {
    const slot = layout[index];
    if (slot.eligible && changed.has(slot.cell)) indices.push(index);
  }
  return indices;
}

export function ranges(indices: readonly number[]): Array<{ start: number; count: number }> {
  const result: Array<{ start: number; count: number }> = [];
  for (const index of indices) {
    const previous = result.at(-1);
    if (previous && index === previous.start + previous.count) previous.count++;
    else result.push({ start: index, count: 1 });
  }
  return result;
}
