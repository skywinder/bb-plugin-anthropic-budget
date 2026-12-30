import { randomUUID } from "node:crypto";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { saveMultiplier, type BudgetConfig } from "./config.ts";
import { budgetPeriod } from "./period.ts";

const failure = z.object({ ok: z.literal(false), message: z.string() });
const preview = z.object({
  ok: z.literal(true), id: z.string(), previous: z.number(), multiplier: z.number().positive(),
  limitUsd: z.number(), targetUsd: z.number().positive(), burnUsd: z.number().positive(),
});
export type Preview = z.infer<typeof preview>;
export const calibrationContract = defineRpcContract({
  previewCalibration: {
    input: z.strictObject({ balance: z.string().max(40) }),
    output: z.discriminatedUnion("ok", [preview, failure]),
  },
  applyCalibration: {
    input: z.strictObject({ id: z.uuid() }),
    output: z.discriminatedUnion("ok", [z.object({ ok: z.literal(true) }), failure]),
  },
});

export function parseBalance(value: string) {
  const amount = value.trim().replace("−", "-").replace(",", ".").replace(/^\$\s*|\s*\$$/, "");
  if ((value.match(/\$/g)?.length ?? 0) > 1) return null;
  const match = /^([+-]?)\s*\$?\s*(\d{1,10}(?:\.\d{1,2})?|\.\d{1,2})$/.exec(amount);
  return match ? Number(match[1] + match[2]) : null;
}

type Period = ReturnType<typeof budgetPeriod>;
type Spend = { burnUsd: number; tokens: number; reading: boolean; unpriced: Set<string> };
const fail = (message: string) => ({ ok: false as const, message });

export function registerCalibration(
  bb: BbPluginApi,
  settings: () => Promise<BudgetConfig | null>,
  spend: (period: Period, signal: AbortSignal) => Promise<Spend>,
  onSaved: (config: BudgetConfig) => void,
) {
  // Only the preview ID goes back on save. The server owns the calculation
  // and keeps the matched reading fixed while the user reviews it.
  let pending: { id: string; user: string; expires: number; budget: BudgetConfig; multiplier: number } | undefined;
  let saving = false;
  bb.rpc.register(calibrationContract, {
    async previewCalibration({ balance }, ctx) {
      if (ctx.experimental_caller.kind !== "client") return fail("Open Anthropic Budget settings to calibrate.");
      const remaining = parseBalance(balance);
      if (remaining === null) return fail("Enter a USD balance with up to two decimal places.");
      const budget = await settings();
      if (!budget) return fail("Check budget.local.json and reload Anthropic Budget.");
      const targetUsd = (budget.limitUsd * 100 - Math.round(remaining * 100)) / 100;
      if (targetUsd <= 0) return fail("The remaining balance must be below your budget limit.");
      const period = budgetPeriod(new Date(), budget);
      try {
        const { reading, unpriced, burnUsd, tokens } = await spend(period, ctx.experimental_signal);
        if (reading) return fail("Burn is still reading usage. Try again when the data is complete.");
        if (unpriced.size) return fail("Add the missing Claude Code prices in Burn before calibrating.");
        if (!burnUsd || !tokens) return fail("Calibration needs positive Claude Code spending in this cycle.");
        const multiplier = targetUsd / burnUsd;
        if (!(multiplier > 0) || !Number.isFinite(multiplier) ||
            !Number.isFinite(targetUsd * 100) || !Number.isFinite(targetUsd / budget.limitUsd * 100)) {
          return fail("These amounts are outside the supported range.");
        }
        if (await settings() !== budget || saving || ctx.experimental_signal.aborted) {
          return fail("Settings changed. Calculate again.");
        }
        const id = randomUUID();
        const expires = Math.min(Date.now() + 120_000, Date.parse(period.nextReset));
        pending = { id, user: ctx.experimental_user.id, expires, budget, multiplier };
        return { ok: true as const, id, multiplier, previous: budget.costMultiplier, limitUsd: budget.limitUsd, targetUsd, burnUsd };
      } catch {
        return fail("Could not read spending from Burn. Try again.");
      }
    },
    async applyCalibration({ id }, ctx) {
      if (ctx.experimental_caller.kind !== "client" || !pending || id !== pending.id ||
          pending.user !== ctx.experimental_user.id || Date.now() >= pending.expires) {
        return fail("This preview is no longer valid. Calculate again.");
      }
      const { budget, multiplier } = pending;
      pending = undefined;
      saving = true;
      try {
        onSaved(await saveMultiplier(bb, budget, multiplier, ctx.experimental_signal));
        return { ok: true as const };
      } catch {
        return fail("Could not save. Check that budget.local.json is unchanged and writable, then reload the plugin.");
      } finally {
        saving = false;
      }
    },
  });
}
