// Deep-time plate copy (English) — split out of en.ts to keep the dictionary
// file under the 1 200-line cap, like en-experiments.ts. Spread into
// `cosmos` unchanged: `cosmos.time` keeps its keys, and `Dict` and the
// tag-parity check see the same shape.
export const cosmosTime = {
    listTitle: 'Deep time, if each life lasted one second',
    phrases: [
      'Let each life last one second.',
      'One after another, without a pause.',
      'Our whole species fits in one hour.',
      'Now each dot is an entire species.',
      'Life on Earth: {life}.',
      'The Earth and the Sun: less than two years.',
    ],
    universe: 'The universe: {age}. To finish today, you would have started in {month}.',
    reducedSentence: 'If each life lasted one second, the universe would have been going for {age}.',
    labels: {
      life: 'life on Earth',
      sun: 'the Sun',
      earthSun: 'the Earth and the Sun',
      beforeSun: 'before the Sun',
      species: 'our entire species',
    },
    counter: { lives: 'lives', life: 'life', million: 'million lives', arrived: 'since you arrived' },
    duration: {
      units: {
        second: ['second', 'seconds'],
        minute: ['minute', 'minutes'],
        hour: ['hour', 'hours'],
        day: ['day', 'days'],
        month: ['month', 'months'],
        year: ['year', 'years'],
      },
      and: 'and',
      half: '{n} and a half {unit}',
      halfOne: 'a year and a half',
      words: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
    },
};
