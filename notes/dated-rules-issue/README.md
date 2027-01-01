# The issue of the dated rules

The patch `conventions-audit.patch` changes `.github/workflows/conventions-audit.yml`. It waits here because a person applies each change of a workflow file.

## What it does

- It adds the job `issue` after the job `audit`. The job gets `dated-items.json` from the artifact of the audit and starts `scripts/conventions-audit/issue.ts`.
- The job has the permission `issues: write`. The job `audit` reads other repositories and keeps its read permissions.
- The job starts only after a scheduled run of `main`. It starts also after a red audit, because a break of the next 7 days makes the audit red.
- It changes the comment of the window from 14 days to 30 days.

## How to apply it

```sh
git apply notes/dated-rules-issue/conventions-audit.patch
```

Delete this folder in the same commit.

## What works without it

The daily audit already looks 30 days ahead. Its artifact has `dated-items.json`, and its summary has each break. Without the patch, no issue opens.

## The limits

- The audit reads only public repositories. A private repository gets no item from it.
- No run on GitHub has started the job yet. The tests start `issue.ts` with a false `gh`.
