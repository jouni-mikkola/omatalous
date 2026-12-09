// Decision: which few things of the last month to open first, before reading a whole list
import { answerMoney, rowMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { DeltaChip } from "../DeltaChip.tsx";
import { Chip } from "../ui/Chip.tsx";
import { Panel } from "../ui/Panel.tsx";

type Insight = NonNullable<DashboardData["front"]>["insights"][number];

/** A 24 px line drawing for each kind, in the colour of the disc's text. */
const DRAWINGS: Record<Insight["kind"], string> = {
  category_over: "M4 16l5-5 4 4 7-8M15 7h5v5",
  bill_up: "M6 3.5h9l3 3V20.5H6zM9 15l3-3 3 3",
  card_bill_up: "M3.5 7h17v10h-17zM3.5 11h17",
  new_payment: "M12 5v14M5 12h14",
  price_rise: "M12 19V6m-5 5 5-5 5 5",
  large_row: "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2",
};

const rowsHref = (link: Insight["link"]): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(link)) if (value) params.set(key, value);
  return hashOf({ page: "transactions", params });
};

function InsightChip({ chip }: { chip: NonNullable<Insight["chip"]> }) {
  if (chip.kind === "more") return <DeltaChip cents={chip.cents} goodWhen="down" title={chip.against} />;
  return (
    <Chip title={chip.against}>{t("home.insight_year", { sum: answerMoney(chip.cents) })}</Chip>
  );
}

/**
 * Huomiot: what stands out in a line each (`front.insights`, at most five, the most costly first): a disc in the colour of
 * the category with the kind's drawing, the kind and the payee or category, the sum, the chip and the rows behind it.
 * The words and the order are the server's; nothing is added up here. Without findings the panel is not drawn.
 */
export function Insights({ data }: { data: DashboardData }) {
  const rows = data.front?.insights ?? [];
  if (rows.length === 0) return null;
  return (
    <Panel tone="lime" className="home-insights" title={t("home.insights_title")}>
      <ul className="ins-list">
        {rows.map((i) => (
          <li key={`${i.kind}:${i.subject}:${i.link.from ?? ""}`} className="ins-row" data-tint={i.tint ?? undefined}>
            <span className="ins-disc" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d={DRAWINGS[i.kind]} />
              </svg>
            </span>
            <span className="ins-text">
              <a className="ins-open" href={rowsHref(i.link)}>
                <span className="ins-subject">{i.subject}</span>
                <span className="ins-title">{i.title}</span>
              </a>
            </span>
            <span className="ins-fig num">{rowMoney(i.cents)}</span>
            <span className="ins-chip">{i.chip && <InsightChip chip={i.chip} />}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
