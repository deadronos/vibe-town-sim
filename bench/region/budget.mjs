import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { denseCity } from "./fixture.mjs";

// Issue #16 frame-budget record. One run prints one JSON line per
// (map, workload) cell with the build, browser, renderer, viewport, DPR,
// p50/p95 frame interval and the geometry bytes uploaded during the sample.
//
//   PORT=4177 pnpm preview            # production build in another terminal
//   node bench/region/budget.mjs
//   REGIONAL_GPU=1 node bench/region/budget.mjs   # accelerated Metal/ANGLE run
//
// Without REGIONAL_GPU the bundled Chromium renders through SwiftShader: the
// frame intervals then describe software rasterisation, not an accelerated
// frame budget. The upload byte counts come from the WebGL API and are
// hardware independent.
const url = process.env.REGIONAL_URL ?? "http://127.0.0.1:4177";
const width = Number(process.env.REGIONAL_WIDTH ?? 1_280);
const height = Number(process.env.REGIONAL_HEIGHT ?? 720);
const dpr = Number(process.env.REGIONAL_DPR ?? 1);
const interval = Number(process.env.REGIONAL_SAMPLE_MS ?? 4_000);
const accelerated = process.env.REGIONAL_GPU === "1";
const build = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
const percentile = (samples, p) => {
  const sorted = samples.slice().sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
};

const browser = await chromium.launch({
  channel: accelerated ? "chrome" : undefined,
  args: accelerated
    ? ["--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=metal"]
    : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.geometryWrites = 0;
    const target = (value) => value === 0x8892 || value === 0x8893;
    const gl = WebGL2RenderingContext.prototype;
    for (const [method, argument] of [
      ["bufferData", 1],
      ["bufferSubData", 2],
    ]) {
      const original = gl[method];
      gl[method] = function (...args) {
        const source = args[argument];
        if (target(args[0]) && source?.byteLength) {
          const element = source.BYTES_PER_ELEMENT ?? 1;
          const count = args[4];
          window.geometryWrites += count ? count * element : source.byteLength;
        }
        return original.apply(this, args);
      };
    }
  });

  // Resets frame samples and upload counters without moving live vehicles.
  const reset = (route = "overview", paused = true) =>
    page.evaluate(
      ({ route, paused }) => {
        window.geometryWrites = 0;
        window.regionalQA.view.benchmark(route, paused);
      },
      { route, paused },
    );

  const wait = (ms) => page.waitForTimeout(ms);

  // Dense frames take a second on software rasterisation, so give the window
  // time to collect enough intervals for a percentile.
  const settle = async () => {
    for (let waited = 0; waited < 15_000; waited += 500) {
      const count = await page.evaluate(() => window.regionalQA.view.measurements().samples.length);
      if (count >= 8) return;
      await wait(500);
    }
  };

  const record = async (map, workload, extra = {}) => {
    const result = await page.evaluate(() => ({
      ...window.regionalQA.view.measurements(),
      writes: window.geometryWrites,
      dpr: devicePixelRatio,
      viewport: `${innerWidth}x${innerHeight}`,
    }));
    assert.ok(result.samples.length > 4, JSON.stringify({ map, workload, result }));
    console.log(
      JSON.stringify({
        map,
        workload,
        build,
        browser: browser.version(),
        acceleration: accelerated ? "accelerated" : "software (SwiftShader)",
        viewport: result.viewport,
        dpr: result.dpr,
        samples: result.samples.length,
        p50Ms: percentile(result.samples, 0.5),
        p95Ms: percentile(result.samples, 0.95),
        maxMs: Math.max(...result.samples),
        generatedUploadBytes: result.uploads,
        vertexIndexUploadBytes: result.writes,
        drawCalls: result.calls,
        geometry: result.geometry,
        ...extra,
      }),
    );
  };

  const device = async () =>
    page.evaluate(() => {
      const gl = document.querySelector("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info
        ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
        : gl?.getParameter(gl.RENDERER) || "Unidentified";
    });

  const complexity = async () => {
    const checkpoint = await page.evaluate(() =>
      window.regionalQA.send({ kind: "checkpoint" }).then((reply) => reply.checkpoint),
    );
    return {
      roads: checkpoint.roads.length,
      parcels: checkpoint.parcels.length,
      facilities: checkpoint.facilities.length,
    };
  };

  const start = async (query, checkpoint) => {
    await page.goto(`${url}/${query}`);
    await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);
    if (checkpoint) {
      const restored = await page.evaluate(
        (checkpoint) => window.regionalQA.send({ kind: "restore", checkpoint }),
        checkpoint,
      );
      assert.ok(restored.result.ok, restored.result.reason);
      await page.waitForFunction(
        (revision) => window.regionalQA.view.measurements().renderedRevision === revision,
        restored.result.revision,
      );
    }
    await wait(1_000);
    return { renderer: await device(), ...(await complexity()) };
  };

  // Rows verified clear of the opening (starter) and of the dense grid (dense).
  const strokesFor = (map) =>
    map === "dense"
      ? [-450, -480, -510, -540, -570, -750, -1_140]
      : [-450, -480, -510, -540, -570, -600, -630];

  // Static workloads share one deterministic low camera over the city centre.
  const maps = [
    ["starter", "?qa&seed=7", undefined, { x: -660, z: -760 }],
    ["dense", "?qa&seed=7", denseCity(), { x: -1_060, z: -1_230 }],
  ];

  for (const [map, query, checkpoint, target] of maps) {
    const scene = await start(query, checkpoint);
    await page.evaluate(() => window.regionalQA.send({ kind: "speed", speed: 0 }));
    await wait(800);
    await page.evaluate((target) => window.regionalQA.view.cameraAt(target, "low"), target);
    await wait(500);

    // Paused: sample untouched frames from the fixed camera.
    await reset();
    await wait(interval);
    await settle();
    await record(map, "paused", scene);

    // Orbiting: the built-in low route circles the map origin while nothing
    // is edited, so on the dense fixture it sweeps the city and open land.
    // One full revolution warms the chunk LOD cache (19 s at this route), so
    // the recorded window is steady state rather than first-visit uploads.
    await reset("low", false);
    await wait(19_000);
    await reset("low", false);
    await wait(interval);
    await settle();
    await record(map, "orbiting", scene);
    await reset();
    await page.evaluate((target) => window.regionalQA.view.cameraAt(target, "low"), target);
    await wait(500);

    // 4x: the worker ticks four days every publish while the camera is still.
    await page.evaluate(() => window.regionalQA.send({ kind: "speed", speed: 4 }));
    await wait(800);
    await reset();
    await wait(interval);
    await settle();
    await record(map, "4x", scene);
    await page.evaluate(() => window.regionalQA.send({ kind: "speed", speed: 0 }));
    await wait(1_000);

    // Building: seven two-point street strokes, each awaited to paint. The
    // rows stay south of both fixtures, where the owned sliver is still clear.
    await reset();
    const strokes = [];
    for (const z of strokesFor(map)) {
      const started = performance.now();
      const reply = await page.evaluate(
        (z) =>
          window.regionalQA.send({
            kind: "command",
            command: {
              kind: "road",
              road: "street",
              points: [
                { x: -950, z },
                { x: -770, z },
              ],
            },
          }),
        z,
      );
      assert.ok(reply.result.ok, reply.result.reason);
      const acknowledged = performance.now() - started;
      await page.evaluate(
        (revision) =>
          new Promise((resolve) => {
            const frame = () =>
              window.regionalQA.view.measurements().renderedRevision === revision
                ? requestAnimationFrame(resolve)
                : requestAnimationFrame(frame);
            requestAnimationFrame(frame);
          }),
        reply.result.revision,
      );
      strokes.push({ ack: acknowledged, visible: performance.now() - started });
    }
    await record(map, "building", {
      ...scene,
      strokes: strokes.length,
      p95AcknowledgementMs: percentile(
        strokes.map((stroke) => stroke.ack),
        0.95,
      ),
      p95FollowingPaintMs: percentile(
        strokes.map((stroke) => stroke.visible),
        0.95,
      ),
    });
  }

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
