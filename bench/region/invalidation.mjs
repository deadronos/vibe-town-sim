import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { denseCity } from "./fixture.mjs";

// Measures the cost of local edits that should not rebuild the world:
// repeated overlay toggles, one road stroke and one monthly tick.
// Run against a preview server (`PORT=4177 pnpm preview`) with
// REGIONAL_URL=http://127.0.0.1:4177. Use the same script on the base commit
// and the branch when comparing before/after.
//
// Headless Chromium renders WebGL2 through SwiftShader on machines without a
// GPU. Timings then describe driver-side work on a software rasteriser, not
// the accelerated frame budget. Buffer write bytes are measured at the WebGL
// API and are hardware independent.
const url = process.env.REGIONAL_URL ?? "http://127.0.0.1:4177";
const width = Number(process.env.REGIONAL_WIDTH ?? 1_280);
const height = Number(process.env.REGIONAL_HEIGHT ?? 720);
const toggles = Number(process.env.REGIONAL_TOGGLES ?? 12);
const percentile = (samples, p) => {
  const sorted = samples.slice().sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
};

const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.geometryWrites = 0;
    const geometryTarget = (target) => target === 0x8892 || target === 0x8893;
    const gl = WebGL2RenderingContext.prototype;
    for (const [method, argument] of [
      ["bufferData", 1],
      ["bufferSubData", 2],
    ]) {
      const original = gl[method];
      gl[method] = function (...args) {
        const source = args[argument];
        if (geometryTarget(args[0]) && source?.byteLength) {
          const element = source.BYTES_PER_ELEMENT ?? 1;
          const offset = args[3] ?? 0;
          const count = args[4];
          window.geometryWrites += count ? count * element : source.byteLength - offset * element;
        }
        return original.apply(this, args);
      };
    }
  });

  const open = async (query) => {
    await page.goto(`${url}/${query}`);
    await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);
    await page.waitForTimeout(1_000);
  };

  await open("?qa&seed=7");

  const overlay = await page.evaluate(async (count) => {
    const view = window.regionalQA.view;
    const samples = [];
    const writes = [];
    const uploads = [];
    const start = view.stats?.() ?? null;
    for (let i = 0; i < count; i++) {
      const before = view.measurements();
      window.geometryWrites = 0;
      const started = performance.now();
      view.layer(i % 2 ? "none" : "utilities");
      await new Promise((resolve) => {
        const tick = () =>
          view.measurements().frame > before.frame ? resolve() : requestAnimationFrame(tick);
        requestAnimationFrame(tick);
      });
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      samples.push(performance.now() - started);
      writes.push(window.geometryWrites);
      uploads.push(view.measurements().uploads - before.uploads);
    }
    return {
      samples,
      writes,
      uploads,
      stats: view.stats?.() ?? null,
      bytes: view.stats
        ? {
            static: view.stats().staticUploads - start.staticUploads,
            overlay: view.stats().overlayUploads - start.overlayUploads,
            shadowBakes: view.stats().shadowBakes - start.shadowBakes,
          }
        : null,
    };
  }, toggles);

  const road = await page.evaluate(async () => {
    const view = window.regionalQA.view;
    const before = view.measurements();
    window.geometryWrites = 0;
    const started = performance.now();
    const reply = await window.regionalQA.send({
      kind: "command",
      command: {
        kind: "road",
        road: "street",
        points: [
          { x: -950, z: -1780 },
          { x: -770, z: -1780 },
        ],
      },
    });
    if (!reply.result.ok) throw new Error(reply.result.reason);
    const acknowledged = performance.now() - started;
    await new Promise((resolve) => {
      const tick = () =>
        view.measurements().renderedRevision === reply.result.revision
          ? requestAnimationFrame(resolve)
          : requestAnimationFrame(tick);
      requestAnimationFrame(tick);
    });
    const after = view.measurements();
    const finish = view.stats?.() ?? null;
    const start = before.staticUploads === undefined ? null : before;
    return {
      inputToPresentMs: performance.now() - started,
      acknowledgedMs: acknowledged,
      geometryWrites: window.geometryWrites,
      uploads: after.uploads - before.uploads,
      stats: finish,
      bytes: finish
        ? {
            static: finish.staticUploads - start.staticUploads,
            overlay: finish.overlayUploads - start.overlayUploads,
            shadowBakes: finish.shadowBakes - start.shadowBakes,
            rebuilt: {
              roads: finish.rebuilt.roads - start.rebuilt.roads,
              lots: finish.rebuilt.lots - start.rebuilt.lots,
              foliage: finish.rebuilt.foliage - start.rebuilt.foliage,
            },
          }
        : null,
    };
  });

  // The dense fixture is fully built, so the monthly tick fixture adds a zoned
  // street where the next 30 simulated days raise two buildings.
  const tick = await page.evaluate(async (checkpoint) => {
    const restored = await window.regionalQA.send({ kind: "restore", checkpoint });
    if (!restored.result.ok) throw new Error(restored.result.reason);
    const present = (revision) =>
      new Promise((resolve) => {
        const view = window.regionalQA.view;
        const tick = () =>
          view.measurements().renderedRevision === revision
            ? resolve()
            : requestAnimationFrame(tick);
        requestAnimationFrame(tick);
      });
    await present(restored.result.revision);
    const created = [
      {
        kind: "road",
        road: "street",
        points: [
          { x: -360, z: -1100 },
          { x: -180, z: -1100 },
        ],
      },
    ];
    for (const command of created) {
      const result = await window.regionalQA.send({ kind: "command", command });
      if (!result.result.ok) throw new Error(result.result.reason);
    }
    const saved = await window.regionalQA.send({ kind: "checkpoint" });
    const roads = saved.checkpoint.roads;
    const zoned = await window.regionalQA.send({
      kind: "command",
      command: { kind: "zone", roadId: roads.at(-1).id, zone: "homes", side: "both" },
    });
    if (!zoned.result.ok) throw new Error(zoned.result.reason);
    await new Promise((resolve) => {
      const view = window.regionalQA.view;
      const tick = () =>
        view.measurements().renderedRevision === zoned.result.revision
          ? resolve()
          : requestAnimationFrame(tick);
      requestAnimationFrame(tick);
    });
    const before = window.regionalQA.view.measurements();
    window.geometryWrites = 0;
    const started = performance.now();
    const month = await window.regionalQA.send({
      kind: "command",
      command: { kind: "step", count: 30 },
    });
    if (!month.result.ok) throw new Error(month.result.reason);
    const acknowledged = performance.now() - started;
    await new Promise((resolve) => {
      const view = window.regionalQA.view;
      const tick = () =>
        view.measurements().renderedRevision === month.result.revision
          ? requestAnimationFrame(resolve)
          : requestAnimationFrame(tick);
      requestAnimationFrame(tick);
    });
    const after = window.regionalQA.view.measurements();
    const finish = window.regionalQA.view.stats?.() ?? null;
    return {
      changes: month.result.changes,
      inputToPresentMs: performance.now() - started,
      acknowledgedMs: acknowledged,
      geometryWrites: window.geometryWrites,
      uploads: after.uploads - before.uploads,
      stats: finish,
      bytes: finish
        ? {
            static: finish.staticUploads - before.staticUploads,
            overlay: finish.overlayUploads - before.overlayUploads,
            shadowBakes: finish.shadowBakes - before.shadowBakes,
            rebuilt: {
              roads: finish.rebuilt.roads - before.rebuilt.roads,
              lots: finish.rebuilt.lots - before.rebuilt.lots,
              foliage: finish.rebuilt.foliage - before.rebuilt.foliage,
            },
          }
        : null,
    };
  }, denseCity());

  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      viewport: `${width}x${height}`,
      overlayToggles: {
        samples: overlay.samples.length,
        p50Ms: percentile(overlay.samples, 0.5),
        p95Ms: percentile(overlay.samples, 0.95),
        maxMs: Math.max(...overlay.samples),
        geometryWriteBytes: overlay.writes,
        generatedUploadBytes: overlay.uploads,
        bytes: overlay.bytes,
        after: overlay.stats,
      },
      roadStroke: {
        inputToPresentMs: road.inputToPresentMs,
        acknowledgedMs: road.acknowledgedMs,
        geometryWrites: road.geometryWrites,
        generatedUploadBytes: road.uploads,
        bytes: road.bytes,
        after: road.stats,
      },
      monthlyTick: {
        changes: tick.changes,
        inputToPresentMs: tick.inputToPresentMs,
        acknowledgedMs: tick.acknowledgedMs,
        geometryWrites: tick.geometryWrites,
        generatedUploadBytes: tick.uploads,
        bytes: tick.bytes,
        after: tick.stats,
      },
    }),
  );
} finally {
  await browser.close();
}
