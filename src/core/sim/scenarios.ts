import { execute, type City, type Command } from "./city.ts";
import type { Service, Zone } from "./development.ts";
import { economicSummary } from "./economy.ts";
import { openCity, type OpeningKind } from "./openings.ts";

/**
 * Replayable balance scenarios: a documented opening, a setup layout, a script
 * of timed player commands and a monthly record of the numbers the balance
 * targets talk about. Everything goes through the headless command layer, so a
 * scenario is exactly what a player would see, minus the DOM.
 */
export interface ScenarioEvent {
  month: number;
  /**
   * Commands may depend on the running city, e.g. to point at a facility it
   * found; such a function may also run commands itself and return fewer.
   */
  commands: Command[] | ((city: City) => Command[]);
}

export interface ScenarioPlan {
  name: string;
  opening: OpeningKind;
  seed: number;
  /** Layout built before the clock starts, so events can refer to its roads. */
  setup?: (city: City) => void;
  /** In-game months to replay; the balance targets use twenty years (240). */
  months: number;
  events: ScenarioEvent[];
}

export interface ScenarioPoint {
  month: number;
  residents: number;
  /** Property and business tax collected during the month. */
  taxes: number;
  cash: number;
  savings: number;
  jobs: number;
  staff: number;
  /** Share of lots with every utility they need, in percent. */
  coverage: number;
  /** Built homes standing empty while they wait for a new household. */
  vacant: number;
  /** Goods shipped to the region so far, in units. */
  exports: number;
}

export interface ScenarioRun {
  name: string;
  seed: number;
  points: ScenarioPoint[];
}

const at = (x: number, z: number) => ({ x, z });

export function act(city: City, command: Command): number {
  const result = execute(city, command);
  if (!result.ok) throw new Error(`${command.kind} rejected: ${result.reason}`);
  return result.revision;
}

function road(city: City, kind: "street" | "highway", points: [number, number][]): number {
  act(city, { kind: "road", road: kind, points: points.map(([x, z]) => at(x, z)) });
  return roadId(city);
}

/** Id of the road the last command built. */
function roadId(city: City): number {
  const road = city.roads.at(-1);
  if (!road) throw new Error("No road was built");
  return road.id;
}

/** Highway to the map edge, a gateway, one serviced street, apartments both sides. */
export function guidedBlock(city: City, z = -760): number {
  const street = gatewayStreet(city, z);
  act(city, { kind: "zone", roadId: street, zone: "apartments", side: "both" });
  return street;
}

/** The city a plan starts from: the opening with its setup layout built. */
export function openPlan(plan: ScenarioPlan): City {
  const city = openCity(plan.seed, plan.opening);
  plan.setup?.(city);
  return city;
}

/** The numbers the balance targets talk about, at this instant. */
export function point(city: City, month: number, receipts: number): ScenarioPoint {
  const summary = economicSummary(city);
  return {
    month,
    residents: summary.residents,
    taxes: city.economy.receipts - receipts,
    cash: city.cash,
    savings: summary.savings,
    jobs: summary.jobs,
    staff: summary.staff,
    coverage: Math.round(
      (100 * (city.parcels.length - summary.outages)) / Math.max(1, city.parcels.length),
    ),
    vacant: city.parcels.filter((parcel) => parcel.vacant !== undefined).length,
    exports: city.economy.exported,
  };
}

export function replay(plan: ScenarioPlan): ScenarioRun {
  const city = openPlan(plan);
  const points: ScenarioPoint[] = [];
  for (let month = 0; month <= plan.months; month++) {
    for (const event of plan.events) {
      if (event.month !== month) continue;
      const commands = typeof event.commands === "function" ? event.commands(city) : event.commands;
      for (const command of commands) act(city, command);
    }
    const receipts = city.economy.receipts;
    if (month > 0) act(city, { kind: "step", count: 30 });
    points.push(point(city, month, receipts));
  }
  return { name: plan.name, seed: plan.seed, points };
}

/** Highway to the map edge, a gateway, one serviced street. */
export function gatewayStreet(city: City, z = -760): number {
  const highway = road(city, "highway", [
    [-1795, z],
    [-1690, z],
  ]);
  act(city, { kind: "gateway", roadId: highway });
  const street = road(city, "street", [
    [-1690, z],
    [-1180, z],
  ]);
  for (const [x, service] of [
    [-1640, "power"],
    [-1590, "water"],
    [-1540, "sewage"],
  ] as const)
    act(city, { kind: "facility", service, at: at(x, z + 70) });
  return street;
}

/** A serviced apartment street hung off the gateway spur, one block south. */
export function growStreet(city: City, z: number): void {
  act(city, {
    kind: "road",
    road: "street",
    points: [at(-1690, -760), at(-1690, z)],
  });
  act(city, {
    kind: "road",
    road: "street",
    points: [at(-1690, z), at(-1200, z)],
  });
  const street = roadId(city);
  for (const [index, service] of (["power", "water", "sewage"] as const).entries())
    act(city, { kind: "facility", service, at: at(-1640 + index * 50, z + 70) });
  act(city, { kind: "zone", roadId: street, zone: "apartments", side: "both" });
}

/** A street off the gateway spur, serviced, zoned on both sides. */
export function expansion(
  city: City,
  from: [number, number],
  to: [number, number],
  zone: Zone,
  side: "left" | "right" | "both",
  services: Service[] = [],
): number {
  act(city, { kind: "road", road: "street", points: [at(...from), at(...to)] });
  const id = roadId(city);
  for (const [index, service] of services.entries())
    act(city, {
      kind: "facility",
      service,
      at: at(from[0] + 50 + index * 50, from[1] + 70),
    });
  act(city, { kind: "zone", roadId: id, zone, side });
  return id;
}

/** Tax-and-wait on the starter town: no construction, one tax rate for twenty years. */
export function taxAndWait(rate = 15, seed = 7): ScenarioPlan {
  return {
    name: `tax-and-wait-${rate}`,
    opening: "populated",
    seed,
    months: 240,
    events: [{ month: 0, commands: [{ kind: "tax", rate }] }],
  };
}

/** Empty-town opening that spends its grant on services as the budget allows. */
export function serviceGrowth(seed = 7): ScenarioPlan {
  return {
    name: "service-growth",
    opening: "settlement",
    seed,
    months: 240,
    setup: (city) => {
      const street = gatewayStreet(city);
      act(city, { kind: "zone", roadId: street, zone: "apartments", side: "both" });
    },
    events: [
      { month: 0, commands: [{ kind: "tax", rate: 15 }] },
      {
        month: 60,
        commands: (city) => {
          growStreet(city, -880);
          return [];
        },
      },
      { month: 120, commands: [{ kind: "facility", service: "clinic", at: at(-1400, -810) }] },
      { month: 180, commands: [{ kind: "facility", service: "garbage", at: at(-1300, -810) }] },
    ],
  };
}

/**
 * Freight-first opening: industry faces the houses across one street, so the
 * town earns export money before it can afford a depot.
 */
export function freightFirst(seed = 7): ScenarioPlan {
  return {
    name: "freight-first",
    opening: "settlement",
    seed,
    months: 240,
    setup: (city) => {
      const street = gatewayStreet(city);
      act(city, { kind: "zone", roadId: street, zone: "apartments", side: "right" });
      act(city, { kind: "zone", roadId: street, zone: "industry", side: "left" });
    },
    events: [{ month: 0, commands: [{ kind: "tax", rate: 12 }] }],
  };
}

/** Service shock on a settled town: the water works fail, then are rebuilt. */
export function serviceShock(seed = 7): ScenarioPlan {
  return {
    name: "service-shock",
    opening: "populated",
    seed,
    months: 240,
    events: [
      { month: 0, commands: [{ kind: "tax", rate: 15 }] },
      {
        month: 60,
        commands: (city) => [
          {
            kind: "demolish",
            id: city.facilities.find((facility) => facility.service === "water")?.id ?? 0,
          },
        ],
      },
      { month: 96, commands: [{ kind: "facility", service: "water", at: at(-1500, -700) }] },
    ],
  };
}

/** The retention valve: overtax for eight years, then relieve the town. */
export function recovery(seed = 7): ScenarioPlan {
  return {
    name: "recovery",
    opening: "populated",
    seed,
    months: 240,
    events: [
      { month: 0, commands: [{ kind: "tax", rate: 22 }] },
      { month: 96, commands: [{ kind: "tax", rate: 15 }] },
    ],
  };
}
