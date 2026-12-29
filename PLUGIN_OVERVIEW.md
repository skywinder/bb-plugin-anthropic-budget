See how much of your monthly budget you've used and when the next cycle starts. The cycle resets at midnight in the BB server's local time zone. You can set a tracking start date to exclude earlier activity.

Open **Provider usage** in the sidebar and expand **Monthly budget** under **Claude Code** to see the dollar amounts and reset time. You can also open **Settings → Installed plugins → Provider usage**. The screenshots show example spending before and after reaching a $50 limit.

## What counts

Anthropic Budget reads Burn's list-price estimates for Claude Code across all BB projects. The host you choose determines where BB shows the estimate. The estimate combines usage across hosts, keys and subscriptions. Missing records, unpriced usage and activity outside BB can make the estimate differ from your bill. The budget is for tracking only. It does not stop requests.

When Burn reports tokens at zero cost for a Claude Code model, the card shows **Unpriced usage**. Check the plugin log for the model name and add missing rates in Burn. Models grouped under Other may go undetected.

For priced usage, the card shows the estimated amount left or over budget. You can set a positive `costMultiplier` in your local file to calibrate this estimate against your billing dashboard. It defaults to 1 and leaves Burn's prices unchanged.

## Setup

Enable Burn and create `budget.local.json` from `budget.example.json` in the installed plugin directory on the BB server. Set the host ID, dollar limit, monthly reset day and first tracking date. Run `bb plugin reload anthropic-budget` and refresh Provider Usage. The budget stays hidden until the configuration is valid.

No Anthropic API key or separate service is required. See the [setup guide](https://github.com/skywinder/bb-plugin-anthropic-budget#marketplace-installation) for the configuration fields.
