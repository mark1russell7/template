# Proposal: refresh the version pull request on each merge

This note is a proposal of 2026-12-23. No file of the release changes with it. The owner of the releases decides.

## What goes wrong

- A merge that changes only tests does not refresh an open pull request "Version the packages".
- In one repository, a merge with a changeset started no release run. A person then started `release.yml` by hand.

## The causes

### The path filter has no test files

`release.yml` starts on a push to `main` only for these paths:

```yaml
paths: ["package.json", "packages/*/package.json", ".changeset/*.md", "pnpm-lock.yaml"]
```

A merge with none of these files starts no run. The branch `changeset-release/main` then stays on the older commit of `main`.

The same filter has a worse case. The step "The commit is the head of main" of `reusable-release-version.yml` stops the update when `main` has a newer commit. It waits for the run of the newer commit. That run does not come when the newer commit has only tests. So a new changeset gives no version pull request until the next release run.

### One repository has an older filter

The filter of that repository is `paths: ["packages/*/package.json"]`. It has no `.changeset/*.md`, so a merge with only a changeset starts no run. Two merges of 2026-12-23 show it.

The rule `release-mode` of the conventions adds the changeset path to an older filter. It knows only a filter that has the root `package.json`. So it gives no finding for this repository.

Two other causes are not true. No commit message had a skip mark. A push with more than 300 files still starts the run, because `.changeset/` sorts first.

## The proposal

### 1. A small workflow with no path filter

The workflow calls the shared job on each push to `main`. It publishes nothing, and it has no OIDC token. With no changeset that waits, the job changes nothing.

```diff
diff --git a/.github/workflows/version-refresh.yml b/.github/workflows/version-refresh.yml
new file mode 100644
index 0000000..69d46d6
--- /dev/null
+++ b/.github/workflows/version-refresh.yml
@@ -0,0 +1,31 @@
+# The refresh of the version pull request (RELEASING.md, "Changesets"). release.yml starts only for a change of its
+# "paths". A merge with no such file, for example a merge of tests only, starts no release run. Then the version pull
+# request stays on the older commit of main. The same merge can also stop the first update: the job "version" of an older
+# release run finds that its commit is not the head of main, and it waits for a newer run that does not come.
+#
+# This workflow starts on each push to main. With no changeset that waits, the Changesets action changes nothing. It
+# publishes nothing, and it has no OIDC token.
+name: Version refresh
+
+on:
+  push:
+    branches: [main]
+
+permissions: {}
+
+# Only the head of main changes the pull request, so an older run that waits has no work
+concurrency:
+  group: version-refresh
+  cancel-in-progress: false
+
+jobs:
+  version:
+    name: Version pull request
+    uses: ./.github/workflows/reusable-release-version.yml
+    permissions:
+      contents: write
+      pull-requests: write
+    with:
+      app-id: ${{ vars.VERSION_PR_APP_ID }}
+    secrets:
+      app-key: ${{ secrets.VERSION_PR_APP_KEY }}
```

Another repository calls `mark1russell7/template/.github/workflows/reusable-release-version.yml@<commit>` in the same file.

### 2. The new filter in the repository with the older filter

```diff
-    paths: ["packages/*/package.json"]
+    paths: ["package.json", "packages/*/package.json", ".changeset/*.md", "pnpm-lock.yaml"]
```

### 3. The rule finds the older filter

```diff
diff --git a/packages/conventions/src/rules/release-mode.ts b/packages/conventions/src/rules/release-mode.ts
index efc56b5..4537057 100644
--- a/packages/conventions/src/rules/release-mode.ts
+++ b/packages/conventions/src/rules/release-mode.ts
@@ -133,13 +133,14 @@ const PATHS_FLOW = /^( {4}paths:[ \t]*\[)([^\]]*)(\][ \t]*(#.*)?)$/u;
 const PATHS_BLOCK = /^ {4}paths:\s*(#.*)?$/u;
 
 /**
- * This function tells if path items are the filter of the template: the root package.json, and no changeset path. A
+ * This function tells if path items are the filter of the template: the root package.json or the package.json of each
+ * package, and no changeset path. A
  * different filter (for example only packages/client/package.json, with its own gate of the version) is the own model of
  * its repository, and does not change.
  */
 function isTemplateFilter(items: readonly string[]): boolean {
   const paths = items.map((item) => item.trim().replace(/^-\s*/u, "").replace(/^["']|["']$/gu, ""));
-  return paths.includes("package.json") && !paths.some((path) => path.startsWith(".changeset/"));
+  return (paths.includes("package.json") || paths.includes("packages/*/package.json")) && !paths.some((path) => path.startsWith(".changeset/"));
 }
 
 /**
```

A filter that names one package stays as it is, because that repository has its own gate. The change needs a test with the filter `packages/*/package.json`, and a patch changeset of `@mark1russell7/conventions`.

## The costs and the risks

- Each merge starts one job of approximately 1 minute.
- A refresh pushes the version branch, so the CI of the version pull request starts again.
- The job of the new workflow and the job `version` of `release.yml` share the group `release-version`. GitHub keeps only the newest job that waits. So a refresh can cancel a `version` job that waits with a list of drift packages. The next release run finds the drift again.
- `release.yml` with no path filter is not a good alternative. Each merge then starts a release build, and the check "No open release" waits more frequently.

## What was tested

- The conventions rules and the tools check accept the new workflow.
- The tests of the rule `release-mode` pass with the patch of the rule.
- The new workflow did not run on GitHub.
