import { suppliedParcels, zones } from "./development.ts";
import { economicSummary, FIRM_CAPITAL, HOUSEHOLD_CAPITAL } from "./economy.ts";
import type { City } from "./city.ts";

/** A single sewage plant serves this many residents; the second milestone needs a second one. */
export const SECOND_WAVE = 800;

export interface Milestone {
  id: string;
  title: string;
  hint: string;
  done: boolean;
}

export type OpeningStatus = "running" | "stalled" | "failed";
export type FailureCause = "no-housing" | "cut-off";

export interface Progress {
  /** External grant the city opened with. */
  grant: number;
  status: OpeningStatus;
  /** Set once the opening can no longer recover on its own. */
  cause?: FailureCause;
  /** Whether the one recovery loan is still available. */
  credit: boolean;
  message: string;
  recovery: string;
  milestones: Milestone[];
}

const LOAN_THRESHOLD = 12_000;
const SERVICED_BLOCK = 32_000;

/**
 * The opening's state, derived only from the city. It answers one question a
 * player cannot answer from the cash counter: can this town still pay for its
 * next step, and if not, which decision gets it there?
 */
export function openingProgress(city: City, stats = economicSummary(city)): Progress {
  const supplied = suppliedParcels(city);
  const servicedHomes = city.parcels.filter(
    (parcel) => parcel.built && supplied.has(parcel.id) && zones[parcel.zone].residents > 0,
  ).length;
  const growth = city.parcels.some((parcel) => !parcel.built && supplied.has(parcel.id));
  const earning = stats.residents > 0 && (stats.reachableJobs > 0 || stats.outsideAccess);
  const cutOff = stats.residents > 0 && stats.reachableJobs === 0 && !stats.outsideAccess;
  const credit = !city.refinancing;
  const thin = city.cash <= LOAN_THRESHOLD;
  const doomed = !growth && !earning;

  const milestones: Milestone[] = [
    {
      id: "region",
      title: "Link the town to the region",
      hint: "Draw a highway from the west or south map edge and mark it as the regional gateway.",
      done: city.gateway > 0,
    },
    {
      id: "block",
      title: "Open the first serviced block",
      hint: `Zone homes on a street, then place power, water and sewage within 130 m of it. One serviced block costs about $${SERVICED_BLOCK.toLocaleString()}.`,
      done: servicedHomes > 0,
    },
    {
      id: "capacity",
      title: "Grow past the first capacity limit",
      hint: `One sewage plant serves ${SECOND_WAVE} residents. Add a second plant before you re-zone past that limit.`,
      done: stats.residents >= SECOND_WAVE && stats.outages === 0,
    },
  ];
  const base = { grant: city.grant, credit, milestones };
  const cause: FailureCause = cutOff ? "cut-off" : "no-housing";

  if (doomed && !credit && thin)
    return {
      ...base,
      status: "failed",
      cause,
      message: cutOff
        ? "Homes are built, but no resident can reach a job or the regional gateway, so nothing is earned to tax."
        : "The treasury is exhausted and no serviced housing was ever opened.",
      recovery:
        "This opening has ended: the one recovery loan is spent and nothing here can earn. Start a new settlement; this city stays playable as a sandbox.",
    };

  if (!thin)
    return {
      ...base,
      status: "running",
      message: `Opening in progress with $${city.cash.toLocaleString()} in the treasury.`,
      recovery: "",
    };

  let message = "The treasury is below the cost of the next step.";
  let recovery =
    "Take the $40,000 recovery loan to expand, or raise taxes and let the monthly cycle arrive.";
  if (!credit)
    recovery = "Raise taxes or demolish unneeded facilities; the one recovery loan is spent.";
  if (!servicedHomes) {
    message = `No serviced block can open: the next one costs about $${SERVICED_BLOCK.toLocaleString()}.`;
    if (credit)
      recovery =
        "Take the $40,000 recovery loan, then finish the serviced block (power, water and sewage).";
  }
  if (cutOff) {
    message = "Homes cannot reach work or the region, so they earn nothing to tax.";
    if (credit)
      recovery =
        "Take the $40,000 recovery loan and build one street joining the housing block to the regional gateway.";
  }
  return { ...base, status: "stalled", cause: doomed ? cause : undefined, message, recovery };
}

/** The documented external capital behind an opening, for the objectives panel. */
export const EXTERNAL_CAPITAL = {
  household: HOUSEHOLD_CAPITAL,
  firm: FIRM_CAPITAL,
} as const;
