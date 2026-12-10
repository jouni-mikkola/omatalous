# 0033 A category target is the household's wish and changes no figure

Status: superseded. The page that set and showed targets is gone and so is its route; the table `category_targets` stays in the schema and in the data export and import.

## Context

The household wants to say "food should cost 800 € a month" and see where the month stands. The usual figure
(ADR 0004, ADR 0030) tells what is normal for a category. A target tells what the household wants. The two must not
blend: a target that moved the usual figure or a category would make every report disagree with the bank's rows.

## Decision

A target is an input, like a loan. It is read and shown, and nothing else reads it.

- One monthly target per category, in integer cents, the same every month. There is no target for a single month, no
  envelope, no carrying over of what was left and no blocking of a payment.
- Only consumption categories have a target. Debt, saved, income and transfer have their own figures.
- Storage: a new table `category_targets(user_id, category, monthly_cents)`, primary key `(user_id, category)`. A
  target of 0 is not stored; removing a target deletes the row. The migration is additive.
- Targets are read per request in `requestInputs` and are not part of the cached analysis context. A change of a
  target bumps no data version and calls no `reprocess`.
- The target is shown against the category's spending of the month so far, from the one existing definition. It is
  never summed again for the target. The comparison is with the same days: the target stands beside the usual figure
  to date (`analysis/usual.ts`), not the usual figure of the whole month, so a month half over is not judged as a
  whole one.
- A month so far over its target says by how much, to the same day. It is told as a fact, in the warning tone, and
  nothing is blocked.
- A target never changes categorisation, a rule, the usual figure, *Odotettu* or any report's figure. A category with
  a target has the same figures as one without.
- A shared account follows the viewer's own view (ADR 0016): the target is the viewer's, set against the viewer's
  part of the spending.
- Where it is shown and the Finnish words follow in the change that builds it.

## Weighed and left

- The usual figure as the target. It needs no input, but it is what the household did and not what it wants.
- A target per month. It asks for twelve figures and gives nothing the same-every-month rule lacks.
- Envelopes with carry-over. They change what a month's figure means and need a second definition of spending.

## Consequences

A migration and a table. `PUT /api/targets`, bounded in the route as the loan route is. Service tokens stay shut until
the read is added to `READABLE`. A target for an unknown category is refused. The privacy and reprocess rules are
unchanged.

## When to think again

If the household asks for a target that differs by month (a yearly bill, a holiday month), or for one target over
several categories.
