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
    await expect(page.getByText("Road network connected", { exact: true })).toBeAttached();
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
