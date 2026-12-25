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

async function setup(t, config) {
  const rootDir = await mkdtemp(join(tmpdir(), "budget-test-"));
  t.after(() => rm(rootDir, { recursive: true, force: true }));
  if (config) await writeFile(join(rootDir, "budget.local.json"), JSON.stringify(config));
  let handlers;
  const warnings = [];
  let reads = 0;
  plugin({
    pluginId: "test",
    log: { warn: message => warnings.push(message) },
    rpc: { register: (_, methods) => { handlers = methods; } },
    sdk: {
      hosts: { list: async () => [{ id: "other" }, { id: example.hostId, name: "Example" }] },
      plugins: {
        list: async () => ({ plugins: [{ id: "test", rootDir }] }),
        callRpc: async ({ input }) => {
          reads++;
          return { days: [{ day: input.end }], reading: 0, harnesses: [
            { providerId: "claude-code", tokens: reads === 1 ? 42 : 0, cost: reads === 1 ? 5 : 0 },
            { providerId: "other", tokens: 12, cost: 2 },
          ] };
        },
      },
    },
  });
  return {
    warnings,
    list: () => handlers["provider-usage.v1.listResources"](),
    get: refresh => handlers["provider-usage.v1.getResource"]({ resourceId: "claude-code-local-budget", refresh }),
  };
}

test("only the configured host appears, and refresh preserves both budget labels", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2025, 0, 1, 12) });
  const api = await setup(t, example);
  const { resources } = await api.list();
  assert.deepEqual(resources.map(item => item.scope.hostId), [example.hostId]);
  const first = await api.get(false);
  const window = first.usage.windows[0];
  assert.equal(window.label, "Месячный бюджет · оценка BB");
  assert.equal(window.usedPercent, 10);
  assert.deepEqual(window.cost, { usedUsdCents: 500, limitUsdCents: 5000 });
  assert.deepEqual(await api.get(false), first);
  const refreshed = await api.get(true);
  assert.equal(refreshed.usage.windows[0].label, "Месячный бюджет · пока нет учтённых токенов");
});

test("missing or invalid settings do not reveal values or advertise a resource", async t => {
  for (const config of [null, { ...example, resetDay: 0 }, { ...example, limitUsd: -1 },
    { ...example, firstTrackedDay: "2025-02-30" }, { ...example, hostId: " " }]) {
    const api = await setup(t, config);
    assert.deepEqual(await api.list(), { resources: [] });
    await assert.rejects(api.get(true), /budget\.local\.json/);
    assert.equal(api.warnings.length, 1);
    assert.ok(!api.warnings[0].includes(example.hostId));
  }
});
