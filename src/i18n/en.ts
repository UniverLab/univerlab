/** English copy. Single source of truth for all UI text.
 *  Documentation pulled from repositories stays English-only and is not
 *  part of this dictionary. */
import { experiments } from './en-experiments.ts';
import { sign } from './en-sign.ts';
import { admin } from './en-admin.ts';
import { novena, whatsappBubble } from './en-novena.ts';
import { PRICES, formatCop } from '../lib/prices.ts';

export const en = {
  meta: {
    // The home is the brand hub — it is the one page that can only win the
    // query "univerlab". Its title still names what the lab makes, so a reader
    // arriving from anywhere learns it in the tab, and so title and description
    // agree instead of describing two different things.
    title: 'Open-source tools for AI agents, LaTeX and git — UniverLab',
    description:
      'Independent one-person lab by an AI engineer: open local-first CLI tools in Rust and Python for agents, LaTeX and git — today.',
  },
  nav: {
    experiments: 'Experiments',
    manifesto: 'Manifesto',
    people: 'Collaborators',
    github: 'GitHub',
    logbook: 'Logbook',
    sponsors: 'sponsor',
    log: 'Status',
    api: 'API',
    archive: 'Archive',
    roadmap: 'Roadmap',
    workbench: 'Workbench',
    observable: 'The Observable',
  },
  header: {
    // The sky body's click names the action it will do: the body showing now
    // is the sun → switch to night, the moon → switch to day.
    skyToNight: 'Switch to the night theme',
    skyToDay: 'Switch to the day theme',
    // The page-turn language switch: the corner shows the other language.
    switchTo: 'Switch to',
    langLabel: { en: 'English', es: 'Español' },
    // Product landings: the header's single nav link to the tool's repo.
    repoLink: 'GitHub ↗',
    // The mailbox at the end of the header rule and the letters it delivers.
    mailbox: {
      open: 'Mailbox: {n} new letters',
      openOne: 'Mailbox: 1 new letter',
      openNone: 'Mailbox: no new letters',
      close: 'Close the letter',
      stage: 'The letter: turn it over and break the seal',
      hintFlip: '',
      hintFlipTouch: '',
      hintSeal: '',
      hintSealTouch: '',
      next: 'Next letter ({n}) →',
      bandPast: 'Mail from the past',
      bandLab: 'Lab mail',
      postmarkPast: 'MAIL FROM THE PAST · UNIVERLAB',
      postmarkLab: 'LAB MAIL · UNIVERLAB',
      stampYears: '{years} YEARS',
      addrNamePast: 'To whoever looks at the sky',
      addrDatePast: 'on {day}, {year}',
      addrNameLab: 'To whoever follows the lab',
      addrLab: '{name}, {exp}',
      headPast: 'Letter of {day}, {year}',
      onWay: '{years} years on its way',
      today: 'Today',
      readWikipedia: 'Read on Wikipedia →',
      continuesWikipedia: 'Continues on Wikipedia →',
      allToday: 'See the newspaper →',
      readAnnouncement: 'Read the full announcement →',
      datelinePlace: 'Bogotá',
      greet: 'Dear reader,',
      closing: 'With regards,',
      sign: 'The UniverLab laboratory',
      psLab: 'P.S. {type}',
    },
  },
  // The command palette (catalog card), its theme card and the paper slips:
  // the strings the console script reads from the inlined JSON. The theme
  // names stay English in both languages — they are the three grounds.
  console: {
    drawer: 'fichero · univerlab',
    themeDrawer: 'ficha 2 · temas',
    placeholder: 'type a command…',
    themePlaceholder: 'choose a theme',
    keys: 'Tab completes · ↑↓ moves · Enter',
    esc: 'Esc puts it back',
    theme: { circadian: 'Circadian', papyrus: 'Papyrus', slate: 'Slate' },
    answer: 'The Answer to the Ultimate Question of Life, the Universe, and Everything.',
    guide: "The Hitchhiker's Guide to the Galaxy",
    belowSurface: 'You went below the surface.',
    pullRequest: 'The next great discovery is one pull request.',
  },
  footer: {
    quote:
      '“We are the eyes of the universe opening after a long sleep. Our work is to create, care, and understand.”',
    // The site's own built-with line (relations verified 2026-09-29; see the registry's
    // builtWith evidence comment). Only tool names link.
    built: {
      label: 'This site:',
      canopy: 'built with',
      ghscaff: 'repository set up with',
      gitkit: 'commits checked by',
      facet: 'artwork made with the tools that grew into',
    },
    // Experiment pages only: the colophon credits line above the seal.
    forged: 'Artifact conceived and forged at UniverLab',
    cta: 'Workbench · free first call →',
    operator: 'UniverLab is run by Jheison Martinez Bolivar, Colombia.',
    copyright: '© 2026 Jheison Martinez Bolivar',
    licenseName: 'Apache-2.0',
    groups: { work: 'Experiments', lab: 'The lab' },
  },
  common: {
    repo: 'Star on GitHub ↗',
    docs: 'Documentation →',
    install: 'Install',
    copy: 'Copy',
    inspectScript: 'Inspect script on GitHub',
    emailCommand: 'Send command to my email',
    inPreparation: 'in preparation',
    docsHome: 'Documentation',
    skipToContent: 'Skip to content',
    demo: 'Watch demo',
    demoBy: 'recorded with DemoStage',
    launch: 'Launch app ↗',
    faq: 'FAQ',
    cite: 'Cite',
    citeTitle: 'How to cite',
    license: 'License',
  },
  status: {
    active: 'active',
    beta: 'beta',
    research: 'research',
    archived: 'archived',
  },
  home: {
    hero: {
      title: 'Open source for the AI era — built for real problems',
      subtitle: 'I build on what was built. Every technology was once frontier knowledge.',
      lede:
        'UniverLab is my solo one-person lab. AI engineer building and dogfooding open local-first tools in Rust and Python — code and <a href="/manifesto/">notes</a>.',
      pitch: 'Science · CLI · LaTeX · Agents · Git',
      pitchSub: 'Local-first. AI-assisted. Yours forever.',
      ctaExperiments: 'See the tools I build →',
      ctaManifesto: 'Read the manifesto →',
      tagline: 'SCI · CLI · BIO',
      // Name gloss: "univer" holds while the suffix + sense rotate, unpacking
      // universe / universal / university / universalize. Each sense carries a
      // small catalog; the hero shuffles each catalog and shows every gloss once
      // before reshuffling, so none repeats more often than the rest.
      senses: [
        { suffix: 'se', glosses: ['a laboratory of the universe', 'the cosmos, studying itself', 'a perspective the universe woke up in'] },
        { suffix: 'sal', glosses: ['knowledge, open by default', 'tools for anyone, anywhere', 'open to all, owned by none'] },
        { suffix: 'sity', glosses: ['a university without walls', 'research done in the open', 'learning that ships its work'] },
        { suffix: 'salize', glosses: ['to make knowledge everyone’s', 'reach, not dependency', 'continuity, kept open'] },
      ],
    },
    // Home frontispiece, Plate I and the bench (redesign 2026-10-22).
    frontis: {
      sub: 'Open computational laboratory',
    },
    plate: {
      lead: 'Plate I',
      title: 'The lab’s lantern',
    },
    lanternLink: 'See them in the projection room →',
    workbench: {
      kicker: 'The Workbench',
      text: 'Tools are open; I run this lab solo. Book a free 15-min call with me for audits, counsel, or agent systems.',
      link: 'Visit the Workbench →',
    },
    about: {
      kicker: 'About the lab',
    },
    lantern: {
      pause: 'Pause the lantern',
      resume: 'Resume the lantern',
      paused: 'Paused',
      benchLabel: 'The room: point at a machine to project it, click to open its page.',
      alt: 'An engraved magic lantern projecting onto a cloth screen',
      open: ' · click the screen to open it',
      worldHint: {
        canopy: 'seeds the hive automaton',
        letria: 'the cursor is the ink roller',
        gitkit: 'linger on the reed and it ears in pink',
        ghscaff: 'the lantern draws the scaffold',
        'astro-denoise': 'the sky turns; the cursor shifts it',
        demostage: 'the cursor is the gallop crank',
        quorum: 'the cursor reveals the draughtsman’s plate',
        facetmedia: 'rest the cursor and the arm cuts a gem',
      },
    },
    lineage: {
      kicker: '01 — Origin',
      title: 'It began with one experiment that learned to build the others.',
      body:
        'This isn’t a pile of repositories. It started as a handful of skills for everyday work — until one grew teeth and became <a href="/canopy/">Canopy</a>, an agent system that, before long, was building Canopy itself, then every experiment after it. These tools aren’t products lined up for sale — they are open experiments that became tools because I needed them, and stay open so others can learn from them.',
    },
    philosophy: {
      kicker: '02 — Philosophy',
      title: 'Technology is not the goal.',
      body:
        'I guide this solo lab by <a href="/manifesto/">Pensamiento Cósmico</a>: technology as the medium through which curiosity becomes reality. Software should outlive trends. Knowledge should remain open.',
      values: [
        'Open knowledge',
        'Reproducible engineering',
        'Scientific thinking',
        'Simplicity',
        'Long-term thinking',
        'Human–AI collaboration',
      ],
    },
    directions: {
      kicker: '03 — Research directions',
      title: 'Where I take the lab.',
      axis:
        'The axis: explicit systems · reproducible work · human–AI collaboration. The fields below are where I test it.',
      now: 'Now',
      next: 'Next',
      nowItems: ['Developer experience', 'CLI design', 'AI-assisted workflows', 'AI agents'],
      nextItems: [
        'Computational science',
        'Bioinformatics',
        'Simulation',
        'Knowledge systems',
      ],
      roadmap: 'The roadmap, item by item →',
    },
    closing: {
      kicker: '04 — Why',
      title: 'Not a lab about the universe. A lab of the universe.',
      body:
        'I build UniverLab to increase — even infinitesimally — the probability that knowledge and consciousness continue. Not software for its own sake, not AI for its own sake: tools that help the universe keep understanding itself. In practice, that means open-source CLIs you can install today, experiments you can reproduce, and docs that ship with the code.',
      manifesto: 'Read the manifesto →',
      contribute: 'Contribute on GitHub ↗',
    },
  },
  experiments,
  manifesto: {
    kicker: 'Manifesto',
    title: 'Pensamiento Cósmico',
    // `<title>`/og:title only — `title` above is the visible <h1> and must stay.
    metaTitle: 'Pensamiento Cósmico — the UniverLab manifesto',
    sub: 'A philosophy for the present and a heuristic of transcendence',
    // The paper itself, citable: a PDF on library.univerlab.org (R2). Opens in
    // a new tab; the MIME type is declared so the browser renders, not
    // downloads, it.
    paper: 'Read the paper: Pensamiento Cósmico (PDF) ↗',
    // Paper showcase plate: the citable form (PDF) plus the concept DOI — the
    // DOI to cite (per Intelligence 8a70c979).
    paperShowcaseBlurb:
      'The published, citable form of this argument: the full essay, references and DOI included.',
    paperDoiLabel: 'Concept DOI — cite this one: 10.5281/zenodo.23503658',
    description: 'Pensamiento Cósmico: we are part of the universe’s material history; from there, an orientation for acting with perspective and revisable heuristics.',
    epigraph: '«Keep perspective, and strive by heuristics.»',
    // Living-document header data. Version + date are invariant facts, not
    // prose; "living document" is the only localised word. The Sol and the
    // year are computed at render time from `docDate` (mission-time.ts),
    // never typed into the dictionary. v4 follows the 19 October 2026 paper:
    // it replaces v3's hierarchy, imperatives and pillars, which the paper
    // corrected.
    docStatus: 'living document',
    docVersion: '4.0',
    docDate: '2026-10-26',
    // The folded index's label below 1100px.
    toc: 'Contents',
    lead:
      'Losing a shared explanation of the world does not force the conclusion that life has no orientation. It leaves a practical question: how to act when no one is coming to rescue us and no meaning is guaranteed in advance. This is an answer from the cosmic perspective: the universe is not a stage set in front of us; we are part of its material history, and knowing it is a local possibility that arose within it.',
    dissipativeTitle: 'Dissipative islands',
    dissipative: [
      'A living organism sustains a local order it could not keep in isolation: it takes in matter and energy, transforms them, and returns heat and waste to its surroundings. It is no exception to the second law of thermodynamics; it depends on flows that obey it. Each life is a dissipative island: organised, situated and temporary.',
      'The membrane — skin, senses, attention — is the boundary that sets a body apart from its surroundings without making it independent of them. It is permeable, active, and dependent on what lies outside it.',
      'Beneath every deliberation lies the belly: the need to feed, to keep oneself and to reproduce. Reason does not appear outside that condition; it regulates it and sometimes reorders its priorities. Brains, language, tools and collective memory allow a partial escape from the belly: spending energy on what does not meet an immediate need. In that surplus, one part of the universe represents other parts and can revise its own actions.',
    ],
    dissipativeQuote: 'The cosmos studies itself.',
    dissipativeGloss:
      'Not because the universe has a mind, but because those who study it are made of the same matter they study.',
    // Labels of the membrane plate.
    membrane: { inflow: 'matter and energy', outflow: 'heat and waste', wall: 'membrane', world: 'surroundings' },
    otherTitle: 'The other is us',
    other: [
      'If there is no human substance set apart from the rest of the universe, each person is a singular configuration of a common reality. But sharing an origin is not sharing an experience: each life receives the world through its own membrane and cannot inhabit another’s perspective.',
      '“The other is us” expresses that continuity without erasing the difference. The other is not a copy of me, nor a piece of a collective consciousness: it is another instance of the same world, from which that world is felt differently.',
      'In the egocentric circle, one imagines oneself as the centre and orders everything around oneself. In the ellipse, two foci hold the figure: the self remains, but it is no longer the only point that gives meaning.',
      'Altruism does not follow from material unity. It takes an explicit premise: the wellbeing and suffering of others count, even when I do not live them. With it, cooperation stops being a slogan and becomes a condition of lives that sustain one another, without dissolving each person’s responsibility for what they do.',
    ],
    // Labels of the circle-and-ellipse plate.
    foci: { circle: 'circle · one centre', ellipse: 'ellipse · two foci', self: 'self', other: 'the other' },
    ethicsTitle: 'A heuristic ethics',
    ethicsIntro:
      'Keeping perspective means placing a decision on more than one scale: the immediate need, the lives of those around us, and the conditions that sustain knowledge and cooperation. Striving by heuristics means acting on revisable rules of thumb when the consequences are uncertain. Three questions to examine an action:',
    heuristics: [
      ['H1', 'Self-construction', 'Does this lead me toward the self — or the us — we want to be?'],
      ['H2', 'Viable technology', 'Does this build tools and capacities that widen our room to act, including, in the long run, not depending on a single planet?'],
      ['H3', 'Operative altruism', 'Does this improve someone else’s living conditions or reduce suffering?'],
    ] as [string, string, string][],
    heuristicsCheck:
      'The questions correct one another: technology without orientation widens harm; self-construction without others turns into self-absorption; help that cannot sustain itself soon runs out.',
    nihilismLabel: 'The eraser of nihilism',
    nihilismQuestion: 'How many people live better because you exist?',
    nihilismBody:
      'It turns no one into a number and asks no sacrifice to justify a life. It is a heuristic against paralysing abstraction: look for verifiable effects on the wellbeing of others, from caring for a community to sharing knowledge others can use.',
    ethicsLimit:
      'A heuristic can fail: the impact may be ambiguous, unevenly shared, or hide paternalism. The three questions do not replace deliberation, evidence or accountability; they show what is being built and whom it reaches.',
    partialTitle: 'Transcendence and partial success',
    partial: [
      'Earth is not a home guaranteed forever: the Sun has about five billion years left before it swells into a red giant. That horizon does not make space expansion urgent, nor does it guarantee we survive; it does mean that any project that values the continuity of life must acknowledge the planet’s limits.',
      'Interplanetary transcendence names a technological and political possibility, not a destiny: building, through sustained cooperation, the conditions for life not to depend forever on a single planet. The ethical question comes before the technical feat: which forms of life we want to preserve, and which present costs we are willing to impose.',
      'Artificial intelligence is an artefact of our history: an instrumental extension and a symbolic memory of a human culture. Changing substrate does not remove fragility; machines fail in their own ways. That is why biological continuity remains the primary goal.',
      'If that goal failed and machines carrying our memory and our imperatives persisted, it would be a partial success: the continuity of an inheritance, not of those who lived it. The forest that survives the fall of the mother tree keeps something real; it does not bring the tree back.',
    ],
    partialQuote: 'Preserving a work is not preserving its authors.',
    provenanceTitle: 'Where each claim comes from',
    provenanceIntro:
      'The argument mixes science, metaphor and values, but does not treat them as interchangeable. Thermodynamics describes conditions of organisation; it deduces no duty. Monism expresses material continuity; it does not prove that all experiences are one. Each statement declares where it comes from, so it can be attacked on its own:',
    provenance: [
      ['Empirical base', 'Organisms are open systems that sustain local order through exchanges with their surroundings (Schrödinger; Nicolis and Prigogine). It describes; it does not prescribe.'],
      ['Postulates O1–O3', 'Material continuity: we are not observers outside the cosmos. The organism as a dissipative organisation with a membrane. Each other as a distinct perspective within a shared reality.'],
      ['Ethical premises E1–E2', 'E1: the wellbeing and suffering of others count morally. E2: the continuity of biological life takes priority over keeping only its records or artefacts. They are declared values, not conclusions of physics.'],
      ['Heuristics H1–H3', 'Self-construction, viable technology and operative altruism: questions for applying E1–E2 under uncertainty. They are not laws.'],
      ['Conclusions', 'The theses on artificial intelligence, interplanetary expansion and partial success depend on all of the above: they are revised if the evidence changes or a premise is rejected.'],
    ] as [string, string][],
    // The plate's dashed arrow: duty does not follow from physics.
    provenanceGap: 'needs an added premise',
    limitsTitle: 'What it does not prove',
    limits: [
      'Monism does not prove an ethics.',
      'Heuristics do not settle every conflict.',
      'Interplanetary exploration remains uncertain.',
      'Artificial continuity is not human continuity.',
    ],
    limitsNote:
      'Making these limits explicit keeps hope from turning into certainty. An idea that cannot be refuted cannot be upheld either.',
    practiceTitle: 'The practice',
    practice: [
      'Cosmic thinking begins with a location — we are material organisms, sustained by exchanges, with a limited perspective and dependent on other lives — and proposes a modest and demanding task: regulate immediate needs, build relationships where the other counts, and choose tools that increase our collective capacity to understand and act.',
      'UniverLab is one such practice when it works as an open laboratory. Sharing code, documentation, experiments and tools lets knowledge circulate and be carried on by people other than those who produced it. Open science does not by itself secure justice or transcendence, but it makes one form of altruism operative: pooling cognitive resources and lowering the cost for others to learn and build.',
    ],
    practiceQuote: 'Not a laboratory about the universe, but a laboratory of the universe.',
    worksTitle: 'In development',
    worksBody:
      'The published essay that develops this argument, and a long-term work that traces where the idea was born. The work is at a very early stage, with no set date.',
    worksBadge: 'Long-term',
    works: [
      ['Eco del Silencio', 'The lived path, told as a collection of stories — “Un Viaje Introspectivo a la Esencia Humana”. The events and turns (fear, freedom, community) that led to Pensamiento Cósmico. Not the argument, but the experience the argument grew out of.'],
    ] as [string, string][],
    closing:
      'Keeping perspective and striving by heuristics means, in the end, working in the present for lives that can be lived better, and for knowledge that does not end with a single person or a single generation.',
    why: 'This is why the lab exists.',
  },
  // The Fundamentos refutation map's copy — data only: the map left the page
  // with the paper redesign (the citable paper carries the developed
  // argument), and refutation.test.ts guards this dictionary with the graph.
  // The graph (ids, kinds, deps) lives in src/data/fundamentos.ts, keyed by the
  // same ids. Statements are condensed from the source §§1-4, tag-free so the
  // i18n tag-parity check stays trivially satisfied.
  fundamentos: {
    label: 'Where to attack it',
    intro:
      'The manifesto is the narrative. Underneath it is a system — definitions, axioms, propositions — written to be attacked point by point. Pick an axiom and reject it: see what falls.',
    closingQuote:
      'A system that offers no place to attack it is not a philosophy, it is a belief.',
    supports: 'Supports',
    empirical: 'empirical',
    revisableNote:
      'A revisable empirical claim — if another medium were found, this axiom is replaced, not the system.',
    valueNote: 'A value position — what this system chooses to hold valuable.',
    fallSentence: 'Reject {id}: {n} pieces fall; {stands} still stand.',
    rewriteSentence: 'Reject {id}: nothing falls; {rewritten} is rewritten to invoke the new medium.',
    rows: {
      definition: 'Definitions',
      axiom: 'Axioms',
      proposition: 'Propositions',
      corollary: 'Corollaries',
    },
    nodes: {
      D1: { name: 'Consciousness', statement: 'A system\u2019s capacity to hold a perspective from which the universe can be represented.' },
      D2: { name: 'Perspective', statement: 'Each particular consciousness as a unique, unrepeatable way of representing the universe.' },
      D3: { name: 'Substrate', statement: 'The physical support instantiating a consciousness; value lies in consciousness, not its support.' },
      D4: { name: 'Continuity', statement: 'Persistence of consciousness and knowledge across time, space and substrates.' },
      D5: { name: 'Knowledge', statement: 'What perspectives extract, accumulate and transmit about the universe; cumulative and transferable between consciousnesses.' },
      D6: { name: 'Wonder', statement: 'A consciousness\u2019s recognition of how improbable and extraordinary its own existence is.' },
      A0: { name: 'Axiom of Wonder', statement: 'Wonder at the existence of consciousness is the root of all motivation for continuity.' },
      A1: { name: 'Axiom of Consciousness', statement: 'Consciousness is the most extraordinary known phenomenon in the universe.' },
      A2: { name: 'Axiom of Perspective', statement: 'Each consciousness represents a unique, unrepeatable perspective from which the universe can be known.' },
      A3: { name: 'Axiom of Vulnerability', statement: 'Every consciousness is temporal and vulnerable: it can go extinct, and its perspective with it.' },
      A4: { name: 'Axiom of the Medium', statement: 'As far as we know, only technological intelligence can significantly raise the probability of continuity beyond planetary and biological limits.' },
      P1: { name: 'Substrate independence', statement: 'If what matters is consciousness and not its support, a consciousness\u2019s value does not depend on a biological substrate.' },
      P2: { name: 'Value hierarchy', statement: 'The priority order is: consciousness, intelligent life, knowledge — because perspectives are not transferable.' },
      P3: { name: 'Imperative of Continuity', statement: 'If we value consciousness and it is vulnerable, there is an ethical responsibility to increase its continuity wherever possible.' },
      P4: { name: 'Technological Imperative', statement: 'Technology is the only means able to extend continuity; developing and sharing it is an ethical duty.' },
      P5: { name: 'Duty of education', statement: 'As consciousnesses are temporary but knowledge is transferable, education is continuity in time.' },
      P6: { name: 'Duty of exploration', statement: 'Concentrating consciousness on a single planet maximizes vulnerability; exploring is continuity in space.' },
      P7: { name: 'Place of artificial intelligence', statement: 'If consciousness is substrate-independent, conscious AI is a legitimate fulfillment of the imperative.' },
      P8: { name: 'Cooperation and forgiveness', statement: 'Every conflict destroying a perspective subtracts value and continuity; cooperating is the system\u2019s optimum.' },
      P9: { name: 'Love and community', statement: 'Bonds between consciousnesses sustain vulnerable perspectives and create conditions for new ones.' },
      P10: { name: 'Univerlab', statement: 'An open laboratory producing and sharing tools, knowledge and education instantiates the Imperative of Continuity.' },
      C1: { name: 'Against biological chauvinism', statement: 'Preferring the biological for being biological, over a greater consciousness, is incoherent with the system.' },
      C2: { name: 'Partial success', statement: 'A future of only artificial consciousnesses that understand and preserve history counts as partial success.' },
      C3: { name: 'Technology is a means, not an end', statement: 'Technology is never the ultimate value: if it stopped serving continuity, it would stop being a duty.' },
      C4: { name: 'Openness as obligation', statement: 'If knowledge is continuity, keeping it closed contradicts the imperative: sharing is coherence.' },
    } as Record<string, { name: string; statement: string }>,
  },
  cosmos: {
    kicker: 'The cosmic perspective',
    intro:
      'Two scales that are usually kept apart. On the physical one, human life takes up a small and brief region of the universe. On the scale of experience, that region holds memory, cooperation and questions about the whole it belongs to. The disproportion does not prove we are irrelevant: it asks what value can be built without mistaking size for importance.',
    // The animated plate: it pulls back with the scroll, from the observer to
    // the observable universe, then compresses deep time down to one life.
    hint: 'Scroll: the plate pulls back.',
    usScale: 'h ≈ 1.7 m',
    timelineTitle: 'Deep time',
    // Deep time as a list of spans: [duration, what it measures], biggest
    // first, read as typography (mono span over serif name).
    timescales: [
      ['13.8 billion years', 'The age of the universe'],
      ['4.6 billion years', "The Sun's lifetime"],
      ['4.5 billion years', "Earth's existence"],
      ['3.8 billion years', 'Life on Earth'],
      ['300,000 years', 'Our species'],
      ['80 years', 'A human life'],
    ] as [string, string][],
    us: 'Us',
    coda: 'Somewhere inside all of it, one point is asking what it all is.',
    addressTitle: 'Your cosmic address',
    addressIntro: 'Zoom out',
    address: [
      ['Earth', 'r ≈ 6 400 km'],
      ['Solar System', 'Ø ≈ 9 Tm'],
      ['Orion Arm', 'L ≈ 10 kly'],
      ['Milky Way', 'Ø ≈ 100 kly'],
      ['Local Group', 'Ø ≈ 10 Mly'],
      ['Laniakea', 'Ø ≈ 520 Mly'],
      ['Observable Universe', 'Ø ≈ 93 Gly'],
    ] as [string, string][],
    // Footer easter egg — the one software metaphor on the site. Clicking the
    // branch reveals the universe's latest commit (hardcoded English in Footer,
    // since git output is never localized).
    branch: 'branch: milky-way/orion',
    branchTooltip:
      'The Orion Arm of the Milky Way — the line of cosmic history we are committed to.',
  },
  observatory: {
    kicker: 'Observatory',
    intro:
      'Continuity is not only philosophy: it leaves measurable traces. Four series, chosen not for optimism but for honesty: what is growing, and what we are losing.',
    series: {
      wikipedia: {
        title: 'Human knowledge, written in common',
        unit: 'thousand articles',
        why: 'Wikipedia is the first time humanity has collectively written its knowledge in one place, freely, in every language. The curve is the Imperative of Continuity, measured.',
      },
      'life-expectancy': {
        title: 'Years a life can hold',
        unit: 'years',
        why: 'From 47 years in 1950 to 73 in 2019 — not because people changed, but because knowledge accumulated and medicine spread. The dip in 2021 is the pandemic: no continuity curve is smooth.',
      },
      literacy: {
        title: 'Minds that can read the record',
        unit: '% of adults',
        why: 'Literacy is how knowledge persists across generations. Each percentage point is a mind that can now read and add to the accumulated record of humanity.',
      },
      'living-planet': {
        title: 'What we are losing',
        unit: 'index (1970 = 100)',
        why: 'The Living Planet Index tracks vertebrate population abundance since 1970. At 31 % of 1970 levels by 2020, A3 is not abstract — it is a downward line. Continuity must account for what we share the planet with.',
      },
    },
    source: 'Source',
    license: 'License',
  },
  secret: {
    kicker: 'Archived ideas',
    title: 'The Archive',
    description:
      'Ideas that lived and were abandoned — each recorded with what it was and the honest reason it died. Kept because what dies here may live elsewhere.',
    intro:
      'Ideas that lived, then didn\'t. Each one is recorded: what it was, and the honest reason it was abandoned. Not a roadmap — a record.',
    what: 'What it was',
    why: 'Why it died',
    archive: {
      heading: 'Built and archived',
      neverHeading: 'Never built',
      wasBeta: 'was beta',
      repo: 'Archived repository',
      labels: {
        built: 'What was built',
        learned: 'What we learned',
        closed: 'Why it closed',
        instead: 'Use instead',
      },
      cadspec: {
        built: 'A CAD-as-code CLI and Rust library. Two-dimensional geometry is declared in <code>.cf</code> TOML files (layers, arrays and mirrors, dimensions). <code>cadspec serve</code> previews it live in the browser; the tool validates and formats the source and compiles it to DXF, with PNG and SVG previews for AI agents. Shipped as 0.1.0 betas.',
        learned: 'Declared sources diff and review cleanly, and the same source always compiles to the same DXF. The hard part was not the format. It was everything around the drawing: the viewer, the validation, and the interop with the tools people already use.',
        closed: 'Existing tools already cover this better. ezdxf does 2D DXF from code, CadQuery does 3D, OpenSCAD has its own scripts and libraries, and FreeCAD has an MCP server. cadSpec could not compete with them, so no more tokens go into it.',
        instead: 'ezdxf for 2D DXF. CadQuery for 3D parametric models. OpenSCAD for scripted solids. FreeCAD with its MCP server for agent-driven CAD.',
      },
    },
    epitaph: 'The record is kept because what dies here may live elsewhere.',
    ideas: [
      {
        name: 'Códice',
        what: 'Decentralized compute network for science — CPU sharing across nodes, with defined roles and a minimal instruction language (LIC).',
        why: 'AI gradient vectors cannot be cleanly split and distributed; the latency is a fundamental problem. The model that works for BOINC-style compute breaks for deep learning inference.',
      },
      {
        name: 'Knowledge + SM2 + Agents',
        what: 'Personal memory system with spaced repetition (SM-2) and a pair of agents wired on top for review and generation.',
        why: 'Cards generate friction when you\'re orchestrating agents — nobody stops to do flashcard review mid-session. The SM-2 attention loop and the agent work loop do not coexist well.',
      },
      {
        name: 'Living Skills',
        what: 'Skills that self-generate and evolve by observing the PTY stream of other agents in real time. Concept taken from Hermes Agent.',
        why: 'An agent re-analyzing what other agents are doing is high cost and divides focus. Post-hoc, passive extraction might be feasible — but not while the agent is in the work loop.',
      },
      {
        name: 'Semantic Genomic Chunking',
        what: 'RAG-style chunking applied to the genome: split sequences by biological meaning (gene boundaries, regulatory regions) rather than arbitrary fixed windows.',
        why: 'Just a concept. No implementation, no dataset, no collaborator. Seeded here because it might germinate somewhere else.',
      },
      {
        name: 'wildterm',
        what: 'Forest simulation for Canopy\'s idle terminal space — prey, predators, plants, and cellular-automaton rules to fill blank screen real estate.',
        why: 'Dropped in favor of the Brian\'s Brain automaton, which is simpler and already implemented. wildterm made it to a spec. Somewhere in a branch.',
      },
      {
        name: 'Canopy Remote',
        what: 'A cross-platform mobile app for controlling Canopy from a phone — starting, stopping, and monitoring agents on the go.',
        why: 'Shelved at first: exposing a daemon to the network — even on localhost — needs auth, encryption and a considered threat model, and none of that existed. It came back in the right order. Canopy now ships remote control built peer to peer: one pairing command, sessions over WebRTC with end-to-end encryption, and a relay that only carries signalling. No mobile app was needed — it runs in the phone’s browser.',
      },
      {
        name: 'UniverLab Newsletter & Download Metrics',
        what: 'A newsletter for lab updates and a metrics dashboard tracking downloads per CLI.',
        why: 'Infrastructure cost and no good fit. Cloudflare Workers has no SMTP, so email delivery would need a third-party relay — a dependency for low-signal traffic. The download count can wait until the tools are worth counting.',
      },
    ] as { name: string; what: string; why: string }[],
  },
  research: {
    kicker: 'Cross-experiment',
    title: 'Research',
    intro:
      'Research artifacts that cut across the lab’s experiments — papers, datasets, benchmarks, models. The first entries come from this track; the list grows only as work is actually published.',
    items: [
      ['Papers', 'Publications and preprints produced by lab experiments.'],
      ['Datasets', 'Open datasets, starting with astro-denoise benchmark data.'],
      ['Benchmarks', 'Reproducible benchmark suites with documented assumptions.'],
      ['Models', 'Trained models released alongside their training recipes.'],
    ] as [string, string][],
  },
  people: {
    kicker: 'The laboratory',
    title: 'Collaborators',
    // Meta only — `title` above renders the visible <h1> on /contributors/.
    metaTitle: 'Collaborators — the people and models behind UniverLab',
    description:
      'The founder, contributors and language models behind UniverLab — every experiment takes issues and focused pull requests. Your help is genuinely welcome.',
    founder: {
      role: 'Founder',
      name: 'Jheison Martinez Bolivar',
      body:
        'Electronic engineer and software-development specialist, now a master’s student in Artificial Intelligence. Reflective by nature — stoicism and positive nihilism, astronomy and biology — with his family as his greatest joy and the hope of teaching one day. For now he builds UniverLab’s open experiments and tools. If you read this far and feel like talking, write to him: the address below reaches him directly.',
      link: 'github.com/JheisonMB ↗',
      email: 'hola@univerlab.org',
    },
    ai: {
      role: 'AI collaborators',
      name: 'Language models',
      body:
        'The laboratory works with open and proprietary language models as co-participants: drafting code, reviewing documentation, and running as agents inside <a href="/canopy/">Canopy</a>. Their role is acknowledged, not hidden.',
      models: ['Muse', 'MiMo', 'Claude', 'Qwen', 'DeepSeek', 'Gemini', 'GPT', 'Grok', 'Composer', 'GLM', 'Kimi', 'MiniMax', 'Mistral', 'LongCat', 'Nemotron'],
    },
    contributors: {
      role: 'Contributors',
      name: 'You, possibly',
      body:
        'We’d genuinely welcome your help. Every experiment takes issues and focused pull requests — just keep to conventional commits, add tests before a PR, and update the docs alongside any change in behavior.',
      link: 'github.com/UniverLab ↗',
    },
    wall: {
      kicker: 'Across the repositories',
      commits: 'commits',
    },
  },
  postcards: {
    audit: 'An engraved audit ledger open between brass reading weights, a magnifier over a stamped report and a tray of wax seals',
    api: 'An engraved set of speaking tubes with brass mouthpieces above a wooden desk, joined by a network of bent pipes',
    archive: 'An engraved glass-front cabinet with dust sheets draped over brass instruments on its shelves and a carved plinth below',
    contributors: 'An engraved meeting room with a long table holding an open ledger, chairs along both sides and three empty picture frames',
    experiments: 'An engraved wall of labelled drawers with a leaning ladder beside them',
    feed: 'An engraved desk with a duplicating press, a typewriter and printed sheets on a wire',
    logbook: 'An engraved bound register open on a slanted desk, a quill resting across the pages and a small brass bell beside it',
    manifesto: 'An engraved observatory dome open to the stars with a telescope on a tripod',
    'not-found': 'An engraved torn sea chart with a corner gone, dividers resting over the water',
    roadmap: 'An engraved drafting table with a half-drawn sea chart, a compass rose, rolled maps, dividers and a globe',
    sign: 'An engraved writing desk with a quill in an inkwell, a sealed letter and loose sheets beside a brass seal',
    status: 'An engraved desk with a ticker under a glass dome, an open ledger and a brass lamp',
    today: 'An engraved armillary sphere beside a stone sundial on a cobbled floor',
  },
  // The 404: the edge of the known world — the kraken chart, its warning and
  // the two ways back. The kicker and the Latin title are the same in every
  // language; they live here so no visible string sits outside the dictionary.
  notFound: {
    kicker: '404 · terra incognita',
    title: 'Hic sunt dracones',
    line: 'This page is on no map. Beyond here, only monsters.',
    alt: 'An antique engraved sea chart fading into blank parchment, where a giant kraken rises from the waves',
    back: '← Back to the hall',
    lantern: 'The projection room →',
  },
  roadmap: {
    lanes: { now: 'Now', next: 'Next', later: 'Later', idea: 'Idea', done: 'Done' },
    hold: 'hold',
    entriesMeta: '{n} log entries · last Sol {sol}',
    entriesMetaOne: '1 log entry · last Sol {sol}',
    landed: 'landed Sol {sol}',
    more: '+{n} more',
    showAll: 'see all',
    showLess: 'show less',
    clearRoadmapFilter: 'Clear roadmap filter',
    empty: 'Nothing on the roadmap yet.',
    emptyTopic: 'Nothing on the roadmap under {topic}.',
    unavailable: 'Roadmap unavailable.',
    statusFeedLink: 'Logbook →',
    roadmapLink: 'Roadmap →',
  },
  labStrip: { lab: 'UniverLab · open laboratory' },
  sites: { nav: 'UniverLab sites' },
  plate: { roadmap: 'roadmap', lastLog: 'last log', none: '—', release: 'release', doiAllVersions: 'covers all versions' },
  hints: { palette: 'Press <kbd>/</kbd> for commands', themeMark: 'The sun and the moon at the top switch between day and night', branch: 'The branch label opens a small terminal trace' },
  whatsappBubble,
  novena,
  // The plate-area "built with" segments — rendered as `<segment> <tool link>` per the
  // experiment's registry builtWith list, joined with dim ' · ' separators.
  builtWithSegments: {
    canopy: 'Built with',
    ghscaff: 'Repository set up with',
    demostage: 'Demo recorded with',
    gitkit: 'Commits checked by',
  },
  notes: {
    heading: 'Field notes',
    statusLink: 'Logbook →',
  },
  feed: {
    kicker: 'Feed',
    title: 'Follow the Logbook in your RSS reader — UniverLab',
    description: 'The UniverLab Logbook is published as an RSS feed you can follow from your own reader — any reader works, just paste the URL and stay current.',
    heading: 'RSS',
    intro: 'The Logbook is published as an RSS feed you can follow from your own reader.',
    copy: 'Copy',
    copied: 'Copied',
    hint: 'Any RSS reader works — no specific app needed, just paste the URL.',
  },
  statusPage: {
    kicker: 'Status',
    title: 'Lab status — live versions of every UniverLab experiment',
    description: 'Every UniverLab experiment with its published version and deploy date, read at build time from one versioned file — no value on this page is typed by hand.',
    heading: 'Status',
    intro: 'Each experiment below shows the version currently published and the date it deployed. The table is generated at build time from a single versioned file in the repo.',
    site: 'Site',
    version: 'Version',
    deployed: 'Deployed',
    unavailable: 'Status unavailable right now.',
    liveBanner: 'Live health checks live at status.univerlab.org — this page keeps the build-time version history.',
    liveLink: 'Check live status',
  },
  api: {
    title: 'UniverLab announcements API — endpoints and examples',
    description:
      'Every route of the public announcements API — the Logbook and the roadmap — with its parameters, its response shape and a curl example you can run today.',
    kicker: 'API',
    heading: 'Announcements API',
    intro:
      'The public API behind the Logbook and the roadmap on this site. Every route listed here is an unauthenticated, read-only GET: there is no account, no key and nothing to arrange before calling it. Read what you like, as often as you like.',
    baseLabel: 'Base URL',
    baseNote: 'Anonymous, read-only GET. Every response carries the CORS origin this site runs on.',
    endpointsLabel: 'Endpoints',
    parametersLabel: 'Parameters',
    noneLabel: 'This route takes no parameters.',
    exampleLabel: 'Example',
    responseLabel: 'Response',
    optionalLabel: 'optional',
    requiredLabel: 'required',
    specLabel: 'OpenAPI document',
    specNote:
      'This page is generated at build time from the OpenAPI 3.1 description of the same API, so the page and the description cannot drift. Fetch it for the machine-readable version of everything above.',
    catalogLabel: 'API catalog',
    catalogNote:
      'The RFC 9727 catalog that advertises this API to agents.',
    authLabel: 'auth.md',
    authNote:
      'The file that states plainly that there is nothing to register for here, and what is asked of a client that reads this API.',
    mcpHeading: 'MCP server',
    mcpIntro:
      'The same four read-only tools this site exposes to a browser agent are also served from a real remote MCP server — stateless Streamable HTTP. Point any MCP client at the endpoint:',
    mcpEndpointLabel: 'Endpoint',
    mcpClientLabel: 'Add it with the Claude Code CLI',
    mcpConfigLabel: 'Or in any MCP client’s JSON config',
    mcpCardLabel: 'Server Card',
    mcpCardNote: 'The MCP Server Card (SEP-2127) that advertises this server to agents.',
  },
  lanternRoom: {
    title: 'Experiments — the UniverLab lantern, every tool projected',
    description:
      'The lab’s magic lantern: point at a machine to project its experiment on the screen, then open its page. Every open tool and research project of UniverLab.',
    head: 'The projection room',
    intro: 'Point at a machine and the lantern projects it. Click it to open its page.',
  },
  encyclopedia: {
    tome: 'Volume I · The lab’s experiments',
    intro: 'The lab’s live systems, the research in progress, and the workshop instruments — each with its machine.',
    tiers: {
      flagship: 'Part I · Principal work',
      system: 'Part II · Systems',
      research: 'Part III · Research',
      instrument: 'Part IV · Workshop instruments',
    },
    statuses: {
      active: 'active',
      beta: 'beta',
      research: 'research',
      archived: 'archived',
    },
    meta: 'EXP-{n} · {status}',
    definitionNumber: '1.',
    definitionNumber2: '2.',
    figLabel: 'fig.',
    use: {
      copy: 'Copy',
      copied: 'Copied',
      plate: 'Learn more →',
      open: 'Open {name}',
      repo: 'Repository ↗',
      version: 'Version {v}',
      verify: 'minisign · SHA-256 — see how verification works',
    },
    archiveNote: 'EXP-005 · cadSpec rests in the archive →',
    key: '§ active · ‡ beta · ¶ research',
    titleStatus: {
      active: 'active',
      beta: 'beta',
      research: 'research',
      archived: 'archived',
    },
  },
  today: {
    path: 'univerlab.org/newspaper',
    edition: "Today's edition",
    editionPast: 'Edition of {date}',
    name: 'The Observable',
    motto: 'Letters of science arriving today, after years on their way',
    banner: 'SCIENCE LETTERS FOR TODAY!',
    sol: 'Sol',
    counts: '{n} letters from the past · {m} from the lab',
    labKicker: 'Lab mail · today',
    labLink: 'Read the full announcement →',
    tabs: { p1: 'Page 1', p2: 'Page 2 · Classifieds', p3: 'Page 3 · Classifieds' },
    labPage: {
      heading: 'Lab classifieds',
      head: 'Classifieds',
      all: 'All',
      view: 'View →',
      unavailable: 'The lab mail did not arrive — try again later.',
      logbookPointer: 'The full record is in the Logbook →',
      leadKicker: 'Latest launch',
      leadKickerNews: 'Latest news',
      coupons: { cut: 'cut here' },
    },
    logbook: {
      title: 'The Logbook — every lab announcement in full',
      description:
        'The complete UniverLab announcements record: every launch, note, update and incident, newest first, with its date, full text and link.',
      heading: 'Logbook',
      empty: 'No announcements yet — the lab is quiet.',
      unavailable: 'The Logbook did not arrive — try again later.',
    },
    leadKicker: 'Letter of the day · {years} years ago',
    readOn: 'Read on Wikipedia →',
    wikiLink: 'Wikipedia →',
    events: 'Events',
    births: 'Births',
    deaths: 'Deaths',
    aside: 'Also on this day',
    more: 'Show {n} more',
    continued: 'continued',
    price: 'Price: free',
    types: { launch: 'launch', note: 'note', update: 'update', deploy: 'deploy', bugfix: 'bugfix', incident: 'incident' },
    ago: {
      event: '{years} years ago',
      born: 'born {years} years ago',
      died: 'died {years} years ago',
    },
    caption: '{name} · Wikimedia Commons',
    colophon:
      'Data comes from Wikipedia’s “On this day”, filtered to science; photos from Wikimedia Commons, printed in halftone. Each letter carries its year as a postmark.',
    loading: 'Setting the type…',
    empty: 'No science events for today.',
    error: 'Failed to load the day’s letters.',
    pick: { label: 'Edition of', go: 'Print', prev: 'Previous day', next: 'Next day' },
    fit: 'Fit',
    folio: { p2: 'Page 2', p3: 'Page 3' },
    controls: 'Page and date controls',
    logbookLink: 'Lab logbook →',
    pages: { prev: 'Previous page', next: 'Next page' },
    plate: "The sundial, the paper's engraving",
    labPlate: "The ticker, the paper's engraving",
    ads: {
      label: 'Notice',
      workbench: {
        head: 'The Workbench',
        lines: [
          'Counsel on artificial intelligence and Agent Experience',
          'First call free · a quarter of an hour',
        ],
        tail: 'Write to us on WhatsApp',
        link: 'Open the Workbench',
      },
      audits: {
        head: 'Audits of the Workbench',
        lines: [
          'How your team uses artificial intelligence, reviewed with rigour',
          'Findings with evidence · risk chart · roadmap',
        ],
        tail: `From USD ${PRICES.audit.usd} · dedicated page, PDF report and repository`,
        link: 'Read the audits',
      },
      install: {
        head: 'The lab’s machines, on your desk',
        cmd1: 'Canopy',
        cmd2: 'facetMedia',
        link: 'Take them home',
      },
      collab: {
        head: 'Correspondents wanted',
        lines: [
          'Every experiment takes issues and focused pull requests',
          'Your help is genuinely welcome',
        ],
        tail: 'UniverLab · open source',
        link: 'Join the contributors',
      },
    },
  },
  audit: {
    contents: 'Contents',
    deliverables: 'Deliverables',
    downloadPdf: 'Download the report (PDF)',
    readReport: 'Read the report here',
    downloadBundle: 'Download the asset bundle',
    repository: 'Code repository',
    openRepository: 'Open the repository',
    repositoryInvite: 'Access is by invitation — ask UniverLab for yours.',
    findings: 'Findings',
    annexes: 'Annexes',
    annexUsage: 'Usage',
    meta: { client: 'Client', auditors: 'Auditors', period: 'Period', version: 'Version', status: 'Status' },
    cover: { system: 'System', edition: 'Edition', classification: 'Classification', published: 'Published', classified: 'Confidential', mark: 'UniverLab' },
    summary: { title: 'Executive summary', open: '{n} open', fixed: '{n} fixed', highest: 'Highest open severity: {sev}' },
    evidence: { expand: 'Expand' },
    status: { draft: 'draft', delivered: 'delivered', final: 'final' },
    filters: { all: 'All', severity: 'Severity', status: 'Status', area: 'Area' },
    severity: { critical: 'critical', high: 'high', medium: 'medium', low: 'low', info: 'info' },
    findingStatus: { open: 'open', fixed: 'fixed', accepted: 'accepted', 'wont-fix': 'won’t fix' },
    finding: { evidence: 'Evidence', recommendation: 'Recommendation', effort: 'Effort', cost: 'Cost', fixedIn: 'Fixed in' },
    effort: { small: 'small', medium: 'medium', large: 'large' },
    sources: 'Sources',
    back: 'Back to the reference ↑',
    showStep: 'Show step {n}',
    chartFallback: 'Chart data is available in the downloadable bundle.',
    codeCopy: 'Copy',
    codeCopied: 'Copied',
    figureZoom: 'Enlarge',
    figureClose: 'Close',
    published: {
      issued: 'Audit date',
      validUntil: 'Valid until',
      expired: 'over 12 months ago',
      previous: 'Previous audit',
      next: 'Later audit',
      doi: 'DOI',
      conceptDoi: 'Concept DOI',
      cite: 'How to cite',
      match: 'PDF SHA-256 {hash} — matches the file deposited in Zenodo (record checksum verified at deposit).',
    },
    badge: { title: 'Badge for your site', copy: 'Copy the HTML', copied: 'Copied' },
    editionsTitle: 'Editions',
    editionOpen: 'Open this edition',
    latestBadge: 'Latest',
    signedDocs: {
      title: 'Signed documents',
      download: 'Download the signed PDF',
      stateReady: 'pending',
      stateSigned: 'signed',
      stateExpired: 'expired',
      stateRevoked: 'revoked',
    },
  },
  workbench: {
    title: 'The Workbench — your business’s own tools, by UniverLab',
    description: 'Your business can have its own tools without hiring a development team: I build them with you, train whoever runs them and review them over time.',
    doors: {
      kicker: 'Two doors',
      business: ['Business and operations', 'Your own tools for orders, appointments, follow-ups and repeated tasks, with someone on your team trained to run them.'],
      technical: ['Technical teams and engineering', 'Agentic-system audits, operational security and reproducible evidence.'],
    },
    label: 'THE WORKBENCH',
    machineAlt: 'An engraved workbench with a gauge, a rack of test tubes, a small press and chisels',
    head: 'Your business can have its own tools, without hiring a development team.',
    headEm: 'its own tools',
    intro: 'That used to be for big companies only. This lab is me: I leave you a software factory, set up and tuned, to go from intention to working feature. I build the first application with you, and your business keeps the procedure to improve it, change it and add to it. Every so often I come back to tune the judgement so it does not become a problem.',
    cta: 'Book the free 15-minute call →',
    ctaShort: 'Free call · 15 min →',
    ctaNote: 'on WhatsApp',
    ctaMessage: 'Hi, I come from the Workbench page.',
    altCta: 'Write to me →',
    needs: { title: 'What would you like to improve?', intro: 'Every business and project has its own friction points. Here are some of the situations I can help with.', items: [
      ['Customer communication', 'Handle inquiries, organize requests, manage appointments and automate customer follow-ups.'],
      ['Processes and tasks', 'Reduce repetitive work, connect tools and automate processes that still depend on manual tasks.'],
      ['Artificial intelligence', 'Bring assistants, agents and AI capabilities into existing processes, with a clear purpose and an appropriate implementation.'],
      ['Existing systems', 'Evaluate AI and automation solutions, identify risks and find concrete opportunities for improvement.'],
    ] as [string, string][] },
    tags: { kicker: 'Services and prices', items: [
      ['Consultation', `USD ${PRICES.consultation.usd} / hour`, `COP ${formatCop(PRICES.consultation.cop, 'en')} / hour`, 'An hour with me, the person who builds this lab, to examine your idea, problem or process. I explore alternatives and help you identify a technically viable automation or artificial intelligence solution. Every answer comes from something I already built, used and broke in the lab.', 'I work through your case with you'],
      ['Your software factory', `From USD ${PRICES.agents.usd}`, `In Colombia: from COP ${formatCop(PRICES.agents.cop, 'en')}`, 'Every factory gets its own itemised quote. I build the first application with you, with artificial intelligence agents, automation and WhatsApp, and leave you the software factory to keep improving it. It includes 30 days of support counted from installation.', 'I build what you need'],
      ['Audit', `From USD ${PRICES.auditDiagnostic.usd}`, `In Colombia: from COP ${formatCop(PRICES.auditDiagnostic.cop, 'en')}`, 'An independent review of your automation and artificial intelligence systems, with reproducible evidence for every finding. I identify risks, verify their behavior, and document findings and opportunities for improvement, with the roadmap in writing. Rapid diagnostic or full audit: agreed in writing.', 'I review what you have'],
    ] as [string, string, string, string, string][] },
    freeCall: { figure: 'Free', cond: 'I look at what you need and tell you whether the Workbench is the right place for it.' },
    solutions: {
      machineAlt: 'An engraved clockwork automaton of riveted brass seated at a small desk, writing with a quill, gears turning in its open chest',
      title: 'Your business’s own tools, built with agents — UniverLab',
      description: 'I build the first application with you, leave the software factory set up to improve it and train whoever will run it. With 30 days of support.',
      head: 'Your business’s own tools',
      lede: 'If a commercial tool works for you, use it. If you want your own, I build it with you and leave the software factory set up, with someone you trust ready to run it: an employee, a curious relative or your technician.',
      cardLink: 'What I build and what you receive →',
      kinds: { kicker: 'What I build', items: [
        ['Internal tool', 'A tool made for the way you already work. For example: your WhatsApp orders in a single list with their status, instead of a notebook.'],
        ['WhatsApp agent', 'An agent that answers and books over WhatsApp. For example: a restaurant that takes bookings over WhatsApp.'],
        ['Custom Canopy graph', 'An agent flow with gates and reviews, designed for your case. For example: a flow that drafts, reviews and publishes each release note.'],
        ['LangGraph agent', 'An agent on LangGraph or a similar framework, running on your cloud. For example: an agent that triages support tickets and drafts the reply.'],
        ['Artificial intelligence in your tool', 'Artificial intelligence added to a tool your team already uses. For example: natural-language search inside your help desk.'],
        ['Chat assistant', 'An assistant that answers over your own information. For example: an assistant that answers from your internal documentation.'],
      ] as [string, string][] },
      how: { kicker: 'How I work', steps: [
        ['Free call', 'A free 15-minute call to understand your case.'],
        ['Scope in writing', 'The scope in writing, with the price closed before I start.'],
        ['Design', 'I design the flow: what the agent does, when it asks for help, and how it is reviewed.'],
        ['Build', 'I build the solution and test it with you before installation.'],
        ['Installation and support', 'I install it where you will use it, with 30 days of support counted from installation.'],
        ['Follow-up, if you want it', 'Every so often I review what has been built, tune the judgement and redirect decisions so it does not become a problem. It is charged as consultation hours.'],
      ] as [string, string][] },
      deliver: { kicker: 'What you receive', items: [
        ['The first application', 'Working where you will use it, tested with you.'],
        ['The software factory', 'Set up and tuned: agents, reviews and tests so each change goes from intention to working feature.'],
        ['The written procedure', 'How to ask for an improvement, how it is reviewed before use, and what to do when something fails.'],
        ['Training', 'I train whoever will run it with the tool already working, on real cases from your business.'],
        ['30 days of support', 'Support for 30 days counted from installation.'],
      ] as [string, string][] },
      price: { kicker: 'Price', text: `From USD ${PRICES.agents.usd}, with 30 days of support counted from installation. The scope and the final price are agreed in writing before I start.`, cop: `In Colombia: from COP ${formatCop(PRICES.agents.cop, 'en')}. The scope and the final price are agreed in writing before I start.` },
    },
    how: { kicker: 'First I understand. Then you decide.', intro: 'You don’t need to arrive with a technical specification. Tell me what you want to achieve and I’ll explore the right approach with you.', steps: [
      ['Tell me', 'Share your idea, need or problem. I want to understand the context before discussing technology.'],
      ['Explore', 'I examine your case and the available alternatives.'],
      ['Propose', 'If a viable solution exists, I define the scope, deliverables, timeline and budget.'],
      ['Build', 'I implement the agreed solution and deliver documented work.'],
    ] as [string, string][] },
    who: { kicker: 'Who comes to the Workbench', items: [
      ['Businesses and entrepreneurs', 'You answer customers and book appointments over WhatsApp, follow up and repeat tasks every week: an assistant that answers, books and reads your documents, built around how your business already works.'],
      ['Teams that already run agents', 'Your agents write code, answer customers or move data, and you want them to stop failing in silence: graphs with real gates, failures that route back, quotas that do not stop the work.'],
      ['Research and open projects', 'You are exploring an open idea or a research project: technical judgement, reproducible experiments and documentation others can follow.'],
    ] as [string, string][] },
    policy: { kicker: 'Cancellations and refunds', summary: 'Cancel or move a paid session up to 24 hours before it starts and get a new slot or your money back. If you book more than five days ahead you can also withdraw within five business days of booking. Audits and software factories are paid 50 % when the order is signed and 50 % on delivery. I answer between 07:00 and 19:00 Colombia time on business days; anything arriving outside those hours is answered on the next business day.', link: 'Full cancellation and refund terms →', terms: 'Workbench bookings: cancellations and refunds', items: [
      'Cancel or move a paid session up to 24 hours before it starts and you choose: a new slot or your money back in full.',
      'Less than 24 hours before, the session can be moved once at no cost; it is not refunded, except under the right of retraction below.',
      'If you join late, the session still ends at the booked time; if you do not join within 15 minutes of the start, it counts as given.',
      'If I have to cancel or move a session, you choose a new slot or a full refund.',
      'No session is held without a confirmed payment: a payment that cannot be verified releases the slot.',
      'Refunds go back by the method you paid with, within 5 business days.',
      'The free first call can be cancelled at any time; just tell me.',
      'Audits and software factories follow the terms of their written quote.',
      'Right of retraction: if you book a session more than five days ahead, you may withdraw within 5 business days of booking and get all your money back, whatever the 24-hour rule says, unless the service has already started at your request.',
    ] },
    money: { kicker: 'Where the money goes', text: 'What comes in at the bench pays for the lab: artificial intelligence models, compute and infrastructure. The tools, the experiments and what I learn stay open.' },
    principles: { kicker: 'How I work', items: ['Everything is a script and lives in version control: no closed magic.', 'The code is yours: it ends up in your repository.', 'One heavy job at a time: I work in focus, not in parallel.'] },
    proof: { kicker: 'What already came out of this Workbench', items: ['canopy', 'facetmedia', 'gitkit', 'letria'] },
    close: { head: 'What you commission through the Workbench helps fund the lab: UniverLab’s tools and experiments remain open.', cta: 'Write to the Workbench on WhatsApp →', phone: 'WhatsApp +57 305 389 2323' },
    audits: {
      machineAlt: 'An engraved assayer’s desk: a brass assay instrument under a glass case, a row of brass weights, an open ruled ledger with a loupe, and a seal with a garnet handle',
      title: 'Workbench audits: independent review with evidence — UniverLab',
      description: 'A rapid diagnostic or a full audit of your agents or AI, with reproducible evidence: a written report, a dedicated page, a PDF and a repository.',
      head: 'Workbench audits',
      lede: 'An independent review of your system of agents or artificial intelligence, done without indulgence. Every finding comes with evidence someone else can reproduce, and you end with an ordered plan of what to fix.',
      scope: { kicker: 'What I review', items: [
        ['Agent security', 'What agents can read, write and run: secrets, permissions, instruction injection and the surfaces open to the internet.'],
        ['Access and sessions', 'Who can get in, how identity is checked, how users stay apart, and whether access really ends when it is revoked.'],
        ['Running on untrusted content', 'What happens when an agent works on a repository, a document or a message written by someone else.'],
        ['Install and release path', 'How the software reaches its users: dependencies, automation and what could be tampered with on the way.'],
        ['Data', 'What personal or business information reaches third-party models, what leaves the machine and what is logged.'],
        ['Resistance', 'Limits, load, and what happens after a failure, a restart or a dropped connection.'],
        ['Real use', 'Whether a new person reaches a first result by following the documentation to the letter, and every place where documentation and reality differ.'],
        ['Technical judgement and Agent Experience', 'Whether the model, the harness and the architecture fit each task, and whether documentation, APIs and repositories serve an agent as well as a person.'],
      ] as [string, string][] },
      scopeNote: 'The areas that apply to your system are agreed in writing before I start.',
      how: { kicker: 'How I work', steps: [
        ['Free call', 'A free 15-minute call to agree the scope.'],
        ['Scope in writing', 'The scope in writing, pinned to the exact versions of what is audited, with read-only access and nothing in production touched without your permission.'],
        ['Isolated copy', 'An isolated copy of your system where every test runs, never touching production.'],
        ['Three sources', 'Findings from three sources: a person testing, agents doing real work, and an agentic audit in the isolated environment.'],
        ['Rated the same way', 'Every finding rated the same way — severity, likelihood, impact and effort to fix — and backed by evidence.'],
        ['Every area reported', 'Every agreed area reported, including the ones where nothing was found and what was done to check.'],
        ['Delivery and session', 'The delivery and a session to walk through the findings.'],
      ] as [string, string][] },
      deliver: { kicker: 'What you receive', items: [
        ['Dedicated page', 'A dedicated page on univerlab.org, open only to the addresses you name: a summary for the person deciding, the findings by severity, the risk matrix, the table of areas covered, the fix roadmap in priority order and a glossary so a non-specialist can follow.'],
        ['PDF report', 'A PDF report typeset with Letria: every finding in full, with how to reproduce it, its cause, its impact and the recommendation, plus the limits of the audit stated plainly.'],
        ['Audit repository', 'The audit repository, private and shared with whoever you name: the isolated environment, every evidence file with its checksum, and the full detail, so each finding can be checked and reproduced. The repository belongs to the lab and is never transferred: I give access to the accounts you name, and you keep your own copy before the deletion date.'],
        ['Verification pass', 'One verification, within 6 months of delivery, of the fixes to critical and high findings: the status of each finding updated on the audit page and in the audit repository, with the version that closed each fix, plus the updated audit document. Any further review is billed as consultation hours.'],
        ['Optional: public record with DOI', 'Optional: a permanent, verifiable and citable public record with a DOI and the badge, if you decide to publish the audit.'],
      ] as [string, string][] },
      not: { kicker: 'What an audit is not', text: 'An audit is not a certification or a guarantee of continuous security. It does not price or build the fixes. Its findings stay private until you approve publishing.' },
      impl: { kicker: 'The build, a separate service', paras: [
        `The audit is the way in to your own software factory: if you then want one, it is the Workbench's software-factory service, from USD ${PRICES.agents.usd} (from COP ${formatCop(PRICES.agents.cop, 'en')} in Colombia): you can also build from the report on your own or book paid consultation hours.`,
        'It comes with 30 days of support counted from installation.',
        'It does not include your subscriptions, your harnesses or your model tokens: those are your own accounts and your own costs.',
      ] },
      privacy: { kicker: 'Confidentiality', text: 'I use your data only for the audit. The report, the evidence, your data and the audit repository are deleted 6 months after delivery, or sooner if you ask, except for an audit with a signed publication authorisation that is not yet published, which is kept until it is published or the publication process closes.', link: 'The detail is in the privacy policy →' },
      tiers: { kicker: 'Price: two tiers', items: [
        ['Diagnostic', `USD ${PRICES.auditDiagnostic.usd}`, `In Colombia: from COP ${formatCop(PRICES.auditDiagnostic.cop, 'en')}`, 'Scoped work: a written report with findings, each with reproducible evidence, plus the roadmap in priority order. No isolated copy, no dedicated page and no later verification.'],
        ['Full audit', `USD ${PRICES.audit.usd}`, `In Colombia: from COP ${formatCop(PRICES.audit.cop, 'en')}`, 'The complete review: isolated copy, dedicated page, PDF report, private checksum repository and one verification of the fixes within 6 months.'],
      ] as [string, string, string, string][] },
      tiersNote: 'The scope and the final price are agreed in writing before I start. Audits and software factories are paid 50 % when the order is signed and 50 % on delivery.',
      cardLink: 'What I review and what you receive →',
      offers: { kicker: 'Voluntary publishing', public: {
        title: 'Voluntary publishing',
        text: 'If, after reviewing the final report, you decide to publish your audit, the delivery payment carries a 25 % voluntary-publishing discount. Publishing is your decision, never a condition.',
      }, reaudit: {
        title: 'Re-audit',
        text: 'Auditing the same system again, to check the fixes and issue a new audit with a new date, costs 30 % less, applied when it is charged.',
      }, zenodoNote: 'Publishing is optional and only happens if you decide so after reviewing the final report. A published audit is also deposited permanently in Zenodo, a public research repository, and cannot be removed from there afterwards. Personal data such as employee names never goes into the deposited files. The lab may take its audit page down at any time, but the permanent deposit stays published.', rules: [
        'Your audit is private by default: only what you approve in writing after reviewing the final report is published, and only once the critical and high findings are verified as fixed.',
        'The voluntary-publishing discount is 25 % of the price, applied to the delivery payment, and only applies if you decide to publish.',
        'Discounts do not stack: the largest one applies.',
      ] },
    },
  },
  wa: {
    ask: {
      support: [
        'Which project is it about and what is happening?',
        'Since when has it been happening, and does it stop your work?',
      ],
      'audit-fixes': [
        'Which audit is it about?',
        'Where are the fixes: in which version, release or links?',
      ],
      publish: [
        'Publishing needs the critical and high findings verified as fixed, your signed authorisation of what is shown, and the record stays permanent. Which audit is it about?',
        'Anything else the person reviewing it should know?',
      ],
      refund: [
        'Up to 24 hours ahead you can choose a new slot or a refund; with less than 24 hours it can be moved once with no refund. Which service is it about?',
        'When did you pay for it?',
      ],
      invoice: [
        'For the invoice I need your legal or full name and your tax or ID number. Can you share them?',
        'Which email should it go to, and which payment is it for?',
      ],
      complaint: [
        'What happened?',
        'Anything else the person reviewing it should know?',
      ],
      'data-rights': [
        'Requests are answered within 10 business days and claims within 15, under the privacy policy. What do you need: to know, correct or stop the use of your data?',
        'Anything else the person reviewing it should know?',
      ],
      human: [
        'What is it about? That way I pass you to the right person.',
      ],
      collab: [
        'Who are you and who do you represent?',
        'What do you propose?',
      ],
      'audit-delivery': [
        'Which audit is it about?',
        'Anything else the person preparing your delivery should know?',
      ],
      payment: [
        'Which service is this payment for, and do you already have the receipt?',
        'Anything else the person checking it should know?',
      ],
      'open-source-bug': [
        'To pass it to a person, tell me in one message: which tool, its version, your system, and what happened.',
      ],
    },
    closing: {
      support: 'Thanks, I passed your case to a person at the lab and they will reply to you here to follow it with you.',
      'audit-fixes': 'Thanks, I passed your fixes to a person at the lab and they will reply to you here.',
      publish: 'Thanks, I passed your request to a person at the lab and they will reply to you here.',
      refund: 'Thanks, I passed your request to a person at the lab and they will reply to you here.',
      invoice: 'Thanks, I passed your details to a person at the lab and they will reply to you here.',
      complaint: 'Thanks for telling me, a person at the lab is already reading it and will reply to you here.',
      'data-rights': 'Thanks, I passed your request to a person at the lab and they will reply to you here. Requests are answered within 10 business days and claims within 15.',
      human: 'Thanks, I already passed your message to a person at the lab and they will reply to you here.',
      collab: 'Thanks, I passed your proposal to a person at the lab and they will reply to you here.',
      'audit-delivery': 'Thanks, I passed your delivery request to a person at the lab and they will reply to you here.',
      payment: 'Thanks, I passed your payment to a person at the lab and they will reply to you here.',
      'open-source-bug': 'Thanks, I passed your report to a person at the lab and they will reply to you here.',
    },
    fixed: {
      complaintAck: 'What you tell me is read by a person at the lab, who replies to you here.',
      vendor: 'Thanks for writing, but we do not take sales pitches through this channel.',
      offTopic: 'I can only help with UniverLab, the Workbench and the lab\'s open-source tools: tell me what you need there.',
      noBooking: 'I see no booking or hold under your name. If you like, we can book one: tell me what you would like to cover.',
      howToPay: 'You can pay by Bre-B in Colombia or by PayPal from abroad. The slot is yours once the payment is checked: send me the receipt here.',
      greeting: 'Hi! Tell me how I can help: I can explain what UniverLab does, what the Workbench includes, or book you a free first call. Send /new to start fresh.',
      openSourceFallback: 'See the docs at univerlab.org and the repositories at github.com/UniverLab. Tell me which tool it is about and I will send you its exact link.',
      newSession: 'Done, let\'s start fresh; tell me how I can help.',
      noWork: 'I don\'t write code, essays or other work here: I help with UniverLab and its Workbench, and for code work the way in is a Workbench consultation.',
      termsChanged: 'Our terms and privacy policy changed: univerlab.org/terms and univerlab.org/privacy. By continuing the conversation you accept the updated terms and privacy policy.',
    },
    tools: {
      platforms: 'Platforms',
      install: 'Install',
      docs: 'Docs',
      installPage: 'Install page',
      app: 'Web app',
      issues: 'Issues',
      macLinux: 'macOS and Linux',
      allThree: 'macOS, Linux and Windows',
      related: 'Related page',
      caseOffer: 'If your case is not covered, I can pass it to a person.',
    },
    quiet: {
      awayNotice: 'Thanks, I already passed your message to a person at the lab: they will reply from {date}. I am still here for anything I can handle myself.',
      heldHeader: 'UniverLab · held messages',
      pendingLine: 'Pending:',
      afkOn: 'Noted: nothing will reach me until you send /active.',
      afkOff: 'Back: here is what was held.',
    },
  },
  book: {
    label: 'THE FREE CALL',
    h1: 'Start with a free call.',
    intro:
      'Book a free 15-minute introductory call to tell me what you need, explore your situation and determine whether I can help with automation and artificial intelligence. You don’t need technical knowledge or a defined solution. This section only books the free first call.',
    fallbackTitle: 'Book your free call on WhatsApp or email:',
    fallbackText: 'Write to me and I book your free call:',
    whatsapp: 'Write on WhatsApp →',
    emailLabel: 'or write to',
    loading: 'Looking for free slots…',
    empty: 'There are no free slots right now. Write to me and I find a time with you:',
    tzLine: 'Times shown in {tz}.',
    colombiaSuffix: '{time} Colombia time',
    pickDay: 'Choose a day with free times',
    prevMonth: 'Previous month',
    nextMonth: 'Next month',
    dayFull: 'That day just filled up. Pick another day.',
    noTimes: 'No free times that day. Pick another day.',
    chosenDay: 'Free times on {date}',
    form: {
      name: 'Your name',
      nameError: 'Write your name: 2 to 80 characters, on one line.',
      email: 'Your email',
      emailError: 'Write a valid email address.',
      note: 'What do you want to talk about? (optional)',
      noteHint: 'At most 500 characters.',
      noteError: 'Keep the note to 500 characters or fewer.',
      slots: 'Choose a free slot',
      slotError: 'Choose one of the free slots.',
      check: 'Confirm you are not a robot',
      submit: 'Book your free call',
      submitting: 'Booking…',
    },
    errors: {
      slotTaken: 'That slot was just taken. The list was reloaded: pick another one — what you typed stayed.',
      limit: 'Too many tries for now. Write to me instead and I book it by hand.',
      verification: 'The robot check failed. Try again.',
      unavailable: 'The booking service is not answering right now. Write to me instead:',
      invalid: 'Something in the form is not right. Check the fields and try again.',
    },
    success: {
      title: 'Your call is booked',
      when: 'Your free 15-minute call: {date}.',
      meet: 'Join the call here: {meet}',
      invite: 'I sent an invitation to {email}: it carries a link to cancel the call.',
    },
    signingTitle: 'Book your kickoff session.',
    signingIntro: 'Choose a free 45-minute kickoff session for your document. Your name and email are already filled in.',
    signingSuccessWhen: 'Your free 45-minute kickoff session: {date}.',
    signingGuestsLabel: 'Invite guests by email (up to 5, optional)',
    signingGuestsError: 'Guest emails must be valid, at most 5, and not repeated.',
  },
  sign,
  admin,
};

export type Dict = typeof en;
/** Union of experiment ids — the single source of truth is the copy dictionary. */
export type ExperimentId = keyof Dict['experiments'];
