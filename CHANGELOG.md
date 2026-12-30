# Changelog

## 0.3.0

- Open **Settings → Installed plugins → Anthropic Budget** and enter your remaining USD balance. Use a negative value for an overage. **Calculate** previews the adjustment from Burn's unscaled spending. **Save multiplier** updates the local file and takes effect without a plugin reload.
- Prevent incomplete readings from changing the multiplier. Calibration requires positive, priced spending. A preview expires after two minutes or at the next budget reset, whichever comes first.
- Fix the **Updating…** label getting stuck when Burn is reading other threads. The plugin retries pending reports once when time permits. If reads are still pending, the card shows the available estimate with a **Partial data** label.

Existing settings work unchanged. Back up `budget.local.json` before upgrading and restore it if the installation replaces it. Refresh Provider usage after saving a multiplier.

[Compare v0.2.2 and v0.3.0](https://github.com/skywinder/bb-plugin-anthropic-budget/compare/v0.2.2...v0.3.0)

## 0.2.2

- The README and BB Community listing now show the expanded sidebar card and an over-budget example in Provider usage settings. Both screenshots use sample data.

The plugin code and configuration are unchanged.

[Compare v0.2.1 and v0.2.2](https://github.com/skywinder/bb-plugin-anthropic-budget/compare/v0.2.1...v0.2.2)

## 0.2.1

- The [calibration guide](https://github.com/skywinder/bb-plugin-anthropic-budget/tree/v0.2.1#replacing-a-multiplier) now shows how to replace an existing multiplier using the dashboard balance and the adjusted plugin spend.
- The example configuration includes `costMultiplier` set to 1. A new regression test checks that reloading a five-decimal value replaces the previous adjustment and preserves the budget limit and reset date.

The calculation and default multiplier are unchanged. Existing settings need no migration. Back up `budget.local.json` before updating and restore it if needed. After a local change, run `bb plugin reload anthropic-budget` and refresh Provider Usage.

[Compare v0.2.0 and v0.2.1](https://github.com/skywinder/bb-plugin-anthropic-budget/compare/v0.2.0...v0.2.1)

## 0.2.0

- See the estimated dollars left or over budget alongside the rounded percentage. The balance stays hidden while Burn is reading usage, when there is no activity or when the plugin detects unpriced usage.
- Set an optional positive `costMultiplier` in `budget.local.json` to adjust Claude Code spending and the percentage together. The default of 1 preserves existing estimates. The limit, reset schedule and Burn prices stay unchanged.
- Check the multiplier against new billing intervals with the [calibration guide](https://github.com/skywinder/bb-plugin-anthropic-budget/tree/v0.2.0#checking-a-multiplier). One matching reading cannot establish accuracy for future usage.

Back up `budget.local.json` before updating and restore it if the update replaces the file. Existing configurations work unchanged. After editing the file, run `bb plugin reload anthropic-budget` and refresh Provider Usage. Remove `costMultiplier` before rolling back to v0.1.0.

[Compare v0.1.0 and v0.2.0](https://github.com/skywinder/bb-plugin-anthropic-budget/compare/v0.1.0...v0.2.0)

## 0.1.0

- Track estimated Claude Code spending in BB's Provider Usage. The card shows the share of your monthly budget used and the next reset date.
- Choose a display host, dollar limit, reset day and first tracking date in a private local file. The card stays hidden until the settings are valid.
- See **Unpriced usage** when Burn reports a Claude Code model with tokens and zero cost. Check the plugin log for the model name. Burn can group models under Other, so the warning may miss some usage.

Enable Burn and follow the [setup guide](https://github.com/skywinder/bb-plugin-anthropic-budget/tree/v0.1.0#marketplace-installation). Keep a backup of `budget.local.json` before updating. Estimates cover BB projects across hosts, keys and subscriptions. The plugin does not enforce a spending limit.
