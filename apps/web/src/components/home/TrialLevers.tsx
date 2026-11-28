// Decision: which bill to ask more time for, or how much less to spend a day, so that the money lasts to the payday
import { addDays, type Trial } from "@banking/core";
import { useEffect, useId, useRef } from "react";
import { answerMoney, dayMonth } from "../../format.ts";
import { t } from "../../text.ts";
import { Button } from "../ui/Button.tsx";
import { afterPayday, type Levers, NO_TRIAL, shownBill, type TrialChoice, tryDay } from "./trial.ts";

/**
 * The levers of the trial under the picture: the bill picked on the picture (else the one that breaks the line) with a
 * stepper of days from its own to the payday and a button for the day after it, and a slider for the daily spending (only
 * while the walk takes some off). A change redraws the line
 * and the sum above at once, Palauta gives the real line back, and nothing is sent or stored. The slider's own value text
 * is what a screen reader hears at each step; the status tells only when the verdict turns between enough and short, since
 * the figure it changes stands in another place on the page.
 */
export function TrialLevers({ levers, choice, onChoice, trial, said, panelId }: { levers: Levers; choice: TrialChoice; onChoice: (choice: TrialChoice) => void; trial: Trial | null; said: string; panelId: string }) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const euros = choice.dailyEuros ?? levers.usualEuros;
  const focusEarlier = useRef(false);
  // a move to the payday edge disables the button that had focus, so focus goes to Aiemmin once it is drawn
  useEffect(() => {
    if (!focusEarlier.current) return;
    focusEarlier.current = false;
    group.current?.querySelector<HTMLElement>(".home-trial-move button")?.focus();
  });
  const reset = () => {
    onChoice(NO_TRIAL);
    group.current?.querySelector<HTMLElement>("select, input")?.focus();
  };
  const bill = shownBill(levers, choice);
  if (levers.bills.length === 0 && levers.usualEuros === 0) return null;
  const day = bill ? tryDay(bill, choice) : null;
  const after = afterPayday(levers.payday);
  const lastDay = addDays(levers.payday, -1);
  const moveTo = (to: string) => {
    if (!bill) return;
    focusEarlier.current = to === after;
    onChoice({ ...choice, bill: bill.step, to });
  };
  return (
    <div id={panelId} className="home-trial" role="group" aria-labelledby={`${id}-g`} ref={group}>
      <span id={`${id}-g`} className="field-label">
        {t("home.trial_group")}
      </span>
      {levers.bills.length > 0 && (
        <div className="home-trial-pick">
          <select
            value={bill?.step ?? ""}
            aria-label={t("home.trial_pick")}
            onChange={(e) => onChoice({ ...choice, bill: Number(e.target.value), to: null })}
          >
            {!bill && <option value="">{t("home.trial_pick")}</option>}
            {levers.bills.map((b) => (
              <option key={b.step} value={b.step}>
                {t("home.trial_option", { payee: b.payee, sum: answerMoney(b.cents), date: dayMonth(b.date) })}
              </option>
            ))}
          </select>
        </div>
      )}
      {bill && day && (
        <div className="home-trial-move" role="group" aria-label={t("home.trial_bill", { payee: bill.payee, sum: answerMoney(bill.cents) })}>
          <Button disabled={day <= bill.date} onClick={() => moveTo(day === after ? lastDay : addDays(day, -1))}>
            {t("home.trial_earlier")}
          </Button>
          <output className="home-trial-value">{day === after ? t("home.trial_after") : dayMonth(day)}</output>
          <Button disabled={day === after} onClick={() => moveTo(day === lastDay ? after : addDays(day, 1))}>
            {t("home.trial_later")}
          </Button>
          {day !== after && <Button onClick={() => moveTo(after)}>{t("home.trial_after")}</Button>}
        </div>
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
