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
