/**
 * The key of a test result: the content hash of each input of the test. Two runs of a test with the same key have the same
 * inputs, on each branch. Thus a pass of one run is a pass of the other.
 *
 * The inputs of a test are the files whose change selects it, by the same rules as `selectTests`. Thus the key changes
 * each time that the selection has the test. A global file is an input of each test. The lockfile is an input by the
 * resolved dependencies of the packages that the test loads, and not by its text.
 */
import { canonicalHash } from "@mark1russell7/rigor-generators";
import { lockfileClosures } from "./select-lockfile.ts";
import { globTest, packageFolderOf, referencesOf, selectTests, type TestSelectInput } from "./select-tests.ts";
import { listsOf } from "./select-traced.ts";
import { byCode } from "./workspace.ts";

/** The input of `testKeys`: a tree, with the content id of each file. */
export interface TestKeyInput extends Pick<TestSelectInput, "paths" | "texts" | "packages" | "rules" | "traced"> {
  /** The content id of each path, for example the blob id of git. A path with no id is an error. */
  readonly ids: ReadonlyMap<string, string>;
  /** The path and the text of the lockfile. With no value, the lockfile is a file as each other file. */
  readonly lockfile?: { readonly path: string; readonly text: string };
  /** The declared environment: each fact that can change a result, for example the version of Node.js and the system. */
  readonly env: Readonly<Record<string, string>>;
}

/** The key of a test file, with the files that it has. */
export interface TestKey {
  readonly path: string;
  readonly key: string;
  readonly files: readonly string[];
}

/** The version of the key. A change of the rules of the key gives a new version, so no old pass has a new key. */
const KEY_FORMAT = "test-key/1";

/** This function gives the key of each test file of a tree, in the order of the paths. */
export function testKeys(input: TestKeyInput): TestKey[] {
  const tests = input.paths.filter(globTest(input.rules.tests));
  const files = new Map<string, string[]>(tests.map((path) => [path, [path]]));
  const everyTest: string[] = [];
  const refs = referencesOf(input);
  const { paths, texts, packages, rules } = input;
  for (const path of paths) {
    // The effect of the lockfile is in `locked`, so only a test that reads its text has it as a file.
    const data = path === input.lockfile?.path ? [path] : [];
    const choice = selectTests({ changes: [{ path, status: "M" }], paths, texts, packages, rules, refs, data, ...(input.traced === undefined ? {} : { traced: input.traced }) });
    if (choice.everything) everyTest.push(path);
    else for (const test of choice.selected) if (test.path !== path) files.get(test.path)?.push(path);
  }
  const closures = input.lockfile === undefined ? undefined : lockfileClosures(input.lockfile.text);
  const folders = packages.map((pkg) => pkg.folder);
  const idOf = (path: string): string => {
    const id = input.ids.get(path);
    if (id === undefined) throw new Error(`The file ${path} has no content id.`);
    return id;
  };
  return tests.map((path) => {
    const own = [...new Set([...(files.get(path) ?? []), ...everyTest])].sort(byCode);
    // A test can start a tool of the root, so the root dependencies are an input of each test.
    const loaded = [...new Set(["", ...own.map((file) => packageFolderOf(file, folders))])].sort(byCode);
    const locked = closures === undefined ? null : loaded.map((folder) => [folder, closures.get(folder === "" ? "." : folder) ?? null]);
    // A traced test that lists a folder has the names in the folder as an input, and not the content of its files.
    const listed = listsOf(input.traced?.get(path)?.folders ?? [], paths);
    return { path, key: canonicalHash({ format: KEY_FORMAT, test: path, files: own.map((file) => [file, idOf(file)]), listed, locked, env: input.env }), files: own };
  });
}
