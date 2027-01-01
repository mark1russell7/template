# The first user of the slow phone limits

The slow phone pass of `site-pages check` has two arms, a file of limits and the time of one frame. The site of `metrograph-labs/canon` has its own job for these three things, `timing.yml`. This note tells the steps that remove it. They are in that repository, after the release of `@mark1russell7/site-pages` with the fields.

## The settings

In the `package.json` at the root of the repository, in place of the field `slowPhone` that `sitePages` has there. The site check starts in the root and reads only that file:

```json
"slowPhone": {
  "rounds": 7,
  "marks": ["canon-3d-live"],
  "frame": { "focus": ".kernel .live canvas", "key": "o", "ready": ".kernel .live[data-view=orrery]" },
  "limits": "slow-phone.json"
}
```

In `slow-phone.json` at the root:

```json
{
  "format": "site-pages-slow-phone/1",
  "measures": {
    "firstPaint": { "budget": 1000 },
    "mark:canon-3d-live": { "budget": 4400 },
    "frame": { "budget": 16.7 }
  },
  "runs": []
}
```

- The runs of `home-timing.json` are from a different screen size, so do not copy them. Add 5 runs of the new pass.
- The budget of the live scene is 4400 ms until then. The design budget of 2500 ms is below each of the 9 runs, so it fails at once. The worst run is 3618 ms, and the spread is 734 ms.
- No run on `main` has a time of a frame. Look at the first runs of the pass before you trust its budget.

## The order

1. Wait for the release. Then move the pin of the template in the workflows to a commit with the new bundle.
2. Add the settings and the file above.
3. Give the bytes of the first screen and of the 3D code a limit with `--budget` of the site check. The pass does not count bytes.
4. Delete `timing.yml` and `home-timing.json`. In `packages/gates/src`, delete `timing.ts`, its test and `timing-main.ts`. Remove the exception of `timing.yml` in the root `package.json`.
5. `rungs.yml` also starts `scripts/map-timing.ts`. Keep that script until `rungs.yml` reads the times of the pass.
