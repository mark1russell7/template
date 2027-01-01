/**
 * The rules of the spaces. A space is a set of packages with the same guards: the checks that each change passes before
 * the merge. A package of one space can import a package of a second space when that space has each guard of the first.
 * Else the import needs a vet: a record of the guards that ran on one exact version, pinned by its hash.
 */

/** A vet: the guards that ran on one exact version of a package. */
export interface SpaceVet {
  /** The name of the package. */
  package: string;
  version: string;
  /** The hash of the archive, in the form of the field `integrity` of pnpm-lock.yaml, for example `sha512-...`. */
  integrity: string;
  /** The guards that passed on this version. */
  guards: string[];
}

/** The spaces of the packages, as data. The check reads no network, so the owner of the spaces gives this data. */
export interface SpacePolicy {
  /** The name of the space of this repository. */
  space: string;
  /** The guards of each space, by the name of the space. */
  guards: Record<string, string[]>;
  /**
   * The space of each package, by the name of the package or by a pattern with a final `*`, for example `@x/*`. The
   * most exact key applies. `null` is no space: such a package has no guard. The rules do not examine a package that
   * no key names.
   */
  packages: Record<string, string | null>;
  /** The vets of versions of packages in less strict spaces. */
  vets?: SpaceVet[];
}

/** One version of a package in the lockfile. A version with no hash, for example from git, has no `integrity`. */
export interface LockedVersion {
  name: string;
  version: string;
  integrity?: string;
}

/** A package key of the policy with a space that lacks guards, and the names that a vet permits. */
export interface LessStrictPackages {
  /** The key of the policy: a name, or a pattern with a final `*`. */
  key: string;
  /** The space of the key, or `null`. */
  space: string | null;
  /** The guards of this repository that the space does not have. */
  missing: string[];
  /** The more exact keys of the policy that this key also matches. They have their own answer. */
  except: string[];
  /** The packages of the key with a vet for each version in the lockfile. */
  vetted: string[];
}

const matches = (key: string, name: string): boolean => (key.endsWith("*") ? name.startsWith(key.slice(0, -1)) : name === key);

/**
 * The versions in the `packages` section of a pnpm-lock.yaml. It reads only that section, with no YAML library. The
 * lockfile of pnpm 12 has two documents, and the function reads both.
 */
export function lockedVersions(yaml: string): LockedVersion[] {
  const found: LockedVersion[] = [];
  let inPackages = false;
  let entry: LockedVersion | undefined;
  for (const line of yaml.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    if (!line.startsWith(" ")) {
      inPackages = line === "packages:";
      entry = undefined;
      continue;
    }
    if (!inPackages) continue;
    if (line.startsWith("  ") && line[2] !== " " && line.endsWith(":")) {
      const key = line.slice(2, -1).replace(/^['"]/, "").replace(/['"]$/, "");
      // The first character can be the "@" of the scope.
      const at = key.indexOf("@", 1);
      entry = at === -1 ? undefined : { name: key.slice(0, at), version: key.slice(at + 1) };
      if (entry) found.push(entry);
      continue;
    }
    const start = line.indexOf("integrity: ");
    if (entry && entry.integrity === undefined && start !== -1) entry.integrity = line.slice(start + "integrity: ".length).split(/[,}\s]/, 1)[0] ?? "";
  }
  return found;
}

/**
 * The packages of the policy that this repository cannot import without a vet. A vet counts only for its package, its
 * version and its hash, and it has each missing guard. With two versions of a package in the lockfile, each needs a vet.
 *
 * @throws Error if the policy names a space with no list of guards, or a pattern with a `*` that is not at its end.
 */
export function lessStrictPackages(policy: SpacePolicy, locked: LockedVersion[]): LessStrictPackages[] {
  const guardsOf = (space: string): string[] => {
    const guards = Object.hasOwn(policy.guards, space) ? policy.guards[space] : undefined;
    if (!guards) throw new Error(`The space ${space} has no list of guards. Add it to the field guards of the spaces.`);
    return guards;
  };
  const own = guardsOf(policy.space);
  const keys = Object.keys(policy.packages).sort();
  const found: LessStrictPackages[] = [];
  for (const key of keys) {
    const star = key.indexOf("*");
    if (key === "" || (star !== -1 && star !== key.length - 1)) throw new Error(`The package pattern ${JSON.stringify(key)} of the spaces is not a name or a pattern with one * at its end.`);
    const space = policy.packages[key] ?? null;
    const had = space === null ? [] : guardsOf(space);
    const missing = own.filter((guard) => !had.includes(guard));
    if (missing.length === 0) continue;
    const except = key.endsWith("*") ? keys.filter((other) => other !== key && matches(key, other)) : [];
    const versions = locked.filter(({ name }) => matches(key, name) && !except.some((other) => matches(other, name)));
    const isVetted = ({ name, version, integrity }: LockedVersion): boolean =>
      integrity !== undefined &&
      (policy.vets ?? []).some((vet) => vet.package === name && vet.version === version && vet.integrity === integrity && missing.every((guard) => vet.guards.includes(guard)));
    const refused = new Set(versions.filter((one) => !isVetted(one)).map(({ name }) => name));
    const vetted = [...new Set(versions.map(({ name }) => name))].filter((name) => !refused.has(name)).sort();
    found.push({ key, space, missing, except, vetted });
  }
  return found;
}
