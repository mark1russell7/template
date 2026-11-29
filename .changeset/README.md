# Changesets

Each pull request that changes a published package adds a changeset: run `pnpm exec changeset`, choose the
packages and the kind of change (patch, minor or major), and write one line for the CHANGELOG. Do not change the
`version` field of a package. The release on main opens the pull request "Version the packages", and its merge
publishes. Thus no pull request loses its version number to a release of main during its CI.
