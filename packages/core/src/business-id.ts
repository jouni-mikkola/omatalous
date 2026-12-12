/**
 * The business id (Y-tunnus) of a payee as a bank row gives it. Only a value with the shape of a Finnish business id
 * and a right check digit is kept, so a personal id, an account number or any other text in the field never becomes one.
 */

const WEIGHTS = [7, 9, 10, 5, 8, 4, 2];

/** "0112038-9" for "0112038-9", "01120389", "FI01120389" or an older six-digit id ("112038-9" is read as "0112038-9"). Null for anything else. */
export function businessIdOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(?:FI)?(\d{6,7})-?(\d)$/i.exec(value.trim());
  if (!m) return null;
  const digits = m[1]!.padStart(7, "0");
  const remainder = [...digits].reduce((sum, d, i) => sum + Number(d) * WEIGHTS[i]!, 0) % 11;
  if (remainder === 1) return null;
  const check = remainder === 0 ? 0 : 11 - remainder;
  return Number(m[2]) === check ? `${digits}-${m[2]}` : null;
}
