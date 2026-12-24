import { splitSides, type SideMeasure } from '../lib/mail-sides';

// A fixed-width stand-in for the page's layout: the front holds 40 characters,
// a back line holds 25, and the back's body holds 100 characters in all.
const MEASURE: SideMeasure = {
  fitsFront: (c) => c.length <= 40,
  backLines: (c) => Math.ceil(c.length / 25),
  fitsBack: (c) => c.length <= 100,
};

const words = (n: number, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

describe('splitSides', () => {
  it('gives the front the longest run of whole words that fits it', () => {
    const text = 'aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll mmmm nnnn oooo pppp qqqq';
    const s = splitSides(text, MEASURE);
    expect(s.front.length).toBeLessThanOrEqual(40);
    // The next word would not fit: the front stops at the last one that does.
    expect(MEASURE.fitsFront(text.slice(0, s.front.length + 1 + 4))).toBe(false);
    expect(s.front.split(/\s+/).every((w) => /^[a-q]{4}$/.test(w))).toBe(true);
  });

  it('joins the two parts back into the original text, word for word', () => {
    const texts = [
      words(30),
      'Esta es una frase con varias palabras, y un punto final que sigue; luego más texto para la cola de la carta del pasado hoy.',
      'primera línea\nsegunda línea con más palabras que no caben en el frente de la carta y siguen en el reverso de la hoja.',
    ];
    for (const text of texts) {
      const s = splitSides(text, { ...MEASURE, fitsBack: () => true });
      expect(s.front + s.gap + s.back).toBe(text);
      expect(s.cut).toBe(false);
    }
  });

  it('never loses or repeats a word', () => {
    const text = words(20);
    const s = splitSides(text, { ...MEASURE, fitsBack: () => true });
    const joined = (s.front + ' ' + s.back).split(/\s+/);
    expect(joined).toEqual(text.split(/\s+/));
  });

  it('holds at least two lines of text on the back', () => {
    // Eleven four-letter words: the front takes eight and the back would get
    // three, one line. Words move back to the front until the back reaches two
    // lines (26+ characters): six words on the back, five on the front.
    const text = Array.from({ length: 11 }, () => 'aaaa').join(' ');
    const s = splitSides(text, { ...MEASURE, fitsBack: () => true });
    expect(s.front.split(' ')).toHaveLength(5);
    expect(s.back.split(' ')).toHaveLength(6);
    expect(MEASURE.backLines(s.back)).toBeGreaterThanOrEqual(2);
    expect(s.front + s.gap + s.back).toBe(text);
  });

  it('cuts only the back, with the ellipsis, when the rest does not fit the back', () => {
    const text = words(60);
    const s = splitSides(text, MEASURE);
    expect(s.cut).toBe(true);
    expect(s.back.endsWith('…')).toBe(true);
    expect(MEASURE.fitsBack(s.back)).toBe(true);
    // The front is never cut: it is the start of the text, whole words only.
    expect(text.startsWith(s.front)).toBe(true);
    expect(s.front.endsWith('…')).toBe(false);
  });

  it('gives an empty front when not even one word fits it', () => {
    const s = splitSides('one two three', { ...MEASURE, fitsFront: () => false });
    expect(s.front).toBe('');
    expect(s.back).toBe('one two three');
  });

  it('is empty for an empty text', () => {
    expect(splitSides('', MEASURE)).toEqual({ front: '', gap: '', back: '', cut: false });
  });

  it('handles both kinds of letter: a lab letter and a letter from the past', () => {
    // A lab letter's first paragraph and a past letter's summary go through the
    // same split: the same measure, the same join.
    const lab = 'Canopy 3.3 llega con un cambio grande en la forma de medir la copa de los árboles del bosque.';
    const past = 'Asteroid 323 Brucia is a stony asteroid, the first found by photography, in the year of the great survey.';
    for (const text of [lab, past]) {
      const s = splitSides(text, { ...MEASURE, fitsBack: () => true });
      expect(s.front + s.gap + s.back).toBe(text);
      expect(s.front).not.toBe('');
      expect(s.back).not.toBe('');
    }
  });
});
