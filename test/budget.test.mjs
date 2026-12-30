import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import plugin from "../server.ts";
import { parseBalance } from "../calibration.ts";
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
  const handlers = {};
  const context = {
    experimental_caller: { kind: "client" }, experimental_user: { id: "test-user" },
    experimental_signal: new AbortController().signal,
  };
  const warnings = [];
  const reads = [];
  const bb = {
    pluginId: "test",
    log: { warn: message => warnings.push(message) },
    rpc: { register: (_, methods) => Object.assign(handlers, methods) },
    sdk: {
      hosts: { list: async () => [{ id: "other" }, { id: example.hostId, name: "Example" }] },
      plugins: {
        list: async () => ({ plugins: [{ id: "test", rootDir }] }),
        callRpc: async ({ input, signal }) => {
          const index = reads.length;
          reads.push({ input, signal });
          const cost = costs[index] ?? 0;
          if (cost instanceof Error) throw cost;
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
    reads,
    file: join(rootDir, "budget.local.json"),
    preview: balance => handlers.previewCalibration({ balance }, context),
    apply: (id, overrides) => handlers.applyCalibration({ id }, { ...context, ...overrides }),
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

test("only pending windows are retried, and the settled result replaces the partial one", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 8, 12) });
  const api = await setup(t, example, { costs: [5, 2, 7], reading: [3, 0, 0] });
  const result = await api.get(false);
  assert.equal(result.usage.planLabel, "≈$41.00 left");
  assert.equal(result.usage.windows[0].label, "Monthly budget");
  assert.deepEqual(await api.get(false), result);
  assert.equal(api.reads.length, 3);
  assert.equal(api.reads[1].input.range, "today");
  assert.deepEqual(api.reads[2].input, api.reads[0].input);
  assert.ok(api.reads[2].signal instanceof AbortSignal);
});

test("ongoing reads across providers leave the provisional balance visible and uncached", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [5, 50, 52.75, 54], reading: [0, 3, 3, 0] });
  assert.equal((await api.get(false)).usage.planLabel, "≈$45.00 left");
  const { usage } = await api.get(true);
  assert.equal(api.reads.length, 3);
  assert.equal(usage.planLabel, "≈$2.75 over");
  assert.equal(usage.windows[0].label, "Partial data");
  assert.equal((await api.get(false)).usage.planLabel, "≈$4.00 over");
});

test("a failed retry preserves the available figures with a partial data warning", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [5, new Error("timeout")], reading: [1] });
  const { usage } = await api.get(false);
  assert.equal(usage.planLabel, "≈$45.00 left");
  assert.equal(usage.windows[0].label, "Partial data");
});

test("missing data during a read cannot be mistaken for zero spend", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [5, 0, 0, 6], reading: [0, 1, 1, 0] });
  await api.get(false);
  assert.equal((await api.get(true)).usage.status, "error");
  assert.equal((await api.get(false)).usage.planLabel, "≈$44.00 left");
});

test("unpriced Claude usage takes precedence over pending reads", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [5, 5], reading: [1, 1], modelStats: [
    { key: "claude-code/unknown", tokens: 1, cost: 0 },
  ] });
  const { usage } = await api.get(true);
  assert.equal(usage.windows[0].label, "Unpriced usage");
  assert.equal(usage.planLabel, "BB estimate");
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

test("signed USD balances allow a decimal point or comma and reject ambiguous amounts", () => {
  for (const value of ["−2,75", "-$2.75", "$-2.75", "-2,75 $", " -2.75$ "]) {
    assert.equal(parseBalance(value), -2.75);
  }
  assert.equal(parseBalance("$7.53"), 7.53);
  assert.equal(parseBalance("0"), 0);
  for (const value of ["", " ", "2.751", "1,234.56", "-$-2", "$1$", "2e9", "NaN", "Infinity", "2 EUR"]) {
    assert.equal(parseBalance(value), null);
  }
});

test("preview uses fresh unscaled spend, then saves only the multiplier and invalidates cached usage", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 8, 12) });
  const config = { ...example, costMultiplier: 1.2 };
  const api = await setup(t, config, { costs: [20, 5, 35, 5, 35, 5, 35, 5, 35, 5] });
  assert.equal((await api.get(false)).usage.planLabel, "≈$20.00 left");
  const preview = await api.preview("−2,75$");
  assert.equal(preview.previous, 1.2);
  assert.equal(preview.multiplier, 52.75 / 40);
  assert.equal(preview.targetUsd, 52.75);
  assert.deepEqual(JSON.parse(await readFile(api.file)), config);
  assert.deepEqual(await api.apply(preview.id), { ok: true });
  const saved = JSON.parse(await readFile(api.file));
  assert.deepEqual(saved, { ...config, costMultiplier: preview.multiplier });
  if (process.platform !== "win32") assert.equal((await stat(api.file)).mode & 0o777, 0o600);
  assert.equal((await api.get(false)).usage.planLabel, "≈$2.75 over");
  assert.equal((await api.apply(preview.id)).ok, false);
  assert.equal((await api.preview("-2.75")).multiplier, preview.multiplier);
  await api.reload(saved);
  assert.equal((await api.get(false)).usage.planLabel, "≈$2.75 over");
});

test("a positive balance and zero balance both calibrate against the same limit", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example, { costs: [40, 40, 40, 40] });
  for (const [input, label] of [["7.53", "≈$7.53 left"], ["0", "At limit"]]) {
    const preview = await api.preview(input);
    assert.ok((await api.apply(preview.id)).ok);
    assert.equal((await api.get(false)).usage.planLabel, label);
  }
});

test("calibration rejects invalid targets and incomplete, missing or unpriced spend", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example);
  for (const input of ["50", "51.23", "abc", ""]) assert.equal((await api.preview(input)).ok, false);
  assert.equal(api.reads.length, 0);
  const cents = await setup(t, { ...example, limitUsd: 0.07 });
  assert.equal((await cents.preview("0.07")).ok, false);
  for (const fixture of [
    { costs: [0] },
    { costs: [10, 12], reading: [1, 1] },
    { costs: [new Error("private error")] },
    { modelStats: [{ key: "claude-code/unknown", tokens: 2, cost: 0 }] },
  ]) {
    const other = await setup(t, example, fixture);
    const result = await other.preview("10");
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /private error/);
    assert.deepEqual(JSON.parse(await readFile(other.file)), example);
  }
});

test("previews are bound to the caller, current cycle and unchanged settings", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 31, 23, 59, 30) });
  const api = await setup(t, example, { costs: Array(10).fill(4) });
  const first = await api.preview("10");
  assert.equal((await api.apply(first.id, { experimental_user: { id: "other" } })).ok, false);
  assert.equal((await api.apply(first.id, { experimental_caller: { kind: "plugin" } })).ok, false);
  t.mock.timers.tick(30_000);
  assert.equal((await api.apply(first.id)).ok, false);
  const second = await api.preview("10");
  t.mock.timers.tick(120_000);
  assert.equal((await api.apply(second.id)).ok, false);
  const third = await api.preview("10");
  const edited = { ...example, limitUsd: 70 };
  await writeFile(api.file, JSON.stringify(edited));
  assert.equal((await api.apply(third.id)).ok, false);
  assert.deepEqual(JSON.parse(await readFile(api.file)), edited);
});
