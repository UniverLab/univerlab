/**
 * Guest emails for a kickoff-session booking. The booking page offers five
 * inputs; this module reads them. Empty inputs are ignored, the rest are
 * trimmed and lowercased. Null means the list is refused: more than five
 * addresses, a malformed address, or a repeated one. The service re-checks
 * everything and additionally strips the signer and the owner.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The booking page shows this many guest inputs. */
export const MAX_GUESTS = 5;

/** Parse guest email inputs; null when the list is refused. */
export function readGuestEmails(values: string[]): string[] | null {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const email = value.trim().toLowerCase();
    if (!email) continue;
    if (out.length >= MAX_GUESTS) return null;
    if (email.length > 254 || !EMAIL_RE.test(email)) return null;
    if (seen.has(email)) return null;
    seen.add(email);
    out.push(email);
  }
  return out;
}
