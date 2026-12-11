/** WhatsApp addresses a client by phone number, or by a business-scoped
 *  user id (BSUID) when the user hides their number behind a username.
 *  The `u:` prefix keeps the two kinds in the one string the phone field
 *  already carries; nothing else stores the BSUID. */
export const BSUID_PREFIX = 'u:';

export function isBsuid(address: string): boolean {
  return address.startsWith(BSUID_PREFIX);
}

/** The Graph API recipient field for an address: `recipient` for a BSUID,
 *  `to` for a phone number. */
export function recipientField(address: string): { to: string } | { recipient: string } {
  return isBsuid(address)
    ? { recipient: address.slice(BSUID_PREFIX.length) }
    : { to: address };
}

/** Short client reference for operator-facing notes: the profile name is
 *  not part of it, so a BSUID reads as a WhatsApp user. */
export function clientRef(address: string): string {
  return isBsuid(address) ? 'usuario de WhatsApp' : '+' + address;
}

/** The address as it already appears in an operator line that shows a phone
 *  without a plus: a BSUID still reads as a WhatsApp user. */
export function clientLabel(address: string): string {
  return isBsuid(address) ? 'usuario de WhatsApp' : address;
}

/** Who-line for operator notes and briefs: name plus the address reference. */
export function clientWho(name: string | undefined, address: string): string {
  if (isBsuid(address)) {
    return (name ? name + ' · ' : '') + 'usuario de WhatsApp';
  }
  return (name ? name + ' ' : '') + '+' + address;
}
