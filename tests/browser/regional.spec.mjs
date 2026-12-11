import { test, expect } from "@playwright/test";

// Drives the production build (vite build + preview) through the four
// acceptance regressions: build, orbit, inspect and reload. Any uncaught
// page error or console error fails the run with the full message list.
test("build, orbit, inspect and reload without unexpected page errors", async ({ page }) => {
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  const worldClick = async (x, z, y) => {
    const screen = await page.evaluate(
      ({ x, z, y }) => window.regionalQA.view.project({ x, z }, y),
      { x, z, y },
    );
    await page.mouse.click(screen.x, screen.y);
  };
  const focus = (x, z, mode) =>
    page.evaluate(({ x, z, mode }) => window.regionalQA.view.cameraAt({ x, z }, mode), {
      x,
      z,
      mode,
    });
  const checkpoint = async () =>
    (await page.evaluate(() => window.regionalQA.send({ kind: "checkpoint" }))).checkpoint;

  let road;

  await test.step("build a road and save a checkpoint", async () => {
    await page.goto("/?qa&empty");
    await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);
    await focus(-660, -720, "planning");
    await page.getByRole("button", { name: "Road", exact: true }).click();
    await worldClick(-810, -720);
    const endpoint = await page.evaluate(() =>
      window.regionalQA.view.project({ x: -510, z: -720 }),
    );
    await page.mouse.move(endpoint.x, endpoint.y);
    await page.getByText("Peak grade", { exact: true }).waitFor();
    await worldClick(-510, -720);
    await expect(page.getByRole("status")).toHaveText("Road built");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Checkpoint saved");
    road = (await checkpoint()).roads[0];
    expect(road, "the built road is checkpointed").toBeTruthy();
  });

  await test.step("orbit the camera and keep rendering", async () => {
    const frames = await page.evaluate(() => window.regionalQA.view.measurements().frame);
    await page.evaluate(() => window.regionalQA.view.overview(true));
    await page.waitForFunction(
      (before) => window.regionalQA.view.measurements().frame > before + 5,
      frames,
    );
    await page.evaluate(() => window.regionalQA.view.overview(false));
    await focus(-660, -720, "low");
    expect(await page.evaluate(() => window.regionalQA.view.measurements().backend)).toBe("webgl");
  });

  await test.step("inspect the road at planning and low angles", async () => {
    const mid = {
      x: (road.points[0].x + road.points[1].x) / 2,
      z: (road.points[0].z + road.points[1].z) / 2,
    };
    for (const angle of ["planning", "low"]) {
      await focus(mid.x, mid.z, angle);
      await page.getByRole("button", { name: "Inspect", exact: true }).click();
      await worldClick(mid.x, mid.z);
      await expect(
        page.getByRole("heading", { name: `Address ${road.id}`, exact: true }),
      ).toBeVisible();
    }
  });

  await test.step("reload restores the checkpoint without page errors", async () => {
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText("Regional checkpoint restored");
    await page.getByRole("button", { name: "Inspect", exact: true }).click();
    await expect(page.getByText(/Link the town to the region/)).toBeAttached();
  });

  expect(pageErrors, "unexpected page errors").toEqual([]);
  expect(consoleErrors, "unexpected console errors").toEqual([]);
});

test("a keyboard-only session moves the cursor, builds, inspects and cancels", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/?qa&empty");
  await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);
  await page.evaluate(() => window.regionalQA.view.cameraAt({ x: -660, z: -720 }, "planning"));

  const status = page.getByRole("status");
  const canvas = page.locator("canvas");
  const press = async (key, count = 1) => {
    for (let i = 0; i < count; i++) await page.keyboard.press(key);
  };

  await test.step("Tab reaches the map and arrows move a visible cursor", async () => {
    await page.keyboard.press("Tab");
    await expect(canvas).toBeFocused();
    await press("ArrowRight", 5);
    await press("ArrowDown", 7);
    await expect(status).toContainText("Cursor x -800, z -720");
    await expect(status).toContainText("tile 1,1");
    await expect(status).toContainText("empty ground");
    await expect(canvas).toBeFocused();
  });

  await test.step("keyboard activation builds a road", async () => {
    await page.getByRole("button", { name: "Road", exact: true }).focus();
    await page.keyboard.press("Enter");
    await canvas.focus();
    await page.keyboard.press("Enter");
    await press("ArrowRight", 7);
    await expect(status).toContainText("Cursor x -520");
    await page.keyboard.press("Enter");
    await expect(status).toContainText("Road built");
  });

  await test.step("Escape cancels the tool and Enter inspects the road", async () => {
    await page.keyboard.press("Escape");
    await expect(status).toHaveText("Cancelled · inspect tool selected");
    await page.keyboard.press("Enter");
    await expect(status).toHaveText(/Inspecting road \d+/);
    await expect(page.getByRole("heading", { name: /^Address \d+$/ })).toBeVisible();
  });

  expect(pageErrors, "unexpected page errors").toEqual([]);
});

test("a narrow touch viewport keeps the date and every tool reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?qa");
  await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);

  await expect(page.getByText(/Year \d+ · Day \d+/)).toBeVisible();

  const layout = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left };
    };
    const tools = [...document.querySelectorAll(".dock button")];
    const offscreen = tools
      .filter((button) => {
        const rect = button.getBoundingClientRect();
        if (rect.left < 0 || rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight)
          return true;
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        return !hit || (hit !== button && !button.contains(hit));
      })
      .map((button) => button.textContent);
    const nav = document.querySelector(".dock nav");
    return {
      offscreen,
      horizontalScroll: nav.scrollWidth > nav.clientWidth + 1,
      documentOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      hud: box(".hud"),
      inspector: box(".inspector"),
      dock: box(".dock"),
      smallTargets: tools
        .filter((button) => button.getBoundingClientRect().height < 44)
        .map((button) => button.textContent),
    };
  });

  expect(layout.offscreen).toEqual([]);
  expect(layout.horizontalScroll).toBe(false);
  expect(layout.documentOverflow).toBe(false);
  expect(layout.smallTargets).toEqual([]);
  expect(layout.hud.bottom).toBeLessThanOrEqual(layout.inspector.top);
  expect(layout.inspector.bottom).toBeLessThanOrEqual(layout.dock.top);
});

// Issue #15: colour-only layer changes must not re-upload static scene buffers
// or rebake the shadow map, while a local road edit must touch only its own
// geometry and refresh the depth map. Picking must keep working across both.
test("colour-only layers skip depth rebakes and local edits stay local", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const stats = () => page.evaluate(() => window.regionalQA.view.stats());
  const settle = async () => {
    for (let frame = 0; frame < 2; frame++)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  };
  const worldClick = async (x, z) => {
    const screen = await page.evaluate(({ x, z }) => window.regionalQA.view.project({ x, z }), {
      x,
      z,
    });
    await page.mouse.click(screen.x, screen.y);
  };

  await page.goto("/?qa&seed=7");
  await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);

  const initial = await stats();
  expect(initial.shadows.enabled, "WebGL shadows are enabled").toBe(true);
  expect(initial.shadows.allocated, "the shadow map was allocated").toBe(true);
  expect(initial.shadowBakes, "the static scene was baked once").toBeGreaterThan(0);

  await page.evaluate(() => window.regionalQA.view.layer("utilities"));
  await settle();
  const painted = await stats();
  expect(
    painted.staticUploads - initial.staticUploads,
    "marker matrices upload once",
  ).toBeGreaterThan(0);
  expect(painted.shadowBakes, "colour overlays never bake shadows").toBe(initial.shadowBakes);

  for (let toggle = 0; toggle < 4; toggle++) {
    await page.evaluate(
      (layer) => window.regionalQA.view.layer(layer),
      toggle % 2 ? "none" : "utilities",
    );
    await settle();
  }
  const toggled = await stats();
  expect(toggled.staticUploads, "repeat toggles upload no static bytes").toBe(
    painted.staticUploads,
  );
  expect(toggled.shadowBakes, "repeat toggles rebake no shadows").toBe(initial.shadowBakes);

  const parcels = (await page.evaluate(() => window.regionalQA.send({ kind: "checkpoint" })))
    .checkpoint.parcels;
  await page.getByRole("button", { name: "Inspect", exact: true }).click();
  await worldClick(parcels[0].x, parcels[0].z);
  await expect(
    page.getByRole("heading", { name: `Address ${parcels[0].id}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Road", exact: true }).click();

  const beforeRoad = await stats();
  const reply = await page.evaluate(() =>
    window.regionalQA.send({
      kind: "command",
      command: {
        kind: "road",
        road: "street",
        points: [
          { x: -360, z: -1100 },
          { x: -180, z: -1100 },
        ],
      },
    }),
  );
  expect(reply.result.ok, reply.result.reason).toBe(true);
  await page.waitForFunction(
    (revision) => window.regionalQA.view.measurements().renderedRevision === revision,
    reply.result.revision,
  );
  const road = await stats();
  const bytes = road.staticUploads - beforeRoad.staticUploads;
  const foliage = road.rebuilt.foliage - beforeRoad.rebuilt.foliage;
  expect(foliage, "only foliage near the road is rebuilt").toBeGreaterThanOrEqual(0);
  expect(foliage, "far fewer than all 3,200 slots").toBeLessThan(20);
  expect(bytes, "only the new ribbons upload").toBeLessThan(10_000);
  expect(road.shadowBakes, "the depth map refreshes once").toBe(beforeRoad.shadowBakes + 1);
  expect(pageErrors, "unexpected page errors").toEqual([]);
});

// Issue #16: a paused, untouched city must not upload geometry every frame,
// and publishing unchanged vehicle poses (any HUD-only command republishes
// them) must not restart interpolation and re-upload the instance buffer.
// Vehicles must still upload once their poses actually change.
test("a paused city uploads no recurring vehicle geometry", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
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
        return Reflect.apply(original, this, args);
      };
    }
  });

  const state = () =>
    page.evaluate(() => ({
      ...window.regionalQA.view.measurements(),
      writes: window.geometryWrites,
    }));
  const waitFrames = async (count) => {
    const before = await page.evaluate(() => window.regionalQA.view.measurements().frame);
    await page.waitForFunction(
      ({ frame, count }) => window.regionalQA.view.measurements().frame >= frame + count,
      { frame: before, count },
    );
  };

  await page.goto("/?qa&seed=7");
  await page.waitForFunction(() => window.regionalQA?.view.measurements().firstRender > 0);
  await page.evaluate(() => window.regionalQA.send({ kind: "speed", speed: 0 }));
  await page.waitForTimeout(1_000);
  await waitFrames(4);

  await page.evaluate(() => (window.geometryWrites = 0));
  const idle = await state();
  await waitFrames(8);
  const idleAfter = await state();
  expect(idleAfter.frame, "frames keep rendering while paused").toBeGreaterThanOrEqual(
    idle.frame + 8,
  );
  expect(idleAfter.writes, "paused frames upload no geometry").toBe(0);
  expect(idleAfter.staticUploads, "no static bytes while idle").toBe(idle.staticUploads);
  expect(idleAfter.overlayUploads, "no overlay bytes while idle").toBe(idle.overlayUploads);
  expect(idleAfter.shadowBakes, "the depth map stays baked").toBe(idle.shadowBakes);

  // Two HUD-only commands republish the same vehicle poses.
  await page.evaluate(() => (window.geometryWrites = 0));
  const hud = await state();
  await page.evaluate(() =>
    window.regionalQA.send({ kind: "command", command: { kind: "tax", rate: 10 } }),
  );
  await page.evaluate(() =>
    window.regionalQA.send({ kind: "command", command: { kind: "tax", rate: 9 } }),
  );
  await waitFrames(6);
  const hudAfter = await state();
  expect(hudAfter.writes, "unchanged vehicle poses upload no geometry").toBe(0);
  expect(hudAfter.staticUploads, "HUD-only commands add no static bytes").toBe(hud.staticUploads);
  expect(hudAfter.overlayUploads, "HUD-only commands add no overlay bytes").toBe(
    hud.overlayUploads,
  );
  expect(hudAfter.shadowBakes, "HUD-only commands rebake no shadows").toBe(hud.shadowBakes);

  // Changed poses must still reach the GPU: simulate and require an upload.
  await page.evaluate(() => (window.geometryWrites = 0));
  await page.evaluate(() => window.regionalQA.send({ kind: "speed", speed: 4 }));
  await page.waitForFunction(() => window.geometryWrites > 0);
  await page.evaluate(() => window.regionalQA.send({ kind: "speed", speed: 0 }));
  expect(pageErrors, "unexpected page errors").toEqual([]);
});
