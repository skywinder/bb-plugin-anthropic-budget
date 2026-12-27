# Changelog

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
