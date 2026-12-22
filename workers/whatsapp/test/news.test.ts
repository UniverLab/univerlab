/** @jest-environment node */
import {
  NEWS_ASK,
  NEWS_DECLINED,
  NEWS_GRANTED,
  NEWS_WITHDRAWN,
  newsWithdrawalRequest,
  parseNewsReply,
} from '../src/news';

test('the ask names the fixed withdrawal phrase in each language', () => {
  expect(NEWS_ASK.es).toContain('SIN NOTICIAS');
  expect(NEWS_ASK.en).toContain('STOP NEWS');
});

test('the confirmations restate how to withdraw', () => {
  expect(NEWS_GRANTED.es).toContain('SIN NOTICIAS');
  expect(NEWS_GRANTED.en).toContain('STOP NEWS');
  expect(NEWS_DECLINED.es.length).toBeGreaterThan(0);
  expect(NEWS_DECLINED.en.length).toBeGreaterThan(0);
  expect(NEWS_WITHDRAWN.es.length).toBeGreaterThan(0);
  expect(NEWS_WITHDRAWN.en.length).toBeGreaterThan(0);
});

test('only the fixed phrases withdraw, each in its language', () => {
  expect(newsWithdrawalRequest('SIN NOTICIAS')).toBe('es');
  expect(newsWithdrawalRequest('sin noticias')).toBe('es');
  expect(newsWithdrawalRequest('STOP NEWS')).toBe('en');
  expect(newsWithdrawalRequest('stop news')).toBe('en');
  expect(newsWithdrawalRequest('no quiero noticias')).toBeNull();
  expect(newsWithdrawalRequest('stop')).toBeNull();
  expect(newsWithdrawalRequest('borrar mis datos')).toBeNull();
  expect(newsWithdrawalRequest('hola')).toBeNull();
});

test('only an exact yes or no answers the pending ask', () => {
  expect(parseNewsReply('SÍ')).toBe('yes');
  expect(parseNewsReply('si')).toBe('yes');
  expect(parseNewsReply('yes')).toBe('yes');
  expect(parseNewsReply('NO')).toBe('no');
  expect(parseNewsReply('no')).toBe('no');
  expect(parseNewsReply('quizás')).toBeNull();
  expect(parseNewsReply('y')).toBeNull();
  expect(parseNewsReply('sin noticias')).toBeNull();
  expect(parseNewsReply('')).toBeNull();
});
