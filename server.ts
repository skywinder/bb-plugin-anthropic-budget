import { registerCalibration } from "./calibration.ts";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { readConfig, type BudgetConfig } from "./config.ts";
import { budgetPeriod } from "./period.ts";

const providerId = "claude-code";
const resourceId = "claude-code-local-budget";
const list = "provider-usage.v1.listResources";
const get = "provider-usage.v1.getResource";
const common = { plan: z.null(), accountEmail: z.null(), planLabel: z.string() };
const observation = z.object({
  accountKey: z.null(),
  observedAt: z.number().int().nullable(),
  usage: z.discriminatedUnion("status", [
    z.object({ ...common, status: z.literal("error"), message: z.string() }),
    z.object({ ...common, status: z.literal("ok"), windows: z.array(z.object({
      id: z.string(), kind: z.literal("custom"), label: z.string(),
      usedPercent: z.number().nonnegative(), resetsAt: z.string(), model: z.null(),
      cost: z.object({ usedUsdCents: z.number().nonnegative(), limitUsdCents: z.number().positive() }),
    })) }),
  ]),
});
const contract = defineRpcContract({
  [list]: {
    input: z.object({}),
    output: z.object({ resources: z.array(z.object({
      id: z.string(), accountKey: z.null(), providerId: z.string(), label: z.string(),
      scope: z.object({ kind: z.literal("host"), hostId: z.string(), hostName: z.string() }),
    })) }),
  },
  [get]: { input: z.object({ resourceId: z.string(), refresh: z.boolean() }), output: observation },
});
const spendOutput = z.object({
  days: z.array(z.object({ day: z.string() })).min(1),
  reading: z.number().nonnegative(),
  harnesses: z.array(z.object({ providerId: z.string(), cost: z.number().nonnegative(), tokens: z.number().nonnegative() })),
  modelStats: z.array(z.object({ key: z.string(), cost: z.number().nonnegative(), tokens: z.number().nonnegative() })).default([]),
});

type Observation = z.infer<typeof observation>;
type SpendWindow = ReturnType<typeof budgetPeriod>["windows"][number];

async function readWindow(bb: BbPluginApi, { range, end }: SpendWindow, signal?: AbortSignal) {
  const request = async (requestSignal = signal) => {
    const result = await bb.sdk.plugins.callRpc({
      pluginId: "burn", method: "spend", outputSchema: spendOutput, signal: requestSignal,
      // Rank models by tokens: Burn folds the lowest rows into Other, and unpriced models cost 0.
      input: { range, end, tz: "local", metric: "tokens", projectId: null, listPrice: true },
    });
    if (result.days.at(-1)?.day !== end) throw new Error("Burn returned the wrong end date");
    return result;
  };

  // Burn can finish host reads just after answering. Provider Usage caches the
  // response, so give incomplete windows one more chance within its 45s timeout.
  const started = Date.now();
  const first = await request();
  if (first.reading === 0 || Date.now() - started >= 30_000) return first;
  const timeout = AbortSignal.timeout(10_000);
  return request(signal ? AbortSignal.any([signal, timeout]) : timeout).catch(() => first);
}

// Provider Usage formats each amount separately with Intl, including half-cent ties.
const dollars = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 2 });
function balanceLabel(limitUsdCents: number, usedUsdCents: number) {
  const left = Number(dollars.format(limitUsdCents / 100)) - Number(dollars.format(usedUsdCents / 100));
  if (left === 0) {
    const delta = limitUsdCents - usedUsdCents;
    if (Math.abs(delta) <= Number.EPSILON * Math.max(limitUsdCents, usedUsdCents)) return "At limit";
    return delta < 0 ? "<$0.01 over" : "<$0.01 left";
  }
  return `≈$${Math.abs(left).toFixed(2)} ${left < 0 ? "over" : "left"}`;
}

export default function plugin(bb: BbPluginApi) {
  // Resolve lazily once BB has bound the SDK. Never expose parsing errors or file contents.
  let config: Promise<BudgetConfig | null> | undefined;
  const settings = () => config ??= readConfig(bb).catch(() => {
    bb.log.warn("Check budget.local.json in the plugin directory and reload Anthropic Budget.");
    return null;
  });
  let cache: { key: string; observedAt: number; value: Observation } | undefined;
  const warnedModels = new Set<string>();
  let inFlight: { key: string; read: Promise<Observation> } | undefined;
  async function spend(period: ReturnType<typeof budgetPeriod>, signal?: AbortSignal) {
    const reports = await Promise.all(period.windows.map(window => readWindow(bb, window, signal)));
    const claude = reports.flatMap(report => report.harnesses.filter(row => row.providerId === providerId));
    const burnUsd = claude.reduce((sum, row) => sum + row.cost, 0);
    const tokens = claude.reduce((sum, row) => sum + row.tokens, 0);
    // Burn counts a model missing from its price table at $0, which understates the budget.
    const unpriced = new Set(reports.flatMap(report => report.modelStats)
      .filter(row => row.key.startsWith(`${providerId}/`) && row.tokens > 0 && row.cost === 0)
      .map(row => row.key.slice(providerId.length + 1)));
    const unreported = [...unpriced].filter(model => !warnedModels.has(model));
    if (unreported.length > 0) {
      unreported.forEach(model => warnedModels.add(model));
      bb.log.warn(`Burn has no price for ${unreported.join(", ")}, so the budget is understated. Add rates to Burn's priceOverrides setting.`);
    }
    // Burn counts pending reads across all providers, even when Claude is ready.
    return { burnUsd, tokens, unpriced, reading: reports.some(report => report.reading > 0) };
  }

  registerCalibration(bb, settings, spend, next => {
    config = Promise.resolve(next);
    cache = undefined;
  });

  bb.rpc.register(contract, {
    async [list]() {
      const budget = await settings();
      if (!budget) return { resources: [] };
      const hosts = await bb.sdk.hosts.list();
      return { resources: hosts.filter(host => host.id === budget.hostId).map(host => ({
        id: resourceId, accountKey: null, providerId, label: "Anthropic API · local estimate",
        scope: { kind: "host" as const, hostId: host.id, hostName: host.name },
      })) };
    },
    async [get](input) {
      if (input.resourceId !== resourceId) throw new Error("Unknown budget resource");
      const budget = await settings();
      if (!budget) throw new Error("Check budget.local.json and reload Anthropic Budget");
      const { limitUsd, costMultiplier } = budget;
      const period = budgetPeriod(new Date(), budget);
      const key = JSON.stringify([period, costMultiplier]);
      if (!input.refresh && cache?.key === key && Date.now() - cache.observedAt < 30_000) return cache.value;
      if (inFlight?.key === key) return inFlight.read;

      const read = (async (): Promise<Observation> => {
        try {
          const { burnUsd, tokens, unpriced, reading } = await spend(period);
          const usedUsd = burnUsd * costMultiplier;
          const usedPercent = usedUsd / limitUsd * 100;
          const cost = { usedUsdCents: usedUsd * 100, limitUsdCents: limitUsd * 100 };
          if (![usedPercent, cost.usedUsdCents, cost.limitUsdCents].every(Number.isFinite)) {
            throw new Error("Budget calculation out of range");
          }
          if (reading && tokens === 0 && burnUsd === 0 && !unpriced.size) {
            cache = undefined;
            return { accountKey: null, observedAt: null, usage: {
              status: "error", plan: null, accountEmail: null, planLabel: "BB estimate",
              message: "Burn has not reported Claude Code usage yet. Refresh Provider Usage.",
            } };
          }
          const observedAt = Date.now();
          const planLabel = unpriced.size > 0 || tokens === 0 || burnUsd === 0
            ? "BB estimate" : balanceLabel(cost.limitUsdCents, cost.usedUsdCents);
          // The Provider Usage card truncates labels at 80px, about 14 characters.
          const label = unpriced.size > 0 ? "Unpriced usage" : reading ? "Partial data"
            : tokens > 0 ? "Monthly budget" : "No usage yet";
          const value: Observation = {
            accountKey: null, observedAt,
            usage: { status: "ok", plan: null, accountEmail: null, planLabel, windows: [{
              id: "monthly-budget", kind: "custom", label,
              usedPercent, resetsAt: period.nextReset, model: null, cost,
            }] },
          };
          cache = reading ? undefined : { key, observedAt, value };
          return value;
        } catch {
          return { accountKey: null, observedAt: null, usage: {
            status: "error", plan: null, accountEmail: null, planLabel: "BB estimate",
            message: "Could not read Claude Code spending from Burn. Refresh Provider Usage.",
          } };
        }
      })();
      inFlight = { key, read };
      try { return await read; }
      finally { if (inFlight?.read === read) inFlight = undefined; }
    },
  }, { experimental_discoverable: true, experimental_description: "Local Claude Code budget estimate from Burn." });
}
