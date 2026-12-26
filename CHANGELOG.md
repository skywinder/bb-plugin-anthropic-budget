# Changelog

## 0.1.0

- Track estimated Claude Code spending in BB's Provider Usage. The card shows the share of your monthly budget used and the next reset date.
- Choose a display host, dollar limit, reset day and first tracking date in a private local file. The card stays hidden until the settings are valid.
- See **Unpriced usage** when Burn reports a Claude Code model with tokens and zero cost. Check the plugin log for the model name. Burn can group models under Other, so the warning may miss some usage.

Enable Burn and follow the [setup guide](https://github.com/skywinder/bb-plugin-anthropic-budget/tree/v0.1.0#marketplace-installation). Keep a backup of `budget.local.json` before updating. Estimates cover BB projects across hosts, keys and subscriptions. The plugin does not enforce a spending limit.
