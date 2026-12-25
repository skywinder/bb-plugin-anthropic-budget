# Anthropic Budget for BB

Show estimated Claude Code spending against a monthly budget in Provider Usage.
The plugin reads Burn's local list-price estimates across all BB projects.
The selected host controls where the resource appears. Spending is not filtered
by host, key or subscription. Missing records, unpriced usage and activity
outside BB can cause differences from Anthropic billing. No API key is required.

## Local installation

1. Enable Burn on the BB server. In this checkout run `npm ci`.
2. Copy `budget.example.json` to `budget.local.json` in the package root.
   Set `hostId` to the target BB machine ID (see `bb machine list`),
   `limitUsd` to a positive dollar amount, `resetDay` to a day from 1 to 28,
   and `firstTrackedDay` to the earliest date to count (YYYY-MM-DD).
3. Run `bb plugin build` and `bb plugin install .`. Refresh Provider Usage.
   After editing the local file run `bb plugin reload anthropic-budget`.
   A missing or invalid configuration hides the resource and logs a warning.

The cycle resets at midnight in the BB server's local time zone.
Keep the ignored local file private. It is read at runtime and excluded from
the npm package. For development run `npm run typecheck` and `npm test`
with Node.js 22.13 or newer.
