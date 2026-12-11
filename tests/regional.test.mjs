import assert from "node:assert/strict";
import { test } from "node:test";
import { createCity, execute, snapshot, restore } from "../src/core/sim/city.ts";
import { economicSummary } from "../src/core/sim/economy.ts";
import { regionSummary } from "../src/core/sim/region.ts";
import { landId, distance } from "../src/core/world/terrain.ts";
import { roadComponents } from "../src/core/network/roads.ts";
import { services } from "../src/core/sim/development.ts";
import { createOpening } from "../src/core/sim/openings.ts";

test("regional commands replay exactly across checkpoint boundaries", () => {
  const commands = [
    {
      kind: "road",
      points: [
        { x: -400, z: -300 },
        { x: -200, z: -300 },
      ],
      road: "street",
    },
    { kind: "step", count: 30 },
    {
      kind: "road",
      points: [
        { x: -200, z: -300 },
        { x: -200, z: -450 },
      ],
      road: "avenue",
    },
  ];
  const city = createCity(7);
  for (const command of commands) assert.equal(execute(city, command).ok, true);
  let replay = createCity(7);
  for (const command of commands) {
    assert.equal(execute(replay, command).ok, true);
    replay = restore(snapshot(replay));
  }
  assert.deepEqual(snapshot(replay), snapshot(city));
});

test("invalid gestures preserve funds, topology, and the world revision", () => {
  const city = createCity(7);
  const before = snapshot(city);
  assert.equal(
    execute(city, {
      kind: "road",
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 0 },
      ],
      road: "street",
    }).ok,
    false,
  );
  assert.deepEqual(snapshot(city), before);
  assert.throws(() => restore({ version: 1 }));
  assert.throws(() => restore({ ...before, cash: NaN }));
});

test("junction splits persist existing frontage addresses and utility-enabled growth", () => {
  const city = createCity(7);
  const act = (command) => assert.equal(execute(city, command).ok, true);
  act({
    kind: "road",
    points: [
      { x: -800, z: -600 },
      { x: -600, z: -590 },
      { x: -400, z: -600 },
    ],
    road: "street",
  });
  const road = city.roads.at(-1).id;
  act({ kind: "zone", roadId: road, zone: "homes", side: "both" });
  const addresses = city.parcels.map((parcel) => parcel.id);
  assert.ok(addresses.length > 3);
  act({
    kind: "road",
    points: [
      { x: -600, z: -800 },
      { x: -600, z: -450 },
    ],
    road: "street",
  });
  assert.equal(city.roads.length, 4);
  assert.deepEqual(
    city.parcels.map((parcel) => parcel.id),
    addresses,
  );
  for (const parcel of city.parcels)
    assert.ok(city.roads.some((segment) => segment.id === parcel.roadId));
  act({ kind: "facility", at: { x: -650, z: -590 }, service: "power" });
  act({ kind: "facility", at: { x: -600, z: -640 }, service: "water" });
  act({ kind: "facility", at: { x: -600, z: -680 }, service: "sewage" });
  act({ kind: "step", count: 120 });
  assert.ok(city.parcels.some((parcel) => parcel.built));
  act({ kind: "upgrade", roadId: road, road: "avenue" });
  assert.deepEqual(restore(snapshot(city)).parcels, city.parcels);
});

test("a road cut stops arrivals, rerouting restores sales, and inventory and cash reconcile", () => {
  const city = createCity(7);
  const act = (command) => {
    const reply = execute(city, command);
    assert.ok(reply.ok, JSON.stringify(reply));
  };
  const line = (a, b) => {
    act({
      kind: "road",
      points: [
        { x: a, z: -570 },
        { x: b, z: -570 },
      ],
      road: "street",
    });
    return city.roads.at(-1).id;
  };
  const west = line(-950, -750);
  const link = line(-750, -550);
  const east = line(-550, -350);
  act({ kind: "zone", roadId: west, zone: "industry", side: "left" });
  act({ kind: "zone", roadId: west, zone: "homes", side: "right" });
  act({ kind: "zone", roadId: east, zone: "shops", side: "left" });
  act({ kind: "zone", roadId: east, zone: "apartments", side: "right" });
  act({ kind: "facility", at: { x: -830, z: -460 }, service: "power" });
  act({ kind: "facility", at: { x: -800, z: -460 }, service: "water" });
  act({ kind: "facility", at: { x: -890, z: -460 }, service: "sewage" });
  act({ kind: "step", count: 210 });
  assert.ok(city.economy.consumed > 0);
  act({ kind: "demolish", id: link });
  act({ kind: "step", count: 30 });
  const disconnected = city.economy.consumed;
  assert.equal(
    city.economy.trips.some((trip) => trip.edges.includes(link)),
    false,
  );
  act({ kind: "step", count: 30 });
  assert.equal(city.economy.consumed, disconnected);
  for (const points of [
    [
      { x: -750, z: -570 },
      { x: -690, z: -680 },
    ],
    [
      { x: -690, z: -680 },
      { x: -560, z: -675 },
    ],
    [
      { x: -560, z: -675 },
      { x: -550, z: -570 },
    ],
  ]) {
    act({ kind: "road", points, road: "street" });
  }
  const reloaded = restore(snapshot(city));
  act({ kind: "step", count: 100 });
  execute(reloaded, { kind: "step", count: 100 });
  assert.deepEqual(snapshot(city), snapshot(reloaded));
  assert.ok(city.economy.consumed > disconnected);
  const firms = Object.values(city.economy.firms);
  assert.ok(firms.every((firm) => firm.inventory >= 0 && firm.staff <= firm.jobs));
  const cargo = city.economy.trips
    .filter((trip) => trip.kind === "shipment")
    .reduce((sum, trip) => sum + trip.quantity, 0);
  assert.equal(
    city.economy.produced + city.economy.imported,
    city.economy.consumed +
      city.economy.exported +
      city.economy.scrapped +
      cargo +
      firms.reduce((sum, firm) => sum + firm.inventory, 0),
  );
  assert.equal(city.cash, 280_000 + city.economy.receipts - city.economy.expenses);
});

test("river expansion adds service demand and a bus moves queued commuter cohorts", () => {
  const city = createCity(7);
  const act = (command) => {
    const reply = execute(city, command);
    assert.ok(reply.ok, JSON.stringify(reply));
  };
  const road = (points, bridge = false) => {
    act({ kind: "road", points, road: "avenue", bridge });
    return city.roads.at(-1).id;
  };
  act({ kind: "purchase", tile: "2,1" });
  const west = road([
    { x: -480, z: -570 },
    { x: -195, z: -570 },
  ]);
  road(
    [
      { x: -195, z: -570 },
      { x: 445, z: -570 },
    ],
    true,
  );
  const east = road([
    { x: 445, z: -570 },
    { x: 830, z: -570 },
  ]);
  act({ kind: "zone", roadId: west, zone: "towers", side: "both" });
  act({ kind: "zone", roadId: east, zone: "offices", side: "both" });
  act({ kind: "facility", at: { x: -400, z: -465 }, service: "power" });
  act({ kind: "facility", at: { x: -365, z: -465 }, service: "water" });
  act({ kind: "step", count: 90 });
  assert.equal(
    city.parcels.some((lot) => lot.built),
    false,
  );
  act({ kind: "facility", at: { x: -330, z: -465 }, service: "sewage" });
  act({ kind: "facility", at: { x: 730, z: -465 }, service: "sewage" });
  act({ kind: "facility", at: { x: 695, z: -465 }, service: "power" });
  act({ kind: "facility", at: { x: 660, z: -465 }, service: "water" });
  act({ kind: "facility", at: { x: 625, z: -465 }, service: "garbage" });
  act({ kind: "district", tile: "2,1", name: "East Bank", tax: 12, budget: 100 });
  act({ kind: "step", count: 90 });
  assert.ok(city.economy.commutes > 0);
  assert.ok(city.region.response.garbage > 0);
  const stops = [];
  for (const at of [
    { x: -325, z: -570 },
    { x: 620, z: -570 },
  ]) {
    act({ kind: "stop", at });
    stops.push(city.region.stops.at(-1).id);
  }
  act({ kind: "line", line: "bus", stops });
  act({ kind: "step", count: 90 });
  assert.ok(city.region.lines[0].riders > 0);
  assert.equal(city.region.districts["2,1"].name, "East Bank");
  assert.deepEqual(restore(snapshot(city)), city);
});

test("both populated openings replay for the first ten years and survive failed replacement", async () => {
  const { createOpening } = await import("../src/core/sim/openings.ts");
  for (const seed of [7, 31]) {
    const start = createOpening(seed);
    assert.ok(Object.keys(start.economy.households).length > 10);
    assert.ok(start.gateway);
    assert.ok(start.cash > 50_000);
    let replay = restore(snapshot(start));
    assert.throws(() =>
      restore({
        ...snapshot(replay),
        economy: { ...replay.economy, firms: { 1: { id: 1, money: 0, inventory: -9 } } },
      }),
    );
    for (let period = 0; period < 10; period++) {
      assert.equal(execute(replay, { kind: "step", count: 360 }).ok, true);
      replay = restore(snapshot(replay));
    }
    assert.equal(execute(start, { kind: "step", count: 3600 }).ok, true);
    assert.deepEqual(snapshot(replay), snapshot(start));
    assert.ok(replay.economy.receipts > 0);
    assert.ok(replay.economy.imported + replay.economy.exported > 0);
    assert.ok(replay.cash > 0, `Seed ${seed} ended at ${replay.cash}`);
  }
});

test("expensive public-works opening can recover without breaking the treasury or cargo ledger", async () => {
  const { createOpening } = await import("../src/core/sim/openings.ts");
  const city = createOpening(7);
  const act = (command) => {
    const reply = execute(city, command);
    assert.ok(reply.ok, JSON.stringify(reply));
  };
  for (const x of [-1100, -1040, -980, -920])
    act({ kind: "facility", at: { x, z: -630 }, service: "school" });
  const initialCash = city.cash;
  act({ kind: "step", count: 720 });
  assert.ok(city.cash < initialCash);
  assert.ok(city.cash < 12_000);
  act({ kind: "refinance" });
  assert.ok(city.cash > 0);
  const debt = city.debt;
  city.facilities
    .filter((facility) => facility.service === "school")
    .forEach((facility) => act({ kind: "demolish", id: facility.id }));
  act({ kind: "step", count: 360 });
  assert.ok(city.debt < debt);
  assert.equal(execute(city, { kind: "refinance" }).ok, false);
  assert.equal(city.cash, 280_000 + city.economy.receipts - city.economy.expenses);
  assert.equal(
    Object.values(city.economy.balances).reduce((sum, amount) => sum + amount, 0),
    0,
  );
  const cargo = city.economy.trips
    .filter((trip) => trip.kind === "shipment" || trip.kind === "export")
    .reduce((sum, trip) => sum + trip.quantity, 0);
  const stock = Object.values(city.economy.firms).reduce((sum, firm) => sum + firm.inventory, 0);
  assert.equal(
    city.economy.produced + city.economy.imported,
    city.economy.consumed + city.economy.exported + city.economy.scrapped + cargo + stock,
  );
});

test("overlapping carriageways are rejected without charging the city", () => {
  const city = createCity(7);
  const road = (a, b) => ({
    kind: "road",
    road: "avenue",
    points: [
      { x: a, z: -600 },
      { x: b, z: -600 },
    ],
  });
  assert.equal(execute(city, road(-800, -500)).ok, true);
  const before = snapshot(city);
  assert.equal(execute(city, road(-680, -350)).ok, false);
  assert.deepEqual(snapshot(city), before);
  assert.equal(execute(city, road(-500, -350)).ok, true);
});

test("utility shortages are reported per district and per utility, then recover", () => {
  const city = createCity(7);
  const act = (command) => {
    const reply = execute(city, command);
    assert.ok(reply.ok, JSON.stringify(command) + " -> " + reply.reason);
  };
  // Two districts: the west tile (1,1) and the adjacent north tile (1,0).
  act({ kind: "purchase", tile: "1,0" });
  const west = (() => {
    act({
      kind: "road",
      points: [
        { x: -800, z: -600 },
        { x: -400, z: -600 },
      ],
      road: "street",
    });
    return city.roads.at(-1).id;
  })();
  const north = (() => {
    act({
      kind: "road",
      points: [
        { x: -800, z: -2500 },
        { x: -400, z: -2500 },
      ],
      road: "street",
    });
    return city.roads.at(-1).id;
  })();
  act({ kind: "zone", roadId: west, zone: "homes", side: "both" });
  act({ kind: "zone", roadId: north, zone: "homes", side: "both" });
  const homes = city.parcels.filter((parcel) => parcel.zone === "homes");
  assert.ok(homes.length > 10);
  assert.ok(homes.some((parcel) => landId(parcel) === "1,1"));
  assert.ok(homes.some((parcel) => landId(parcel) === "1,0"));

  // West district has water + sewage but no power; north has power + sewage but no water.
  act({ kind: "facility", at: { x: -700, z: -700 }, service: "water" });
  act({ kind: "facility", at: { x: -660, z: -700 }, service: "sewage" });
  act({ kind: "facility", at: { x: -700, z: -2600 }, service: "power" });
  act({ kind: "facility", at: { x: -660, z: -2600 }, service: "sewage" });
  act({ kind: "step", count: 120 });

  const scarce = regionSummary(city);
  const westDistrict = scarce.districts.find((district) => district.tile === "1,1");
  const northDistrict = scarce.districts.find((district) => district.tile === "1,0");
  // Each district reports its own missing utility, not a shared ratio.
  assert.ok(westDistrict.shortage.power > 0, "west is short of power");
  assert.equal(westDistrict.shortage.water, 0);
  assert.equal(westDistrict.shortage.sewage, 0);
  assert.ok(northDistrict.shortage.water > 0, "north is short of water");
  assert.equal(northDistrict.shortage.power, 0);
  assert.equal(northDistrict.shortage.sewage, 0);
  // Nothing can develop while each district lacks a utility.
  assert.equal(city.parcels.filter((parcel) => parcel.built).length, 0);

  // Add the missing utility to each district and confirm both recover.
  act({ kind: "facility", at: { x: -620, z: -700 }, service: "power" });
  act({ kind: "facility", at: { x: -620, z: -2600 }, service: "water" });
  act({ kind: "step", count: 120 });
  const recovered = regionSummary(city);
  for (const district of recovered.districts) {
    assert.equal(district.shortage.power, 0);
    assert.equal(district.shortage.water, 0);
    assert.equal(district.shortage.sewage, 0);
  }
  assert.ok(city.parcels.filter((parcel) => parcel.built).length > 10);

  // A park only serves lots inside its catchment: the west district is covered, the north is not.
  act({ kind: "facility", at: { x: -600, z: -700 }, service: "park" });
  const covered = regionSummary(city);
  const park = city.facilities.find((facility) => facility.service === "park");
  assert.ok(covered.districts.find((district) => district.tile === "1,1").served > 0);
  assert.equal(covered.districts.find((district) => district.tile === "1,0").served, 0);
  assert.ok(
    homes
      .filter((parcel) => landId(parcel) === "1,0")
      .every((parcel) => distance(parcel, park) > 280),
  );

  // The park carries an operating cost, charged by the monthly upkeep cycle.
  const before = city.economy.expenses;
  act({ kind: "step", count: 30 });
  assert.ok(city.economy.expenses - before >= Math.floor((services.park.upkeep * 30 * 100) / 100));
});

function productiveCity() {
  const city = createCity(7);
  const act = (command) => {
    const reply = execute(city, command);
    assert.ok(reply.ok, JSON.stringify(command) + " -> " + reply.reason);
  };
  const line = (a, b) => {
    act({
      kind: "road",
      points: [
        { x: a, z: -570 },
        { x: b, z: -570 },
      ],
      road: "street",
    });
    return city.roads.at(-1).id;
  };
  const west = line(-950, -750);
  const link = line(-750, -550);
  const east = line(-550, -350);
  act({ kind: "zone", roadId: west, zone: "industry", side: "left" });
  act({ kind: "zone", roadId: west, zone: "homes", side: "right" });
  act({ kind: "zone", roadId: east, zone: "shops", side: "left" });
  act({ kind: "zone", roadId: east, zone: "apartments", side: "right" });
  for (const [x, z, service] of [
    [-830, -460, "power"],
    [-800, -460, "water"],
    [-890, -460, "sewage"],
    [-450, -460, "power"],
    [-420, -460, "water"],
    [-480, -460, "sewage"],
  ])
    act({ kind: "facility", at: { x, z }, service });
  return { city, act, link };
}

function stock(city, zone) {
  return Object.values(city.economy.firms)
    .filter((firm) => city.parcels.find((lot) => lot.id === firm.id)?.zone === zone)
    .reduce((sum, firm) => sum + firm.inventory, 0);
}

function assertGoodsConserved(city, label) {
  const cargo = city.economy.trips
    .filter((trip) => trip.kind === "shipment" || trip.kind === "export")
    .reduce((sum, trip) => sum + trip.quantity, 0);
  const inventory = Object.values(city.economy.firms).reduce(
    (sum, firm) => sum + firm.inventory,
    0,
  );
  assert.equal(
    city.economy.produced + city.economy.imported,
    city.economy.consumed + city.economy.exported + city.economy.scrapped + cargo + inventory,
    label,
  );
  assert.equal(
    Object.values(city.economy.balances).reduce((sum, amount) => sum + amount, 0),
    0,
    label,
  );
  assert.equal(city.cash, 280_000 + city.economy.receipts - city.economy.expenses, label);
}

test("producer to shop to household flow posts conserved wages, retail sales and taxes", () => {
  const { city, act } = productiveCity();
  act({ kind: "step", count: 150 });

  assert.ok(city.economy.produced > 0, "factories produced goods");
  assert.ok(city.economy.deliveries > 0, "freight delivered goods to shops");
  assert.ok(city.economy.consumed > 0, "households bought goods");
  assert.ok(city.economy.payroll > 0, "employers paid wages");

  const postings = (purpose) => city.economy.ledger.filter((entry) => entry.purpose === purpose);
  const wages = postings("Wages");
  const retail = postings("Goods retail");
  const householdTaxes = postings("Household taxes");
  const businessTaxes = postings("Business taxes");
  assert.ok(wages.length > 0, "wage entries are booked");
  assert.ok(retail.length > 0, "household spending entries are booked");
  assert.ok(householdTaxes.length > 0, "household tax entries are booked");
  assert.ok(businessTaxes.length > 0, "business tax entries are booked");
  // Wages are $4 per staffed worker and retail is $6 per unit, so entries stay exact.
  assert.ok(wages.every((entry) => entry.amount > 0 && entry.amount % 4 === 0));
  assert.ok(retail.every((entry) => entry.amount > 0 && entry.amount % 6 === 0));
  assert.ok(householdTaxes.every((entry) => entry.to === "city" && entry.amount > 0));
  assert.ok(businessTaxes.every((entry) => entry.to === "city" && entry.amount > 0));

  // Every household has a cash account and firms cannot pay wages they do not hold.
  assert.ok(Object.values(city.economy.households).every((home) => home.money >= 0));
  assert.ok(
    Object.values(city.economy.firms).every((firm) => firm.money >= 0 && firm.staff <= firm.jobs),
  );
  assertGoodsConserved(city, "after production and sales");
  assert.deepEqual(restore(snapshot(city)), city);
});

test("cutting the freight link drains shop shelves and a restored road refills them", () => {
  const { city, act, link } = productiveCity();
  act({ kind: "step", count: 180 });
  const supplied = city.economy.deliveries;
  const shelves = stock(city, "shops");
  const sales = city.economy.consumed;
  assert.ok(supplied > 0 && shelves > 0 && sales > 0);
  assertGoodsConserved(city, "before the cut");

  act({ kind: "demolish", id: link });
  act({ kind: "step", count: 120 });
  assert.equal(city.economy.deliveries, supplied, "no freight crosses the severed link");
  assert.ok(stock(city, "shops") < shelves, "shops sell down the stock they already hold");
  assert.ok(stock(city, "industry") > 0, "unsold output waits at the factory");
  assert.ok(city.economy.consumed >= sales);
  assertGoodsConserved(city, "while the link is cut");

  const drained = stock(city, "shops");
  const interrupted = city.economy.consumed;
  for (const points of [
    [
      { x: -750, z: -570 },
      { x: -690, z: -680 },
    ],
    [
      { x: -690, z: -680 },
      { x: -560, z: -675 },
    ],
    [
      { x: -560, z: -675 },
      { x: -550, z: -570 },
    ],
  ])
    act({ kind: "road", points, road: "street" });
  act({ kind: "step", count: 120 });
  assert.ok(city.economy.deliveries > supplied, "freight resumes after reconnection");
  assert.ok(stock(city, "shops") > drained, "shop shelves refill");
  assert.ok(city.economy.consumed > interrupted, "household spending recovers");
  assertGoodsConserved(city, "after reconnection");
  assert.deepEqual(restore(snapshot(city)), city);
});

test("shops without a factory log imports instead of creating stock", () => {
  const city = createCity(7);
  const act = (command) => {
    const reply = execute(city, command);
    assert.ok(reply.ok, JSON.stringify(command) + " -> " + reply.reason);
  };
  act({
    kind: "road",
    points: [
      { x: -1795, z: -600 },
      { x: -1400, z: -600 },
    ],
    road: "highway",
  });
  act({ kind: "gateway", roadId: city.roads.at(-1).id });
  act({
    kind: "road",
    points: [
      { x: -1400, z: -600 },
      { x: -900, z: -600 },
    ],
    road: "avenue",
  });
  const avenue = city.roads.at(-1).id;
  act({ kind: "zone", roadId: avenue, zone: "shops", side: "left" });
  act({ kind: "zone", roadId: avenue, zone: "homes", side: "right" });
  for (const [x, z, service] of [
    [-1300, -500, "power"],
    [-1270, -500, "water"],
    [-1240, -500, "sewage"],
  ])
    act({ kind: "facility", at: { x, z }, service });
  act({ kind: "step", count: 360 });

  assert.equal(city.economy.produced, 0, "no local factory exists");
  assert.ok(city.economy.imported > 0, "imports supply the shops");
  assert.ok(city.economy.consumed > 0, "imported goods reach households");
  assert.ok(city.economy.imported >= city.economy.consumed);
  assert.ok(city.economy.ledger.some((entry) => entry.purpose === "Goods imports"));
  assert.ok(city.economy.ledger.some((entry) => entry.purpose === "Import order"));
  assertGoodsConserved(city, "import-only supply");
  assert.deepEqual(restore(snapshot(city)), city);
});

test("demand and service diagnostics expose their numeric drivers", () => {
  const city = createOpening(7);
  const summary = economicSummary(city);
  for (const name of ["housing", "retail", "industry"]) {
    const drivers = summary.demandDrivers[name];
    assert.ok(drivers.length >= 4, `${name} lists its drivers`);
    assert.ok(
      drivers.some((term) => /\d/.test(term.label)),
      `${name} labels its drivers with their inputs`,
    );
    for (const term of drivers) {
      assert.ok(term.label.length > 0);
      assert.ok(Number.isFinite(term.points));
    }
    const total = drivers.reduce((sum, term) => sum + term.points, 0);
    assert.equal(summary.demand[name], Math.max(0, Math.min(100, Math.round(total))));
  }

  const region = regionSummary(city);
  const components = roadComponents(city);
  const connected = city.parcels.filter((parcel) => components.has(parcel.roadId)).length;
  for (const row of region.utility) {
    assert.equal(
      row.plants,
      city.facilities.filter((facility) => facility.service === row.service).length,
    );
    assert.equal(row.lots, connected);
    assert.ok(row.lots > 0);
    assert.ok(row.demand > 0);
  }
  const garbage = region.service.find((row) => row.service === "garbage");
  assert.equal(garbage.facilities, 1);
  assert.equal(garbage.capacity, services.garbage.capacity);
  for (const district of region.districts) {
    assert.equal(
      district.parks,
      city.facilities.filter(
        (facility) => facility.service === "park" && landId(facility) === district.tile,
      ).length,
    );
  }
});
