// Decision: whether moving the bill that breaks the line past the payday, or spending less a day, gets the money to the payday
import type { Trial } from "@banking/core";
import { useId, useRef } from "react";
import { answerMoney } from "../../format.ts";
import { t } from "../../text.ts";
import { Button } from "../ui/Button.tsx";
import { type Levers, NO_TRIAL, type TrialChoice } from "./trial.ts";

/**
 * The levers of the trial under the picture: a checkbox that moves the bill that breaks the line past the payday (only
 * while a bill does), and a slider for the daily spending (only while the walk takes some off). A change redraws the line
 * and the sum above at once, Palauta gives the real line back, and nothing is sent or stored. The slider's own value text
 * is what a screen reader hears at each step; the status tells only when the verdict turns between enough and short, since
 * the figure it changes stands in another place on the page.
 */
export function TrialLevers({ levers, choice, onChoice, trial, said }: { levers: Levers; choice: TrialChoice; onChoice: (choice: TrialChoice) => void; trial: Trial | null; said: string }) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const euros = choice.dailyEuros ?? levers.usualEuros;
  const reset = () => {
    onChoice(NO_TRIAL);
    group.current?.querySelector("input")?.focus();
  };
  return (
    <div className="home-trial" role="group" aria-labelledby={`${id}-g`} ref={group}>
      <span id={`${id}-g`} className="field-label">
        {t("home.trial_group")}
      </span>
      {levers.bill && (
        <label className="home-trial-move">
          <input type="checkbox" checked={choice.moved} onChange={(e) => onChoice({ ...choice, moved: e.target.checked })} />
          {t("home.trial_move", { payee: levers.bill.payee, sum: answerMoney(levers.bill.cents) })}
        </label>
      )}
      {levers.usualEuros > 0 && (
        <div className="home-trial-daily">
          <label htmlFor={`${id}-d`}>{t("home.trial_daily")}</label>
          <input id={`${id}-d`} type="range" min={0} max={Math.max(10, levers.usualEuros * 2)} step={1} value={euros} aria-valuetext={t("home.trial_daily_value", { sum: answerMoney(euros * 100) })} onChange={(e) => onChoice({ ...choice, dailyEuros: Number(e.target.value) })} />
          <span className="home-trial-value" aria-hidden="true">{t("home.trial_daily_value", { sum: answerMoney(euros * 100) })}</span>
        </div>
      )}
      {trial && (
        <Button variant="link" onClick={reset}>
          {t("home.trial_reset")}
        </Button>
      )}
      <p className="sr-only" role="status">
        {said}
      </p>
    </div>
  );
}
