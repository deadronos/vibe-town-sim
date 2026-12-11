import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cell,
  changedCells,
  dirtySlots,
  FOLIAGE_SLOTS,
  foliageLayout,
  footprint,
  ranges,
} from "../src/view/invalidation.ts";

test("foliage slots keep stable indices and only changed cells invalidate them", () => {
  const layout = foliageLayout(7);
  assert.equal(layout.length, FOLIAGE_SLOTS);
  assert.deepEqual(layout, foliageLayout(7), "the same seed lays out the same slots");
  for (const slot of layout) assert.equal(slot.cell, cell(slot.x, slot.z));

  const before = footprint([], []);
  const after = footprint(
    [],
    [
      {
        points: [
          { x: -810, z: -720 },
          { x: -510, z: -720 },
        ],
      },
    ],
  );
  const changed = changedCells(before, after);
  assert.ok(changed.size > 1, "the road touches several cells");
  const dirty = dirtySlots(layout, changed);
  assert.ok(dirty.length > 0);
  assert.ok(dirty.length < FOLIAGE_SLOTS / 100, `dirty ${dirty.length} of ${FOLIAGE_SLOTS} slots`);
  for (const index of dirty) {
    assert.ok(layout[index].eligible);
    assert.ok(changed.has(layout[index].cell));
  }
  assert.deepEqual(
    dirty,
    [...dirty].sort((a, b) => a - b),
  );
  assert.equal(dirtySlots(layout, changedCells(after, after)).length, 0);
});

test("an edit on the far side of the region dirties no starter-area trees", () => {
  const layout = foliageLayout(7);
  const changed = changedCells(new Set(), footprint([{ x: 2_500, z: 2_500 }], []));
  assert.equal(dirtySlots(layout, changed).length, 0);
});

test("contiguous slot runs become exact buffer ranges", () => {
  assert.deepEqual(ranges([]), []);
  assert.deepEqual(ranges([3]), [{ start: 3, count: 1 }]);
  assert.deepEqual(ranges([3, 4, 5, 9, 10]), [
    { start: 3, count: 3 },
    { start: 9, count: 2 },
  ]);
  const indices = Array.from({ length: 400 }, (_, index) => index * 3);
  const covered = ranges(indices).flatMap(({ start, count }) =>
    Array.from({ length: count }, (_, offset) => start + offset),
  );
  assert.deepEqual(covered, indices);
});
