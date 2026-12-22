// WhatsApp touchpoint copy (English) — split out of en.ts to keep the
// dictionary file under the 1 200-line cap, like en-experiments.ts. Spread
// into `en` unchanged: `Dict` and the tag-parity check see the same keys.
export const whatsappBubble = {
  label: 'Chat with the Workbench on WhatsApp',
  aria: 'Chat with the Workbench on WhatsApp',
  prefix: 'Hi, I come from the page',
};

// The Novena gift page (`/novena/`): unlinked from the navigation, it is
// the gift of whoever writes to WhatsApp. The blurb stays a few lines;
// the note names the language the guide itself is written in.
export const novena = {
  title: 'Your Novena gift — UniverLab',
  heading: 'Your Novena guide',
  blurb:
    'Thanks for following the Novena with UniverLab. Here is your gift: the guide to setting up your software factory, a few pages to read today and keep.',
  open: 'Open the guide (PDF) →',
  note: 'The guide itself is written in Spanish.',
};
