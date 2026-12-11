import {
  createCity,
  execute,
  snapshot,
  type Change,
  type City,
  type Command,
  type Result,
} from "./city.ts";

interface Entry {
  before: City;
  changes: Change[];
}

export interface Store {
  readonly city: City;
  dispatch(command: Command): Result;
  undo(): Result;
  replace(city: City): void;
  canUndo(): boolean;
}

/**
 * Owns one city and its editable command history. Player edits are snapshotted
 * before dispatch so they can be undone. Advancing time deliberately closes
 * that window: the history clears and later undo attempts say so explicitly.
 * Undo restores the whole snapshot, so its result names the areas the reverted
 * command originally changed.
 */
export function createStore(seed: number): Store {
  let city = createCity(seed);
  let history: Entry[] = [];
  let expired = false;

  return {
    get city() {
      return city;
    },
    dispatch(command: Command): Result {
      const before = command.kind === "step" ? undefined : snapshot(city);
      const result = execute(city, command);
      if (!result.ok) return result;
      if (before) {
        history.push({ before, changes: result.changes });
        expired = false;
      } else if (history.length) {
        history = [];
        expired = true;
      }
      return result;
    },
    undo(): Result {
      const entry = history.pop();
      if (!entry) {
        return {
          ok: false,
          revision: city.revision,
          reason: expired ? "Undo window closed when the simulation advanced" : "Nothing to undo",
        };
      }
      city = entry.before;
      return { ok: true, revision: city.revision, changes: entry.changes };
    },
    replace(next: City): void {
      city = next;
      history = [];
      expired = false;
    },
    canUndo(): boolean {
      return history.length > 0;
    },
  };
}
