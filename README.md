# Anthropic Budget for BB

Show estimated Claude Code spending against a monthly budget in Provider Usage.
The plugin reads Burn's local list-price estimates across all BB projects.
The selected host controls where the resource appears. Spending is not filtered
by host, key or subscription. Missing records, unpriced usage and activity
outside BB can cause differences from Anthropic billing. No API key is required.

## Marketplace installation

1. Enable Burn and install Anthropic Budget from BB Community.
2. On the BB server, run `bb plugin list --json`. Find the entry with
   `id` equal to `anthropic-budget` and open its `rootDir`.
3. Copy `budget.example.json` to `budget.local.json` there. Use the fields below.
   Keep a private copy outside the installation directory. An update may replace it.
4. Run `bb plugin reload anthropic-budget` and refresh Provider Usage.
   The budget stays hidden if the file is missing or invalid.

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

## Unpriced models

When Burn reports tokens with zero cost for a Claude Code model, the card
shows "Unpriced usage" and the plugin logs the model name once per reload
(`bb plugin logs anthropic-budget`). The estimate may be too low. Models
grouped under Other in Burn may go undetected.

Check the current rates before adding a price override in dollars per million
tokens. The command replaces the whole setting. Preserve any existing entries
when adapting this example.

```bash
bb plugin config burn set priceOverrides '{"claude-opus-5-6":{"input":4,"output":20,"cacheRead":0.2,"cacheWrite":5}}'
```

Past usage is repriced too. Check rates against
[Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing).
