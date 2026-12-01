/** @jest-environment node */
import {
  appendSummary,
  bookingSurvives,
  buildSessionPart,
  describeBooking,
  isNewSessionCommand,
  isSessionExpired,
  SESSION_SUMMARY_MAX,
} from '../src/session';
import { DEFAULT_SESSION_WINDOW_MS, sessionWindowMs } from '../src/env';

test('the window defaults to six hours and reads deploy configuration', () => {
  expect(DEFAULT_SESSION_WINDOW_MS).toBe(6 * 3600 * 1000);
  expect(sessionWindowMs({})).toBe(6 * 3600 * 1000);
  expect(sessionWindowMs({ SESSION_WINDOW_MS: '3600000' })).toBe(3600000);
  expect(sessionWindowMs({ SESSION_WINDOW_MS: '  ' })).toBe(0);
  expect(sessionWindowMs({ SESSION_WINDOW_MS: 'nope' })).toBe(6 * 3600 * 1000);
  expect(sessionWindowMs({ SESSION_WINDOW_MS: '-1' })).toBe(6 * 3600 * 1000);
});

test('a session expires only after the window passes with no client message', () => {
  const window = 6 * 3600 * 1000;
  expect(isSessionExpired(null, 1000, window)).toBe(false);
  expect(isSessionExpired(1000, 1000 + window - 1, window)).toBe(false);
  expect(isSessionExpired(1000, 1000 + window, window)).toBe(true);
});

test('/new matches exactly, case-insensitive, spaces ignored', () => {
  expect(isNewSessionCommand('/new')).toBe(true);
  expect(isNewSessionCommand(' /NEW ')).toBe(true);
  expect(isNewSessionCommand('/New\n')).toBe(true);
  expect(isNewSessionCommand('/new please')).toBe(false);
  expect(isNewSessionCommand('new')).toBe(false);
  expect(isNewSessionCommand('')).toBe(false);
});

test('only a held or booked session survives the boundary', () => {
  expect(bookingSurvives(null)).toBe(false);
  expect(bookingSurvives('nope')).toBe(false);
  expect(bookingSurvives(JSON.stringify({ phase: 'offered' }))).toBe(false);
  expect(bookingSurvives(JSON.stringify({ phase: 'held' }))).toBe(true);
  expect(bookingSurvives(JSON.stringify({ phase: 'booked' }))).toBe(true);
});

test('the booking part names the phase and start, or stays empty', () => {
  expect(describeBooking(null)).toBe('');
  expect(describeBooking('nope')).toBe('');
  expect(describeBooking(JSON.stringify({ phase: 'offered' }))).toBe('Booking: offered');
  expect(describeBooking(JSON.stringify({ phase: 'held', start: 's1' }))).toBe('Booking: held s1');
});

test('the closing part joins name, asks and booking, at most three asks', () => {
  expect(buildSessionPart('ana', ['q1', 'q2', 'q3', 'q4'], 'Booking: held')).toBe(
    'ana; q1 / q2 / q3; Booking: held'
  );
  expect(buildSessionPart('', [], '')).toBe('');
  expect(buildSessionPart('', ['  q1  '], '')).toBe('q1');
});

test('summaries append newest-last and cap at 800 chars', () => {
  expect(appendSummary('', 'a')).toBe('a');
  expect(appendSummary('', '')).toBe('');
  expect(appendSummary('a', '')).toBe('a');
  expect(appendSummary('a', 'b')).toBe('a | b');
  const long = appendSummary('x'.repeat(799), 'yz');
  expect(long.length).toBe(SESSION_SUMMARY_MAX);
  expect(long.endsWith('yz')).toBe(true);
});
