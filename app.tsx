import { useId, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import type { calibrationContract, Preview } from "./calibration.ts";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const factor = (value: number) => Number(value.toPrecision(9)).toString() + "×";
const button = "rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50";

function Calibration() {
  const rpc = useRpc<typeof calibrationContract>();
  const field = useId();
  const [balance, setBalance] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  async function calculate() {
    if (busy || preview || !balance.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await rpc.call("previewCalibration", { balance });
      if (result.ok) setPreview(result);
      else setError(result.message);
    } catch {
      setError("Could not calculate the adjustment. Check that Burn is running and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (busy || !preview) return;
    setBusy(true);
    try {
      const result = await rpc.call("applyCalibration", { id: preview.id });
      if (result.ok) {
        setSaved(factor(preview.multiplier));
        setBalance("");
      } else setError(result.message);
    } catch {
      setError("Save could not be confirmed. Check the current multiplier before trying again.");
    } finally {
      setPreview(null);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm text-foreground">
      <div className="space-y-1">
        <label className="font-medium" htmlFor={field}>Remaining balance (USD)</label>
        <p id={field + "-hint"} className="text-xs text-muted-foreground">
          Use the balance for this billing cycle. Enter a negative amount if you’re over budget.
        </p>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void calculate(); }}>
        <input id={field} aria-describedby={field + "-hint"} type="text" maxLength={40}
          autoComplete="off" placeholder="e.g. 7.53 or -2.75" value={balance} disabled={busy}
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-1.5 tabular-nums"
          onChange={event => {
            setBalance(event.target.value);
            setError("");
            setSaved("");
            setPreview(null);
          }} />
        {!preview && <button className={button + " bg-primary text-primary-foreground hover:bg-primary/90"}
          disabled={busy || !balance.trim()}>{busy ? "Calculating…" : "Calculate"}</button>}
      </form>
      {preview && <div className="space-y-3 border-t border-border pt-3">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-muted-foreground" aria-live="polite">
          <dt>Monthly budget</dt><dd className="text-right tabular-nums">{money.format(preview.limitUsd)}</dd>
          <dt>Burn estimate</dt><dd className="text-right tabular-nums">{money.format(preview.burnUsd)}</dd>
          <dt>Adjusted spending</dt><dd className="text-right tabular-nums">{money.format(preview.targetUsd)}</dd>
          <dt className="font-medium text-foreground">Multiplier</dt>
          <dd className="text-right font-medium tabular-nums text-foreground">
            {factor(preview.previous)} → {factor(preview.multiplier)}
          </dd>
        </dl>
        <p className="text-xs text-muted-foreground">
          Saving updates costMultiplier in budget.local.json for past and future spending. The budget limit stays the same.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button className={button + " hover:bg-muted"} disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
          <button className={button + " bg-primary text-primary-foreground hover:bg-primary/90"}
            disabled={busy} onClick={save}>{busy ? "Saving…" : "Save multiplier"}</button>
        </div>
      </div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {saved && <p role="status">Saved {saved}. Refresh Provider Usage to see the updated balance.</p>}
    </div>
  );
}

export default definePluginApp(app => {
  app.slots.settingsSection({
    id: "calibration",
    title: "Calibrate spending",
    description: "Match the Claude Code estimate to your billing dashboard.",
    component: Calibration,
  });
});
