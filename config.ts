import { randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const schema = z.strictObject({
  hostId: z.string().trim().min(1),
  limitUsd: z.number().positive(),
  costMultiplier: z.number().positive().default(1),
  resetDay: z.int().min(1).max(28),
  firstTrackedDay: z.iso.date(),
});

export type BudgetConfig = z.infer<typeof schema>;

async function configPath(bb: BbPluginApi) {
  // The backend runs as a bundle. Resolve the installed package, not the server cwd.
  const { plugins } = await bb.sdk.plugins.list();
  const plugin = plugins.find(item => item.id === bb.pluginId);
  if (!plugin) throw new Error("Budget plugin directory unavailable");
  return join(plugin.rootDir, "budget.local.json");
}

export async function readConfig(bb: BbPluginApi): Promise<BudgetConfig> {
  const data = await readFile(await configPath(bb), "utf8");
  return schema.parse(JSON.parse(data));
}

export async function saveMultiplier(bb: BbPluginApi, expected: BudgetConfig, multiplier: number, signal: AbortSignal) {
  const path = await configPath(bb);
  if (!(await lstat(path)).isFile()) throw new Error("Expected a regular file");
  const source = await readFile(path, "utf8");
  const raw = JSON.parse(source);
  if (JSON.stringify(schema.parse(raw)) !== JSON.stringify(expected)) throw new Error("Settings changed");

  const next = schema.parse({ ...raw, costMultiplier: multiplier });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    const data = JSON.stringify({ ...raw, costMultiplier: multiplier }, null, 2) + "\n";
    await writeFile(temp, data, { mode: 0o600, flag: "wx" });
    if (await readFile(path, "utf8") !== source) throw new Error("Settings changed");
    signal.throwIfAborted();
    await rename(temp, path);
    return next;
  } finally {
    await rm(temp, { force: true });
  }
}
