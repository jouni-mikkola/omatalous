/**
 * Decision: the household settles, one at a time, what the app cannot settle itself: what a payee is, whose money came
 * to a shared account, whether a payment is a loan, whether a subscription is still used. Every figure on the other pages
 * gets truer with each answer, so this is the one place that asks; no other page shows a question card.
 *
 * A list of groups first (a kind of question, with its count), when the queue holds more than one group; a group opens
 * one item at a time, the most money first: what it is (mark, sum, date, the rows behind it on tap), the app's guess
 * first, the choices as large buttons, Ohita for later. An answer goes through the source's own route and the next item
 * shows at once. After `SITTING` items the page says it is enough for now.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { Figure } from "../components/Figure.tsx";
import { MarkCell } from "../components/table/Cells.tsx";
import { date, money } from "../format.ts";
import { publishReviewCount } from "../review-count.ts";
import type { Meta } from "../types.ts";
import { eyebrow, figureOf, leftText, linkedFirst, nameOf, NEW_SITTING, openItems, questionOf, readableText, type ReviewAnswer, type ReviewItem, type Sitting, sittingView } from "./review-items.ts";
import { type GroupId, groupOf, reviewGroups } from "./review-groups.ts";
import { ReviewGroups } from "./ReviewGroups.tsx";
import { ChoiceButton } from "./review-buttons.tsx";
import { Choices } from "./ReviewChoices.tsx";
import "../styles/review.css";
import { Button } from "../components/ui/Button.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Empty } from "../components/ui/Empty.tsx";
import { t } from "../text.ts";
interface Queue {
  data: ReviewAnswer | null;
  error: string | null;
  reload: () => void;
}

/** `first`: the id of an item a link opens the page at (`#/review?item=loan-terms`); it goes before the others while it is open. */
export function Review({ meta, queue, first = null }: { meta: Meta; queue: Queue; first?: string | null }) {
  const [sitting, setSitting] = useState<Sitting>(NEW_SITTING);
  // the group the reader opened; "list" is the list again after one; unset, the list shows unless a link names an item or the queue has one group only
  const [chosen, setChosen] = useState<GroupId | "list" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // counts the moves to the next item; the focus follows in a layout effect, in the same commit as the new card
  const [moved, setMoved] = useState(0);
  // an item that shows what its answer saved stays until Seuraava, though the queue read again after the save lacks it
  const [held, setHeld] = useState<ReviewItem | null>(null);
  // the header's mark and the page's heading say the number the queue below does, an answer included
  const read = queue.data ? linkedFirst(queue.data.items, first) : null;
  const items = read && held && !read.some((i) => i.id === held.id) ? [held, ...read] : read;
  const asked = items ? openItems(items, sitting).length : undefined;
  useEffect(() => {
    if (asked !== undefined) publishReviewCount(asked);
  }, [asked]);
  // a layout effect: the focus moves in the commit that puts the new heading in the page, not in a later pass
  useLayoutEffect(() => {
    if (moved > 0) heading.current?.focus();
  }, [moved]);

  if (!items) {
    return queue.error ? (
      <ErrorCard message={queue.error} onRetry={queue.reload} />
    ) : (
      <div className="review" aria-busy="true">
        <div className="card review-item review-skeleton" />
      </div>
    );
  }

  const groups = reviewGroups(items, sitting);
  const several = groups.length > 1;
  // a group with nothing open is over: the list shows again
  const group = chosen !== null && chosen !== "list" && groups.some((g) => g.id === chosen) ? chosen : null;
  const listed = several && (chosen === "list" || (chosen === null && !first) || (chosen !== null && group === null));
  const scoped = group === null ? items : items.filter((i) => groupOf(i) === group);
  const view = sittingView(scoped, sitting);
  const openGroup = (id: GroupId) => {
    setSitting(NEW_SITTING);
    setChosen(id);
    setMoved((n) => n + 1);
  };
  const back = several ? (
    <button
      className="review-back"
      type="button"
      onClick={() => {
        setProblem(null);
        setHeld(null);
        setChosen("list");
        setMoved((n) => n + 1);
      }}
    >
      {t("set.rv.all_groups")}
    </button>
  ) : null;
  const next = (change: (s: Sitting) => Sitting) => {
    setProblem(null);
    setHeld(null);
    setSitting(change);
    // the next item takes the place of the last: the reader's place moves to its question
    setMoved((n) => n + 1);
  };
  const answer = async (item: ReviewItem, send: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(item.id);
    setProblem(null);
    try {
      await send();
      next((s) => ({ ...s, answered: [...s.answered, item.id] }));
      queue.reload();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const skip = (item: ReviewItem) => next((s) => ({ ...s, skipped: [...s.skipped, item.id] }));

  if (listed) {
    return (
      <div className="review">
        <ReviewGroups groups={groups} heading={heading} onOpen={openGroup} />
      </div>
    );
  }

  return (
    <div className="review">
      {view.state !== "empty" && back}
      {view.state === "item" && (
        <>
          <ItemCard
            key={view.item.id}
            item={view.item}
            position={view.position}
            of={view.of}
            smallLeft={view.smallLeft}
            meta={meta}
            heading={heading}
            busy={busy !== null}
            waiting={busy === view.item.id}
            problem={problem}
            onAnswer={(send) => void answer(view.item, send)}
            onHold={() => setHeld(view.item)}
            onReload={queue.reload}
            onSkip={() => skip(view.item)}
          />
        </>
      )}
      {view.state === "enough" && <End title={t("set.rv.this_batch_of_questions_is")} text={leftText(view.left)} heading={heading} />}
      {view.state === "skipped" && <End title={t("set.rv.the_rest_are_waiting")} text={leftText(view.left)} heading={heading} />}
      {/* a household with no account sees the first-run page instead (views/ReviewView.tsx), so an empty queue here was gone through */}
      {view.state === "empty" && <End title={t("set.rv.nothing_to_ask")} heading={heading} />}
    </div>
  );
}

function End({ title, text, heading }: { title: string; text?: string; heading: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <Empty className="review-end" title={title} headingRef={heading} mark={<span className="review-done-mark" aria-hidden="true" />} action={<Button href="#/overview">{t("set.rv.go_to_summary")}</Button>}>
      {text && <p>{text}</p>}
    </Empty>
  );
}

interface CardProps {
  item: ReviewItem;
  /** The item's place in the sitting and how far the sitting goes. */
  position: number;
  of: number;
  /** The small questions still open: a small item's heading says it in place of the place. */
  smallLeft: number;
  meta: Meta;
  heading: React.RefObject<HTMLHeadingElement | null>;
  busy: boolean;
  waiting: boolean;
  problem: string | null;
  onAnswer: (send: () => Promise<unknown>) => void;
  /** Keeps the item shown while it shows what its answer saved. */
  onHold: () => void;
  /** Reads the queue again while the item stays: an answer of a list's row, whose figures the server counts. */
  onReload: () => void;
  onSkip: () => void;
}

function ItemCard({ item, position, of, smallLeft, meta, heading, busy, waiting, problem, onAnswer, onHold, onReload, onSkip }: CardProps) {
  const figure = figureOf(item);
  const name = nameOf(item);
  const [all, setAll] = useState(false);
  // the item's own rows as the server picked them: nothing is filtered or added here
  const own = item.rows ?? [];
  const shown = all ? own : own.slice(0, NEWEST_ROWS);
  const value = (
    <>
      <Figure text={figure.text} size="l" />
      {figure.unit && (
        <>
          {" "}
          <span className="review-unit">{figure.unit}</span>
        </>
      )}
    </>
  );
  return (
    <section className="card review-item" aria-labelledby="review-q" aria-busy={waiting || undefined}>
      {/* the place is said once, in the heading; the line only shows it */}
      {!item.small && (
        <div className="review-track" aria-hidden="true">
          <progress className="review-progress" value={position} max={of} />
          <span className="review-count">{`${position} / ${of}`}</span>
        </div>
      )}
      <span className="review-kind">{item.small ? `${t("set.rv.small_question")}: ${eyebrow(item)}` : eyebrow(item)}</span>
      <div className="review-who">
        <MarkCell name={name} size="l">
          <span className="review-name">{name}</span>
        </MarkCell>
      </div>
      {/* the figure shows all its rows: the name is the figure as seen plus a hidden action (the name must hold the visible text) */}
      {!figure.text ? null : own.length > NEWEST_ROWS ? (
        <button className="review-toggle review-figure" type="button" aria-expanded={all} onClick={() => setAll(!all)}>
          {value}
          <span className="sr-only"> {all ? t("set.rv.hide_rows", { name }) : t("set.rv.show_rows", { name })}</span>
        </button>
      ) : (
        <div className="review-figure">{value}</div>
      )}
      {figure.line && <p className="review-line">{figure.line}</p>}
      {shown.length > 0 && (
        <ul className="review-row-list" aria-label={t("set.rv.latest_transactions_name", { name })}>
          {shown.map((r) => (
            <li key={r.id}>
              <span className="review-row-date">{date(r.date)}</span>
              <span className="review-row-who">
                <span className="review-row-name">{r.name}</span>
                {readableText(r.text) && <span className="review-row-text">{r.text}</span>}
              </span>
              <span className="review-row-sum">{money(r.cents)}</span>
            </li>
          ))}
        </ul>
      )}
      {all && (item.rowCount ?? 0) > own.length && <p className="review-note">{t("set.rv.newest_of", { shown: own.length, total: item.rowCount ?? 0 })}</p>}
      {(item.kind === "payee_out" || item.kind === "payee_in") && (item.names?.length ?? 0) > 1 && <p className="review-note">{t("set.rv.answer_covers_names", { names: item.names!.filter((n) => n !== item.merchant).join(", ") })}</p>}

      <h2 id="review-q" className="review-q" ref={heading} tabIndex={-1}>
        {/* in the heading, so the focus that moves here says the place once, with the question */}
        <span className="sr-only">{item.small ? t("set.rv.small_questions", { n: smallLeft }) : t("set.rv.place", { position, of })} </span>
        {questionOf(item)}
      </h2>
      <Choices item={item} meta={meta} busy={busy} onAnswer={onAnswer} onHold={onHold} onReload={onReload} onSkip={onSkip} />
      {problem && (
        <Notice tone="error" className="review-error" as="p">
          {problem}
        </Notice>
      )}
      <div className="review-later">
        {(item.kind === "payee_out" || item.kind === "payee_in") && (
          <ChoiceButton className="review-skip" busy={busy} onClick={() => onAnswer(() => api("/api/marks", { method: "PUT", body: { subject: `question:payee:${item.merchant}`, mark: "dismissed" } }))}>
            {t("set.rv.do_not_ask_about_this")}
          </ChoiceButton>
        )}
        <button className="review-skip" type="button" disabled={busy} onClick={onSkip}>
          {t("set.rv.skip_ask_later")}
        </button>
      </div>
    </section>
  );
}

/** The rows the card shows at once; the figure opens the rest the server sent. */
const NEWEST_ROWS = 3;
