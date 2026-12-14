// Operator email fallback: when a WhatsApp notice to the operator cannot
// be delivered (closed 24-hour window, another Meta error, a thrown fetch),
// the same note goes out by mail through Resend. Pure sender with injected
// fetch, so tests never touch the network. No address or note text is
// ever logged: success logs only the event, failure the event and status.

export interface OperatorMailNote {
  name: string;
  tag: string;
  text: string;
}

interface OperatorMailEnv {
  RESEND_API_KEY?: string;
  OPERATOR_EMAIL?: string;
}

export async function sendOperatorEmail(
  env: OperatorMailEnv,
  note: OperatorMailNote,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const key = (env.RESEND_API_KEY ?? '').trim();
  const to = (env.OPERATOR_EMAIL ?? '').trim();
  if (!key || !to) return false;
  let res: Response;
  try {
    res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'UniverLab <avisos@univerlab.org>',
        to: [to],
        subject: `UniverLab · [${note.name}] ${note.tag}`,
        text: note.text,
      }),
    });
  } catch {
    console.warn(JSON.stringify({ event: 'wa_operator_email_failed', status: null }));
    return false;
  }
  if (res.ok) {
    console.log(JSON.stringify({ event: 'wa_operator_email_sent' }));
    return true;
  }
  console.warn(JSON.stringify({ event: 'wa_operator_email_failed', status: res.status ?? null }));
  return false;
}
