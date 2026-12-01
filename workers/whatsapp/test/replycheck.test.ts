/** @jest-environment node */
import { checkReply } from '../src/replycheck';

test('a link outside the allowed hosts is rejected', () => {
  expect(checkReply('mira https://evil.example/x', 'es')).toBe(false);
});

test('a github.com link outside the lab organisation is rejected', () => {
  expect(checkReply('mira https://github.com/evil/repo', 'es', '', ['github.com'])).toBe(false);
});

test('a github.com link to the lab organisation is admitted', () => {
  expect(checkReply('mira https://github.com/UniverLab/canopy/issues', 'es', '', ['github.com'])).toBe(
    true
  );
});
