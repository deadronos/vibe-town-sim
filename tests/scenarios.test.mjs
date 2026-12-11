import assert from "node:assert/strict";
import test from "node:test";

// Twenty in-game years, driven only through the headless command layer, so the
// balance targets from issue #22 are checked on the same numbers a player sees.
// Retune a range here only when a scenario run shows the target itself moved.
const YEAR = 12;

async function load() {
  const scenarios = await import("../src/core/sim/scenarios.ts");
  const { restore, snapshot } = await import("../src/core/sim/city.ts");
  return { ...scenarios, restore, snapshot };
}

function at(run, month) {
  const point = run.points.find((entry) => entry.month === month);
  assert.ok(point, `${run.name} has no checkpoint at month ${month}`);
  return point;
}

test("tax rates bound the starter town over twenty years", async () => {
  const { replay, taxAndWait } = await load();
  const start = at(replay(taxAndWait(9)), 0);
  assert.equal(start.residents, 1480);

  // Two viable policies with distinct outcomes: the low rate keeps household
  // savings, the middle rate turns the same town into a bigger treasury.
  const low = replay(taxAndWait(9));
  const middle = replay(taxAndWait(15));
  assert.ok(at(low, 20 * YEAR).cash > 50_000, "9% should stay solvent");
  assert.ok(at(low, 20 * YEAR).cash < 150_000, "9% should not runaway");
  assert.ok(at(middle, 20 * YEAR).cash > 250_000, "15% should fund a reserve");
  assert.ok(at(middle, 20 * YEAR).cash < 450_000, "15% should not runaway");
  assert.ok(
    at(middle, 20 * YEAR).savings < at(low, 20 * YEAR).savings,
    "the higher rate must cost households savings",
  );
  assert.ok(at(low, 20 * YEAR).residents >= 1400);
  assert.ok(at(middle, 20 * YEAR).residents >= 1300);

  // Retention: past the break-even rate households leave faster than they arrive.
  const high = replay(taxAndWait(22));
  assert.ok(at(high, 5 * YEAR).residents < 480, "22% must shed households by year five");
  assert.ok(at(high, 20 * YEAR).residents < 300, "22% must not recover on its own");
  assert.ok(at(high, 20 * YEAR).cash < 0, "22% must end in deficit");
});

test("empty-town service growth keeps a serviced block solvent", async () => {
  const { replay, serviceGrowth } = await load();
  const run = replay(serviceGrowth());
  assert.ok(at(run, 1 * YEAR).residents > 700, "the opening block should be settled");
  assert.ok(at(run, 10 * YEAR).residents > 1500, "the second block should fill");
  assert.ok(at(run, 20 * YEAR).residents > 1500);
  assert.ok(at(run, 20 * YEAR).cash > 100_000, "growth should stay solvent");
  assert.ok(at(run, 20 * YEAR).coverage >= 90, "growth should keep services covered");
});

test("freight-first keeps a small town solvent on exports", async () => {
  const { replay, freightFirst } = await load();
  const run = replay(freightFirst());
  assert.ok(at(run, 20 * YEAR).exports > 100_000, "industry should trade with the region");
  assert.ok(at(run, 20 * YEAR).residents > 400);
  assert.ok(at(run, 20 * YEAR).cash > 50_000, "freight revenue must outweigh upkeep");
});

test("a service shock drops coverage and recovers without emptying the town", async () => {
  const { replay, serviceShock } = await load();
  const run = replay(serviceShock());
  assert.equal(at(run, 0).coverage, 100);
  assert.ok(at(run, 5 * YEAR + 1).coverage < 80, "a missing water works must show");
  assert.equal(at(run, 20 * YEAR).coverage, 100, "coverage must come back");
  assert.ok(at(run, 20 * YEAR).residents > 1300);
  assert.ok(at(run, 20 * YEAR).cash > 0);
});

test("relieving an overtaxed town restores it", async () => {
  const { replay, recovery } = await load();
  const run = replay(recovery());
  const start = at(run, 0);
  const trough = at(run, 8 * YEAR - 1);
  assert.ok(trough.residents < 300, "the crisis should empty most homes");
  assert.ok(at(run, 20 * YEAR).residents >= 0.9 * start.residents, "relief must refill the town");
  assert.ok(
    at(run, 20 * YEAR).cash > trough.cash,
    "relief must turn the budget around even if the reserve stays negative",
  );
});

test("a scenario replays to the same numbers and across a save boundary", async () => {
  const { replay, openPlan, point, act, taxAndWait, restore, snapshot } = await load();
  const plan = taxAndWait(15);
  assert.deepEqual(replay(plan), replay(plan));

  // Same run, but the city is saved and reloaded every year.
  let city = openPlan(plan);
  for (let month = 0; month <= plan.months; month++) {
    if (month === 0) act(city, { kind: "tax", rate: 15 });
    const receipts = city.economy.receipts;
    if (month > 0) act(city, { kind: "step", count: 30 });
    if (month % YEAR === 0) city = restore(snapshot(city));
    if (month === plan.months) {
      const expected = at(replay(plan), plan.months);
      assert.deepEqual(point(city, month, receipts), expected);
    }
  }
});
