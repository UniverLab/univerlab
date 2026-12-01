/** @jest-environment node */
import { checkTopic, isShortAnswer, parseTopic, topicData, topicPrompt } from '../src/topic';
import { DATA_LABEL } from '../src/prompt';
import { modelConfig } from '../src/brain';

test('isShortAnswer accepts declines, yes/no and dates without a model call', () => {
  expect(isShortAnswer('no gracias', 'es')).toBe(true);
  expect(isShortAnswer('sí', 'es')).toBe(true);
  expect(isShortAnswer('ok', 'es')).toBe(true);
  expect(isShortAnswer('de acuerdo', 'es')).toBe(true);
  expect(isShortAnswer('yes', 'en')).toBe(true);
  expect(isShortAnswer('mañana a las 3', 'es')).toBe(true);
  expect(isShortAnswer('el lunes', 'es')).toBe(true);
  expect(isShortAnswer('hoy a las 5pm', 'es')).toBe(true);
});

test('isShortAnswer leaves content and new topics to the model', () => {
  expect(isShortAnswer('dime cómo puedes ayudarme', 'es')).toBe(false);
  expect(isShortAnswer('¿qué hacen ustedes?', 'es')).toBe(false);
  expect(isShortAnswer('no puedo entrar al panel desde ayer', 'es')).toBe(false);
  expect(isShortAnswer('', 'es')).toBe(false);
  expect(isShortAnswer('sí, quiero agendar una consulta para la próxima semana', 'es')).toBe(false);
});

test('parseTopic only says topic on an exact verdict', () => {
  expect(parseTopic('{"verdict":"topic"}')).toBe('topic');
  expect(parseTopic('nonsense')).toBe('answer');
  expect(parseTopic('{"verdict":"answer"}')).toBe('answer');
  expect(parseTopic('{"verdict":"maybe"}')).toBe('answer');
  expect(parseTopic('<think>hmm</think>{"verdict":"topic"} trailing')).toBe('topic');
});

test('checkTopic skips the model call on short answers', async () => {
  const ai = { run: jest.fn(async () => ({ response: '{"verdict":"topic"}' })) };
  const verdict = await checkTopic(ai, modelConfig({}), '¿Algo más?', 'no gracias', 'es');
  expect(verdict).toBe('answer');
  expect(ai.run).not.toHaveBeenCalled();
});

test('checkTopic reports topic on a topic verdict', async () => {
  const ai = { run: jest.fn(async () => ({ response: '{"verdict":"topic"}' })) };
  const verdict = await checkTopic(
    ai,
    modelConfig({}),
    '¿En qué proyecto trabajas?',
    'dime cómo puedes ayudarme',
    'es'
  );
  expect(verdict).toBe('topic');
  expect(ai.run).toHaveBeenCalledTimes(1);
  const input = ai.run.mock.calls[0][1] as { messages: Array<{ role: string; content: string }> };
  const user = input.messages.find((m) => m.role === 'user');
  expect(user?.content).toContain(DATA_LABEL);
  expect(user?.content).toContain('dime cómo puedes ayudarme');
});

test('checkTopic answers when the model call fails', async () => {
  const down = { run: jest.fn(async () => { throw new Error('boom'); }) };
  expect(await checkTopic(down, modelConfig({}), '¿En qué proyecto trabajas?', '¿qué hacen ustedes?', 'es')).toBe(
    'answer'
  );
  const over = {
    run: jest.fn(async () => { throw new Error('guard-global-over'); }),
  };
  expect(await checkTopic(over, modelConfig({}), '¿En qué proyecto trabajas?', '¿qué hacen ustedes?', 'es')).toBe(
    'answer'
  );
});

test('topicData carries the open question and the labelled message', () => {
  expect(topicData('¿En qué proyecto trabajas?', 'en atlas')).toBe(
    'Open question: ¿En qué proyecto trabajas?\n' + DATA_LABEL + 'en atlas'
  );
  expect(topicPrompt('es')).toContain('{"verdict": "answer"|"topic"}');
});
