/** @jest-environment node */
import {
  PROPOSAL_TTL_MS,
  operatorBookingPrompt,
  parseOperatorBooking,
  proposalStartMs,
  phoneDigits,
  proposalText,
  unknownClientText,
  missingWhenText,
  proposalCancelledText,
  proposalExpiredText,
  proposalConflictText,
  proposalFailedText,
  proposalBookedText,
  clientBookedText,
  type OperatorProposal,
} from '../src/operator-booking';

jest.mock(
  'cloudflare:workers',
  () => ({
    DurableObject: class {},
  }),
  { virtual: true }
);

const PENDING: OperatorProposal = {
  name: 'ana',
  phone: '573001112222',
  hasConversation: true,
  service: 'consultation',
  minutes: 60,
  startIso: '2026-01-06T20:00:00.000Z',
  notify: false,
  createdAt: 1000,
  expiresAt: 1000 + PROPOSAL_TTL_MS,
};

test('the proposal lives 30 minutes', () => {
  expect(PROPOSAL_TTL_MS).toBe(30 * 60 * 1000);
});

test('a Spanish request parses to a book intent with date, time and client', () => {
  const parsed = parseOperatorBooking(
    '{"intent": "book", "client": "Jeffer", "service": "firma del contrato", "minutes": null, "date": "2026-01-08", "time": "15:00", "notify": false}'
  );
  expect(parsed).toEqual({
    intent: 'book',
    client: 'Jeffer',
    service: 'firma del contrato',
    minutes: null,
    date: '2026-01-08',
    time: '15:00',
    notify: false,
  });
});

test('an English request parses, with notify when the operator asks to tell the client', () => {
  const parsed = parseOperatorBooking(
    '{"intent": "book", "client": "+57 300 555 6677", "service": "consultation", "minutes": 60, "date": "2026-01-07", "time": "10:30", "notify": true}'
  );
  expect(parsed).toEqual({
    intent: 'book',
    client: '+57 300 555 6677',
    service: 'consultation',
    minutes: 60,
    date: '2026-01-07',
    time: '10:30',
    notify: true,
  });
});

test('yes and no parse with no pending fields', () => {
  expect(parseOperatorBooking('{"intent": "yes"}')).toEqual({ intent: 'yes' });
  expect(parseOperatorBooking('{"intent": "no"}')).toEqual({ intent: 'no' });
  expect(parseOperatorBooking('sí, dale {"intent": "yes"}')).toEqual({ intent: 'yes' });
});

test('ask parses: questions and status checks take the conversational path', () => {
  expect(parseOperatorBooking('{"intent": "ask"}')).toEqual({ intent: 'ask' });
  expect(parseOperatorBooking('¿qué quiere ana? {"intent": "ask"}')).toEqual({ intent: 'ask' });
  expect(parseOperatorBooking('<think>hmm</think>{"intent": "ask"}')).toEqual({ intent: 'ask' });
});

test('anything else is none: chatter, bad JSON, bad shapes', () => {
  expect(parseOperatorBooking('hola, ¿sigues ahí?')).toEqual({ intent: 'none' });
  expect(parseOperatorBooking('')).toEqual({ intent: 'none' });
  expect(parseOperatorBooking('not json at all')).toEqual({ intent: 'none' });
  expect(parseOperatorBooking('{"intent": "maybe"}')).toEqual({ intent: 'none' });
  expect(parseOperatorBooking('{"intent": "book", "client": 42}')).toEqual({
    intent: 'book',
    client: '',
    service: '',
    minutes: null,
    date: '',
    time: '',
    notify: false,
  });
});

test('reasoning chaff and out-of-range minutes never leak through', () => {
  expect(parseOperatorBooking('<think>hmm</think>{"intent": "yes"}')).toEqual({ intent: 'yes' });
  const parsed = parseOperatorBooking('{"intent": "book", "client": "ana", "service": "x", "minutes": 5, "date": "2026-1-6", "time": "3pm", "notify": "yes"}');
  expect(parsed).toEqual({
    intent: 'book',
    client: 'ana',
    service: 'x',
    minutes: null,
    date: '',
    time: '',
    notify: false,
  });
});

test('the prompt tells the model the date, the pending proposal and the JSON shape', () => {
  const fresh = operatorBookingPrompt('2026-01-05', null);
  expect(fresh).toContain('2026-01-05');
  expect(fresh).toContain('NO pending proposal');
  expect(fresh).toContain('"intent": "book"|"yes"|"no"|"ask"|"none"');
  expect(fresh).toContain('"ask"');
  const awaiting = operatorBookingPrompt('2026-01-05', PENDING);
  expect(awaiting).toContain('pending proposal');
  expect(awaiting).toContain('ana');
  expect(awaiting).toContain('"yes"');
});

test('a Bogota date+time becomes a future UTC ISO start, never the past', () => {
  const now = Date.UTC(2026, 0, 5, 17, 0, 0);
  // 15:00 Bogota on Jan 6 is 20:00 UTC.
  expect(proposalStartMs('2026-01-06', '15:00', now)).toBe('2026-01-06T20:00:00.000Z');
  // Past slots and bad shapes are unusable.
  expect(proposalStartMs('2026-01-05', '11:00', now)).toBeNull();
  expect(proposalStartMs('2026-13-40', '15:00', now)).toBeNull();
  expect(proposalStartMs('2026-01-06', '3pm', now)).toBeNull();
  expect(proposalStartMs('', '', now)).toBeNull();
});

test('phone digits come out of any formatting, short strings are no number', () => {
  expect(phoneDigits('+57 300 555 6677')).toBe('573005556677');
  expect(phoneDigits('ana')).toBe('');
  expect(phoneDigits('123')).toBe('');
});

test('operator texts: proposal asks yes-or-no, terminal paths say what happened', () => {
  const text = proposalText(PENDING, 'SLOT');
  expect(text).toContain('consultation');
  expect(text).toContain('SLOT');
  expect(text).toContain('60 min');
  expect(text).toMatch(/s[ií]/);
  expect(text).toMatch(/no/);
  expect(unknownClientText('nadie')).toContain('nadie');
  expect(missingWhenText()).toContain('hora Colombia');
  expect(proposalCancelledText()).toContain('no agendé nada');
  expect(proposalExpiredText()).toContain('30 min');
  expect(proposalConflictText([])).toContain('no agendé nada');
  expect(proposalConflictText(['a', 'b'])).toContain('a');
  expect(proposalFailedText('calendar-down')).toContain('calendar-down');
  expect(proposalBookedText('ana', 'consultation', 'SLOT')).toContain('Agendado');
});

test('the client gets one message with date, time and how to join', () => {
  const withMeet = clientBookedText('es', 'consultation', 'SLOT', 'https://meet.example/x');
  expect(withMeet).toContain('SLOT');
  expect(withMeet).toContain('https://meet.example/x');
  const withoutMeet = clientBookedText('es', 'consultation', 'SLOT', '');
  expect(withoutMeet).toContain('SLOT');
  expect(withoutMeet).not.toContain('https');
  const english = clientBookedText('en', 'consultation', 'SLOT', '');
  expect(english).toContain('SLOT');
});
