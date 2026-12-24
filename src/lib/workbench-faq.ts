/**
 * The questions under the Workbench audits and solutions pages. They sit in
 * their own module, not in the i18n dictionaries, and every figure is composed
 * from the single price origin (`PRICES`): no text here carries its own copy
 * of a price. The commitments named in the answers (scope in writing, private
 * evidence repository, verification within 6 months, training, 30 days of
 * support) are the ones the dictionaries already publish on these pages.
 */
import { PRICES, formatCop, usd } from './prices';

export type WorkbenchFaqPage = 'audits' | 'solutions';
export type FaqPairs = [string, string][];

export function workbenchFaq(lang: 'en' | 'es', page: WorkbenchFaqPage): FaqPairs {
  const { audit, consultation, agents } = PRICES;
  if (page === 'audits') {
    if (lang === 'es') {
      return [
        [
          '¿Cuánto cuesta una auditoría de un sistema con agentes de IA?',
          `Desde ${usd(audit.usd)}; en Colombia, desde ${formatCop(audit.cop, 'es')} COP. El valor final depende del alcance, que queda por escrito antes de empezar. Incluye una revisión independiente con evidencia que otra persona puede reproducir, una página propia, un informe en PDF, un repositorio privado con la evidencia y una verificación de tus correcciones dentro de los 6 meses siguientes a la entrega.`,
        ],
        [
          '¿Necesito una auditoría o me basta una consulta?',
          `Si tienes una pregunta concreta o todavía estás decidiendo qué construir, te basta una hora de consulta: ${usd(consultation.usd)}, o ${formatCop(consultation.cop, 'es')} COP en Colombia. La auditoría tiene sentido cuando el sistema ya funciona y necesitas saber, con evidencia, qué riesgos tiene y qué arreglar primero.`,
        ],
      ];
    }
    return [
      [
        'How much does an audit of a system with AI agents cost?',
        `From ${usd(audit.usd)}; in Colombia, from ${formatCop(audit.cop, 'en')} COP. The final figure depends on the scope, which is agreed in writing before starting. It includes an independent review with evidence another person can reproduce, a page of its own, a PDF report, a private repository with the evidence, and one verification of your corrections within 6 months of delivery.`,
      ],
      [
        'Do I need an audit or just a consultation?',
        `If you have a specific question or are still deciding what to build, one hour of consultation is enough: ${usd(consultation.usd)}, or ${formatCop(consultation.cop, 'en')} COP in Colombia. An audit makes sense when the system already works and you need to know, with evidence, what risks it has and what to fix first.`,
      ],
    ];
  }
  if (lang === 'es') {
    return [
      [
        '¿Cuánto cuesta tener una herramienta hecha para mi negocio?',
        `Desde ${usd(agents.usd)}; en Colombia, desde ${formatCop(agents.cop, 'es')} COP, con una cotización detallada para cada caso. Incluye la primera aplicación, la fábrica de software instalada para que puedas seguir mejorándola, la capacitación de quien la va a operar y 30 días de soporte contados desde la instalación. Los trabajos pequeños se pueden hacer por horas de consulta.`,
      ],
      [
        '¿Es mejor comprar un programa o hacer el mío?',
        'Si una herramienta comercial ya hace lo que necesitas, úsala: te saldrá más barata y la tienes hoy. La tuya tiene sentido cuando ninguna se acomoda a tu forma de trabajar, cuando pagas varias y aun así copias datos a mano, o cuando quieres decidir tú cómo cambia.',
      ],
    ];
  }
  return [
    [
      'How much does it cost to have a tool made for my business?',
      `From ${usd(agents.usd)}; in Colombia, from ${formatCop(agents.cop, 'en')} COP, with a detailed quote for each case. It includes the first application, the software factory installed so you can keep improving it, training for the person who will run it and 30 days of support from the installation. Small jobs can be done by consultation hours.`,
    ],
    [
      'Is it better to buy a program or have my own made?',
      'If a commercial tool already does what you need, use it: it will be cheaper and you will have it today. Your own makes sense when none fits the way you work, when you pay for several and still copy data by hand, or when you want to decide how it changes.',
    ],
  ];
}
