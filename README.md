# Anthropic Budget for BB

Show estimated Claude Code spending against a monthly budget in Provider Usage.
The plugin reads Burn's local list-price estimates across all BB projects.
The selected host controls where the resource appears. Spending is not filtered
by host, key or subscription. Missing records, unpriced usage and activity
outside BB can cause differences from Anthropic billing. No API key is required.

## Unpriced models

Burn counts tokens of a model missing from its built-in price table at $0. The
label then reads "Unpriced usage", the amount is a lower bound, and the plugin
log names the model (`bb plugin logs anthropic-budget`). Until Burn adds the
model, set its rates in dollars per million tokens. The setting replaces the
whole JSON value, so keep any existing entries:

```bash
bb plugin config burn set priceOverrides '{"claude-opus-5-6":{"input":4,"output":20,"cacheRead":0.2,"cacheWrite":5}}'
```

Past usage is repriced too. Check rates against
[Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing).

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
