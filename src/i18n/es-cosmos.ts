// Lámina del tiempo profundo (español) — separada de es.ts para mantener el
// diccionario bajo el límite de 1 200 líneas, como es-experiments.ts. Se
// reparte en `cosmos` sin cambios: `cosmos.time` conserva sus claves.
export const cosmosTime = {
    listTitle: 'Tiempo profundo, si cada vida durara un segundo',
    phrases: [
      'Que cada vida dure un segundo.',
      'Una detrás de otra, sin descanso.',
      'Toda nuestra especie cabe en una hora.',
      'Ahora cada punto es una especie entera.',
      'La vida en la Tierra: {life}.',
      'La Tierra y el Sol: menos de dos años.',
    ],
    universe: 'El universo: {age}. Para terminar hoy, habrías empezado en {month}.',
    reducedSentence: 'Si cada vida durara un segundo, el universo llevaría {age}.',
    labels: {
      life: 'vida en la Tierra',
      sun: 'el Sol',
      earthSun: 'la Tierra y el Sol',
      beforeSun: 'antes del Sol',
      species: 'toda nuestra especie',
    },
    counter: { lives: 'vidas', life: 'vida', million: 'millones de vidas', arrived: 'desde que llegaste aquí' },
    duration: {
      units: {
        second: ['segundo', 'segundos'],
        minute: ['minuto', 'minutos'],
        hour: ['hora', 'horas'],
        day: ['día', 'días'],
        month: ['mes', 'meses'],
        year: ['año', 'años'],
      },
      and: 'y',
      half: '{n} {unit} y medio',
      halfOne: '1 año y medio',
      words: ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce'],
    },
};
