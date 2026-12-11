# Base-game parity matrix and staged scenarios

**Version:** 1.0.0
**Last reviewed against commit:** `2610e6e9e3cf31e978a69852f239bb729e617879` (origin/main, 2026-12-11)
**Parity target:** functional base-game parity with Cities: Skylines II, not a 1:1 content catalogue.
**Parent plan:** [Regional city builder implementation plan](rewrite-plan/implementation-plan.md) · [Regional preview notes](rewrite-plan/regional-preview.md)

This document is the decision record for issue #24. It records what the repository ships today,
the target scope for each official feature family, the scenario that would demonstrate parity, the
scale target, and the status. Every current-state claim cites a path that exists at the reviewed
commit. Rows marked `decision pending` or `proposed`, and the decisions table below, are
proposals, not decisions.

## How to read this matrix

| Status         | Meaning                                                                            |
| -------------- | ---------------------------------------------------------------------------------- |
| `shipped`      | A player-facing path exists and a committed test or browser fixture covers it.     |
| `partial`      | A working subset is playable; the named gaps remain.                               |
| `prototype`    | A fixture or API proves the behaviour, but there is no player path.                |
| `planned`      | No code exists; the target and scenario are proposals awaiting scheduling.         |
| `out of scope` | Not pursued for base-game parity. Rows that need owner sign-off say so explicitly. |

Scale targets reuse the two gates in the implementation plan: **first playable** is 5,000 modeled
residents, 1,000 buildings and a 10-year replay; **regional** is 50,000 residents and 10,000
buildings after measurement. The renderer fixture sizes are 10,000 building slots and 2,000 moving
vehicle instances in `src/view/regional.ts`.

## Parity matrix

| #   | Feature family         | Current state in this repository (evidence)                                                                                                                                                                                                                                                                                 | Target scope                                                                                                                                                       | Demonstrating scenario                                                                                                                                                  | Depends on | Scale target                                                                                                                                                                             | Status                       |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1   | Road geometry          | Three classes with width, speed, capacity, cost and sidewalk flags; straight and quadratic-curve roads; snap, junction splitting, grade preview, bridges and upgrades. `src/core/network/roads.ts`, `src/core/sim/city.ts`, `src/ui/regional.tsx`, `src/view/regional.ts`                                                   | Lane-level widths and turns, one-way roads, roundabouts, elevated and retaining roads, terraforming and road services on top of the existing topology.             | Build a curved riverside neighbourhood, split a junction without losing frontage addresses, upgrade a street to an avenue and reload with identical parcels.            | 16         | 8 × 8 km and 16 tiles; 10,000 building slots; p95 edit acknowledgement under 100 ms (preview measures 0.9 ms ack and 34.4 ms to first paint in `docs/rewrite-plan/regional-preview.md`). | `partial`                    |
| 2   | Traffic                | Directed edge cohorts with a class capacity budget, per-road admitted and queued counters, and car, bus and tram trip modes. No lane turns, signals, parking, walking or cycling paths. `src/core/sim/economy.ts`, `src/core/network/routes.ts`, `src/view/regional.ts`, `docs/rewrite-plan/regional-preview.md`            | Lane and turn reservations, signal phases, one-way behaviour, parking, pedestrian and bicycle access, and mode choice from travel cost.                            | Cut the only road between homes and industry, watch queues and sales fall, reconnect over a slower route and measure recovery and ledger totals.                        | 1          | 2,000 rendered vehicle instances (`src/view/regional.ts`); full route demand retained in counters; p95 frame interval under 25 ms.                                                       | `partial`                    |
| 3   | Transit                | Bus and tram lines over ordered stops; seats, headway, speed, riders, waiting passengers and wait-days; stop placement rules and line connectivity validated. `src/core/sim/region.ts`, `src/core/sim/city.ts`, `src/ui/region-panel.tsx`                                                                                   | Rail, metro and ferry modes, stations with access walks, schedules and passenger information, and transit priority or dedicated lanes.                             | Replace commuter car trips with a tram line across the river, then add a rail station and verify boardings, queuing and operating cost.                                 | 1, 2, 16   | Regional gate; shared 2,000 rendered vehicle budget; no unbounded waiting backlog in the worker.                                                                                         | `partial`                    |
| 4   | Cargo                  | Factory-to-shop wholesale shipments with escrow, external imports and exports through the gateway, freight-terminal batches and a reconciled cargo ledger. No intermodal rail or port transfer and no terminal warehouse inventory. `src/core/sim/economy.ts`, `src/core/sim/development.ts`, `src/core/sim/city.ts`        | Rail and port intermodal transfer, terminal warehouses, resource-specific manifests and cargo hubs with buffers.                                                   | Send a factory batch through a terminal to a shop; cut the terminal road and verify inventory backs up, escrow releases and the cargo identity reconciles after reload. | 2, 3       | Regional gate; the inventory identity in `src/core/sim/city.ts` must hold on every tick.                                                                                                 | `partial`                    |
| 5   | Zoning                 | Seven zones (homes, apartments, shops, industry, towers, mixed, offices); strip zoning by side and a 58 m brush; parcels every 39 m along street and avenue frontage; a lot develops once power, water and sewage reach it. `src/core/sim/development.ts`, `src/core/sim/city.ts`                                           | Specialized industry (farming, ore, oil), signature buildings, density levels, lot subdivision and zone-specific policy hooks.                                     | Paint a mixed-use corridor and a specialized farm belt, then verify demand, goods flow and that no lot develops without utilities.                                      | 1, 6       | Regional gate; 10,000 occupied lots remains unverified (preview notes).                                                                                                                  | `partial`                    |
| 6   | Public services        | Power, potable water and sewage capacity; garbage, clinic, fire, school, park and freight facilities; budget-scaled capacity, scheduled dispatch round trips and response counters. Services do not yet gate growth or produce outcomes. `src/core/sim/development.ts`, `src/core/sim/region.ts`, `src/core/sim/economy.ts` | Police coverage, healthcare and fire outcomes, education cohorts, staffing levels and coverage quality on top of the shared dispatch loop.                         | Expand across the river, diagnose a sewage shortage, add capacity, then compare clinic and fire response before and after a district budget change.                     | 2, 16      | Regional gate; per-tile service budget 0–150% as validated in `src/core/sim/city.ts`; no unbounded dispatch queue.                                                                       | `partial`                    |
| 7   | Maps                   | A seeded 8 × 8 km terrain with a river and sixteen 2 km tiles; Juniper Reach and Cedar Crossing openings plus two empty sandboxes on a 4 km² starter tile. `src/core/world/terrain.ts`, `src/core/sim/openings.ts`, `src/ui/regional.tsx`                                                                                   | Map themes, a map editor, more seeds and biomes, and configurable external connections per map.                                                                    | Load both populated openings and both sandboxes, buy the east bank, and verify the same seed replays to the same city after reload.                                     | 16         | 8 × 8 km, 16 tiles; 2 seeds plus 2 sandboxes at the reviewed commit; no map-editor budget until themes exist.                                                                            | `partial`                    |
| 8   | Climate                | A static temperate presentation: fixed fog, sun and water level; no temperature, precipitation or weather state; terrain height and river position are seed functions. `src/core/world/terrain.ts`, `src/view/regional.ts`, `docs/rewrite-plan/regional-preview.md`                                                         | A documented static temperate baseline with explicit temperature and precipitation fields that stay constant; dynamic weather is deferred to the Seasons decision. | Read the climate values for both openings and confirm a 12-month replay has no weather variation and no unexpected demand change.                                       | —          | Static baseline; no separate simulation budget.                                                                                                                                          | `planned`                    |
| 9   | Production             | Industry firms produce inventory from staff, shops and mixed-use firms buy and consume it, offices sell services, and imports and exports balance through the gateway. No extraction or multi-stage resource chains. `src/core/sim/economy.ts`, `src/core/sim/development.ts`                                               | Farming, ore and oil extraction, processors, multi-stage supply chains, and signature industry buildings.                                                          | Build farm → processor → shop. Stop the upstream farm and verify the processor idles, the shop stocks out and the cargo identity still reconciles.                      | 4, 5       | Regional gate; no negative inventory and the production identity must hold every tick.                                                                                                   | `partial`                    |
| 10  | Milestones             | No progression or unlock state; every tool is available from the first day. "City objectives" is a conditional checklist, not a milestone tree. `src/ui/regional.tsx`, `src/core/sim/city.ts`                                                                                                                               | A milestone tree with population or treasury triggers, tool and service unlocks, rewards, and a sandbox mode that keeps everything available.                      | Start a fresh city with roads, zoning and utilities only; reach five milestones by year five; verify unlocks, rewards and a deterministic save/reload.                  | 3, 6       | 20 in-game years replayed by the issue #22 scenario with identical outcomes at different render rates.                                                                                   | `planned`                    |
| 11  | Citizen lifepaths      | Households carry residents, workers, money, income and rent; a household moves in when a residential lot develops and leaves when the lot is removed. No age, education, health or lifecycle events. `src/core/sim/economy.ts`, `src/core/sim/development.ts`                                                               | Cohorts with age, schooling, health and employment history; births, ageing, retirement and household splitting.                                                    | Follow one household for 20 years: a child reaches school age, enters the workforce, commutes, and retires with a changed income and health profile.                    | 2, 6, 10   | Regional gate; 50,000 modeled residents represented by households or cohorts.                                                                                                            | `planned`                    |
| 12  | Districts and policies | One optional district per owned tile with a name, tax 0–30% and service budget 0–150%; the budget scales service capacity, and tax feeds receipts and citywide demand. No policy catalogue. `src/core/sim/city.ts`, `src/core/sim/region.ts`, `src/core/sim/economy.ts`                                                     | A small policy catalogue with real system hooks (power and water use, parking, recycling), district painting and per-policy cost.                                  | Two districts with different tax and service budgets show different response and demand; enabling a policy changes a measured field and the ledger.                     | 2, 6       | At most one district per owned tile (16); budget 0–150%; policies must be testable against an existing field.                                                                            | `partial`                    |
| 13  | Accidents              | No accident or incident kind. The public-service dispatch loop schedules routine visits only; a fire facility does not respond to a fire event. `src/core/sim/economy.ts`, `src/core/sim/region.ts`                                                                                                                         | One shared incident pipeline: a road collision that blocks a segment and a fire incident that damages a lot, both handled by service capacity.                     | Close the only bridge with a collision, watch the commute queue grow and reroute, then let fire capacity reduce damage and repair the lot.                              | 2, 6, 12   | One pipeline; no separate scale target beyond Traffic and Public services.                                                                                                               | `planned` (decision pending) |
| 14  | Hazards                | No disaster or damage system; terrain and water level are static. `src/core/world/terrain.ts`, `docs/rewrite-plan/regional-preview.md`                                                                                                                                                                                      | Out of scope for base-game parity; revisit as a post-parity expansion after Seasons and Accidents.                                                                 | None until accepted.                                                                                                                                                    | 13, 15     | Not applicable.                                                                                                                                                                          | `out of scope` (proposed)    |
| 15  | Seasons                | No season, calendar or weather effect; visuals, demand and travel respond to no seasonal input. `src/core/world/terrain.ts`, `src/view/regional.ts`                                                                                                                                                                         | A four-season calendar with visual, demand and travel modifiers; no snow-depth simulation in the first delivery.                                                   | Run 12 months: winter raises power demand and slows roads, spring restores both, and the year replays deterministically after reload.                                   | 2, 8, 9    | 12-month cycle inside the 20-year replay; no worker backlog at maximum speed.                                                                                                            | `planned` (decision pending) |
| 16  | Land acquisition       | A 4 × 4 grid of 2 km tiles; adjacent tile purchase for $32,000 with $120 monthly upkeep; construction requires owned land and non-bridge works need dry ground; the starter owns one 4 km² tile. `src/core/sim/city.ts`, `src/core/sim/region.ts`, `src/ui/region-panel.tsx`                                                | Keep the tile model and balance expansion across all 16 tiles; no finer parcel purchase and no CS2-scale tile count.                                               | Buy the east bank, bridge the river, build a serviced district and verify purchase cost, upkeep and reload.                                                             | —          | 16 tiles; $32,000 purchase and $120 monthly upkeep per tile as implemented.                                                                                                              | `shipped`                    |
| 17  | Audio                  | No audio code, audio assets or settings. `src/` has no audio usage; `public/region/` contains only glTF building kits.                                                                                                                                                                                                      | Ambient city bed, UI and construction sound effects, traffic and transit feedback, and a persisted mute/volume setting; no dynamic score.                          | Enter the city, place a road, open a bus line and capture the audible feedback; reload and confirm the mute setting persists.                                           | —          | No simulation budget; asset-size and startup budget recorded at delivery.                                                                                                                | `planned` (decision pending) |
| 18  | Camera and photo tools | Orbit camera with distance and polar limits, a region overview toggle and two preset positions (planning and low angle) used by QA and benchmarks. No photo mode, HUD hiding or capture. `src/view/regional.ts`, `src/ui/regional.tsx`                                                                                      | Photo mode: pause, free camera, field-of-view and roll controls, hide UI, capture a PNG, and return to gameplay; no cinematic timeline editor.                     | Pause at a low angle, hide the HUD, capture a 1080p image of the starter, then reset to gameplay without changing the city revision.                                    | —          | Capture at 1080p with 10,000 building slots; no frame target beyond the renderer gate.                                                                                                   | `partial`                    |
| 19  | Modding                | No plugin, asset or script loading. Saves are versioned and validated, and the worker protocol is explicitly versioned. `src/worker/protocol.ts`, `src/storage/regional.ts`, `src/core/sim/city.ts`                                                                                                                         | Out of scope for base-game parity; keep the versioned protocol and save schema as the documented extension point for a later decision.                             | None until accepted.                                                                                                                                                    | —          | Not applicable.                                                                                                                                                                          | `out of scope` (proposed)    |
| 20  | DLC                    | No DLC, content catalogue or entitlement layer; the only shipped asset files are the project-owned coastal glTF kits. `public/region/`, `package.json`                                                                                                                                                                      | Out of scope; base-game functional parity only. DLC content and 1:1 catalogues are separate product decisions.                                                     | None until accepted.                                                                                                                                                    | —          | Not applicable.                                                                                                                                                                          | `out of scope` (proposed)    |

## Staged scenarios

Each stage starts from the reviewed tree and ends with a demoable build. Entry criteria name what
must already be true. Stages 5 and 6 may run in parallel with earlier stages where the dependency
column allows it; the order below is the funding order, not a hard serialisation.

### Stage 1 — Consequential citizens and progression

**Covers:** Citizen lifepaths (11), Milestones (10).
**Entry criteria:** Current tree; both populated openings replay for ten in-game years; save,
reload and undo tests pass; households already carry money, income and rent.

**Scenario:** Open an empty sandbox with roads, zoning, power and water only. Grow to 500
residents, which unlocks the school and the first budget panel. Follow one household through
schooling, employment, retirement and a household split. Reach five milestones by year five.
Replay the same 20 years from a mid-decade checkpoint and compare state.

**Exit criteria:** A deterministic 20-year scenario in `tests/`; milestones gate tools and services;
sandbox keeps every tool available; both rows move to `shipped`.

### Stage 2 — Road and traffic fidelity

**Covers:** Road geometry (1), Traffic (2).
**Entry criteria:** Stage 1, or the current tree for the road-only portion; the connected-district
cut-and-restore scenario is green; p95 road acknowledgement is under 100 ms.

**Scenario:** Rebuild the starter avenue as a one-way pair, add a signalised four-way junction and
a roundabout, and paint parking on one side. Measure queue length and throughput before and after
the signal phase change. Close the bridge and verify rerouting without a broken trip.

**Exit criteria:** Lane and turn reservations exist in the network model; signal phases and
one-way rules are validated as commands; 2,000 rendered vehicles hold the frame target; both rows
move to `shipped`.

### Stage 3 — Transit and freight breadth

**Covers:** Transit (3), Cargo (4), Production (9).
**Entry criteria:** Stage 2 lane and turn model; cargo ledger identity and escrow tests still pass;
freight terminal routing exists.

**Scenario:** Build a farm, a processor and a shop in a chain. Move the batch by truck to a rail
terminal, transfer it to a port, and deliver it to the shop. Then send a passenger tram and a rail
line across the river. Cut the terminal road and confirm cargo backs up, escrow releases and the
ledger reconciles after reload.

**Exit criteria:** Rail, port and terminal inventory are modelled; intermodal cargo preserves the
inventory identity; transit modes share the lane model; rows 3, 4 and 9 move to `shipped`.

### Stage 4 — Service consequences and policy

**Covers:** Public services (6), Districts and policies (12), Accidents (13).
**Entry criteria:** Stage 3 cargo and transit; the shared dispatch loop and district budgets are
covered by tests; land acquisition already works.

**Scenario:** Trigger a collision on the only bridge and a fire in a residential block. Observe the
queue, the reroute and the damage; raise the district service budget and confirm fire and clinic
response improve. Enable one policy and verify its measured field and ledger effect.

**Exit criteria:** One incident pipeline serves road and fire events; service outcomes depend on
capacity and budget; policy effects are testable; rows 6, 12 and 13 move to `shipped`.

### Stage 5 — Seasons, climate and hazards

**Covers:** Climate (8), Seasons (15), Hazards (14).
**Entry criteria:** Stage 4 fields and production are stable; traffic speed and demand are exposed
as data; the 20-year replay is deterministic.

**Scenario:** Run a 12-month cycle. Winter raises power demand, slows roads and changes service
demand; spring restores baseline. If hazards are accepted, add one flood event on the river tile
and verify damage, repair cost and recovery. Keep the same seed and replay the year after reload.

**Exit criteria:** Climate values are explicit and constant; seasonal modifiers are testable and
documented; row 15 moves to `shipped`; row 8 either ships as the static baseline or is explicitly
closed; row 14 is either scheduled or signed off as out of scope.

### Stage 6 — Presentation and platform

**Covers:** Audio (17), Camera and photo tools (18), Modding (19), DLC (20).
**Entry criteria:** Stages 1–5, or the current tree for the independent audio and photo work; the
camera and renderer fixtures are green.

**Scenario:** Enter the city with ambience, place a road with a construction cue, open a bus line
and hear transit feedback; mute and reload. Pause in photo mode, hide the UI, capture a 1080p
image and reset. Record the modding and DLC decisions in this document.

**Exit criteria:** Audio has a persisted settings path; photo mode changes no simulation state;
rows 17 and 18 move to `shipped`; rows 19 and 20 have owner sign-off as out of scope or a new
target.

## Decisions (accepted 2026-12-11)

These were decided on 2026-12-11 under owner delegation. The rationale, the reversal trigger for each
item and the two flagged-for-review rows live in [`docs/adr/0001-parity-scope-decisions.md`](adr/0001-parity-scope-decisions.md).

| Decision               | Proposal                                                                                                                                                                                                                               | Rationale                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Districts and policies | Keep per-tile tax and service budget as the v1 policy surface; add a policy catalogue only when each policy has a modelled field to change. `accepted (ADR-0001)` · design [#40](https://github.com/deadronos/vibe-town-sim/issues/40) | A policy without a system hook is UI-only and cannot produce a testable outcome.                           |
| Accidents              | Fund one shared incident pipeline after Stage 2: a road collision and a fire incident, both dispatched by existing capacity. `accepted (ADR-0001)` · design [#39](https://github.com/deadronos/vibe-town-sim/issues/39)                | Two incident types prove service consequences without building an incident catalogue.                      |
| Hazards                | Declare out of scope for base-game parity; revisit after Seasons and Accidents as a post-parity expansion. `accepted (ADR-0001)`                                                                                                       | Hazard damage needs persistent damage and repair state that the current snapshot model does not carry.     |
| Seasons                | Add a four-season demand and travel modifier after Production; no snow-depth simulation in the first delivery. `accepted (ADR-0001)`                                                                                                   | Seasonal effects are testable on existing demand and road-speed data without a new terrain or fluid layer. |
| Land acquisition       | Keep the 2 km adjacent-tile purchase and $120 monthly upkeep; do not copy the reference game's tile count. `accepted (ADR-0001)` · design [#38](https://github.com/deadronos/vibe-town-sim/issues/38)                                  | Sixteen tiles already cover 8 × 8 km and the purchase, upkeep and reload path has regression coverage.     |
| Audio                  | Fund a minimum ambience and sound-effect pass with a persisted mute/volume setting; no dynamic score. `accepted (ADR-0001)`                                                                                                            | Audio has no simulation dependency and is the cheapest remaining parity gap.                               |
| Camera and photo tools | Ship photo mode on the existing orbit camera: pause, free camera, field of view, roll, hide UI and PNG capture; no cinematic timeline. `accepted (ADR-0001)`                                                                           | Reuses the tested camera and adds capture and HUD hiding only.                                             |
| Modding                | Out of scope for base-game parity; keep the versioned worker protocol and save schema as the documented extension point. `accepted (ADR-0001)` · design [#37](https://github.com/deadronos/vibe-town-sim/issues/37)                    | A plugin API needs schema stability that the current save format does not promise.                         |
| DLC                    | Out of scope; base-game functional parity only, with DLC content catalogues treated as a separate product decision. `accepted (ADR-0001)`                                                                                              | Matches the parity definition in review #1 and keeps the matrix about systems rather than content volume.  |

## Suggested follow-up delivery issues

These issues are **not opened** by this document. They are the proposed split once the
connected-district milestone works, which the reviewed tree already demonstrates.

| Suggested title                                             | Covers rows | Proposed stage | Depends on                            |
| ----------------------------------------------------------- | ----------- | -------------- | ------------------------------------- |
| Road geometry: lanes, one-way, roundabouts and elevation    | 1           | 2              | None; coordinate with Traffic         |
| Traffic: signals, turning, parking and walking              | 2           | 2              | Road geometry                         |
| Transit: rail, metro and station access                     | 3           | 3              | Traffic lane model; Land acquisition  |
| Freight: intermodal terminal, port and warehouse inventory  | 4           | 3              | Traffic; Transit                      |
| Production: extraction chains and specialized industry      | 9           | 3              | Freight; Zoning                       |
| Progression: milestone tree, unlocks and sandbox parity     | 10          | 1              | Public services; Transit              |
| Citizen lifepaths: cohorts, schooling, health and lifecycle | 11          | 1              | Milestones; Public services           |
| Public services: police and outcome-based coverage          | 6           | 4              | Traffic; Districts                    |
| Accidents: shared road and fire incident pipeline           | 13          | 4              | Traffic; Public services; Districts   |
| Seasons: calendar, demand and travel modifiers              | 15          | 5              | Climate baseline; Traffic; Production |
| Audio: ambience, effects and persisted settings             | 17          | 6              | None                                  |
| Camera/photo: photo mode and capture                        | 18          | 6              | None                                  |

## Version history

| Version | Change                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------- |
| 1.0.0   | Initial matrix reviewed against `2610e6e`; 20 feature families, six stages and nine decisions. |

Version rule: bump the minor version when a row status, dependency, scale target or scenario
changes; bump the major version when the parity target itself is redefined.
