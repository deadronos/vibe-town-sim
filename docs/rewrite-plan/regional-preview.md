# Regional preview

Vibe Town opens the regional game at `/`. The regional preview uses its own IndexedDB saves. The original tile-based game is available in Git history at `d540699`.

The implementation plan describes the intended architecture and scale. This report records what the preview can do and what was exercised.

## Playable coverage

| Milestone | Implemented behavior and fixture                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A         | Versioned worker protocol, deterministic day batches and checkpoint replay, separate panel and scene messages, typed vehicle poses, React HUD and inspector, and eight-by-eight-kilometre terrain with a four-square-kilometre starter tile. The Three.js renderer uses chunk LOD, incremental road meshes, repeated building geometry and vehicle interpolation. The browser fixture aborts an IndexedDB write and reloads the preceding checkpoint. |
| B         | Straight and quadratic roads, snap, junction splitting, grade and cost preview, upgrades, sidewalks, bridges, strip and brush zoning, stable parcel IDs, utility-connected development, and original Blender and procedural buildings. The scenario checks junctions, utility development, upgrades and exact reload. Browser tests pick and demolish the same road at planning and low angles.                                                       |
| C         | Household and firm accounts, vacancy and job access signals, capacity-aware road cohorts, trip arrivals, factory-to-shop cargo escrow, retail sales, an integer ledger and a regional highway connection. The fixture cuts the only connecting road, observes sales stop, reconnects over a longer path and reconciles cash and cargo across checkpoint replay.                                                                                       |
| D         | Power, potable water and sewage capacity, budgeted garbage, clinic, fire and school services with road-based round trips, land purchase, tile district policies, bus and tram lines, congestion and field overlays, and an introductory objectives panel. The scenario buys the east river bank, diagnoses missing sewage, adds capacity and boards passengers after opening a bus line.                                                              |
| E         | Industry and commuter openings on separate seeds, empty sandboxes, medium and high-density zoning, mixed use, offices, connected road freight and terminals, trams and one-time recovery financing. Both openings replay year by year over ten additional in-game years. The overbuilding scenario takes a recovery loan, trims service spending and verifies repayments and the ledgers.                                                             |

The industrial opening begins with 1,254 residents and $117,345, ending the ten-year idle run with $192,864. The commuter opening begins with 860 residents and $119,966, ending with $10,026. The commuter opening leaves a much narrower margin for further infrastructure spending. The tests use integer dollars at gameplay scale.

## Reproduce

```sh
pnpm install
pnpm check
pnpm test
pnpm build

# In a separate terminal
PORT=4177 pnpm dev

pnpm exec playwright install firefox webkit
node tests/browser/regional.mjs chrome firefox webkit
node bench/region/render.mjs
node bench/region/sim.mjs
node bench/region/invalidation.mjs
REGIONAL_GPU=1 node bench/region/budget.mjs
node bench/region/budget.mjs
REGIONAL_TICKS=19200 node bench/region/sim.mjs

# Run the browser soak against a separate Vite preview process
PORT=4178 pnpm preview
node bench/region/soak.mjs
```

The Chrome checks use the locally installed Google Chrome. The benchmark uses macOS ANGLE Metal flags. `REGIONAL_URL` can target an equivalent local preview server. Browser checks use disposable browser profiles. The `qa` and `benchmark` query modes are for local fixtures.

## Browser and scale measurements

- Chrome 144.0.7559.133 using ANGLE Metal on Apple M4, Playwright Firefox 159.0 and Playwright WebKit 27.2 passed the construction, camera angles, rejected import, interrupted write, reload, land purchase and utility-layer walkthrough. It also compared the classic save bytes after the regional operations. Firefox reported `Apple M1, or similar` and Playwright WebKit reported `Apple GPU`.
- Installed Safari was checked manually in a private window. It rendered the populated starter and map layers and saved and loaded its checkpoint. Safari WebDriver could not create a session while Allow Remote Automation was off. The expanded automated walkthrough for WebKit used Playwright’s browser build.
- The synthetic renderer workload has 10,000 building slots and 2,000 moving vehicle instances across the full map. It measures rendering with fabricated geometry and vehicle paths. Browser memory values are reported JS heap, and frame intervals are animation callbacks.
- The separate density fixture uses 1,204 developed, utility-supplied lots and 17,888 modeled residents. It uses a benchmark construction grant and advances 16 simulated days per batch. It verifies checkpoint and balance invariants under load. It is deliberately congested and runs a deficit. The two opening fixtures cover balance separately.

Production build, Chrome 144, Apple M4, 1,920 × 1,080 pixels, device pixel ratio 1. Each render row used a four-second sample after warmup. Paused sampling kept the low-angle camera and all geometry stationary.

| Backend                | Overview p95 | Low-angle p95 | Paused p95 | New-page first render |  JS heap | Geometry writes overview / low / paused | Road acknowledgement / following paint p95 |
| ---------------------- | -----------: | ------------: | ---------: | --------------------: | -------: | --------------------------------------: | -----------------------------------------: |
| WebGL2 / ANGLE Metal   |      16.7 ms |       16.8 ms |    16.8 ms |                186 ms | 22–23 MB |               30.88 MB / 30.90 MB / 0 B |                           0.9 ms / 34.4 ms |
| WebGPU / Apple adapter |      16.7 ms |       16.7 ms |    16.8 ms |                233 ms | 28–30 MB |               30.72 MB / 30.72 MB / 0 B |                           0.6 ms / 33.6 ms |

Geometry writes are instrumented vertex/index buffer update bytes at the browser API. First render includes local navigation and startup. The road timing starts at worker submission, checks the expected revision has rendered and samples the following animation frame. It excludes pointer handling and display scanout. WebGL2 is the default based on similar frame intervals and lower measured cold-start time and JS heap on this machine.

- Headless 19,200 simulated days completed in 4.59 s, with 4.69 ms p95 and 21.23 ms maximum for 16-day batches in the measured run.
- The dense browser soak advanced all 19,200 scheduled days in 300,003 ms at 16× in production Chrome. It exercised the actual worker clock and rendered a subset of the fixture’s live trips. The five-minute run preceded the final demand and overlay changes, and the final build passed the renderer and functional browser checks.

## Scene invalidation (issue #15)

`bench/region/invalidation.mjs` drives a production preview over `?qa&seed=7` and measures three fixtures against the same page: twelve overlay toggles between Utilities and Natural colors, one street stroke, and one 30-day tick on the dense fixture. It wraps `bufferData`/`bufferSubData` on `WebGL2RenderingContext`, counts bytes per frame, and waits for the exact expected revision before sampling. The numbers below are from this VM's headless Playwright Chromium 159 with WebGL2 on SwiftShader, 1280 × 720, three alternating runs per build; no GPU was available.

| Fixture            | Before (`origin/main`) static uploads |      After static uploads | Change |
| ------------------ | ------------------------------------: | ------------------------: | -----: |
| 12 overlay toggles |            37,392 B (6,232 B/rebuild) | 6,232 B once, 0 B repeats |   −83% |
| Road stroke        |                             488,184 B |                   5,184 B |   −99% |
| 30-day dense tick  |                             467,000 B |                 0 scene B |  −100% |

Overlay colour changes now repaint instance colours only: no static buffer is re-uploaded and no shadow map is rebuilt after the first marker build. A road stroke rebuilds its own ribbons plus 3 of 3,200 foliage slots; the tick rebuilds two lots and no foliage. Picking, camera inspect and shadows are unchanged: `view.stats()` reports the shadow map enabled and allocated, one bake after a road edit, and none for layer toggles. The browser regression asserts these bounds, plus a pick after colour toggles.

p95 input-to-present latency (12 overlay toggles; 3-run medians) was 39.9 ms → 38.8 ms for toggles, 29.5 ms → 41.8 ms for the road stroke and 542.9 ms → 646.5 ms for the tick. These are frame-bound on SwiftShader and dominated by the worker’s 30-day simulation (`acknowledgedMs` 105–191 ms before, 121–161 ms after), so they do not show the upload reduction; the byte counts and `shadowBakes` do. In the tick measurement the remaining 35,000 API bytes were the 250-vehicle instance buffer (~16 KB per frame) that every publish re-sent; see the idle-upload fix below. WebGPU was not measured; its shadows stay disabled because the shadow map is only wired for WebGLRenderer.

## Idle uploads and frame budgets (issue #16)

`publish()` used to send the 250-vehicle pose array on every message, so a HUD-only command such as a tax change restarted the 230 ms interpolation and re-uploaded 16,000 B of instance matrices plus 3,000 B of colours. `publishVehicles()` now compares the fresh poses with the last published array and skips the message when they match; movement, edits and restores still publish. The overlay meshes (cursor, selection, preview) never rebuilt on idle frames, and highlights are part of that overlay accounting.

Measured on this VM's headless Chromium 159 with WebGL2 on SwiftShader at 1280 × 720, DPR 1, three alternating runs, medians. Buffer bytes count `bufferData`/`bufferSubData` payloads; the generated figure is the renderer's own upload counter. Upload bytes are deterministic; the frame intervals vary by about 1.5× between runs on this software rasteriser.

| Workload (paused city)  | Before geometry bytes | After geometry bytes | Before generated | After generated |
| ----------------------- | --------------------: | -------------------: | ---------------: | --------------: |
| Idle, 3 s               |                     0 |                    0 |                0 |               0 |
| HUD tax command         |          35,000 / run |                    0 |     12,672 / run |               0 |
| HUD tax command, repeat |          19,000 / run |                    0 |      6,336 / run |               0 |
| Speed 4, 3 s            |               133,000 |              206,000 |           44,416 |          67,200 |

The speed-4 rows sample different numbers of ticks, so both stay non-zero: changed poses must still upload. `tests/browser/regional.spec.mjs` asserts zero geometry writes across eight idle frames and two HUD-only commands, unchanged static, overlay and shadow counters, and a required upload once speed reaches 4.

`bench/region/budget.mjs` drives a production preview over `?qa&seed=7` and the dense fixture and prints one JSON row per map and workload. Static rows park the camera with `cameraAt` over the city centre; the orbit row uses the built-in low route and samples after one warm-up revolution (19 s), so its window excludes first-visit chunk geometry. Building rows draw seven street strokes south of both cities and await each paint. `REGIONAL_GPU=1` launches installed Chrome with ANGLE Metal instead.

No accelerated GPU is reachable from this VM. The table below is software rasterisation and is **not** a frame budget for real hardware; the owner must rerun `REGIONAL_GPU=1 node bench/region/budget.mjs` on the M4 before quoting an accelerated p50/p95.

| Map     | Workload | Frames |    p50 |    p95 | Geometry bytes | Generated bytes | Draw calls | Geometries |
| ------- | -------- | -----: | -----: | -----: | -------------: | --------------: | ---------: | ---------: |
| starter | paused   |     19 | 200 ms | 367 ms |              0 |               0 |        315 |        109 |
| starter | orbiting |     26 | 167 ms | 217 ms |              0 |               0 |        368 |        333 |
| starter | 4x       |     14 | 317 ms | 400 ms |        263,000 |          91,712 |        315 |        333 |
| starter | building |     14 | 133 ms | 267 ms |         84,536 |          59,264 |        333 |        351 |
| dense   | paused   |      9 | 350 ms | 950 ms |              0 |               0 |      1,600 |        136 |
| dense   | orbiting |     21 | 183 ms | 383 ms |              0 |               0 |      6,108 |        377 |
| dense   | 4x       |      8 | 467 ms | 767 ms |        152,000 |         128,000 |      1,601 |        377 |
| dense   | building |     21 | 233 ms | 750 ms |          6,848 |          36,288 |      1,603 |        379 |

Build `6c79793`, Chromium 159.0.8154.6, renderer `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`. The dense fixture is 1,204 developed lots, 27 roads and 126 facilities; the starter opening is 82 lots, 7 roads and 7 facilities. Draw calls and geometry counts describe the last sampled frame and the allocated geometry set, not a per-frame average. Building latency medians to acknowledgement and to the following paint were 23 ms and 379 ms on starter, 44 ms and 1,480 ms on dense.

## Preview limits

- Roads are bidirectional and use a capacity budget per segment. Lane-level turning reservations, parking and detailed walking paths remain follow-up work. Freight routes can pass through a terminal with a larger outbound batch. Terminal warehouse inventory and intermodal transfers are future work.
- Public services have shared dispatch and return, funding and capacity, and measured residents served. Detailed fire incidents, healthcare outcomes and school cohorts are later service simulation work. Spatial fields visualize proximity and land-use effects at lots. Objectives introduce systems, while the tools are available throughout the game.
- Both renderers were measured on the same Apple M4. A second integrated GPU, 50,000 simulated residents and 10,000 occupied simulation lots are unverified. Render fixture counts describe geometry workload. They provide no estimate of the production city’s maximum sustainable population.
- Later parity work includes household lifecycles, intermodal rail and port networks, terrain editing, seasons, audio, photo mode, asset editing and mods.

## Assets

`public/region/coastal-{sand,cedar,sage}.glb` are original procedural rowhouses created for Vibe Town. The models contain project-generated geometry and solid materials. Asset rights follow the project’s repository terms. The source and one-command regeneration use Blender’s factory defaults and a background process.

```sh
blender --background --factory-startup --python tools/assets/build_coastal_kit.py -- public/region
```
