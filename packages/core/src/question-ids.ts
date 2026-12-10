/**
 * The questions of Raportit, in the order of the list. The id is in the address (`?q=erittely`). Kept apart from the
 * registry (index.ts) so the page's address code, which loads with the app, does not pull in every report.
 */
export const QUESTIONS = ["tulot", "erittely", "kaytto", "verovuosi", "yhteiset"] as const;
export type QuestionId = (typeof QUESTIONS)[number];
