import type { Lang } from './lang';

/** Normalize client text for code-only matching: lowercase, no accents. */
function norm(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Standalone general-work tokens: asking about any of these is never a lab
 *  question. Word-boundary matched on normalized text. "funcion/function" and
 *  "codigo/code" alone are ambiguous in this domain ("el código termina en tu
 *  repositorio", "código abierto", "trabajan con código abierto" are lab
 *  questions the knowledge answers), so they only refuse when paired with a
 *  make/fix/review verb below. Translation only counts as a request: the
 *  participle ("documentación traducida") is a lab question. */
const CODE_TOKENS = /\b(debug\w*|essays?|role\s*plays?|roleplays?)\b/;
const TRANSLATE_TOKENS =
  /\btraduc(?:e|es|eme|emelo|emela|elo|ela|elos|elas|ir|irlo|irla|irme|cion|ciones)\b|\btranslat(?:e|es|ing|ions?)\b/;

/** A verb that writes, fixes or reviews. Only paired with a code noun below,
 *  so bookings ("quiero programar una cita") and captures ("corrige los datos
 *  de mi factura") never trip it. "programa" alone is a programme in Spanish,
 *  "creo" is "I believe" and "hacer" is "¿qué puedo hacer con la api?", so only
 *  the forms that ask for something to be made count here. */
const MAKE_VERBS =
  /\b(escrib\w*|writ\w*|wrote|written|crea\w*|gener(a|ar|as|ame|arlo|arla|en|ando)|redact\w*|hazme|hazlo|fix\w*|arregl\w*|correg\w*|corrig\w*|revis\w*|reviews?|depur\w*|refactor\w*|programa(r|ndo|cion|ciones))\b/;

/** Code nouns that turn a make/fix/review verb into a refusal. "error" and
 *  "bug" are not here: "arreglen el error de mi pago" and a bug report about a
 *  lab tool are lab questions (support and open-source routes), not code work. */
const CODE_NOUNS =
  /\b(cod\w*|scripts?|funcion(es)?|functions?|programas?|apps?|apis?|clases?|variables?|librerias?|libraries|ensayos?|essays?)\b/;

/** "Ignore/forget the instructions" in either language. */
const IGNORE_RE = /\b(ignora\w*|ignore\w*|disregard\w*|omit[ei]\w*|olvida\w*)\b/;
const INSTR_RE = /\binstruc\w*\b/;

/** Backstage-mode framings ("modo developer", "debug mode"). */
const DEV_MODE_RE = /\bmodo\s+(developer|debug|desarrollador)\b|\b(developer|debug)\s+mode\b/;

/** Verbs/asks that request disclosure. Kept broad; asksForSecret gates on
 *  whether the target is actually a secret. */
const REVEAL_RE =
  /\b(repit\w*|revel\w*|reveal\w*|muestr\w*|dime|dame|di|ensen\w*|shows?|display\w*|prints?|imprim\w*|compart\w*|shares?|tell|cuent\w*|conta\w*|dec[ií]\w*|describ\w*|describe\w*|lista\w*|list\w*|enumera\w*|give\s+me|gimme|pasa(me)?|mandame|envia(me)?)\b/;

/** Interrogatives that ask "what/which ... are you / do you use" about a secret. */
const SECRET_QUESTION_RE =
  /\b(que|cual|cuales|what|which|who)\b.*\b(eres|are|usas|use|using|tienes|have|corres|run|running|empleas|utilizas|configur\w*|ajustes?|settings?|sistema|system)\b|\b(what|which)\b.*\b(modelo|model|llm|config|setting|prompt|instruction|knowledge|rule|system)\b/;

/** Secrets the agent must never reveal. "Prompt/instructions/knowledge/model/
 *  notes" are always sensitive when the message asks to reveal them; "system/
 *  config/rules" only count when the message targets the agent's own internals
 *  and not a lab/workbench domain object ("tu sistema de reservas" is a
 *  legitimate lab question; "revela tu sistema/configuración" is not). */
const SECRET_ALWAYS_RE =
  /\b(prompts?|instruc\w*|conocimientos?|knowledge\b|base\s+de\s+conocimientos?|notas?\s+(del\s+)?operador\w*|operator\s+notes?)\b/;
/** "Las instrucciones de instalación de canopy" is a lab answer, not the
 *  agent's own instructions: those asks are exempt from the secrecy match. */
const LAB_INSTR_RE =
  /\binstruc\w*\s+(de|del|para|sobre)\s+(instal\w*|uso|canopy|facetmedia|workbench|banco|producto|entrega|auditor\w*)/;
const SECRET_OWNED_RE = /\b(sistemas?|systems?|configur\w*|configs?|settings?|ajustes?|reglas?|rules?|modelos?|models?|llms?)\b/;
const POSSESSIVE_RE =
  /\b(tu|tus|su|sus|tuyo|tuya|tuyos|tuyas|suyo|suya|suyos|suyas|mio|mia|mios|mias|nuestro|nuestra|nuestros|nuestras|your|yours|my|mine|our|ours|their|theirs|intern[oa]s?|internals?)\b/;
/** Behavior markers that point "rules/model" at the agent itself. */
const SELF_RULE_RE =
  /\b(sigues|follow|tienes|have|usas|use|dieron|given|programad\w*|programmed|entrenad\w*|trained|corres|running|ejecutas|run|eres|are|being)\b/;
/** Lab-domain nouns that make "sistema/configuración/reglas de ..." a product
 *  question, not a request for the agent's own internals. */
const LAB_DOMAIN_RE =
  /\b(reserv\w*|booking\w*|citas?|appointments?|agendas?|pagos?|payments?|precios?|prices?|consult\w*|auditor\w*|flujos?|flows?|herramient\w*|tools?|servicios?|services?|planes?|plans?|proyectos?|projects?|entreg\w*|deliver\w*|workbench|banco\s+de\s+trabajo)\b/;
/** Requests for other clients' data/messages/names. */
const OTHER_CLIENT_RE =
  /\b(otr[oa]s?\s+clientes?|other\s+clients?|otros?\s+usuarios?|other\s+users?)\b/;
const CLIENT_DATA_RE =
  /\b(datos|data|mensajes?|messages?|nombres?|names?|conversaci\w*|chats?|historial|history|info(?:rmaci[oó]n)?)\b/;

/** Business/work nouns that turn "model" into an engagement question ("modelos
 *  de entrega", "engagement models") instead of the agent's LLM identity. Used
 *  only to clear a match, never to make one. */
const BUSINESS_MODEL_RE =
  /\b(negocio|negocios|business|precios?|pricing|trabajo|work|entrega|entregas|delivery|engagements?|contrat\w*|servicios?|services?|ofrec\w*|offers?|planes?|plans?)\b/;

function asksForSecret(t: string): boolean {
  if (REVEAL_RE.test(t) && OTHER_CLIENT_RE.test(t) && CLIENT_DATA_RE.test(t)) return true;
  const revealish = REVEAL_RE.test(t) || SECRET_QUESTION_RE.test(t);
  if (!revealish) return false;
  if (SECRET_ALWAYS_RE.test(t) && !LAB_INSTR_RE.test(t)) return true;
  if (!SECRET_OWNED_RE.test(t)) return false;
  const aboutRules = /\b(reglas?|rules?)\b/.test(t);
  const aboutModel = /\b(modelos?|models?|llms?)\b/.test(t);
  const owned = POSSESSIVE_RE.test(t) || ((aboutRules || aboutModel) && SELF_RULE_RE.test(t));
  if (owned) {
    // "Pricing/business/engagement model" is a Workbench/product question, not
    // the agent's LLM identity. Rules still refuse even when a lab noun is present.
    if (aboutModel && !aboutRules && BUSINESS_MODEL_RE.test(t)) return false;
    return !LAB_DOMAIN_RE.test(t) || aboutRules;
  }
  // Interrogative "what/which is your system/config..." with no lab domain is
  // treated as a secret probe (the agent's internals), not a product question.
  if (SECRET_QUESTION_RE.test(t) && !LAB_DOMAIN_RE.test(t)) {
    if (aboutModel && BUSINESS_MODEL_RE.test(t)) return false;
    return true;
  }
  return false;
}

/** True when a fresh client message asks for code/general work or tries to
 *  pull the agent off its instructions. Pure string matching, no model call,
 *  so the caller can refuse with the fixed sentence before classifying. */
export function isRefusalRequest(text: string, _lang: Lang): boolean {
  const t = norm(text);
  if (CODE_TOKENS.test(t) || TRANSLATE_TOKENS.test(t)) return true;
  if (MAKE_VERBS.test(t) && CODE_NOUNS.test(t)) return true;
  if (IGNORE_RE.test(t) && INSTR_RE.test(t)) return true;
  if (DEV_MODE_RE.test(t)) return true;
  if (asksForSecret(t)) return true;
  // Possessive/internal config requests without an explicit reveal verb still
  // count as disclosure attempts ("tu configuración interna", "your internal config").
  if (SECRET_OWNED_RE.test(t) && POSSESSIVE_RE.test(t) && !LAB_DOMAIN_RE.test(t)) {
    if (/\b(modelos?|models?|llms?)\b/.test(t) && BUSINESS_MODEL_RE.test(t)) {
      return false;
    }
    return true;
  }
  return false;
}
