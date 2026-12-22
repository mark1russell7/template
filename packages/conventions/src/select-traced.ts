/**
 * The traced inputs of the tests: the files that a test file reads at run time. The import graph does not have them, for
 * example a fixture with a computed name. A tracer in the test runner writes one record `test-inputs/1` for each process
 * of a full run on the default branch. `selectTests` adds these files to the inputs of the test.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The format of the record of one process. */
export const TEST_INPUTS_FORMAT = "test-inputs/1";

/** The files that a test file reads, and the folders that it lists. Each path starts at the root of the workspace. */
export interface TracedInputs {
  readonly files: ReadonlySet<string>;
  readonly folders: ReadonlySet<string>;
}

const texts = (value: unknown): string[] | undefined => (Array.isArray(value) && value.every((item) => typeof item === "string") ? value : undefined);

/**
 * This function gives the traced inputs of each test file from the texts of the records. A test file can have more records:
 * one for each child process. A record that is not in the format gives no inputs, because the trace only adds tests.
 */
export function parseTraced(records: Iterable<string>): Map<string, TracedInputs> {
  const all = new Map<string, { files: Set<string>; folders: Set<string> }>();
  for (const record of records) {
    let value: unknown;
    try {
      value = JSON.parse(record);
    } catch {
      continue;
    }
    if (typeof value !== "object" || value === null) continue;
    const { format, test, files, folders } = value as Record<string, unknown>;
    const read = texts(files);
    const listed = texts(folders);
    if (format !== TEST_INPUTS_FORMAT || typeof test !== "string" || read === undefined || listed === undefined) continue;
    const inputs = all.get(test) ?? { files: new Set(), folders: new Set() };
    for (const file of read) inputs.files.add(file);
    for (const folder of listed) inputs.folders.add(folder);
    all.set(test, inputs);
  }
  return all;
}

/** This function reads the records of a folder. A folder that does not exist gives no records. */
export function readTraced(folder: string): Map<string, TracedInputs> {
  let names: string[];
  try {
    names = readdirSync(folder).filter((name) => name.endsWith(".json"));
  } catch {
    return new Map();
  }
  return parseTraced(names.sort().map((name) => readFileSync(join(folder, name), "utf8")));
}

/** This function tells if a changed file is an input of a test. A new or a removed file also changes the list of its folder. */
export function readsChange(inputs: TracedInputs, change: { readonly path: string; readonly status: string }): boolean {
  if (inputs.files.has(change.path)) return true;
  const slash = change.path.lastIndexOf("/");
  return change.status !== "M" && inputs.folders.has(slash === -1 ? "" : change.path.slice(0, slash));
}
