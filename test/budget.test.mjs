import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import plugin from "../server.ts";
import { budgetPeriod } from "../period.ts";
import example from "../budget.example.json" with { type: "json" };

test("calendar windows stop at the tracking cutoff and roll over at local midnight", () => {
  const config = { resetDay: 15, firstTrackedDay: "2024-02-07" };
  const period = date => budgetPeriod(date, config);
  assert.deepEqual(period(new Date(2024, 1, 6)).windows, []);
  assert.deepEqual(period(new Date(2024, 1, 14, 23, 59)), {
    nextReset: new Date(2024, 1, 15).toISOString(),
    windows: [{ range: "7d", end: "2024-02-14" }, { range: "today", end: "2024-02-07" }],
  });
  assert.deepEqual(period(new Date(2024, 1, 15)).windows, [{ range: "today", end: "2024-02-15" }]);
  assert.deepEqual(period(new Date(2025, 0, 14)).windows, [
    { range: "30d", end: "2025-01-14" }, { range: "today", end: "2024-12-15" },
  ]);
});

async function setup(t, config, { modelStats = [], costs = [5], reading = [] } = {}) {
  const rootDir = await mkdtemp(join(tmpdir(), "budget-test-"));
  t.after(() => rm(rootDir, { recursive: true, force: true }));
  if (config) await writeFile(join(rootDir, "budget.local.json"), JSON.stringify(config));
  let handlers;
  const warnings = [];
  let reads = 0;
  const bb = {
    pluginId: "test",
    log: { warn: message => warnings.push(message) },
    rpc: { register: (_, methods) => { handlers = methods; } },
    sdk: {
      hosts: { list: async () => [{ id: "other" }, { id: example.hostId, name: "Example" }] },
      plugins: {
        list: async () => ({ plugins: [{ id: "test", rootDir }] }),
        callRpc: async ({ input }) => {
          const index = reads++;
          const cost = costs[index] ?? 0;
          return { days: [{ day: input.end }], reading: reading[index] ?? 0, harnesses: [
            { providerId: "claude-code", tokens: cost > 0 ? 42 : 0, cost },
            { providerId: "other", tokens: 12, cost: 2 },
          ], modelStats };
        },
      },
    },
  };
  plugin(bb);
  return {
    warnings,
    async reload(nextConfig) {
      await writeFile(join(rootDir, "budget.local.json"), JSON.stringify(nextConfig));
      plugin(bb);
    },
    list: () => handlers["provider-usage.v1.listResources"](),
    get: refresh => handlers["provider-usage.v1.getResource"]({ resourceId: "claude-code-local-budget", refresh }),
  };
}

test("only the configured host appears, and refresh preserves both budget labels", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const { costMultiplier, ...legacy } = example;
  assert.equal(costMultiplier, 1);
  const api = await setup(t, legacy);
  const { resources } = await api.list();
  assert.deepEqual(resources.map(item => item.scope.hostId), [example.hostId]);
  const first = await api.get(false);
  const window = first.usage.windows[0];
  assert.equal(window.label, "Monthly budget");
  assert.equal(window.usedPercent, 10);
  assert.deepEqual(window.cost, { usedUsdCents: 500, limitUsdCents: 5000 });
  assert.equal(first.usage.planLabel, "≈$45.00 left");
  assert.deepEqual(await api.get(false), first);
  const refreshed = await api.get(true);
  assert.equal(refreshed.usage.windows[0].label, "No usage yet");
  assert.equal(refreshed.usage.planLabel, "BB estimate");
});

test("reloading a five-decimal multiplier replaces the prior calibration on the same spend", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, { ...example, costMultiplier: 1.05 }, { costs: [40, 40] });
  const before = (await api.get(false)).usage.windows[0];
  assert.equal(before.cost.usedUsdCents, 4200);

  await api.reload({ ...example, costMultiplier: 1.06175 });
  const { usage } = await api.get(false);
  assert.equal(usage.planLabel, "≈$7.53 left");
  assert.deepEqual(usage.windows[0].cost, { usedUsdCents: 4247, limitUsdCents: 5000 });
  assert.equal(usage.windows[0].usedPercent, 84.94);
  assert.equal(usage.windows[0].resetsAt, before.resetsAt);
});

test("calibration scales only Claude spend across days, including new usage after refresh", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 2, 12) });
  const api = await setup(t, { ...example, costMultiplier: 1.25 }, { costs: [30.6, 8, 34, 8] });
  const first = await api.get(false);
  const window = first.usage.windows[0];
  assert.equal(window.usedPercent, 96.5);
  assert.equal(window.resetsAt, new Date(2025, 1, 1).toISOString());
  assert.deepEqual(window.cost, { usedUsdCents: 4825, limitUsdCents: 5000 });
  assert.equal(first.usage.planLabel, "≈$1.75 left");
  assert.deepEqual(await api.get(false), first);

  const { usage } = await api.get(true);
  assert.equal(usage.windows[0].usedPercent, 105);
  assert.equal(usage.windows[0].cost.usedUsdCents, 5250);
  assert.equal(usage.planLabel, "≈$2.50 over");
});

test("the balance uses the same half-cent rounding as the card without rounding spend", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, { ...example, costMultiplier: 0.5 }, { costs: [2.01] });
  const { usage } = await api.get(true);
  assert.equal(usage.planLabel, "≈$48.99 left");
  assert.equal(usage.windows[0].cost.usedUsdCents, 1.005 * 100);
});

test("the balance distinguishes a sub-cent overage from reaching the limit", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [49.996, 50, 50.004] });
  assert.equal((await api.get(true)).usage.planLabel, "<$0.01 left");
  assert.equal((await api.get(true)).usage.planLabel, "At limit");
  const { usage } = await api.get(true);
  assert.equal(usage.planLabel, "<$0.01 over");
  assert.ok(usage.windows[0].usedPercent > 100);
});

test("a partial refresh hides the balance and invalidates the previous cached reading", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [5, 6, 7], reading: [0, 1, 0] });
  assert.equal((await api.get(false)).usage.planLabel, "≈$45.00 left");
  assert.equal((await api.get(true)).usage.planLabel, "Updating…");
  assert.equal((await api.get(false)).usage.planLabel, "≈$43.00 left");
});

test("overflow never produces a non-finite balance in the RPC response", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, { ...example, costMultiplier: Number.MAX_VALUE });
  assert.equal((await api.get(false)).usage.status, "error");
});

test("Claude models Burn cannot price are flagged and logged once", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, { ...example, costMultiplier: 1.5 }, { modelStats: [
    { key: "claude-code/claude-new", tokens: 40, cost: 0 },
    { key: "claude-code/claude-priced", tokens: 2, cost: 5 },
    { key: "claude-code/<synthetic>", tokens: 0, cost: 0 },
    { key: "other/free", tokens: 12, cost: 0 },
  ] });
  const { usage } = await api.get(true);
  assert.equal(usage.windows[0].label, "Unpriced usage");
  assert.equal(usage.planLabel, "BB estimate");
  assert.equal(usage.windows[0].usedPercent, 15);
  await api.get(true);
  assert.equal(api.warnings.length, 1);
  assert.match(api.warnings[0], /claude-new/);
  assert.doesNotMatch(api.warnings[0], /claude-priced|synthetic|other/);
});

test("missing or invalid settings do not reveal values or advertise a resource", async t => {
  for (const config of [null, { ...example, resetDay: 0 }, { ...example, limitUsd: -1 },
    { ...example, costMultiplier: 0 }, { ...example, costMultiplier: -1 }, { ...example, costMultiplier: "1.2" },
    { ...example, firstTrackedDay: "2025-02-30" }, { ...example, hostId: " " }]) {
    const api = await setup(t, config);
    assert.deepEqual(await api.list(), { resources: [] });
    await assert.rejects(api.get(true), /budget\.local\.json/);
    assert.equal(api.warnings.length, 1);
    assert.ok(!api.warnings[0].includes(example.hostId));
  }
});
