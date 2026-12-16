/** @jest-environment node */
import { parseCommand, looksLegacy, normName, err, HELP } from '../src/commands';

test('HELP lists every command on its own line', () => {
  const lines = HELP.split('\n');
  expect(lines).toHaveLength(14);
  for (const cmd of ['/help', '/recap', '/response', '/take', '/release', '/close', '/confirm', '/reject', '/cancel', '/delivery', '/afk', '/active', '/cupos', '/promo']) {
    expect(lines.some((l) => l.startsWith(cmd))).toBe(true);
  }
});

test('parseCommand accepts every command, case-insensitive', () => {
  expect(parseCommand('/help')).toEqual({ cmd: 'help' });
  expect(parseCommand('/HELP')).toEqual({ cmd: 'help' });
  expect(parseCommand('  /Recap  ')).toEqual({ cmd: 'recap' });
  expect(parseCommand('/recap maria-g')).toEqual({ cmd: 'recap', name: 'maria-g' });
  expect(parseCommand('/RECAP María')).toEqual({ cmd: 'recap', name: 'maria' });
  expect(parseCommand('/response maria-g hola Ana')).toEqual({ cmd: 'response', name: 'maria-g', text: 'hola Ana' });
  expect(parseCommand('/response maria-g hola\nsegunda línea')).toEqual({
    cmd: 'response',
    name: 'maria-g',
    text: 'hola\nsegunda línea',
  });
  expect(parseCommand('/take juan-2')).toEqual({ cmd: 'take', name: 'juan-2' });
  expect(parseCommand('/release')).toEqual({ cmd: 'release' });
  expect(parseCommand('/close maria-g')).toEqual({ cmd: 'close', name: 'maria-g' });
  expect(parseCommand('/CLOSE María')).toEqual({ cmd: 'close', name: 'maria' });
  expect(parseCommand('/confirm maria-g')).toEqual({ cmd: 'confirm', name: 'maria-g' });
  expect(parseCommand('/reject maria-g')).toEqual({ cmd: 'reject', name: 'maria-g' });
  expect(parseCommand('/REJECT María')).toEqual({ cmd: 'reject', name: 'maria' });
  expect(parseCommand('/cancel juan-2')).toEqual({ cmd: 'cancel', name: 'juan-2' });
  expect(parseCommand('/delivery maria-g')).toEqual({ cmd: 'delivery', name: 'maria-g' });
  expect(parseCommand('/DELIVERY María')).toEqual({ cmd: 'delivery', name: 'maria' });
  expect(parseCommand('/afk')).toEqual({ cmd: 'afk' });
  expect(parseCommand('/AFK')).toEqual({ cmd: 'afk' });
  expect(parseCommand('/active')).toEqual({ cmd: 'active' });
  expect(parseCommand('  /Active  ')).toEqual({ cmd: 'active' });
  expect(parseCommand('/cupos 3')).toEqual({ cmd: 'cupos', name: '3' });
  expect(parseCommand('/CUPOS 0')).toEqual({ cmd: 'cupos', name: '0' });
  expect(parseCommand('/promo')).toEqual({ cmd: 'promo' });
  expect(parseCommand('/PROMO')).toEqual({ cmd: 'promo' });
  expect(parseCommand('/promo NOVENA24')).toEqual({ cmd: 'promo', name: 'novena24' });
});

test('parseCommand rejects unknown or malformed commands', () => {
  expect(parseCommand('hola')).toBeNull();
  expect(parseCommand('')).toBeNull();
  expect(parseCommand('/')).toBeNull();
  expect(parseCommand('/bailar')).toBeNull();
  expect(parseCommand('/take')).toBeNull();
  expect(parseCommand('/close')).toBeNull();
  expect(parseCommand('/close a b')).toBeNull();
  expect(parseCommand('/close María Gómez!')).toBeNull();
  expect(parseCommand('/take a b')).toBeNull();
  expect(parseCommand('/take María Gómez!')).toBeNull();
  expect(parseCommand('/response maria-g')).toBeNull();
  expect(parseCommand('/delivery')).toBeNull();
  expect(parseCommand('/delivery a b')).toBeNull();
  expect(parseCommand('/delivery María Gómez!')).toBeNull();
  expect(parseCommand('/recap a b')).toBeNull();
  expect(parseCommand('/release x')).toBeNull();
  expect(parseCommand('/help x')).toBeNull();
  expect(parseCommand('/afk ahora')).toBeNull();
  expect(parseCommand('/active ya')).toBeNull();
  expect(parseCommand('/cupos')).toBeNull();
  expect(parseCommand('/cupos 1 2')).toBeNull();
  expect(parseCommand('/promo a b')).toBeNull();
  expect(parseCommand('/promo María Gómez!')).toBeNull();
  // The old Spanish words are no longer commands, with or without a slash.
  expect(parseCommand('ayuda')).toBeNull();
  expect(parseCommand('tomar ab12')).toBeNull();
  expect(parseCommand('/tomar ab12')).toBeNull();
  expect(parseCommand('/responder ab12 hola')).toBeNull();
  expect(parseCommand('/confirmar ab12')).toBeNull();
});

test('looksLegacy spots the retired language', () => {
  for (const word of ['ayuda', 'pendientes', 'responder', 'tomar', 'soltar', 'confirmar', 'cancelar', 'AYUDA']) {
    expect(looksLegacy(word)).toBe(true);
  }
  expect(looksLegacy('hola qué tal')).toBe(false);
  expect(looksLegacy('/take maria-g')).toBe(false);
  expect(looksLegacy('')).toBe(false);
});

test('normName lowercases and strips accents', () => {
  expect(normName('María')).toBe('maria');
  expect(normName('JUAN-2')).toBe('juan-2');
});

test('err says what was wrong and points at /help', () => {
  expect(err('No hay conversación abierta con [x].')).toBe('No hay conversación abierta con [x]. · /help');
});
