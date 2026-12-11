import { openCity } from "../core/sim/openings.ts";
import { roadLength, segmentElevation } from "../core/network/roads.ts";
import { travelDays } from "../core/network/routes.ts";
import { distance, mix } from "../core/world/terrain.ts";
import { restore, snapshot, type Change } from "../core/sim/city.ts";
import { economicSummary } from "../core/sim/economy.ts";
import { regionSummary } from "../core/sim/region.ts";
import { suppliedParcels, zones } from "../core/sim/development.ts";
import { openingProgress } from "../core/sim/progress.ts";
import { createStore } from "../core/sim/store.ts";
import { PROTOCOL, type Reply, type Request } from "./protocol.ts";

const store = createStore(7);
let publishedBuildings = -1;
let publishedPoses: Float32Array | undefined;
let speed: 0 | 1 | 4 | 16 = 0;

function post(
  message:
    | Omit<Extract<Reply, { kind: "panel" }>, "version">
    | Omit<Extract<Reply, { kind: "scene" }>, "version">
    | Omit<Extract<Reply, { kind: "ack" }>, "version">
    | Omit<Extract<Reply, { kind: "checkpoint" }>, "version">
    | Omit<Extract<Reply, { kind: "selection" }>, "version">,
): void {
  self.postMessage({ ...message, version: PROTOCOL });
}

function publishPanel(): void {
  const { seed, tick, cash, revision, roads, land, parcels } = store.city;
  const buildings = parcels.filter((parcel) => parcel.built);
  const economy = economicSummary(store.city);
  post({
    kind: "panel",
    panel: {
      seed,
      tick,
      cash,
      revision,
      roadCount: roads.length,
      owned: land,
      houses: buildings.length,
      economy,
      region: regionSummary(store.city),
      debt: store.city.debt,
      refinancing: store.city.refinancing,
      progress: openingProgress(store.city, economy),
      canUndo: store.canUndo(),
      population: buildings.reduce((sum, parcel) => sum + zones[parcel.zone].residents, 0),
    },
  });
}

function publishScene(): void {
  const { seed, revision, roads, nodes, parcels, facilities } = store.city;
  post({
    kind: "scene",
    scene: {
      seed,
      revision,
      roads,
      nodes,
      parcels,
      facilities,
      stops: store.city.region.stops,
      lines: store.city.region.lines,
      supplied: [...suppliedParcels(store.city)],
    },
  });
  publishedBuildings = parcels.filter((parcel) => parcel.built).length;
}

// State areas that change the rendered geometry rather than only the HUD.
const sceneChanges = new Set<Change>(["roads", "parcels", "facilities", "stops", "lines"]);

function publish(changes?: readonly Change[]): void {
  const buildings = store.city.parcels.filter((parcel) => parcel.built).length;
  publishPanel();
  if (
    (changes && changes.some((change) => sceneChanges.has(change))) ||
    publishedBuildings !== buildings
  )
    publishScene();
  publishVehicles();
}

function publishAll(): void {
  publishPanel();
  publishScene();
  publishVehicles();
}

function publishVehicles(): void {
  const city = store.city;
  const roads = new Map(city.roads.map((road) => [road.id, road]));
  const vehicles = city.economy.trips.slice(0, 250);
  const poses = new Float32Array(vehicles.length * 7);
  for (const [index, trip] of vehicles.entries()) {
    const road = roads.get(trip.edges[trip.edge]);
    if (!road) continue;
    const edge = city.roads.find((segment) => segment.id === trip.edges[trip.edge + 1]);
    const reverse = edge ? edge.a === road.a || edge.b === road.a : false;
    const progress = trip.due
      ? Math.max(0.04, 1 - (trip.due - city.tick) / travelDays(road))
      : 0.02;
    let offset = roadLength(road.points) * (reverse ? 1 - progress : progress);
    for (let segment = 1; segment < road.points.length; segment++) {
      const a = road.points[segment - 1];
      const b = road.points[segment];
      const length = distance(a, b);
      if (offset <= length || segment === road.points.length - 1) {
        const t = Math.min(1, offset / length);
        const point = mix(a, b, t);
        const angle = Math.atan2(b.x - a.x, b.z - a.z);
        poses.set(
          [
            trip.id,
            point.x,
            segmentElevation(city.seed, road.points, segment, t, road.bridge),
            point.z,
            angle + (reverse ? Math.PI : 0),
            trip.mode !== "road" ? 2 : trip.kind === "commute" ? 0 : 1,
            trip.edges[trip.edge],
          ],
          index * 7,
        );
        break;
      }
      offset -= length;
    }
  }
  // Vehicle poses are only rebuilt from city state, so an unchanged payload
  // would restart interpolation and re-upload the instance buffer on the main
  // thread for nothing. Publishing is the shared entry point for ticks, edits
  // and speed changes, so the check belongs here.
  if (
    publishedPoses?.length === poses.length &&
    publishedPoses.every((value, index) => value === poses[index])
  )
    return;
  // Keep the array instead of transferring it: the next comparison needs it,
  // and structured clone copies it once on the way out.
  publishedPoses = poses;
  self.postMessage({ version: PROTOCOL, kind: "vehicles", poses });
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.version !== PROTOCOL) return;
  const { id } = data;
  if (data.kind === "checkpoint") {
    post({ kind: "checkpoint", id, checkpoint: snapshot(store.city) });
    return;
  }
  if (data.kind === "select") {
    const city = store.city;
    post({
      kind: "selection",
      id,
      firm: city.economy.firms[data.roadId],
      home: city.economy.households[data.roadId],
      traffic: city.economy.roadTraffic[data.roadId],
      entity: [...city.roads, ...city.parcels, ...city.facilities, ...city.region.stops].find(
        (item) => item.id === data.roadId,
      ),
    });
    return;
  }
  try {
    if (data.kind === "command") {
      const result = store.dispatch(data.command);
      post({ kind: "ack", id, result });
      if (result.ok) publish(result.changes);
      return;
    }
    if (data.kind === "undo") {
      const result = store.undo();
      post({ kind: "ack", id, result });
      if (result.ok) publishAll();
      return;
    }
    if (data.kind === "initialize") {
      if (!Number.isSafeInteger(data.seed)) throw new Error("Invalid map seed");
      store.replace(openCity(data.seed, data.opening));
    } else if (data.kind === "restore") {
      store.replace(restore(data.checkpoint));
    } else {
      if (![0, 1, 4, 16].includes(data.speed)) throw new Error("Invalid simulation speed");
      speed = data.speed;
    }
    post({ kind: "ack", id, result: { ok: true, revision: store.city.revision, changes: [] } });
    if (data.kind === "speed") publish();
    else publishAll();
  } catch (error) {
    post({
      kind: "ack",
      id,
      result: { ok: false, revision: store.city.revision, reason: (error as Error).message },
    });
  }
};

setInterval(() => {
  if (speed === 0) return;
  store.dispatch({ kind: "step", count: speed });
  publish();
}, 250);
