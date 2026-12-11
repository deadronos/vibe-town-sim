import assert from "node:assert/strict";
import { test } from "node:test";
import { createCity, execute, restore, snapshot } from "../src/core/sim/city.ts";
import { createStore } from "../src/core/sim/store.ts";

const street = (a, b) => ({
  kind: "road",
  road: "street",
  points: [
    { x: a, z: -300 },
    { x: b, z: -300 },
  ],
});

test("commands and ticks return results that name the state they changed", () => {
  const city = createCity(7);
  const road = execute(city, street(-400, -200));
  assert.equal(road.ok, true);
  assert.deepEqual(road.changes, ["roads", "cash", "economy"]);
  const tax = execute(city, { kind: "tax", rate: 12 });
  assert.deepEqual(tax.changes, ["tax"]);
  const step = execute(city, { kind: "step", count: 30 });
  assert.equal(step.ok, true);
  assert.ok(step.changes.includes("tick"));
  assert.ok(step.changes.includes("economy"));
  assert.ok(step.changes.includes("cash"));
  assert.equal(city.tick, 30);
  const failed = execute(city, { kind: "tax", rate: 99 });
  assert.equal(failed.ok, false);
  assert.ok(!("changes" in failed));
});

test("a successful build is undoable and names the reverted state", () => {
  const store = createStore(7);
  const before = snapshot(store.city);
  const built = store.dispatch(street(-400, -200));
  assert.equal(built.ok, true);
  assert.ok(built.changes.includes("roads"));
  assert.equal(store.city.roads.length, before.roads.length + 1);
  assert.equal(store.canUndo(), true);
  const undone = store.undo();
  assert.equal(undone.ok, true);
  assert.deepEqual(undone.changes, built.changes);
  assert.deepEqual(snapshot(store.city), before);
  assert.equal(store.canUndo(), false);
});

test("a failed edit leaves the undo history intact", () => {
  const store = createStore(7);
  store.dispatch(street(-400, -200));
  const failed = store.dispatch(street(0, 0));
  assert.equal(failed.ok, false);
  assert.equal(store.canUndo(), true);
  const undone = store.undo();
  assert.equal(undone.ok, true);
  assert.deepEqual(snapshot(store.city).roads, createCity(7).roads);
});

test("a monthly tick advances time and clears the undo history", () => {
  const store = createStore(7);
  store.dispatch(street(-400, -200));
  assert.equal(store.canUndo(), true);
  const step = store.dispatch({ kind: "step", count: 30 });
  assert.equal(step.ok, true);
  assert.equal(store.city.tick, 30);
  assert.equal(store.canUndo(), false);
  const undo = store.undo();
  assert.equal(undo.ok, false);
  assert.equal(undo.reason, "Undo window closed when the simulation advanced");
});

test("a version-1 save is rejected without disturbing the active city", () => {
  const city = createCity(7);
  const before = snapshot(city);
  assert.throws(() => restore({ version: 1 }), /Invalid regional checkpoint/);
  assert.deepEqual(snapshot(city), before);
});
