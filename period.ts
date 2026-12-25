import type { BudgetConfig } from "./config.ts";

const dayMs = 86_400_000;

export function budgetPeriod(now: Date, { resetDay, firstTrackedDay }: Pick<BudgetConfig, "resetDay" | "firstTrackedDay">) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const startMonth = day < resetDay ? month - 1 : month;
  const nextReset = new Date(year, startMonth + 1, resetDay).toISOString();
  const start = Math.max(Date.UTC(year, startMonth, resetDay), Date.parse(firstTrackedDay));
  const end = Date.UTC(year, month, day);
  const windows: Array<{ range: "30d" | "7d" | "today"; end: string }> = [];
  // Burn uses whole calendar days. Tile the cycle without overlap, including today.
  for (let last = end; last >= start;) {
    const days = (last - start) / dayMs + 1;
    const size = days >= 30 ? 30 : days >= 7 ? 7 : 1;
    windows.push({ range: size === 30 ? "30d" : size === 7 ? "7d" : "today", end: new Date(last).toISOString().slice(0, 10) });
    last -= size * dayMs;
  }
  return { nextReset, windows };
}
