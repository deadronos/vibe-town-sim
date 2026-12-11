# ADR-0001 — Parity scope decisions for the base-game matrix

- **Status:** accepted (owner-delegated, 2026-12-11)
- **Deciders:** Lars (owner; delegated the nine scope decisions), DebianVM agent (recorded and implemented them)
- **Context doc:** [`docs/parity-matrix.md`](../parity-matrix.md) (v1.0.0, PR #32, issue #24)

## Why this ADR exists

`docs/parity-matrix.md` shipped nine scope questions marked `proposed — needs owner sign-off`. The
owner delegated the decisions on 2026-12-11 with the instruction to write each assumption down where
review is cheap, prefer the reversible option when two are close, and flag anything expensive or
irreversible instead of blocking on it. This ADR is that record: decision, one-line rationale, and
the trigger that would reopen it.

Nothing here overrides an existing repo convention, issue or design document. Where one exists it is
cited in the rationale; if a later document contradicts a row below, that document wins and this ADR
should be amended rather than worked around.

## Decisions

| #   | Area                   | Decision                                                                                                                                                                         | Rationale                                                                                                                                                                            | What would change our mind                                                                                                                    |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Districts and policies | Keep per-tile tax and the service budget as the v1 policy surface; add a policy catalogue only once each policy has a modelled field to change.                                  | A policy with no system hook is UI-only and cannot produce a testable outcome; the current `city.ts` command results already name tax and service changes, so the hook point exists. | A concrete policy that cannot be expressed as a field change on existing state (e.g. a district-wide ordinance with its own simulation loop). | [#40](https://github.com/deadronos/vibe-town-sim/issues/40) |
| 2   | Accidents              | One shared incident pipeline after Stage 2: a road collision and a fire incident, dispatched by existing service capacity.                                                       | Two incident types exercise the consequence chain (dispatch → response time → local effect) without an incident catalogue; reuses the capacity work from #13.                        | Evidence that fire and collision need disjoint state (e.g. structural damage persistence) that a shared pipeline distorts.                    | [#39](https://github.com/deadronos/vibe-town-sim/issues/39) |
| 3   | Hazards                | Out of scope for base-game parity; revisit as a post-parity expansion after Seasons and Accidents.                                                                               | Hazard damage needs persistent damage/repair state that the current snapshot model does not carry; adding it now would force a save-format migration for a stretch feature.          | The save model gains persistent entity damage for another reason, making hazards cheap to add.                                                | —                                                           |
| 4   | Seasons                | Four-season demand and travel modifiers after Production; no snow-depth simulation in the first delivery.                                                                        | Seasonal effects are testable on existing demand and road-speed data with no new terrain or fluid layer — reversible: modifiers can be retuned or disabled by a constant.            | Snow-depth visual or vehicle-slip mechanics become a stated goal, which needs terrain state the current renderer does not keep.               | —                                                           |
| 5   | Land acquisition       | Keep the adjacent-tile purchase and monthly upkeep as shipped; do not copy the reference game's tile count.                                                                      | The purchase/upkeep/reload path already has regression coverage, and tile count is a content knob, not a systems gap.                                                                | Maps sized differently, or a save-format change for other reasons that makes a larger tile grid free.                                         | [#38](https://github.com/deadronos/vibe-town-sim/issues/38) |
| 6   | Audio                  | Minimum ambience and effects pass with a persisted mute/volume setting; no dynamic score.                                                                                        | Audio has no simulation dependency and is the cheapest remaining parity gap; persisted settings fit the existing config surface.                                                     | A requirement for music that reacts to city state, which is a different (stateful) subsystem.                                                 | —                                                           |
| 7   | Camera and photo tools | Ship photo mode on the existing orbit camera: pause, free camera, field of view, roll, hide UI, PNG capture; no cinematic timeline.                                              | Reuses the tested camera path (`cameraAt`) and adds only capture and HUD hiding — small, reversible, no save impact.                                                                 | A request for recorded camera paths or video export, which is a new pipeline rather than a camera feature.                                    | —                                                           |
| 8   | Modding                | Out of scope for base-game parity; keep the versioned worker protocol (`src/worker/protocol.ts`) and the save schema as the documented extension point, not a stability promise. | A plugin API needs schema stability the save format does not currently promise; documenting the extension point costs nothing and commits to nothing.                                | A decision to ship an official plugin or UGC product, which makes the schema a public contract and needs its own versioning policy.           | [#37](https://github.com/deadronos/vibe-town-sim/issues/37) |
| 9   | DLC                    | Out of scope; base-game functional parity only, with DLC content catalogues treated as a separate product decision.                                                              | Matches the parity definition in the review behind #1 and keeps the matrix about systems rather than content volume.                                                                 | A commercial decision to ship DLC content, which is a product call rather than an engineering one.                                            | —                                                           |

## Design tracks opened from this ADR

Four rows were promoted out of a one-line default into a real design pass, either because the decision surface is a subsystem of its own or because the change is hard to reverse. All four live under the milestone **`parity: post-1.0 systems`**, which was created for exactly this purpose.

| ADR row                  | Track                                                       | Why a design pass rather than a default                                                       |
| ------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 8 Modding                | [#37](https://github.com/deadronos/vibe-town-sim/issues/37) | Publishing a schema or protocol as a public contract is the one thing that is hard to un-ship |
| 5 Land acquisition       | [#38](https://github.com/deadronos/vibe-town-sim/issues/38) | Tile ownership is persisted, so any grid or pricing change is a save migration                |
| 2 Accidents              | [#39](https://github.com/deadronos/vibe-town-sim/issues/39) | New persistent incident state across ticks and saves, plus dispatch integration with #13      |
| 1 Districts and policies | [#40](https://github.com/deadronos/vibe-town-sim/issues/40) | A policy surface with real hooks and district persistence is a subsystem, not a setting       |

The remaining five rows stay as inline defaults above, because each is reversible by a constant, a settings surface, or a product call: **3 Hazards** (revisit after Seasons/Accidents), **4 Seasons** (modifier constants), **6 Audio** (settings + assets), **7 Camera and photo tools** (UI on the existing camera), **9 DLC** (a commercial decision).

The decisions themselves still stand — the tracks design _how_ to deliver them. If a track concludes that its ADR row is wrong, amend this ADR rather than diverging from it silently.

## Irreversible or expensive items

None of the nine is irreversible. Two have a lasting external effect and are marked for review rather
than silently settled:

- **Modding (#8)** — deciding to _publish_ the save schema and worker protocol as a stable contract
  would be hard to walk back, because third-party content would depend on it. This ADR deliberately
  keeps them documented-but-promised-nothing.
- **Land acquisition (#5)** — persisted tile purchases mean any future change to grid size or pricing
  needs a save migration. The decision above changes nothing on disk today, so it stays cheap.

## Consequences

- `docs/parity-matrix.md` moves these rows from `proposed — needs owner sign-off` to
  `accepted (ADR-0001)`, and the four promoted rows also name their design track (#37, #38, #39, #40).
- The four tracks are grouped under the milestone `parity: post-1.0 systems`; nothing else was moved
  into that milestone, so it stays a scope statement rather than a dumping ground.
- Follow-up delivery issues stay unopened; the matrix's suggested-issue table remains the backlog
  source so the owner can split them on their own schedule.
