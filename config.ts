import { readFile } from "node:fs/promises";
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

export async function readConfig(bb: BbPluginApi): Promise<BudgetConfig> {
  // The backend runs as a bundle. Resolve the installed package, not the server cwd.
  const { plugins } = await bb.sdk.plugins.list();
  const plugin = plugins.find(item => item.id === bb.pluginId);
  if (!plugin) throw new Error("Budget plugin directory unavailable");
  const data = await readFile(join(plugin.rootDir, "budget.local.json"), "utf8");
  return schema.parse(JSON.parse(data));
}
