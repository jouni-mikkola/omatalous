/** The browser matches the same alternatives as the server. Their sources and explanations are for maintainers. */
export function browserWordLists(json: string): string {
  const { alternations, companyForms, gamblingMcc } = JSON.parse(json) as typeof import("../../packages/core/src/wordlists.json");
  const runtime = Object.fromEntries(Object.entries(alternations).map(([name, list]) => [name, { alternatives: list.alternatives }]));
  return JSON.stringify({ alternations: runtime, companyForms, gamblingMcc });
}
