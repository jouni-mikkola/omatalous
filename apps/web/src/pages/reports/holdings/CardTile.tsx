/**
 * Decision: which card of the household is which, at a glance. The card as a small dark tile: the bank (its logo when the
 * app has one, else its name), the card's name as the link to the card's rows and its last four digits, in the tone its
 * name tells (`cardTone`). `card.name` is the name as it is shown (`cardName`).
 */
import { BankLogo } from "../../../components/BankLogo.tsx";
import { cardTone } from "./holding-rows.ts";

export function CardTile({ name, mask, bank, href }: { name: string; mask: string | null; bank: { bank: string; src: string | null } | null; href?: string }) {
  const last4 = mask?.trim().slice(-4);
  return (
    <div className="bal-tile" data-tone={cardTone(name)}>
      <div className="bal-tile-bank">{bank?.src ? <BankLogo src={bank.src} name={bank.bank} size="sm" decorative /> : bank?.bank && <span>{bank.bank}</span>}</div>
      {href ? (
        <a className="bal-tile-name" href={href} title={name}>
          {name}
        </a>
      ) : (
        <span className="bal-tile-name">{name}</span>
      )}
      {last4 && <span className="bal-tile-mask">{`•••• ${last4}`}</span>}
    </div>
  );
}
