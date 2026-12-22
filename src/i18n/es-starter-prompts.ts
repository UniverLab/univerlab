// Textos de los prompts de inicio (español) — fuera de es.ts para que
// los diccionarios no superen el presupuesto de tamaño del gate. Se leen
// con `useStarterPrompts` en ./index.ts, nunca se mezclan en `es`.
import type { StarterPromptCopy } from './en-starter-prompts.ts';

export const starterPromptCopy: StarterPromptCopy = {
  heading: 'Prompt de inicio',
  intro:
    'Pégalo en tu agente de IA: revisa tu equipo, instala {tool} y te acompaña hasta tu primer resultado.',
  fullGuide: 'Guía completa',
  prompts: {
    canopy: {
      text: `Quiero montar una fábrica de software con agentes usando Canopy
(https://univerlab.org/canopy). Acompáñame un paso a la vez y espera
mi confirmación antes de cada comando que cambie algo en mi equipo.
Si estás en el navegador sin acceso a mi terminal, pregúntame mi
sistema operativo y dame los comandos uno por uno para que yo los
corra y te pegue la salida; cuando tenga un agente de terminal,
avísame para seguir allí desde el paso 2.

1. Revisa mi equipo: sistema operativo, terminal, git y si ya tengo
   un agente de terminal (Claude Code, Codex, Gemini CLI u otro). Si
   no tengo, recomiéndame uno que hoy ofrezca acceso gratuito o de
   prueba y ayúdame a instalarlo y a iniciar sesión. En Windows,
   todo va dentro de WSL.
2. Instala Canopy y corre su configuración guiada:
     curl -fsSL https://install.univerlab.org/canopy | sh
     canopy setup
   Explícame cada pantalla en una o dos frases.
3. En una rama nueva de prueba (nunca directo en main) o en un
   proyecto de ensayo, instala el grafo de inicio:
     canopy graph install adversarial-developer
   Lee su README y configura su compuerta con los comandos de
   formato, lint y pruebas de mi proyecto (si no tiene, crea una
   verificación mínima de que compila o arranca). Pruébala una vez.
4. Pregúntame qué quiero construir primero. Conviértelo en vertical
   slices, cada uno con una sola oración de intención, y
   muéstrame solo las intenciones para que las apruebe o las corrija.
5. Con mi aprobación, crea las specs en Canopy, córrelas en el grafo
   y avísame cuando termine o cuando necesite algo de mí.

Desde el paso 3, antes de cualquier acción con Canopy corre
\`canopy skill\` y sigue lo que indique.`,
      guideUrl: 'https://library.univerlab.org/guias/fabrica-de-software.pdf',
    },
    letria: {
      text: `Quiero empezar a usar Letria (https://univerlab.org/letria). Acompáñame un paso a la vez y espera mi confirmación antes de cada comando que cambie algo en mi equipo. Si estás en el navegador sin acceso a mi terminal, dame los comandos uno por uno para que yo los corra y te pegue la salida.

1. Revisa mi equipo (Linux, macOS o WSL).
2. Instálalo con curl -fsSL https://install.univerlab.org/letria | sh.
3. Pregúntame qué documento quiero (artículo, informe, tesis, carta), muéstrame las plantillas con letria template list y crea el proyecto con letria new.
4. Compílalo con letria build y ábreme el PDF.

Al terminar, dime qué hice y qué puedo probar después.`,
    },
    gitkit: {
      text: `Quiero empezar a usar GitKit (https://univerlab.org/gitkit). Acompáñame un paso a la vez y espera mi confirmación antes de cada comando que cambie algo en mi equipo. Si estás en el navegador sin acceso a mi terminal, dame los comandos uno por uno para que yo los corra y te pegue la salida.

1. Revisa mi equipo y que esté en un repositorio git.
2. Instálalo con curl -fsSL https://install.univerlab.org/gitkit | sh.
3. Corre gitkit init en mi repositorio y explícame cada opción en una frase.
4. Muéstrame el resultado con gitkit status y haz un commit de prueba para ver los hooks trabajar.

Al terminar, dime qué hice y qué puedo probar después.`,
    },
    ghscaff: {
      text: `Quiero empezar a usar ghScaff (https://univerlab.org/ghscaff). Acompáñame un paso a la vez y espera mi confirmación antes de cada comando que cambie algo en mi equipo. Si estás en el navegador sin acceso a mi terminal, dame los comandos uno por uno para que yo los corra y te pegue la salida.

1. Revisa mi equipo y que tenga gh con sesión iniciada.
2. Instálalo con curl -fsSL https://install.univerlab.org/ghscaff | sh.
3. Pregúntame si quiero un repositorio nuevo (ghscaff new) o configurar uno existente (ghscaff apply) y acompáñame en el asistente.
4. Comprueba la configuración con ghscaff doctor.

Al terminar, dime qué hice y qué puedo probar después.`,
    },
    demostage: {
      text: `Quiero empezar a usar DemoStage (https://univerlab.org/demostage). Acompáñame un paso a la vez y espera mi confirmación antes de cada comando que cambie algo en mi equipo. Si estás en el navegador sin acceso a mi terminal, dame los comandos uno por uno para que yo los corra y te pegue la salida.

1. Revisa mi equipo.
2. Instálalo con curl -fsSL https://install.univerlab.org/demostage | sh y corre demo doctor.
3. Pregúntame qué quiero mostrar en la terminal y grábalo con demo capture.
4. Expórtalo con demo export y dime dónde quedaron el gif y el mp4.

Al terminar, dime qué hice y qué puedo probar después.`,
    },
    facetmedia: {
      text: `Quiero empezar a usar facetMedia (https://univerlab.org/facetmedia). Acompáñame un paso a la vez y espera mi confirmación antes de cada comando que cambie algo en mi equipo. Si estás en el navegador sin acceso a mi terminal, dame los comandos uno por uno para que yo los corra y te pegue la salida.

1. Revisa mi equipo (Linux o WSL) e instala uv si falta.
2. Instálalo con uv tool install facetmedia y corre facet doctor.
3. Pregúntame qué quiero crear (voz, imagen, video, documento) e instala el paquete de facet que lo hace.
4. Genera un primer resultado y dime dónde quedó.

Al terminar, dime qué hice y qué puedo probar después.`,
    },
  },
};
