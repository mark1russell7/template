// Tests dist-tag.ts of the action npm-publish: the dist-tag of each publish. "latest" goes only to a version that is
// higher than the "latest" of npm by the precedence of SemVer, so a lower version that a later run publishes does not
// move "latest" back. The end-to-end tests start the script on packument files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { describe, it } from "node:test";
import { runBlock } from "../../scripts/workflows/run-block.ts";
import { compareVersions, parseVersion, type Version } from "./changeset-check/versions.ts";
import { distTag, latestOf } from "./npm-publish/dist-tag.ts";

const script = join(import.meta.dirname, "npm-publish", "dist-tag.ts");
const action = readFileSync(join(import.meta.dirname, "npm-publish", "action.yml"), "utf8");

/** This function reads a version that the test knows is correct. */
const version = (text: string): Version => {
  const parsed = parseVersion(text);
  assert.ok(parsed, text);
  return parsed;
};

describe("compareVersions", () => {
  it("compares the numbers by value, not as text: 0.1.10 is higher than 0.1.9", () => {
    assert.equal(compareVersions(version("0.1.10"), version("0.1.9")), 1);
    assert.equal(compareVersions(version("0.1.9"), version("0.1.10")), -1);
    assert.equal(compareVersions(version("0.10.0"), version("0.9.12")), 1);
    assert.equal(compareVersions(version("10.0.0"), version("9.99.99")), 1);
  });

  it("gives 0 for the same version, and the build metadata has no effect", () => {
    assert.equal(compareVersions(version("1.2.3"), version("1.2.3")), 0);
    assert.equal(compareVersions(version("1.2.3+build.5"), version("1.2.3+build.6")), 0);
  });

  it("orders the pre-releases of semver.org item 11", () => {
    const order = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
    for (let index = 1; index < order.length; index += 1) {
      const [lower, higher] = [order[index - 1] ?? "", order[index] ?? ""];
      assert.equal(compareVersions(version(higher), version(lower)), 1, `${higher} > ${lower}`);
      assert.equal(compareVersions(version(lower), version(higher)), -1, `${lower} < ${higher}`);
    }
  });
});

describe("parseVersion", () => {
  it("refuses a text that is not a SemVer version", () => {
    for (const text of ["", "1", "1.2", "v1.2.3", "01.2.3", "1.02.3", "1.2.3-", "1.2.3-01", "1.2.3-a..b", " 1.2.3", "1.2.3 ", "latest"]) {
      assert.equal(parseVersion(text), undefined, JSON.stringify(text));
    }
  });

  it("reads the parts and the pre-release identifiers", () => {
    assert.deepEqual(parseVersion("1.2.3-rc.1+sha.abc"), { major: 1, minor: 2, patch: 3, prerelease: ["rc", "1"] });
    assert.deepEqual(parseVersion("0.0.0-bootstrap.0"), { major: 0, minor: 0, patch: 0, prerelease: ["bootstrap", "0"] });
  });
});

describe("distTag", () => {
  it("gives latest to 0.1.10 when the latest of npm is 0.1.9", () => {
    assert.deepEqual(distTag("0.1.10", "0.1.9"), { tag: "latest" });
  });

  it("gives latest-0.1 to 0.1.9 when the latest of npm is 0.1.10, and names the version that supersedes it", () => {
    assert.deepEqual(distTag("0.1.9", "0.1.10"), { tag: "latest-0.1", supersededBy: "0.1.10" });
  });

  it("gives latest-<major>.<minor> of the published version, not of the latest", () => {
    assert.deepEqual(distTag("0.1.2", "0.1.3"), { tag: "latest-0.1", supersededBy: "0.1.3" });
    assert.deepEqual(distTag("1.4.7", "2.0.0"), { tag: "latest-1.4", supersededBy: "2.0.0" });
  });

  it("gives latest when npm has no latest: a first publish", () => {
    assert.deepEqual(distTag("0.1.0", undefined), { tag: "latest" });
  });

  it("gives latest to a release above a pre-release that is the latest of npm", () => {
    assert.deepEqual(distTag("1.0.0", "1.0.0-rc.1"), { tag: "latest" });
    assert.deepEqual(distTag("0.0.1", "0.0.0-bootstrap.0"), { tag: "latest" });
  });

  it("gives next to each pre-release, also with no latest and above the latest", () => {
    assert.deepEqual(distTag("1.2.0-rc.1", "1.1.0"), { tag: "next" });
    assert.deepEqual(distTag("1.2.0-rc.1", undefined), { tag: "next" });
    assert.deepEqual(distTag("1.0.0-rc.1", "2.0.0"), { tag: "next" });
  });

  it("gives an error for a version or a latest that is not SemVer, so the step publishes nothing", () => {
    assert.ok("error" in distTag("1.2", "1.1.0"));
    assert.ok("error" in distTag("1.2.0", "beta"));
  });

  it("never gives a tag that is a SemVer range, which npm refuses", () => {
    for (const [own, latest] of [["0.1.9", "0.1.10"], ["3.12.1", "4.0.0"]] as const) {
      const result = distTag(own, latest);
      assert.ok("tag" in result);
      assert.match(result.tag, /^latest-\d+\.\d+$/u);
      assert.equal(parseVersion(result.tag), undefined);
    }
  });
});

describe("latestOf", () => {
  it("reads the latest dist-tag of a packument, or gives undefined", () => {
    assert.equal(latestOf({ "dist-tags": { latest: "0.1.3", next: "0.2.0-rc.1" } }), "0.1.3");
    assert.equal(latestOf({ "dist-tags": { next: "0.2.0-rc.1" } }), undefined);
    assert.equal(latestOf({ versions: {} }), undefined);
    assert.equal(latestOf(null), undefined);
    assert.equal(latestOf("text"), undefined);
  });
});

describe("dist-tag.ts", () => {
  const start = (packument: string, own: string): { status: number | null; stdout: string; stderr: string } => {
    const folder = mkdtempSync(join(tmpdir(), "npm-publish-"));
    try {
      const file = join(folder, "packument.json");
      writeFileSync(file, packument);
      const run = spawnSync(process.execPath, [script, own, file], { encoding: "utf8" });
      return { status: run.status, stdout: run.stdout, stderr: run.stderr };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  it("writes the tag, and the latest of npm after it for a superseded version", () => {
    assert.deepEqual(start(JSON.stringify({ "dist-tags": { latest: "0.1.9" } }), "0.1.10"), { status: 0, stdout: "latest\n", stderr: "" });
    assert.deepEqual(start(JSON.stringify({ "dist-tags": { latest: "0.1.10" } }), "0.1.9"), { status: 0, stdout: "latest-0.1 0.1.10\n", stderr: "" });
    assert.deepEqual(start(JSON.stringify({ name: "a" }), "0.1.0"), { status: 0, stdout: "latest\n", stderr: "" });
  });

  it("gives 1 for a packument that is not JSON, and for a version that is not SemVer", () => {
    const bad = start("{", "0.1.0");
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /cannot be read/u);
    const version = start(JSON.stringify({}), "0.1");
    assert.equal(version.status, 1);
    assert.match(version.stderr, /not a SemVer version/u);
  });
});

// The step "Publish" of action.yml, started by bash as GitHub starts it, with a fake curl that serves packument files
// and a fake npm that writes its arguments to a log (and can refuse a tarball with a conflict). It needs bash, so it
// does not start on Windows.
/**
 * A registry that shows a version late, on a false clock: `sleep` moves the clock, a publish uses 5 seconds, and no
 * test waits. npm serves the packument of `next` for a package from `late` seconds after its publish, or from the
 * second of `from` when another person or run publishes it.
 */
interface LateRegistry {
  readonly late: number;
  readonly next: Readonly<Record<string, unknown>>;
  readonly from?: Readonly<Record<string, number>>;
  readonly timeLimitMinutes?: string;
  /** The bytes of a tarball by its file name. */
  readonly tarballs?: Readonly<Record<string, string>>;
  /** The first looks for a package that fail: "cut" is curl 56 in the middle of the body, a number is an HTTP status. */
  readonly failedLooks?: Readonly<Record<string, readonly string[]>>;
}

/** What the step did: its end, its log, each start of npm and curl, and the times on the false clock. */
interface PublishRun {
  readonly status: number | null;
  readonly log: string;
  readonly npm: string[];
  readonly output: string;
  readonly summary: string;
  readonly looks: number;
  /** The second at which the publish of each package started. */
  readonly startedAt: Readonly<Record<string, number>>;
  /** The seconds from the start to the end of the step. */
  readonly seconds: number;
}

describe("the step Publish", { skip: process.platform === "win32" ? "the step needs bash" : false }, () => {
  /** This function starts the step on a registry of packuments and a list of tarballs, and gives what it did. */
  const publish = (
    registry: Record<string, unknown>,
    packages: readonly string[],
    fakeNpm: readonly string[] = [],
    needs?: readonly string[],
    newPackages: "error" | "warning" = "error",
    lateRegistry?: LateRegistry,
  ): PublishRun => {
    const folder = mkdtempSync(join(tmpdir(), "npm-publish-step-"));
    try {
      const bin = join(folder, "bin");
      const store = join(folder, "registry");
      const work = join(folder, "work");
      for (const path of [bin, store, join(work, "release")]) mkdirSync(path, { recursive: true });
      // A null packument is a package that npm does not have: its look gives 404.
      for (const [name, packument] of Object.entries(registry)) writeFileSync(join(store, `${name.replace("/", "__")}.json`), JSON.stringify(packument));
      writeFileSync(join(work, "release", "packages.txt"), `${packages.join("\n")}\n`);
      if (needs !== undefined) writeFileSync(join(work, "release", "needs.txt"), `${needs.join("\n")}\n`);
      writeFileSync(
        join(bin, "curl"),
        [
          "#!/usr/bin/env bash",
          'out=""; url=""',
          'while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; -w) shift 2 ;; -*) shift ;; *) url="$1"; shift ;; esac; done',
          'name="${url#https://registry.npmjs.org/}"; name="${name%%[?]*}"; name="${name//%2f/__}"',
          'echo "$name" >> "$CURL_LOG"',
          'if [ -s "$FAKE_REGISTRY/$name.failed" ]; then',
          '  failure=$(head -n 1 "$FAKE_REGISTRY/$name.failed"); sed -i 1d "$FAKE_REGISTRY/$name.failed"',
          '  if [ "$failure" = cut ]; then printf "{" > "$out"; printf 200; echo "curl: (56) Recv failure: Connection reset by peer" >&2; exit 56; fi',
          '  printf "%s" "$failure"; exit',
          "fi",
          'if [ -f "$FAKE_REGISTRY/$name.from" ] && [ "$(cat "$CLOCK")" -ge "$(cat "$FAKE_REGISTRY/$name.from")" ]; then cp "$FAKE_REGISTRY/$name.next.json" "$out"; printf 200; exit; fi',
          'if grep -qsx null "$FAKE_REGISTRY/$name.json"; then printf 404; elif [ -f "$FAKE_REGISTRY/$name.json" ]; then cp "$FAKE_REGISTRY/$name.json" "$out"; printf 200; else printf 500; fi',
          "",
        ].join("\n"),
      );
      writeFileSync(join(bin, "npm"), ["#!/usr/bin/env bash", 'echo "$*" >> "$NPM_LOG"', ...fakeNpm, ""].join("\n"));
      const clock = join(folder, "clock");
      const started = join(folder, "started");
      writeFileSync(clock, "0\n");
      writeFileSync(started, "");
      if (lateRegistry !== undefined) {
        for (const [name, packument] of Object.entries(lateRegistry.next)) writeFileSync(join(store, `${name}.next.json`), JSON.stringify(packument));
        for (const [name, bytes] of Object.entries(lateRegistry.tarballs ?? {})) writeFileSync(join(work, "release", name), bytes);
        for (const [name, failures] of Object.entries(lateRegistry.failedLooks ?? {})) writeFileSync(join(store, `${name}.failed`), `${failures.join("\n")}\n`);
        for (const [name, second] of Object.entries(lateRegistry.from ?? {})) writeFileSync(join(store, `${name}.from`), `${second}\n`);
        writeFileSync(join(bin, "date"), ["#!/usr/bin/env bash", 'if [ "$1" = +%s ]; then cat "$CLOCK"; else echo "$(cat "$CLOCK")000000000"; fi', ""].join("\n"));
        writeFileSync(join(bin, "sleep"), ["#!/usr/bin/env bash", 'echo $(($(cat "$CLOCK") + $1)) > "$CLOCK"', ""].join("\n"));
        writeFileSync(
          join(bin, "npm"),
          [
            "#!/usr/bin/env bash",
            'echo "$*" >> "$NPM_LOG"',
            'name="${2##*/}"; name="${name%.tgz}"; second=$(cat "$CLOCK")',
            'echo "$name $second" >> "$STARTED"',
            'echo $((second + 5)) > "$CLOCK"',
            `echo $((second + 5 + ${lateRegistry.late})) > "$FAKE_REGISTRY/$name.from"`,
            ...fakeNpm,
            "",
          ].join("\n"),
        );
        for (const tool of ["date", "sleep"]) chmodSync(join(bin, tool), 0o755);
      }
      for (const tool of ["curl", "npm"]) chmodSync(join(bin, tool), 0o755);
      const step = join(folder, "step.sh");
      writeFileSync(step, runBlock(action, "    - name: Publish\n"));
      const files = { npm: join(folder, "npm.log"), curl: join(folder, "curl.log"), output: join(folder, "output"), summary: join(folder, "summary") };
      for (const file of Object.values(files)) writeFileSync(file, "");
      const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", step], {
        cwd: work,
        encoding: "utf8",
        env: {
          PATH: [bin, dirname(process.execPath), process.env["PATH"] ?? ""].join(delimiter),
          DRY_RUN: "false",
          NEW_PACKAGES: newPackages,
          ACTION_PATH: join(import.meta.dirname, "npm-publish"),
          FAKE_REGISTRY: store,
          NPM_LOG: files.npm,
          CURL_LOG: files.curl,
          NPM_PUBLISH_POLL_SECONDS: lateRegistry === undefined ? "0" : "30",
          TIME_LIMIT_MINUTES: lateRegistry?.timeLimitMinutes ?? "17",
          CLOCK: clock,
          STARTED: started,
          GITHUB_OUTPUT: files.output,
          GITHUB_STEP_SUMMARY: files.summary,
        },
      });
      return {
        status: run.status,
        log: `${run.stdout}${run.stderr}`,
        npm: readFileSync(files.npm, "utf8").split("\n").filter((line) => line !== ""),
        output: readFileSync(files.output, "utf8"),
        summary: readFileSync(files.summary, "utf8"),
        looks: readFileSync(files.curl, "utf8").split("\n").filter((line) => line !== "").length,
        startedAt: Object.fromEntries(
          readFileSync(started, "utf8")
            .split("\n")
            .filter((line) => line !== "")
            .map((line): [string, number] => [line.split(" ")[0] ?? "", Number(line.split(" ")[1])]),
        ),
        seconds: Number(readFileSync(clock, "utf8")),
      };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  /** The arguments of `npm publish` for a tarball and a tag. */
  const args = (file: string, tag: string): string => `publish ./release/${file} --access public --provenance --tag ${tag} --fetch-retries 0 --logs-dir`;

  it("gives latest only above the latest of npm, latest-<major>.<minor> below it and next to a pre-release", () => {
    const result = publish(
      {
        "@scope/a": { "dist-tags": { latest: "0.1.3" }, versions: { "0.1.3": {} } },
        b: { "dist-tags": { latest: "0.1.9" }, versions: { "0.1.9": {} } },
        c: { "dist-tags": { latest: "0.1.0" }, versions: { "0.1.0": {} } },
        d: { "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": {} } },
      },
      ["@scope/a 0.1.2 scope-a-0.1.2.tgz", "b 0.1.10 b-0.1.10.tgz", "c 0.2.0-rc.1 c-0.2.0-rc.1.tgz", "d 1.0.0 d-1.0.0.tgz"],
    );
    assert.equal(result.status, 0, result.log);
    assert.equal(result.npm.length, 3, result.npm.join("\n"));
    assert.ok(result.npm[0]?.startsWith(args("scope-a-0.1.2.tgz", "latest-0.1")), result.npm.join("\n"));
    assert.ok(result.npm[1]?.startsWith(args("b-0.1.10.tgz", "latest")), result.npm.join("\n"));
    assert.ok(result.npm[2]?.startsWith(args("c-0.2.0-rc.1.tgz", "next")), result.npm.join("\n"));
    assert.equal(result.output, "published=@scope/a@0.1.2 b@0.1.10 c@0.2.0-rc.1\n");
    assert.match(result.summary, /^### Versions that did not get the dist-tag latest$/mu);
    assert.match(result.summary, /^- `@scope\/a@0\.1\.2`: dist-tag `latest-0\.1`, superseded by 0\.1\.3$/mu);
    assert.doesNotMatch(result.summary, /b@0\.1\.10|c@0\.2\.0/u);
  });

  it("writes no summary when each version gets latest", () => {
    const result = publish({ a: { "dist-tags": { latest: "0.1.9" }, versions: { "0.1.9": {} } } }, ["a 0.1.10 a-0.1.10.tgz"]);
    assert.equal(result.status, 0, result.log);
    assert.deepEqual(result.npm.map((line) => line.split(" --logs-dir")[0]), [args("a-0.1.10.tgz", "latest").split(" --logs-dir")[0]]);
    assert.equal(result.summary, "");
  });

  it("publishes nothing more after a latest that is not SemVer, and keeps the output of the versions before it", () => {
    const result = publish(
      { a: { "dist-tags": { latest: "0.1.0" }, versions: { "0.1.0": {} } }, b: { "dist-tags": { latest: "beta" }, versions: {} }, c: { versions: {} } },
      ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz", "c 0.1.0 c-0.1.0.tgz"],
    );
    assert.equal(result.status, 1, result.log);
    assert.equal(result.npm.length, 1, result.log);
    assert.equal(result.output, "published=a@0.1.1\n");
    assert.match(result.log, /::error::The step cannot choose the dist-tag of b 0\.2\.0/u);
  });

  /**
   * Lines of the fake npm that refuse the tarball of a 0.1.1 with a conflict of npm. With a packument, they also put
   * it on the registry, as another run that publishes the same version does.
   */
  const conflict = (line: string, packument?: unknown): string[] => [
    'case "$2" in',
    "  *a-0.1.1.tgz)",
    `    echo '${line}' >&2`,
    ...(packument === undefined ? [] : [`    echo '${JSON.stringify(packument)}' > "$FAKE_REGISTRY/a.json"`]),
    "    exit 1 ;;",
    "esac",
  ];
  const staged = 'npm error 409 Conflict - PUT https://registry.npmjs.org/a - Cannot publish over previously staged version "0.1.1".';
  const before = { a: { "dist-tags": { latest: "0.1.0" }, versions: { "0.1.0": {} } }, b: { "dist-tags": { latest: "0.1.0" }, versions: { "0.1.0": {} } } };

  it("counts a version that another run published as on npm after a conflict, with a warning, and goes on to the next tarball", () => {
    const after = { "dist-tags": { latest: "0.1.1" }, versions: { "0.1.0": {}, "0.1.1": {} } };
    for (const line of [staged, "npm error 403 Forbidden - PUT https://registry.npmjs.org/a - You cannot publish over the previously published versions: 0.1.1."]) {
      const result = publish(before, ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz"], conflict(line, after));
      assert.equal(result.status, 0, result.log);
      assert.equal(result.npm.length, 2, `${line}\n${result.npm.join("\n")}`);
      assert.ok(result.npm[1]?.startsWith(args("b-0.2.0.tgz", "latest")), result.npm.join("\n"));
      assert.equal(result.output, "published=b@0.2.0\n");
      assert.match(result.log, /::warning::a 0\.1\.1 is on npm, but another run published it/u);
      assert.equal(result.looks, 3, result.log);
    }
  });

  it("stops with an error when the version of a conflict does not come on npm in 20 looks, and does not try again", () => {
    const result = publish(before, ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz"], conflict(staged));
    assert.equal(result.status, 1, result.log);
    assert.equal(result.npm.length, 1, result.npm.join("\n"));
    assert.equal(result.output, "published=\n");
    assert.equal(result.looks, 21, result.log);
    assert.match(result.log, /::error::npm gave a conflict for a 0\.1\.1, but the version did not come on npm in 20 looks/u);
  });

  // A fake npm that puts the published a 0.1.1 on the registry, as npm does once it serves the version.
  const serves = [
    'case "$2" in',
    "  *a-0.1.1.tgz)",
    `    echo '${JSON.stringify({ "dist-tags": { latest: "0.1.1" }, versions: { "0.1.0": {}, "0.1.1": {} } })}' > "$FAKE_REGISTRY/a.json" ;;`,
    "esac",
  ];

  it("waits until npm serves a dependency that the run published before it publishes the dependent (client run 46369929508)", () => {
    const result = publish(before, ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz"], serves, ["b a"]);
    assert.equal(result.status, 0, result.log);
    assert.equal(result.npm.length, 2, result.npm.join("\n"));
    assert.match(result.log, /npm serves a 0\.1\.1, a dependency of b\./u);
    // a, b, then one look for a before the publish of b
    assert.equal(result.looks, 3, result.log);
    assert.equal(result.output, "published=a@0.1.1 b@0.2.0\n");
  });

  it("publishes the dependent with a warning when npm does not serve the dependency in 20 looks", () => {
    const result = publish(before, ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz"], [], ["b a"]);
    assert.equal(result.status, 0, result.log);
    assert.equal(result.npm.length, 2, result.npm.join("\n"));
    assert.equal(result.looks, 22, result.log);
    assert.match(result.log, /::warning::npm did not serve a 0\.1\.1 in 20 looks\. b goes to npm before it/u);
  });

  it("does not wait for a dependency that the run did not publish, nor with no needs.txt", () => {
    const onNpm = { ...before, a: { "dist-tags": { latest: "0.1.1" }, versions: { "0.1.0": {}, "0.1.1": {} } } };
    const skipped = publish(onNpm, ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz"], [], ["b a"]);
    assert.equal(skipped.status, 0, skipped.log);
    assert.equal(skipped.looks, 2, skipped.log);
    const none = publish(before, ["a 0.1.1 a-0.1.1.tgz", "b 0.2.0 b-0.2.0.tgz"]);
    assert.equal(none.status, 0, none.log);
    assert.equal(none.looks, 2, none.log);
  });

  // a is new. b needs a, c needs only b, and d needs nothing. e needs a too, but its version is on npm already.
  const withNew = { ...before, a: null, c: before.b, d: before.b, e: { "dist-tags": { latest: "0.2.0" }, versions: { "0.2.0": {} } } };
  const tarballs = ["a 0.1.0 a.tgz", "b 0.2.0 b.tgz", "c 0.2.0 c.tgz", "d 0.2.0 d.tgz", "e 0.2.0 e.tgz"];
  const needs = ["b a", "c b", "e a"];

  it("skips each dependent of a new package, also through another package, and publishes the rest", () => {
    for (const mode of ["warning", "error"] as const) {
      const result = publish(withNew, tarballs, [], needs, mode);
      assert.equal(result.status, mode === "warning" ? 0 : 1, result.log);
      assert.deepEqual(result.npm.map((line) => line.split(" ")[1]), ["./release/d.tgz"], mode);
      assert.equal(result.output, "published=d@0.2.0\n");
      assert.match(result.log, new RegExp(`::${mode}::These packages are not on npm.*: a\\. `, "u"));
      assert.match(result.log, /::warning::This run does not publish b 0\.2\.0, because npm cannot install it: a is not on npm\./u);
      assert.match(result.log, /::warning::This run does not publish c 0\.2\.0, because npm cannot install it: b is not on npm\./u);
      assert.equal(result.summary, "### Versions that wait for a new package\n\n- `b@0.2.0`: needs a\n- `c@0.2.0`: needs b\n");
      // 6 looks for the new package, then one look for each other package.
      assert.equal(result.looks, 10, result.log);
    }
  });

  it("publishes the packages beside a new package when no package needs it, with no summary", () => {
    const result = publish(withNew, tarballs, [], ["c b"], "warning");
    assert.equal(result.status, 0, result.log);
    assert.equal(result.output, "published=b@0.2.0 c@0.2.0 d@0.2.0\n");
    assert.equal(result.summary, "");
  });

  const old = { "dist-tags": { latest: "0.1.0" }, versions: { "0.1.0": {} } };
  const current = { "dist-tags": { latest: "0.2.0" }, versions: { "0.1.0": {}, "0.2.0": {} } };
  /** The registry before a release of these packages, and the line of each package in packages.txt. */
  const release = (names: readonly string[]): { registry: Record<string, unknown>; next: Record<string, unknown>; lines: string[] } => ({
    registry: Object.fromEntries(names.map((name) => [name, old])),
    next: Object.fromEntries(names.map((name) => [name, current])),
    lines: names.map((name) => `${name} 0.2.0 ${name}.tgz`),
  });

  it("looks for all new packages in the same 150 seconds, with and without needs.txt (client run 51287963479)", () => {
    const { registry, next, lines } = release(["a", "new1", "b", "new2", "c", "new3", "d", "new4"]);
    const some = { ...registry, new1: null, new2: null, new3: null, new4: null };
    for (const list of [["d a"], undefined]) {
      const result = publish(some, lines, [], list, "warning", { late: 0, next });
      assert.equal(result.status, 0, result.log);
      assert.equal(result.output, "published=a@0.2.0 b@0.2.0 c@0.2.0 d@0.2.0\n");
      assert.match(result.log, /::warning::These packages are not on npm.*: new1 new2 new3 new4\. /u);
      // Five waits of 30 seconds and four publishes of 5 seconds. One package after the other, it is 620 seconds.
      assert.ok(result.seconds <= 170, `${result.seconds} seconds\n${result.log}`);
    }
  });

  it("waits one time for the dependencies of one level, and publishes a package that needs nothing before the wait", () => {
    const { registry, next, lines } = release(["a", "a-user", "b", "b-user", "both", "free"]);
    const needs = { "a-user": ["a"], "b-user": ["b"], both: ["a-user", "b-user"] };
    const result = publish(registry, lines, [], Object.entries(needs).map(([name, list]) => `${name} ${list.join(" ")}`), "error", { late: 100, next });
    assert.equal(result.status, 0, result.log);
    assert.equal(result.output, "published=a@0.2.0 a-user@0.2.0 b@0.2.0 b-user@0.2.0 both@0.2.0 free@0.2.0\n");
    const at = result.startedAt;
    for (const [name, list] of Object.entries(needs)) {
      for (const dependency of list) {
        assert.ok((at[name] ?? 0) >= (at[dependency] ?? Infinity) + 105, `npm serves ${dependency} before the publish of ${name}: ${JSON.stringify(at)}`);
      }
    }
    assert.ok((at["free"] ?? Infinity) < (at["a-user"] ?? 0), JSON.stringify(at));
    // Two levels of waits, each about 120 seconds. One package after the other, there are three waits or more.
    assert.ok(result.seconds < 300, `${result.seconds} seconds ${JSON.stringify(at)}`);
  });

  it("keeps the sequence when npm shows a new package after some looks, with and without needs.txt", () => {
    const { registry, next, lines } = release(["a", "b"]);
    const bootstrap = { "dist-tags": { bootstrap: "0.0.0-bootstrap.0" }, versions: { "0.0.0-bootstrap.0": {} } };
    for (const list of [["b a"], undefined]) {
      const result = publish({ ...registry, a: null }, lines, [], list, "error", { late: 0, next: { ...next, a: bootstrap }, from: { a: 50 } });
      assert.deepEqual(Object.keys(result.startedAt), ["a", "b"], result.log);
      assert.equal(result.status, 0, result.log);
      assert.ok((result.startedAt["a"] ?? 0) >= 50, JSON.stringify(result.startedAt));
    }
  });

  it("reads the packument again after a wait, so latest does not go back to a version below the new latest", () => {
    const { registry, next, lines } = release(["a", "b"]);
    const higher = { "dist-tags": { latest: "0.3.0" }, versions: { "0.1.0": {}, "0.3.0": {} } };
    const result = publish(registry, lines, [], ["b a"], "error", { late: 100, next: { ...next, b: higher }, from: { b: 40 } });
    assert.equal(result.status, 0, result.log);
    assert.ok(result.npm[1]?.startsWith(args("b.tgz", "latest-0.2")), result.npm.join("\n"));
  });

  it("stops before the time limit with the packages that are left, and a second start publishes only those", () => {
    const { registry, next, lines } = release(["a", "b", "c", "free"]);
    const needs = ["b a", "c b"];
    const first = publish(registry, lines, [], needs, "error", { late: 100, next, timeLimitMinutes: "3" });
    assert.equal(first.status, 1, first.log);
    assert.ok(first.seconds < 180, `${first.seconds} seconds`);
    assert.equal(first.output, "published=a@0.2.0 b@0.2.0 free@0.2.0\n");
    assert.match(first.log, /::error::The time limit of 3 minutes is over or too near/u);
    assert.match(first.log, /::error::The step stopped before the end\. Packages that are left: 1 \(c@0\.2\.0\)\./u);
    assert.equal(first.summary, "### Packages that are left\n\n- c@0.2.0\n");
    const second = publish({ ...registry, a: current, b: current, free: current }, lines, [], needs, "error", { late: 100, next, timeLimitMinutes: "3" });
    assert.equal(second.status, 0, second.log);
    assert.equal(second.output, "published=c@0.2.0\n");
    assert.equal(second.summary, "");
  });

  it("does not start a long wait for a new try of npm when the time limit comes before its end", () => {
    const { registry, next, lines } = release(["a", "b"]);
    const result = publish(registry, lines, ["echo 'npm error code E429' >&2", "exit 1"], [], "error", { late: 0, next, timeLimitMinutes: "1" });
    assert.equal(result.status, 1, result.log);
    assert.equal(result.npm.length, 1, result.log);
    assert.match(result.summary, /^- a@0\.2\.0\n- b@0\.2\.0$/mu);
  });

  it("looks again after a cut connection (curl 56), a 429 or a 5xx, and publishes each package", () => {
    const { registry, next, lines } = release(["a", "b"]);
    const result = publish(registry, lines, [], ["b a"], "error", { late: 0, next, failedLooks: { a: ["cut", "503", "429"] } });
    assert.equal(result.status, 0, result.log);
    assert.equal(result.output, "published=a@0.2.0 b@0.2.0\n");
    assert.match(result.log, /The connection to the registry failed for a \(curl 56\)\. Look 1 of 6; the next look starts in 30 seconds\./u);
    assert.match(result.log, /The registry gave HTTP 503 for a\. Look 2 of 6/u);
    assert.equal(result.startedAt["a"], 90, result.log);
  });

  it("stops after 6 failed looks one after the other, names the cause and publishes nothing", () => {
    const { registry, next, lines } = release(["a"]);
    const result = publish(registry, lines, [], undefined, "error", { late: 0, next, failedLooks: { a: Array.from({ length: 6 }, () => "cut") } });
    assert.equal(result.status, 1, result.log);
    assert.deepEqual(result.npm, []);
    assert.equal(result.looks, 6, result.log);
    assert.match(result.log, /::error::The connection to the registry failed for a \(curl 56\)\. This is look 6 of 6/u);
    assert.match(result.log, /Packages that are left: 1 \(a@0\.2\.0\)/u);
  });

  it("stops at the first look for a status that a new look does not change", () => {
    const { registry, next, lines } = release(["a"]);
    const result = publish(registry, lines, [], undefined, "error", { late: 0, next, failedLooks: { a: ["403"] } });
    assert.equal(result.status, 1, result.log);
    assert.equal(result.looks, 1, result.log);
  });

  it("counts a version as published when npm took it before the connection was cut, by the bytes of its tarball", () => {
    // The first publish reaches npm and its answer is lost. The second one gets the conflict of the same version.
    const cutAnswer = (integrity: string): string[] => [
      'if [ "$(wc -l < "$NPM_LOG")" = 1 ]; then',
      `  echo '${JSON.stringify({ "dist-tags": { latest: "0.1.1" }, versions: { "0.1.0": {}, "0.1.1": { dist: { integrity } } } })}' > "$FAKE_REGISTRY/a.json"`,
      '  echo "npm error network socket hang up" >&2; exit 1',
      "fi",
      'echo "npm error 403 Forbidden - You cannot publish over the previously published versions: 0.1.1." >&2; exit 1',
    ];
    const bytes = "the tarball of this run";
    const own = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    const run = (integrity: string): PublishRun =>
      publish({ a: before.a }, ["a 0.1.1 a-0.1.1.tgz"], cutAnswer(integrity), undefined, "error", { late: 0, next: {}, tarballs: { "a-0.1.1.tgz": bytes } });
    const mine = run(own);
    assert.equal(mine.status, 0, mine.log);
    assert.equal(mine.output, "published=a@0.1.1\n");
    assert.match(mine.log, /npm took a 0\.1\.1 from an earlier try of this run/u);
    const other = run("sha512-other");
    assert.equal(other.status, 0, other.log);
    assert.equal(other.output, "published=\n");
    assert.match(other.log, /::warning::a 0\.1\.1 is on npm, but another run published it/u);
  });

  it("refuses a time limit that is not a whole number above 0, and publishes nothing", () => {
    const { registry, next, lines } = release(["a"]);
    for (const timeLimitMinutes of ["", "0", "1.5", "ten"]) {
      const result = publish(registry, lines, [], [], "error", { late: 0, next, timeLimitMinutes });
      assert.equal(result.status, 1, result.log);
      assert.equal(result.npm.length, 0);
      assert.match(result.log, /::error::The input time-limit-minutes is/u);
    }
  });
});
