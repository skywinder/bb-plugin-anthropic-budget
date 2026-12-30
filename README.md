# Anthropic Budget for BB

Show estimated Claude Code spending against a monthly budget in Provider Usage.
The plugin reads Burn's local list-price estimates across all BB projects.
The selected host controls where the resource appears. Spending is not filtered
by host, key or subscription. Missing records, unpriced usage and activity
outside BB can cause differences from Anthropic billing. No API key is required.

## Screenshots

Open **Provider usage** in the sidebar and expand **Monthly budget** under
**Claude Code** to see spending, the limit and the next reset. This example
shows 85% used and about $7.53 left.

<img src="screenshots/sidebar.png" width="434" alt="Expanded sidebar card showing $42.47 spent, $7.53 left and a Friday midnight reset">

Open **Settings → Installed plugins → Provider usage** for a larger view.
In this example, estimated spending exceeds the monthly limit by $2.75.

<img src="screenshots/settings.png" width="638" alt="Provider usage settings showing $52.75 spent against a $50 budget, about $2.75 over">

## Marketplace installation

1. Enable Burn and install [Anthropic Budget](https://getbb.app/marketplace/anthropic-budget) from BB Community.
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

## Calibrating the estimate

For priced Claude Code usage the card shows the estimated amount left or
over budget. Expand the row to see spending and the limit in dollars.
The compact percentage rounds to a whole number.

Burn can still be reading threads for any provider when it returns Claude
Code spending. The plugin retries each incomplete date range once when time permits. If reads
are still pending, **Partial data** marks the available estimate. Refresh
Provider Usage and wait for **Monthly budget** before calibrating. A partial
report without any Claude Code figures gives a refresh error to avoid
showing a false zero.

### Enter your remaining balance

1. Open **Settings → Installed plugins → Anthropic Budget → Calibrate spending**.
2. Enter the remaining USD balance for the same budget, accounts and time
   period. Use `7.53` for $7.53 left, `0` at the limit, or `-2.75` for a
   $2.75 overage. Decimal commas also work.
3. Select **Calculate**. Check the budget limit, Burn estimate, adjusted
   spending and proposed multiplier. Cancel or edit the input to start over.
4. Select **Save multiplier** within two minutes and before the cycle resets.
   Refresh Provider Usage. No plugin reload is needed.

<img src="screenshots/calibration.jpg" width="720" alt="Preview of a $50 budget with $2.75 over, $40 of Burn spending and a proposed multiplier of 1.31875">

The plugin divides the target spending (budget limit minus remaining
balance) by fresh, unadjusted Claude Code spending. Repeating the same
calculation with unchanged usage gives the same multiplier. Calibration
requires complete, priced usage and positive spending on both sides.

Saving changes only `costMultiplier` in the BB server's private
`budget.local.json`. The entered balance is used once. The file must be
a regular file in a writable plugin directory. If you use a symlink or
manage the file elsewhere, apply the previewed multiplier manually.

### Manual configuration

If the estimate consistently differs from your billing dashboard, set
`costMultiplier` in `budget.local.json`. Divide the dashboard spend by Burn's
unadjusted Claude Code spend for the same period and accounts. For example,
if the dashboard shows $42 spent and Burn reports $40, set
`"costMultiplier": 1.05` and run `bb plugin reload anthropic-budget`.

The multiplier defaults to 1 and must be positive. It scales past and new
spending in each cycle. The limit and Burn's own prices stay unchanged.
Remove the field to restore the unadjusted estimate. Remove it before
rolling back to v0.1.0, which rejects unknown configuration fields.

### Replacing a multiplier

Use a settled reading from both sources for the same activity. If the
dashboard reports a remaining balance, subtract it from the matching
budget limit to get the target spend. With positive spending on both
sides, use the adjusted plugin spend from the RPC below in this formula.

`new multiplier = current multiplier × target spend / adjusted plugin spend`

For example, a $50 budget with $7.53 left means $42.47 spent. If the plugin
reports $42 with a multiplier of 1.05, replace the existing value with
`1.06175` (1.05 × 42.47 / 42). Use a JSON number with a decimal point.
Reload the plugin, refresh Provider Usage and check the dollar balance
before more requests arrive. Start a fresh comparison series whenever
you change the multiplier.

### Checking a multiplier

One matched reading only sets a starting point. Keep the multiplier fixed
and record several more pairs of cumulative dollar amounts. Refresh both
sources after billing has settled. Match the time zone, cutoff, accounts
and Claude Code activity. Exclude intervals with unrelated API charges.
Skip incomplete or unpriced readings and start a new series after a reset
or a price change. For the unadjusted amount, divide the plugin's reported
spending by the current multiplier. Use the RPC value for full precision.

```bash
echo '{"resourceId":"claude-code-local-budget","refresh":true}' |
  bb plugin rpc call anthropic-budget provider-usage.v1.getResource --input-file /dev/stdin --json
```

Read `usage.windows[0].cost.usedUsdCents` and divide by 100 for dollars.
Choose an acceptable dollar error before comparing results. For example,
collect five non-overlapping intervals with at least $5 of new unadjusted
spend each. For each interval, divide the increase in dashboard spend by
the increase in unadjusted spend. Look at the spread of those ratios around
your multiplier. Check that the adjusted amounts stay within your tolerance
and reduce the total absolute dollar error versus a multiplier of 1.
Test on later intervals with a different model mix before changing the
multiplier again. If the gap stays flat as usage grows, investigate missing
records or outside activity before adjusting rates.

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
