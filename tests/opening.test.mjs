import assert from "node:assert/strict";
import { test } from "node:test";
import { STARTING_GRANT, createCity, execute, snapshot, restore } from "../src/core/sim/city.ts";
import { SETTLEMENT_GRANT, openCity } from "../src/core/sim/openings.ts";
import { economicSummary } from "../src/core/sim/economy.ts";
import { regionSummary } from "../src/core/sim/region.ts";
import { openingProgress } from "../src/core/sim/progress.ts";

const Z = -760;
const at = (x, z) => ({ x, z });
const act = (city, command) => {
  const result = execute(city, command);
  assert.ok(result.ok, `${command.kind} failed: ${result.reason ?? ""}`);
};
const step = (city, days) => act(city, { kind: "step", count: days });
const road = (city, kind, points) => {
  act(city, { kind: "road", road: kind, points });
  return city.roads.at(-1).id;
};
const facilities = (city, z, entries) => {
  for (const [x, service] of entries) act(city, { kind: "facility", service, at: at(x, z) });
};

// The canonical guided route: highway to the map edge, gateway, one street,
// power + water + sewage, then apartments on both sides of the street.
function servicedStreet(city, z = Z) {
  const highway = road(city, "highway", [at(-1795, z), at(-1690, z)]);
  act(city, { kind: "gateway", roadId: highway });
  const street = road(city, "street", [at(-1690, z), at(-1180, z)]);
  facilities(city, z + 70, [
    [-1640, "power"],
    [-1590, "water"],
    [-1540, "sewage"],
  ]);
  return street;
}
const zone = (city, street) =>
  act(city, { kind: "zone", roadId: street, zone: "apartments", side: "both" });
const summary = (city) => economicSummary(city);
const milestone = (city, id) =>
  openingProgress(city).milestones.find((entry) => entry.id === id).done;

test("a settlement opening starts empty with one documented grant", () => {
  const city = openCity(7, "settlement");
  assert.equal(city.cash, SETTLEMENT_GRANT);
  assert.equal(city.grant, SETTLEMENT_GRANT);
  assert.equal(city.parcels.length, 0);
  assert.equal(city.facilities.length, 0);
  assert.equal(city.roads.length, 0);
  assert.equal(city.economy.receipts, 0);
  assert.equal(city.economy.expenses, 0);
  assert.equal(openingProgress(city).status, "running");

  assert.equal(openCity(7, "sandbox").cash, STARTING_GRANT);
  assert.equal(openCity(7).parcels.filter((parcel) => parcel.built).length, 82);
  assert.ok(summary(openCity(7)).residents > 1_000, "the populated openings stay populated");
});

test("a zero grant is a stalled boundary, not a broken city", () => {
  const city = createCity(7, 0);
  assert.equal(city.cash, 0);
  const progress = openingProgress(city);
  assert.equal(progress.status, "stalled");
  assert.equal(progress.credit, true);
  assert.ok(progress.recovery.length > 0);
  act(city, { kind: "refinance" });
  assert.equal(city.cash, 40_000);
  assert.equal(city.debt, 45_000);
});

test("an empty town earns nothing until homes are serviced", () => {
  const city = openCity(7, "settlement");
  servicedStreet(city);
  step(city, 400);

  assert.equal(city.economy.receipts ?? 0, 0);
  assert.equal(summary(city).residents, 0);
  assert.deepEqual(regionSummary(city).response, { garbage: 0, clinic: 0, fire: 0, school: 0 });
  assert.equal(city.cash, SETTLEMENT_GRANT - city.economy.expenses);
  assert.ok(city.cash < 12_000, "the grant is gone and the treasury is thin");
  assert.equal(openingProgress(city).credit, true);
});

test("the guided route opens two milestones and grows for twenty years", () => {
  const city = openCity(7, "settlement");
  const street = servicedStreet(city);
  zone(city, street);
  act(city, { kind: "tax", rate: 15 });
  step(city, 360);

  assert.ok(milestone(city, "region"));
  assert.ok(milestone(city, "block"));
  assert.equal(milestone(city, "capacity"), false);
  assert.equal(summary(city).residents, 782);
  assert.ok(city.cash > 12_000, "taxes from the first block refill the treasury");

  // One sewage plant serves 800 residents, so a second one is the next decision.
  act(city, { kind: "facility", service: "sewage", at: at(-1490, Z + 70) });
  step(city, 200);
  assert.equal(summary(city).residents, 884);
  assert.equal(regionSummary(city).utility.find((entry) => entry.service === "sewage").shortage, 0);
  assert.ok(milestone(city, "capacity"));

  step(city, 3600 - city.tick);
  assert.equal(summary(city).residents, 884);
  step(city, 7200 - city.tick);
  assert.equal(summary(city).residents, 884);
  assert.ok(city.cash > 200_000, `twenty years should compound: $${city.cash}`);
  assert.equal(openingProgress(city).status, "running");
});

test("a stalled opening recovers by taking the one loan and finishing the block", () => {
  const city = openCity(7, "settlement");
  road(city, "highway", [at(-1795, Z), at(-1690, Z)]);
  const highway = city.roads.at(-1).id;
  act(city, { kind: "gateway", roadId: highway });
  const street = road(city, "street", [at(-1690, Z), at(-1180, Z)]);
  act(city, { kind: "facility", service: "sewage", at: at(-1540, Z + 70) });
  zone(city, street);
  act(city, { kind: "tax", rate: 15 });
  act(city, { kind: "purchase", tile: "0,1" }); // all the grant is committed

  step(city, 300);
  const stalled = openingProgress(city);
  assert.ok(city.cash < 12_000);
  assert.equal(stalled.status, "stalled");
  assert.equal(stalled.cause, "no-housing");
  assert.equal(stalled.credit, true);

  act(city, { kind: "refinance" });
  act(city, { kind: "facility", service: "power", at: at(-1640, Z + 70) });
  act(city, { kind: "facility", service: "water", at: at(-1590, Z + 70) });
  step(city, 360);

  assert.equal(summary(city).residents, 782);
  assert.ok(milestone(city, "block"));
  assert.ok(city.debt > 0 && city.debt < 45_000, "the block's taxes repay the loan");
  assert.equal(openingProgress(city).status, "running");
  assert.equal(openingProgress(city).credit, false, "the loan is one-time");
});

test("a cut-off block recovers by taking the loan and joining the street to the gateway", () => {
  const city = openCity(7, "settlement");
  const highway = road(city, "highway", [at(-1795, Z), at(-1690, Z)]);
  act(city, { kind: "gateway", roadId: highway });
  const street = road(city, "street", [at(-1100, Z), at(-700, Z)]); // 590 m of gap
  facilities(city, Z + 70, [
    [-1050, "power"],
    [-1000, "water"],
    [-950, "sewage"],
  ]);
  zone(city, street);
  act(city, { kind: "tax", rate: 15 });
  step(city, 1_200);

  // Household savings keep the taxes flowing for a while, then the block is stuck.
  assert.equal(summary(city).outsideAccess, false);
  assert.equal(summary(city).residents, 680);
  assert.ok(city.cash < 0);
  const cutOff = openingProgress(city);
  assert.equal(cutOff.status, "stalled");
  assert.equal(cutOff.cause, "cut-off");
  assert.match(cutOff.message, /cannot reach work or the region/);
  assert.match(cutOff.recovery, /street/);

  act(city, { kind: "refinance" });
  road(city, "street", [at(-1690, Z), at(-1100, Z)]);
  step(city, 500);

  assert.equal(summary(city).outsideAccess, true);
  assert.ok(city.cash > 0, "the reconnected block earns again");
  assert.equal(openingProgress(city).status, "running");
});

test("a spent loan with no housing fails, and for the stated reason", () => {
  const city = openCity(7, "settlement");
  const highway = road(city, "highway", [at(-1795, Z), at(-1690, Z)]);
  act(city, { kind: "gateway", roadId: highway });
  road(city, "street", [at(-1690, Z), at(-1180, Z)]);
  facilities(city, Z + 70, [
    [-1640, "power"],
    [-1590, "water"],
    [-1540, "sewage"],
  ]);
  step(city, 400);
  assert.equal(city.economy.receipts, 0);
  assert.equal(openingProgress(city).status, "stalled");

  act(city, { kind: "refinance" });
  act(city, { kind: "purchase", tile: "0,1" }); // the loan buys land, not housing
  const failed = openingProgress(city);
  assert.equal(failed.status, "failed");
  assert.equal(failed.cause, "no-housing");
  assert.equal(failed.credit, false);
  assert.match(failed.message, /treasury is exhausted/);
  assert.match(failed.recovery, /ended/);

  // Nothing here can grow back: the state is honest, not a countdown.
  step(city, 720);
  assert.equal(openingProgress(city).status, "failed");
  assert.equal(summary(city).residents, 0);
  assert.ok(city.cash < 0);
});

test("saves written before the grant field still load", () => {
  const settlement = openCity(7, "settlement");
  const old = snapshot(openCity(7, "sandbox"));
  delete old.grant;
  const restored = restore(old);
  assert.equal(restored.grant, STARTING_GRANT);
  assert.equal(restored.cash, STARTING_GRANT);
  assert.equal(restore(snapshot(settlement)).grant, SETTLEMENT_GRANT);

  const forged = snapshot(settlement);
  forged.grant = 10;
  assert.throws(() => restore(forged), /Invalid city ledger balance/);
});
