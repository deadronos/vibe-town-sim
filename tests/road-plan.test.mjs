import assert from "node:assert/strict";
import { test } from "node:test";
import { createCity, execute } from "../src/core/sim/city.ts";
import { planRoad } from "../src/core/sim/road-plan.ts";
import { createStore } from "../src/core/sim/store.ts";

const act = (city, command) => {
  const result = execute(city, command);
  assert.equal(result.ok, true, result.reason);
  return result;
};

function occupiedLot() {
  const city = createCity(7);
  act(city, {
    kind: "road",
    points: [
      { x: -800, z: -600 },
      { x: -600, z: -600 },
    ],
    road: "street",
  });
  act(city, { kind: "zone", roadId: city.roads.at(-1).id, zone: "homes", side: "both" });
  act(city, { kind: "facility", at: { x: -750, z: -600 }, service: "power" });
  act(city, { kind: "facility", at: { x: -700, z: -600 }, service: "water" });
  act(city, { kind: "facility", at: { x: -650, z: -600 }, service: "sewage" });
  act(city, { kind: "step", count: 120 });
  const lot = city.parcels.find((parcel) => parcel.built);
  assert.ok(lot, "expected a built lot");
  return { city, lot };
}

test("preview truncates a road at an occupied lot and reports the rejection", () => {
  const { city, lot } = occupiedLot();
  const points = [
    { x: lot.x - 100, z: lot.z },
    { x: lot.x + 100, z: lot.z },
  ];
  const plan = planRoad(city, points, "street", false);
  assert.ok(plan.points.length >= 2);
  assert.ok(plan.cost > 0 && plan.cost < plan.fullCost);
  assert.equal(plan.rejected[0].reason, "Occupied lot");
  assert.ok(plan.points.at(-1).x < lot.x - 10, "road stops before the lot");

  const result = act(city, { kind: "road", points, road: "street" });
  assert.deepEqual(result.road.points, plan.points);
  assert.equal(result.road.cost, plan.cost);
  assert.equal(result.road.rejected[0].reason, "Occupied lot");
  assert.ok(
    city.parcels.some((parcel) => parcel.id === lot.id),
    "the lot survives",
  );
});

test("a 4x-speed stroke spends only the affordable prefix and lists every rejection", () => {
  const store = createStore(7);
  assert.equal(store.dispatch({ kind: "step", count: 4 }).ok, true);
  store.city.cash = 500;
  const points = [
    { x: -810, z: -720 },
    { x: 2_000, z: -720 },
  ];
  const plan = planRoad(store.city, points, "street", false);
  assert.ok(plan.cost <= store.city.cash);
  assert.equal(plan.rejected[0].reason, "Insufficient construction funds");
  assert.ok(plan.rejected.length > 1);
  assert.ok(
    plan.rejected
      .slice(1)
      .every((rejection) => rejection.reason === "Road would not be contiguous"),
  );

  const result = store.dispatch({ kind: "road", points, road: "street" });
  assert.equal(result.ok, true);
  assert.equal(result.road.cost, plan.cost);
  assert.ok(store.city.cash >= 0);
  assert.deepEqual(result.road.rejected, plan.rejected);
});

test("preview and commit agree on a fully accepted stroke", () => {
  const city = createCity(7);
  const points = [
    { x: -810, z: -720 },
    { x: -510, z: -720 },
  ];
  const plan = planRoad(city, points, "street", false);
  assert.equal(plan.rejected.length, 0);
  assert.equal(plan.cost, plan.fullCost);
  const result = act(city, { kind: "road", points, road: "street" });
  assert.deepEqual(result.road.points, plan.points);
  assert.equal(result.road.cost, plan.cost);
});
