// Texto de las respuestas de búsqueda (español) — separado de es.ts como los starter prompts.
// Lo lee `answerSearch` en src/lib/search-index.ts; `{n}` se completa allí.
import type { SearchCopy } from './en-search.ts';

export const esSearchCopy: SearchCopy = {
  // The convention asks for this exact heading, whatever the language.
  title: 'Search results',
  howToAsk:
    'Pregunta con `?q=` y las palabras a buscar, por ejemplo `/.well-known/search?q=hoja+de+ruta`. ' +
    'Opcional: `lang=en` o `lang=es` mantiene un solo idioma. La misma consulta sirve como petición ' +
    '`QUERY` con cuerpo `text/plain` o cuerpo JSON `{"q": "..."}`.',
  truncated: 'Solo se usaron las primeras {n} palabras distintas.',
  none: 'No se encontró nada para esta consulta.',
  seeLlms: 'Lo que publica el laboratorio está en https://univerlab.org/llms.txt.',
  unavailable:
    'El índice de búsqueda no está disponible ahora. Inténtalo de nuevo en un minuto, o lee https://univerlab.org/llms.txt.',
};
