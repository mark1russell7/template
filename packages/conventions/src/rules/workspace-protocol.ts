/**
 * The rule `workspace-protocol`: a package uses another package of the workspace through `workspace:`. A public package
 * uses `workspace:^` for a runtime dependency, because pnpm publishes `workspace:*` as an exact version.
 */
import { keyLine, specifiersOf, type Break, type PackageInfo, type Rule } from "../rule.ts";

/** The fields that use `workspace:`. A peer dependency often keeps a range for its users, so it is not one of them. */
const FIELDS = ["dependencies", "devDependencies", "optionalDependencies"] as const;

/** The fields that npm users of a public package install. */
const RUNTIME_FIELDS = ["dependencies", "peerDependencies"] as const;

/** The form of a runtime dependency of a public package. */
const CARET = "workspace:^";

/** The day from which an exact runtime dependency fails the check. Before it, the break is a warning. */
const CARET_FAILS_FROM = "2027-01-15";

const CARET_FIX = `Use "${CARET}", then start pnpm install and commit the lockfile.`;

/** This function tells if a specifier publishes a version that is not a caret range. */
const isNotCaret = (spec: string): boolean => spec.startsWith("workspace:") && !spec.startsWith(CARET);

/**
 * This function gives a break for each runtime dependency of a public package that npm gets with no caret range. Each
 * break has the same edit, which corrects all of them, because a fix writes one edit of a file in each pass.
 */
function caretBreaks(info: PackageInfo, names: ReadonlySet<string>): Break[] {
  if (info.manifest["private"] === true) return [];
  const lines = info.text.split("\n");
  const found: { field: string; name: string; spec: string; line: number | undefined }[] = [];
  for (const field of RUNTIME_FIELDS) {
    for (const [name, spec] of specifiersOf(info.manifest, field)) {
      if (!names.has(name) || name === info.manifest["name"] || !isNotCaret(spec)) continue;
      const line = keyLine(info.text, field, name);
      found.push({ field, name, spec, line });
      const text = line === undefined ? undefined : lines[line - 1];
      // Only a line with one entry is certain: a manifest on one line needs a person
      const entry = `${JSON.stringify(name)}: ${JSON.stringify(spec)}`;
      if (line !== undefined && text?.trim().replace(/,$/, "") === entry) lines[line - 1] = text.replace(JSON.stringify(spec), () => JSON.stringify(CARET));
    }
  }
  const after = lines.join("\n");
  return found.map(({ field, name, spec, line }) => ({
    file: info.file,
    ...(line === undefined ? {} : { line }),
    message: `${field} "${name}" is "${spec}" in a public package, so npm gets no caret range.`,
    fix: CARET_FIX,
    ...(after === info.text ? {} : { edits: [{ file: info.file, before: info.text, after }] }),
  }));
}

export const workspaceProtocol: Rule = {
  id: "workspace-protocol",
  title: "A dependency on a package of this workspace uses the `workspace:` protocol, and a runtime dependency of a public package uses `workspace:^`.",
  reason:
    "A version range or a git ref of a package of the same repository gets an old copy from the registry or from git, not the source next to it. Then a change and its test do not meet. pnpm publishes `workspace:*` as an exact version, so an npm user gets a second copy of the package after its next patch.",
  fix: 'Use `"workspace:^"` for a runtime dependency of a public package, and `"workspace:*"` for each other dependency. pnpm writes the real version when it publishes the package.',
  sources: [
    { repo: "client", rule: "workspace-protocol", doc: "CLAUDE.md:52" },
    { repo: "client", rule: "workspace-deps", doc: "CLAUDE.md:52" },
    { repo: "coeval", rule: "pinned-deps", doc: "CLAUDE.md:41" },
    { repo: "headroom", rule: "non-npm-deps-pinned", doc: "CLAUDE.md:38" },
    { repo: "crawler", rule: "mcp-workspace-dep", doc: "CLAUDE.md:55" },
  ],
  options: {
    prefix: { type: "string", default: "workspace:", description: 'The start of each specifier, for example "workspace:*" to refuse "workspace:^". With a prefix that refuses "workspace:^", the rule does not ask for it.' },
  },
  check(context, options) {
    const prefix = typeof options["prefix"] === "string" ? options["prefix"] : "workspace:";
    const names = new Set(context.packages.map((info) => info.manifest["name"]).filter((name): name is string => typeof name === "string"));
    const breaks: Break[] = [];
    for (const info of [context.rootPackage, ...context.packages]) {
      for (const field of FIELDS) {
        for (const [name, spec] of specifiersOf(info.manifest, field)) {
          if (!names.has(name) || name === info.manifest["name"] || spec.startsWith(prefix)) continue;
          const line = keyLine(info.text, field, name);
          breaks.push({
            file: info.file,
            ...(line === undefined ? {} : { line }),
            message: `${field} "${name}" is "${spec}", but "${name}" is a package of this workspace.`,
            fix: `Use "${prefix === "workspace:" ? "workspace:*" : prefix}".`,
          });
        }
      }
      if (CARET.startsWith(prefix)) breaks.push(...caretBreaks(info, names));
    }
    return breaks;
  },
  // The form workspace:^ is a later check of an old rule, so only its breaks warn until its day
  decide(_options, state) {
    if (state.today >= CARET_FAILS_FROM || state.breaks.some((item) => item.fix !== CARET_FIX)) return undefined;
    return `A runtime dependency of a public package with no "${CARET}" fails from ${CARET_FAILS_FROM}.`;
  },
};
