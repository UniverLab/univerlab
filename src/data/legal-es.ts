/**
 * Versiones en español de la política de privacidad y los términos.
 * Mismos `id` y mismo orden que en `legal-en.ts`. El token `{email}` se
 * reemplaza al renderizar con `contactEmail`: el correo nunca se reescribe
 * aquí. Sin marcadores mark de las plantillas.
 */
import type { LegalDoc } from './legal';
import { es } from '../i18n/es';

export const privacyEs: LegalDoc = {
  title: 'Política de Privacidad — servicios de UniverLab',
  description:
    'Qué registra UniverLab en univerlab.org, graphs, remote y la CLI de canopy: los datos, la finalidad, cuánto duran y los derechos que tienes.',
  kicker: 'Legal',
  heading: 'Política de Privacidad',
  intro:
    'UniverLab opera servicios públicos desde Colombia: este sitio y su canal de anuncios, el catálogo de grafos en graphs.univerlab.org, el redireccionador del instalador en install.univerlab.org, el relay remoto en remote.univerlab.org, Quorum en quorum.univerlab.org, el agente de WhatsApp del Banco de trabajo y la CLI y el daemon de canopy. Esta página dice qué registra cada uno, con qué fin, cuánto lo conserva y qué derechos tienes. En corto: el sitio no pide datos personales ni pone cookies de rastreo — solo conteos agregados de campaña e instalación sin cookies; el catálogo solo lee datos públicos de GitHub, el relay guarda una cookie de sesión de 12 horas y nada más, Quorum no guarda nada fuera de tu navegador y el Banco de trabajo guarda tu conversación y tu ficha de contacto de WhatsApp hasta 6 meses, más solo con tu permiso de noticias, o hasta que pidas borrarla.',
  updatedLabel: 'Última actualización',
  effectiveLabel: 'Vigente desde',
  prevails:
    'UniverLab es un proyecto colombiano y esta página existe en español y en inglés. Si las dos difieren, prevalece la versión en español.',
  credit:
    'Basado en plantillas de General Legal (general.legal), publicadas bajo CC0 1.0, adaptadas a la ley colombiana y a lo que los servicios de UniverLab realmente hacen.',
  sections: [
    {
      id: 'responsible-party',
      title: 'Responsable del tratamiento',
      paras: [
        'El responsable del tratamiento de tus datos (Ley 1581 de 2012) es <strong>UniverLab</strong>, un laboratorio independiente operado desde <strong>Colombia</strong> por <strong>Jheison Martinez Bolivar</strong>, persona natural.',
        'Para ejercer cualquier derecho de esta política, escribe a <a href="mailto:{email}">{email}</a>. Esa dirección llega directo al laboratorio.',
      ],
    },
    {
      id: 'what-we-collect',
      title: 'Qué recogemos, por servicio',
      paras: [
        'Cada servicio recoge solo lo que necesita para funcionar. Nada de lo que recogemos se usa para publicidad personalizada ni perfiles de comportamiento, nada entrena modelos con tus datos y nada se vende — solo medición agregada de campañas e instalaciones.',
        '<strong>univerlab.org y el canal de anuncios.</strong> Sin cuentas, sin inicio de sesión, sin cookies de rastreo. Leer las páginas o el canal no deja ningún perfil de ti. Las llegadas de campaña se cuentan en agregado en el borde: el aterrizaje registra los parámetros <code>utm_source</code>, <code>utm_medium</code>, <code>utm_campaign</code> y <code>utm_content</code>, la ruta normalizada y el país que deriva Cloudflare, en Cloudflare Analytics Engine. La pestaña además guarda esas etiquetas de campaña en <code>sessionStorage</code> (<code>ul_utm</code>) solo mientras sigue abierta; al cerrarla se borran. Las acciones del embudo se cuentan igual por <code>POST /api/event</code>: <code>copy_install</code> (con el id de la herramienta), <code>workbench_visit</code>, <code>booking_click</code>, <code>whatsapp_click</code>, <code>page_view</code> y <code>guide_open</code>. Estos conteos no llevan cookies, ni dirección IP, ni user-agent completo, ni identificadores persistentes. Como en todo sitio, las peticiones pasan por la infraestructura del hosting, así que Cloudflare conserva sus propios registros de las conexiones que atiende. Canopy consulta estos anuncios una vez por hora mientras los tenga activados. Contamos esas consultas por versión de Canopy: solo la versión y la hora, sin dirección IP, país ni identificador, durante 90 días. Al desactivar los anuncios en Canopy, las consultas terminan.',
        'El contenido público del sitio (sus textos, la documentación y la bitácora, nunca datos personales) sí se ofrece a buscadores y a sistemas de IA, incluido su entrenamiento, mediante la señal de contenido de <code>robots.txt</code> (<code>Content-Signal: search=yes, ai-input=yes, ai-train=yes</code>).',
        '<strong>graphs.univerlab.org.</strong> El catálogo muestra solo repositorios públicos que llevan el tópico <code>canopy-graph</code>: el usuario del dueño, el nombre del repositorio, su descripción, estrellas, fecha de actualización y los documentos de grafos y nodos publicados con sus READMEs.',
        'Lee esos datos de GitHub y guarda copias temporales en Cloudflare solo para servir el catálogo. Un documento o repositorio eliminado de GitHub, o al que le quiten el tópico, sale del catálogo dentro de los 30 minutos siguientes.',
        // Límite superior de 30 minutos frente a TTL en canopy-web apps/graphs/src/github.ts
        // (búsqueda 600 s, documentos 1800 s) y el índice programado previsto cada 15 minutos.
        'Los conteos de instalación registran el documento, una clase de cliente (CLI de canopy, navegador u otro), la versión de canopy, el país que deriva Cloudflare y el resultado. No guardan dirección IP, ni user-agent completo, ni cookie. Los guarda Cloudflare Analytics Engine y se muestran como totales de 90 días.',
        // Totales de 90 días frente a DOWNLOAD_WINDOW_DAYS en canopy-web apps/graphs/src/analytics.ts.
        '<strong>install.univerlab.org (get.univerlab.org).</strong> Un redireccionador que responde a las peticiones del instalador con una redirección 302 a los scripts de instalación en GitHub. Cada redirección se cuenta una vez en Cloudflare Analytics Engine: la herramienta, la plataforma, una clase gruesa de cliente, el país que deriva Cloudflare, el host de referencia y el resultado. Estos conteos no guardan dirección IP, ni user-agent completo, ni cookies. Los binarios instalados no informan lo que haces con ellos.',
        '<strong>remote.univerlab.org.</strong> Iniciar sesión con GitHub guarda tu id numérico y tu usuario de GitHub en una cookie de sesión firmada que vence a las 12 horas. El token de acceso de GitHub se descarta de inmediato. El relay no almacena nada y solo reenvía la señalización que conecta un navegador con el canopy de su dueño. Las sesiones viajan de par a par, cifradas de extremo a extremo (WebRTC DTLS), con Cloudflare TURN retransmitiendo cifrado cuando falla la ruta directa. Las claves de dispositivo se quedan en el navegador y en el host.',
        // Cookie de 12 horas frente a SESSION_TTL_S en canopy-web apps/remote/worker/src/auth.ts.
        '<strong>quorum.univerlab.org.</strong> Planning poker de par a par: sin cuentas, sin cookies y sin analítica. Tu nombre visible, el tema y las historias de cada sala se guardan solo en tu navegador. Para que los navegadores de una sala se encuentren, Quorum usa trackers públicos de WebTorrent operados por terceros: ven tu dirección IP y un identificador derivado de la sala, nunca tus votos. Después, los datos viajan directo entre navegadores por WebRTC, así que quienes están en tu sala ven tu nombre, tus votos y tu dirección IP. UniverLab no recibe nada de eso: solo sirve los archivos de la app desde Cloudflare.',
        '<strong>CLI y daemon de canopy.</strong> Tus datos se quedan en local, en <code>~/.canopy</code> de tu propia máquina. Los servicios de UniverLab solo reciben contacto cuando los usas: al traer un grafo del catálogo o al emparejar por el relay. Los harnesses de agentes (Claude, Codex y demás) se rigen por los términos de sus propios proveedores.',
        '<strong>Banco de trabajo por WhatsApp.</strong> Cuando escribes al WhatsApp del Banco de trabajo te responde un agente automático. Guardamos una ficha de contacto con tu número de teléfono, el nombre de tu perfil de WhatsApp, tu idioma, el origen de tu primer mensaje, tu primera y última actividad, tu etapa actual y tu última acción con su fecha, más un registro fechado de tus acciones (primer contacto, motivo, regalo reclamado, pasos de la reserva, pago, paso con una persona, solicitud de borrado) sin el texto de tus mensajes. También guardamos los mensajes de la conversación, el servicio que te interesa y las notas que el agente prepara para la persona del laboratorio que confirma tu sesión. El texto de tus mensajes lo procesa un modelo de lenguaje en Cloudflare Workers AI, que no lo usa para entrenar modelos. Las notas de voz las transcribe un modelo de voz a texto en Cloudflare Workers AI, y solo se guarda la transcripción. Cuando el agente te pasa con una persona, esas notas llegan al WhatsApp del laboratorio. Los comprobantes de pago (imágenes o PDF) los lee un modelo de visión en Cloudflare Workers AI: el archivo se reenvía a la persona que revisa tu pago y no se conserva después, solo los datos extraídos (monto, fecha, medio, referencia y beneficiario). Después de responder lo que escribiste, el agente pregunta una sola vez si quieres recibir noticias de UniverLab; solo un sí da permiso para enviarlas, y puedes retirarlo en cualquier momento escribiendo SIN NOTICIAS. El primer mensaje de una conversación dice que responde un agente automático, que una persona del laboratorio interviene cuando hace falta y cómo se tratan tus datos; seguir la conversación es tu autorización para el tratamiento descrito aquí. Para pedir el borrado desde el chat, escribe BORRAR MIS DATOS: borra tus mensajes, el estado de tu conversación, las notas guardadas y tu ficha de contacto con su registro.',
        '<strong>Auditorías del Banco de trabajo.</strong> Lo que compartes para la auditoría (repositorios, configuraciones, flujos) y los correos autorizados para leerla. Vive en un bucket privado de Cloudflare R2, servido solo a esos correos tras Cloudflare Access. Una auditoría que decides publicar vive en una dirección pública, con su insignia, su fecha y su alcance.',
        '<strong>Reportes.</strong> Los reportes de errores y del catálogo son issues de GitHub en repositorios públicos: lo que escribas ahí es público bajo los términos de GitHub.',
      ],
    },
    {
      id: 'first-call-booking',
      title: 'Agendar la primera llamada gratis',
      paras: [
        'Para agendar la primera llamada gratis en este sitio recogemos tu nombre, tu correo electrónico y la nota que escribes sobre de qué quieres hablar. Los usamos solo para agendar y sostener la llamada: tu reserva vive en el Google Calendar del laboratorio, y la invitación que te enviamos por correo trae un enlace para cancelar la llamada.',
        'Antes de enviar el formulario, Cloudflare Turnstile verifica que quien escribe no es un robot.',
        'Para pedir el borrado, escribe a <a href="mailto:{email}">{email}</a> con el asunto «Borrar mis datos». Confirmamos el borrado dentro de los 15 días hábiles siguientes (Ley 1581, artículo 15).',
      ],
    },
    {
      id: 'purposes',
      title: 'Finalidades',
      paras: ['Una línea por servicio:'],
      items: [
        'univerlab.org y el canal: publicar las páginas del laboratorio y su bitácora, con conteos agregados del embudo de llegadas de campaña y acciones de instalación, Banco de trabajo y reservas.',
        'graphs.univerlab.org: servir un catálogo de grafos comunitarios públicos y contar instalaciones en agregado.',
        'install.univerlab.org (get.univerlab.org): redirigir las peticiones del instalador a los scripts en GitHub y contar redirecciones en agregado.',
        'remote.univerlab.org: mantener tu sesión 12 horas para que tu navegador alcance tu propio host canopy.',
        'quorum.univerlab.org: servir la app; cada sala la sostienen los propios navegadores de sus participantes.',
        'CLI y daemon de canopy: correr tus grafos en tu máquina; contactar servicios de UniverLab solo para la descarga o el emparejamiento que pediste.',
        'Banco de trabajo por WhatsApp: responder tus preguntas sobre los servicios, preparar y agendar tu sesión y pasarle tu caso a una persona del laboratorio.',
        'Auditorías del Banco de trabajo: entregar la auditoría contratada.',
      ],
    },
    {
      id: 'legal-bases',
      title: 'Bases jurídicas',
      paras: [
        'Bajo la Ley 1581 de 2012, tratamos tus datos con estas bases. Para lectores bajo el RGPD, la base equivalente va entre corchetes.',
        'El inicio de sesión es tu autorización: entrar con GitHub autoriza la cookie de sesión de 12 horas [RGPD: consentimiento].',
        'Los datos del catálogo son datos de naturaleza pública publicados por su autor (Ley 1581, artículo 10): repositorios públicos que sus dueños eligieron etiquetar, tratados solo para el catálogo [RGPD: interés legítimo en operar un catálogo público de datos públicos].',
        'Escribir al Banco de trabajo es tu autorización para que tratemos esa conversación con las finalidades de arriba; si reservas una sesión, el tratamiento es además necesario para prestarte el servicio [RGPD: consentimiento y ejecución de un contrato].',
        'Los datos de una auditoría del Banco de trabajo se tratan para cumplir el contrato de la auditoría [RGPD: ejecución de un contrato].',
        'Los contadores de instalación —las instalaciones del catálogo de grafos, los conteos del embudo de univerlab.org y las redirecciones de install.univerlab.org— son el interés legítimo del laboratorio en estadísticas agregadas y no identificables sobre qué documentos se instalan y qué campañas traen visitas [RGPD: interés legítimo].',
      ],
    },
    {
      id: 'processors-transfer',
      title: 'Encargados y transferencia internacional',
      paras: [
        'Tres proveedores tratan datos por nuestra cuenta, los tres con sede en Estados Unidos, así que tus datos salen de Colombia cuando usas los servicios (los trackers públicos de WebTorrent que usa Quorum no son encargados nuestros: los operan terceros independientes y solo presentan entre sí a los navegadores de una sala):',
      ],
      items: [
        'Cloudflare: hosting, caché, conteos de instalación y embudo de Analytics Engine, y retransmisión TURN.',
        'GitHub: identidad del inicio de sesión y los datos públicos de origen que lee el catálogo.',
        'Meta (WhatsApp Business Platform): entrega los mensajes entre tú y el Banco de trabajo.',
      ],
      links: [
        { label: 'Política de privacidad de Cloudflare', href: 'https://www.cloudflare.com/privacypolicy/' },
        { label: 'Política de privacidad de GitHub', href: 'https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement' },
        { label: 'Política de privacidad de WhatsApp', href: 'https://www.whatsapp.com/legal/privacy-policy' },
      ],
    },
    {
      id: 'retention',
      title: 'Conservación',
      paras: ['Cuánto dura cada dato anterior:'],
      items: [
        'univerlab.org: sin cuentas ni cookies de rastreo, así que nada tuyo se conserva; las etiquetas de campaña en sessionStorage se borran al cerrar la pestaña y los conteos del embudo son totales de 90 días; Cloudflare guarda sus propios registros bajo su política.',
        // Límite de 30 minutos frente a TTL en canopy-web apps/graphs/src/github.ts (y el índice programado previsto).
        'Copias del catálogo: temporales, refrescadas desde GitHub; lo eliminado sale del catálogo dentro de los 30 minutos siguientes.',
        // 90 días frente a DOWNLOAD_WINDOW_DAYS en canopy-web apps/graphs/src/analytics.ts.
        'Conteos de instalación: totales de 90 días del catálogo de grafos, del embudo de univerlab.org y de las redirecciones de install.univerlab.org, sin dirección IP, sin user-agent completo y sin cookie detrás.',
        // 12 horas frente a SESSION_TTL_S en canopy-web apps/remote/worker/src/auth.ts.
        'Quorum: tu nombre, el tema y las historias quedan en tu navegador hasta que los borres; UniverLab no conserva nada.',
        'Cookie de sesión del relay: 12 horas y vence; el token de acceso se descarta de inmediato y el relay no almacena nada.',
        'CLI y daemon de canopy: tus datos se quedan en ~/.canopy hasta que los borres.',
        'Banco de trabajo por WhatsApp: la conversación y las notas se borran solas 6 meses después de tu último mensaje, o antes si lo pides. Un contacto sin permiso de noticias, con su registro, se borra 6 meses después del último mensaje de esa persona; un contacto con permiso se conserva hasta que la persona lo retire o pida el borrado, y al retirarlo vuelven a aplicar los 6 meses desde su último mensaje. Los datos extraídos de un comprobante y los soportes de un pago se conservan el tiempo que exige la ley contable y tributaria colombiana.',
        'Auditorías del Banco de trabajo: el informe, las evidencias, los datos del cliente y el repositorio de la auditoría se eliminan 6 meses después de la entrega, o antes si lo pides. La única excepción es una auditoría privada con autorización de publicación firmada que aún no se publica: se conserva hasta que se publique o hasta que el proceso de publicación se cierre.',
        'Contratos, encargos y autorizaciones firmados, con sus evidencias de firma, se conservan 10 años como prueba del acuerdo, aparte de la eliminación de los datos de auditoría descrita arriba.',
      ],
    },
    {
      id: 'rights',
      title: 'Derechos del titular',
      paras: [
        'Como titular tienes los derechos del artículo 8 de la Ley 1581: conocer, actualizar y rectificar tus datos; solicitar prueba de tu autorización; ser informado del uso; revocar tu autorización y pedir la supresión; y reclamar ante la Superintendencia de Industria y Comercio (SIC). El acceso es gratuito.',
        'Bajo el RGPD tienes equivalentemente acceso, rectificación, supresión, limitación, portabilidad y oposición, y puedes retirar el consentimiento en cualquier momento.',
      ],
    },
    {
      id: 'procedure',
      title: 'Cómo ejercerlos',
      paras: [
        'Escríbenos a <a href="mailto:{email}">{email}</a>. Las consultas se responden dentro de los 10 días hábiles siguientes, prorrogables una vez por 5; los reclamos dentro de los 15 días hábiles siguientes, prorrogables una vez por 8 (Ley 1581, artículos 14 y 15).',
        'Las quejas y reclamos van por correo a <a href="mailto:{email}">{email}</a>: no existe un formulario de reclamos. Una solicitud de privacidad que llegue por otro canal se atiende señalando el agente de WhatsApp o el correo, y el laboratorio la tramita a mano.',
        'Los datos del catálogo tienen además un camino corto: el autor retira un documento quitando el tópico <code>canopy-graph</code> o el repositorio, y cualquiera puede reportar un documento abriendo un issue en UniverLab/canopy-web.',
      ],
    },
    {
      id: 'data-deletion',
      title: 'Borrar tus datos',
      paras: [
        'Puedes pedir que borremos tus datos cuando quieras, sin dar razones.',
        '<strong>En el Banco de trabajo por WhatsApp</strong>, escribe <strong>BORRAR MIS DATOS</strong> en la conversación. El agente borra en ese momento tus mensajes, el estado de tu conversación, las notas guardadas y tu ficha de contacto con su registro, y te lo confirma en el mismo chat.',
        '<strong>Para cualquier otro servicio</strong>, o si prefieres que lo haga una persona, escribe a <a href="mailto:{email}">{email}</a> con el asunto «Borrar mis datos» y el número de teléfono o la cuenta a la que se refiere. Confirmamos el borrado dentro de los 15 días hábiles siguientes (Ley 1581, artículo 15).',
        'Solo conservamos lo que la ley nos obliga a guardar, como los soportes contables de un pago, y en ese caso te decimos qué queda y por cuánto tiempo. Los mensajes que ya enviaste siguen en tu propio WhatsApp y en Meta según la política de WhatsApp.',
      ],
    },
    {
      id: 'security-children-changes',
      title: 'Seguridad, menores, cambios',
      paras: [
        '<strong>Seguridad.</strong> Los servicios se apoyan en las protecciones de Cloudflare y GitHub, la cookie de sesión firmada y sesiones de relay cifradas de extremo a extremo. Ningún servicio de internet puede garantizar la seguridad, y no debes enviar datos sensibles por reportes o issues, que son públicos.',
        '<strong>Menores.</strong> Los servicios no piden edad ni recogen a sabiendas datos de menores. Si crees que un menor nos dejó datos, escríbenos y los borramos.',
        '<strong>Cambios.</strong> Esta política cambia por revisión fechada: la fecha de arriba se mueve y la vigencia se mueve con ella.',
      ],
    },
  ],
};

export const termsEs: LegalDoc = {
  title: 'Términos de Uso — servicios de UniverLab',
  description:
    'Las reglas para usar los sitios y herramientas de UniverLab: uso aceptable, grafos comunitarios, licencias, garantías, responsabilidad y ley colombiana.',
  kicker: 'Legal',
  heading: 'Términos de Uso',
  intro:
    'Estos términos rigen univerlab.org, el canal de anuncios, el catálogo de grafos, el relay remoto, Quorum y las herramientas de canopy. Están escritos en lenguaje claro: usa los servicios dentro de la ley, instala grafos comunitarios bajo tu propio criterio, y conoce qué promete y qué no promete UniverLab.',
  updatedLabel: 'Última actualización',
  effectiveLabel: 'Vigente desde',
  prevails:
    'UniverLab es un proyecto colombiano y estos términos existen en español y en inglés. Si las dos versiones difieren, prevalece la versión en español.',
  credit:
    'Basado en plantillas de General Legal (general.legal), publicadas bajo CC0 1.0, adaptadas a la ley colombiana y a lo que los servicios de UniverLab realmente hacen.',
  sections: [
    {
      id: 'using-the-services',
      title: 'Uso de los servicios',
      paras: [
        'UniverLab te concede una licencia limitada, no exclusiva, intransferible y revocable para acceder y usar los servicios con tus propios fines lícitos.',
        'UniverLab puede modificar, suspender o descontinuar cualquier herramienta o sitio gratuito y de código abierto que publique, o tu acceso a él, en cualquier momento, con o sin aviso, y sin obligación de soporte sobre ellos: se operan como un laboratorio abierto, no como un producto contratado.',
        'Los servicios pagados del Banco de trabajo —consulta, soluciones agénticas y auditorías— se entregan como se describe en las páginas del Banco de trabajo y en el alcance escrito acordado antes de empezar, incluidos el periodo de soporte y la verificación de las correcciones, y el laboratorio no puede cambiar por su cuenta ese alcance una vez acordado. Las auditorías y las soluciones agénticas se pagan 50 % a la firma del encargo y 50 % a la entrega. Una devolución por inconformidad es excepcional y se acuerda con el cliente.',
        'Tu uso también se rige por la <a href="/es/privacy/">Política de Privacidad</a>, que describe qué datos registra cada servicio. Si estos términos y la política difieren sobre datos, manda la política.',
      ],
    },
    {
      id: 'workbench-bookings',
      title: es.workbench.policy.terms,
      paras: [
        'Estas condiciones aplican a las sesiones pagadas del Banco de trabajo reservadas por WhatsApp. La primera llamada gratis se puede cancelar en cualquier momento.',
      ],
      items: es.workbench.policy.items,
    },
    {
      id: 'published-audits',
      title: 'Auditorías publicadas',
      paras: [
        'Una auditoría solo se publica con tu autorización firmada de lo publicado, y cuando los hallazgos críticos y altos están verificados como corregidos. Nada de tu auditoría privada se publica sin tu firma.',
        'El descuento por publicar es un porcentaje del precio, aplicado al pago de entrega y nunca pagado por separado: 50 % para las auditorías fundadoras, cuya autorización se firma con el encargo y reserva entonces el cupo fundador, y 20 % para las demás, cuya autorización se firma a la entrega. Los descuentos no se acumulan: aplica el mayor. Auditar de nuevo el mismo sistema, con fecha nueva, cuesta 30 % menos al cobrar.',
        'Las correcciones a hallazgos críticos y altos tienen una verificación dentro de los 6 meses siguientes a la entrega. Si una auditoría con autorización de publicación firmada todavía tiene hallazgos críticos o altos sin corregir 6 meses después de la entrega, el laboratorio te escribe con dos opciones: pagar el descuento aplicado, o publicar ahora con los riesgos encontrados. Tienes 15 días calendario desde ese mensaje para pagar; si no pagas, la auditoría se publica de todos modos, y los hallazgos aún sin corregir se publican solo con su título, severidad y estado, sin pasos de reproducción, endpoints ni nada que permita explotarlos. Esos detalles se agregan cuando se verifique la corrección.',
        'Lo que se muestra es la auditoría con su fecha, su vigencia y su alcance, además de la insignia para tu sitio. La insignia acredita que UniverLab auditó un alcance en una fecha: no acredita seguridad continua ni es una certificación. La fecha es cómo el lector juzga qué tan actual es la auditoría, y cada reauditoría emite una insignia nueva. Una auditoría publicada también se deposita de forma permanente en Zenodo, un repositorio público de investigación, y no se puede retirar de allí después. Los datos personales como los nombres de empleados nunca van en los archivos depositados.',
        'El repositorio de una auditoría pertenece al laboratorio y nunca se transfiere: el laboratorio da acceso a las cuentas que el cliente indique, y el cliente guarda su propia copia antes de la fecha de eliminación. En una auditoría privada, el informe, las evidencias, los datos del cliente y el repositorio de la auditoría se eliminan 6 meses después de la entrega, o antes si el cliente lo pide. La única excepción es una auditoría con autorización de publicación firmada que aún no se publica: se conserva hasta que se publique o hasta que el proceso de publicación se cierre. Una auditoría publicada sigue pública: el laboratorio puede retirar su página en cualquier momento, pero el depósito permanente sigue publicado.',
      ],
    },
    {
      id: 'acceptable-use',
      title: 'Uso aceptable',
      paras: ['Al usar los servicios, aceptas no:'],
      items: [
        'Violar la ley, ni usar los servicios para dañar, acosar, engañar o explotar a nadie.',
        'Examinar, perturbar o sobrecargar los servicios: nada de rastrear el catálogo evadiendo sus límites, inundar el relay ni falsificar cookies de sesión.',
        'Suplantar a UniverLab, a sus mantenedores o a otro usuario, ni presentar un grafo comunitario como revisado por el laboratorio.',
        'Publicar contenido ilícito o abusivo en reportes e issues públicos.',
      ],
    },
    {
      id: 'community-graphs',
      title: 'Grafos y nodos comunitarios',
      paras: [
        'El catálogo de grafos lista documentos comunitarios que UniverLab no revisa. Cada entrada es contenido de terceros: su código, comandos e instrucciones de agente vienen de su autor, no del laboratorio.',
        'Instalar un grafo deja que canopy ejecute sus comandos e instrucciones de agente en tu máquina con tus permisos. Lee un documento antes de instalarlo, como leerías un script antes de pasarlo a la terminal. Eres responsable de lo que instalas y ejecutas.',
        'Cualquiera puede reportar un documento abriendo un issue en el repositorio UniverLab/canopy-web en GitHub. Los mantenedores de UniverLab pueden retirar del catálogo los documentos reportados. Un autor retira el suyo quitando el tópico <code>canopy-graph</code> o el repositorio.',
      ],
    },
    {
      id: 'third-party',
      title: 'Contenido y servicios de terceros',
      paras: [
        'Los servicios dependen de terceros: GitHub para el inicio de sesión y los datos de origen, Cloudflare para hosting, caché, analítica y retransmisión, y los proveedores de harnesses de agentes cuyos modelos corren dentro de canopy. Al usarlos aplican sus propios términos y políticas de privacidad.',
        'Los enlaces y las entradas del catálogo pueden apuntar fuera de UniverLab. No controlamos, respaldamos ni respondemos por el contenido y los servicios de terceros; los usas bajo tu propio riesgo.',
      ],
    },
    {
      id: 'intellectual-property',
      title: 'Propiedad intelectual',
      paras: [
        'Los sitios y su contenido pertenecen a UniverLab o a sus contribuidores; estos términos no te transfieren propiedad alguna. El código abierto sigue bajo las licencias de sus repositorios: los repositorios de plataforma bajo Apache-2.0 y las CLI bajo MIT. Esas licencias, no estos términos, rigen lo que puedes hacer con el código.',
        'Si envías comentarios o sugerencias, concedes a UniverLab una licencia perpetua, mundial y gratuita para usarlos libremente, sin atribución. No envíes nada que consideres confidencial.',
      ],
    },
    {
      id: 'disclaimers',
      title: 'Exclusión de garantías',
      paras: [
        'Los servicios se prestan «tal cual» y «según disponibilidad». En la máxima medida permitida por la ley, UniverLab excluye toda garantía, expresa o implícita, incluidas las de comerciabilidad, idoneidad para un fin, titularidad y no infracción. No garantizamos que los servicios sean ininterrumpidos, libres de errores, seguros o libres de código dañino.',
      ],
    },
    {
      id: 'liability',
      title: 'Limitación de responsabilidad',
      paras: [
        'En la máxima medida permitida por la ley, UniverLab no responde por lucro cesante ni pérdida de datos, costos de sustitutos, ni daños indirectos, incidentales, especiales o consecuenciales derivados de tu uso de los servicios.',
        'Nada en estos términos limita los derechos que la ley de consumo (Ley 1480 de 2011) o la ley de protección de datos declaran irrenunciables.',
      ],
    },
    {
      id: 'termination',
      title: 'Terminación del acceso',
      paras: [
        'Estos términos aplican mientras uses los servicios. UniverLab puede suspender o terminar tu acceso en cualquier momento, incluso cuando considere que violaste estos términos. Las secciones de propiedad intelectual, garantías, responsabilidad y ley aplicable sobreviven a la terminación.',
      ],
    },
    {
      id: 'changes',
      title: 'Cambios a los términos',
      paras: [
        'UniverLab puede actualizar estos términos; los cambios materiales se anuncian y se fechan. Seguir usando los servicios después de un cambio significa que aceptas los términos actualizados. La fecha de arriba siempre muestra la revisión vigente y el día en que empezó a regir.',
      ],
    },
    {
      id: 'general',
      title: 'Disposiciones generales',
      paras: [
        'Estos términos, junto con la Política de Privacidad, son el acuerdo completo entre tú y UniverLab para los servicios. Si alguna disposición es inválida, las demás siguen vigentes; no exigir una disposición no es renunciar a ella.',
        'Estos términos se rigen por las leyes de la República de Colombia, y las disputas van ante sus jueces competentes.',
      ],
    },
  ],
};
