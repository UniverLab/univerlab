/** @jest-environment node */
import { knowledge } from '../src/knowledge';

test('spanish knowledge quotes pesos for a Colombian number and dollars otherwise', () => {
  const co = knowledge('es', '573001234567');
  for (const s of [
    '150.000 COP',
    '3.000.000 COP',
    '1.500.000 COP',
    '5.800.000 COP',
    'Cuéntame',
    'Propongo',
    '30 días de soporte',
    '24 horas',
    'Ley 1480 de 2011',
    'siguen abiertos',
    'https://univerlab.org/es/workbench/',
    'canopy:',
  ]) {
    expect(co).toContain(s);
  }
  expect(co).not.toContain('USD 45');
  const abroad = knowledge('es', '14155552671');
  expect(abroad).toContain('USD 45');
  expect(abroad).toContain('USD 780');
  expect(abroad).toContain('USD 400');
  expect(abroad).toContain('USD 1500');
  expect(abroad).not.toContain('150.000 COP');
  expect(abroad).not.toContain('1.500.000 COP');
});

test('knowledge without a phone number defaults to dollars', () => {
  const k = knowledge('es');
  expect(k).toContain('USD 45');
  expect(k).toContain('USD 780');
  expect(k).toContain('USD 400');
  expect(k).toContain('USD 1500');
  expect(k).not.toContain('150.000 COP');
  expect(k).not.toContain('1.500.000 COP');
});

test('both languages carry the opt-in publishing offers from the same dictionaries', () => {
  const es = knowledge('es', '573001234567');
  for (const s of [
    'Publicación voluntaria',
    'Reauditoría',
    '25 %',
    '30 % menos',
    'no se acumulan',
    'privada por defecto',
  ]) {
    expect(es).toContain(s);
  }
  expect(es).not.toMatch(/fundador/i);
  const en = knowledge('en', '14155552671');
  for (const s of [
    'Voluntary publishing',
    'Re-audit',
    '25 %',
    '30 % less',
    'do not stack',
    'private by default',
  ]) {
    expect(en).toContain(s);
  }
  expect(en).not.toMatch(/founding/i);
});

test('english knowledge quotes pesos for a Colombian number and dollars otherwise', () => {
  const co = knowledge('en', '+573001234567');
  expect(co).toContain('COP 150,000');
  expect(co).toContain('COP 3,000,000');
  expect(co).toContain('COP 1,500,000');
  expect(co).toContain('COP 5,800,000');
  expect(co).not.toContain('USD 45');
  const abroad = knowledge('en', '14155552671');
  for (const s of [
    'USD 45',
    'USD 780',
    'USD 400',
    'USD 1500',
    'Tell me',
    'Propose',
    '30 days of support',
    'Right of retraction',
    'stay open',
    'https://univerlab.org/workbench/',
    'canopy:',
  ]) {
    expect(abroad).toContain(s);
  }
  expect(abroad).not.toContain('COP 150,000');
  expect(abroad).not.toContain('COP 1,500,000');
});

test('knowledge carries no founding offer whatever the live count is', () => {
  for (const lang of ['es', 'en'] as const) {
    const counted = knowledge(lang, '14155552671', 3);
    const taken = knowledge(lang, '14155552671', 0);
    const unknown = knowledge(lang, '14155552671', null);
    const legacy = knowledge(lang, '14155552671');
    expect(counted).toBe(taken);
    expect(taken).toBe(unknown);
    expect(unknown).toBe(legacy);
    expect(counted).not.toMatch(/founding|fundador/i);
    expect(counted).toContain(lang === 'es' ? 'Publicación voluntaria' : 'Voluntary publishing');
  }
});

test('knowledge keeps the 50/50 payment with no fee surcharge', () => {
  for (const lang of ['es', 'en'] as const) {
    const k = knowledge(lang, '14155552671');
    expect(k).toContain('50 %');
    expect(k).not.toMatch(/payment fees|comisiones de pago|paid by the client|paga el cliente/i);
  }
});

test('knowledge calls the offer by its card name, never an agentic flow', () => {
  const es = knowledge('es', '573001234567');
  expect(es).toContain('Construyo lo que necesitas');
  expect(es).not.toContain('flujo agéntico');
  expect(es).not.toContain('flujos agénticos');
  const en = knowledge('en', '14155552671');
  expect(en).toContain('I build what you need');
  expect(en).not.toContain('agentic flow');
});

test('knowledge carries the audits lede, scope, deliverables, method and limits', () => {
  for (const lang of ['es', 'en'] as const) {
    const k = knowledge(lang, '14155552671');
    expect(k).toContain(lang === 'es' ? 'sin indulgencia' : 'without indulgence');
    expect(k).toContain(lang === 'es' ? 'Acceso y sesiones' : 'Access and sessions');
    expect(k).toContain('Letria');
    expect(k).toContain(lang === 'es' ? '6 meses' : '6 months');
    expect(k).not.toContain('60 d');
    expect(k).not.toMatch(/12 months|12 meses/);
    expect(k).toContain('DOI');
    expect(k).toContain(lang === 'es' ? 'Tres fuentes' : 'Three sources');
    expect(k).toContain(lang === 'es' ? 'Lo que una auditoría no es' : 'What an audit is not');
  }
});
