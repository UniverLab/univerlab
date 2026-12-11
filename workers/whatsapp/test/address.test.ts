/** @jest-environment node */
import { clientLabel, clientRef, clientWho, recipientField } from '../src/address';

test('recipientField sends a phone as to and a BSUID as recipient without the prefix', () => {
  expect(recipientField('15551234567')).toEqual({ to: '15551234567' });
  expect(recipientField('u:US.123456')).toEqual({ recipient: 'US.123456' });
});

test('clientRef shows the phone with a plus and a BSUID as a WhatsApp user', () => {
  expect(clientRef('15551234567')).toBe('+15551234567');
  expect(clientRef('u:US.123456')).toBe('usuario de WhatsApp');
});

test('clientLabel keeps a bare phone and hides a BSUID', () => {
  expect(clientLabel('15551234567')).toBe('15551234567');
  expect(clientLabel('u:US.123456')).toBe('usuario de WhatsApp');
});

test('clientWho joins the profile name with the address reference', () => {
  expect(clientWho('Ada', '15551234567')).toBe('Ada +15551234567');
  expect(clientWho('', '15551234567')).toBe('+15551234567');
  expect(clientWho(undefined, '15551234567')).toBe('+15551234567');
  expect(clientWho('Ada', 'u:US.123456')).toBe('Ada · usuario de WhatsApp');
  expect(clientWho('', 'u:US.123456')).toBe('usuario de WhatsApp');
  expect(clientWho(undefined, 'u:US.123456')).toBe('usuario de WhatsApp');
});
