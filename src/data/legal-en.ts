/**
 * English privacy + terms copy for the legal pages.
 *
 * Facts mirror the code; each figure carries a comment naming the
 * canopy-web constant it must stay consistent with. The `{email}` token is
 * replaced at render time with `contactEmail` — the address is never typed
 * here. No template mark placeholders remain.
 */
import type { LegalDoc } from './legal';
import { en } from '../i18n/en';

export const privacyEn: LegalDoc = {
  title: 'Privacy Policy — UniverLab services',
  description:
    'What UniverLab records across univerlab.org, graphs, remote and the canopy CLI: the data, the purpose, how long it lasts, and your rights.',
  kicker: 'Legal',
  heading: 'Privacy Policy',
  intro:
    'UniverLab runs public services from Colombia: this site and its announcements feed, the graphs catalogue at graphs.univerlab.org, the installer redirector at install.univerlab.org, the remote relay at remote.univerlab.org, Quorum at quorum.univerlab.org, the Workbench WhatsApp agent, and the canopy CLI and daemon. This page says what each one records, why, how long it keeps it, and the rights you have. Short version: the site asks for no personal data and sets no tracking cookies — only aggregate, cookieless funnel and install counts; the catalogue reads only public GitHub data, the relay keeps a 12-hour session cookie and nothing else, Quorum keeps nothing outside your browser, and the Workbench keeps your WhatsApp conversation and contact record for up to 6 months, longer only with your news permission, or until you ask us to delete it.',
  updatedLabel: 'Last updated',
  effectiveLabel: 'Effective from',
  prevails:
    'UniverLab is a Colombian project and this page exists in Spanish and English. If the two disagree, the Spanish version prevails.',
  credit:
    'Based on templates by General Legal (general.legal), released under CC0 1.0, adapted to Colombian law and to what UniverLab services actually do.',
  sections: [
    {
      id: 'responsible-party',
      title: 'Responsible party',
      paras: [
        'The party responsible for processing your data (<em>responsable del tratamiento</em> under Ley 1581 de 2012) is <strong>UniverLab</strong>, an independent laboratory run from <strong>Colombia</strong> by <strong>Jheison Martinez Bolivar</strong>, a natural person.',
        'To exercise any right in this policy, write to <a href="mailto:{email}">{email}</a>. That address reaches the lab directly.',
      ],
    },
    {
      id: 'what-we-collect',
      title: 'What we collect, per service',
      paras: [
        'Each service below collects only what it needs to work. Nothing we collect is used for personalized advertising or behavioral profiling, nothing trains models on your data, and nothing is sold — only aggregate campaign and install measurement.',
        '<strong>univerlab.org and the announcements feed.</strong> No accounts, no sign-in, no tracking cookies. Reading pages or the feed leaves no profile of you. Campaign landings are counted in aggregate at the edge: each landing records the <code>utm_source</code>, <code>utm_medium</code>, <code>utm_campaign</code> and <code>utm_content</code> parameters, the normalized path and the country Cloudflare derives, in Cloudflare Analytics Engine. The tab also keeps those campaign tags in <code>sessionStorage</code> (<code>ul_utm</code>) only while the tab stays open; closing the tab clears them. Funnel actions are counted the same way through <code>POST /api/event</code>: <code>copy_install</code> (with the tool id), <code>workbench_visit</code>, <code>booking_click</code>, <code>whatsapp_click</code>, <code>page_view</code> and <code>guide_open</code>. These counts carry no cookies, no IP address, no full user-agent and no persistent identifiers. Like every site, requests pass through the host infrastructure, so Cloudflare keeps its own request logs of the connections it serves. Canopy reads this feed once an hour while its announcements are on. We count those reads by canopy version, only the version and the time, with no IP address, country or identifier, for 90 days. Turn announcements off in canopy and the reads stop.',
        'The site\u2019s public content (its texts, documentation and logbook, never personal data) is offered to search engines and AI systems, training included, through the content signal in <code>robots.txt</code> (<code>Content-Signal: search=yes, ai-input=yes, ai-train=yes</code>).',
        '<strong>graphs.univerlab.org.</strong> The catalogue shows only public repositories that carry the <code>canopy-graph</code> topic: the owner login, the repository name, its description, stars, last update date, and the published graph and node documents with their READMEs.',
        'It reads that data from GitHub and keeps temporary copies at Cloudflare only to serve the catalogue. A document or repository removed from GitHub, or stripped of the topic, leaves the catalogue within 30 minutes.',
        // 30-minute upper bound vs TTL in canopy-web apps/graphs/src/github.ts
        // (search 600 s, documents 1800 s) and the planned 15-minute index cron.
        'Install counts record the document, a client class (canopy CLI, browser or other), the canopy version, the country Cloudflare derives, and the outcome. They hold no IP address, no full user-agent and no cookie. Counts are stored by Cloudflare Analytics Engine and shown as 90-day totals.',
        // 90-day totals vs DOWNLOAD_WINDOW_DAYS in canopy-web apps/graphs/src/analytics.ts.
        '<strong>install.univerlab.org (get.univerlab.org).</strong> A redirector that answers installer requests with a 302 redirect to the install scripts on GitHub. Each redirect is counted once in Cloudflare Analytics Engine: the tool, the platform, a coarse client class, the country Cloudflare derives, the referrer host and the outcome. These counts carry no IP address, no full user-agent and no cookies. The installed binaries do not report what you do with them.',
        '<strong>remote.univerlab.org.</strong> Signing in with GitHub stores your GitHub numeric id and login in a signed session cookie that expires after 12 hours. The GitHub sign-in token is discarded at once. The relay stores nothing and only forwards the signalling that connects a browser to its owner\u2019s canopy host. Sessions travel peer to peer, encrypted end to end (WebRTC DTLS), with Cloudflare TURN relaying ciphertext when a direct path fails. Device keys stay in the browser and on the host.',
        // 12-hour cookie vs SESSION_TTL_S in canopy-web apps/remote/worker/src/auth.ts.
        '<strong>quorum.univerlab.org.</strong> Peer-to-peer planning poker: no accounts, no cookies and no analytics. Your display name, theme and each room\u2019s stories stay in your browser. To let the browsers of a room find each other, Quorum uses public WebTorrent trackers run by third parties: they see your IP address and an identifier derived from the room, never your votes. After that, data travels straight between browsers over WebRTC, so the people in your room see your name, your votes and your IP address. UniverLab receives none of it: it only serves the app\u2019s files from Cloudflare.',
        '<strong>canopy CLI and daemon.</strong> Your data stays local in <code>~/.canopy</code> on your own machine. UniverLab services are contacted only when you use them: fetching a graph from the catalogue, or pairing through the relay. Agent harnesses (Claude, Codex and the rest) are governed by their own providers\u2019 terms.',
        '<strong>Workbench on WhatsApp.</strong> When you write to the Workbench WhatsApp number, an automated agent answers. We keep a contact record with your phone number, your WhatsApp profile name, your language, where your first message came from, your first and last activity, your current stage and your last action with its time, plus a dated trail of your actions (first contact, reason, gift claimed, booking steps, payment, handoff to a person, deletion request) without the text of your messages. We also keep the messages of the conversation, the service you are interested in, and the notes the agent prepares for the person at the lab who confirms your session. The text of your messages is processed by a language model on Cloudflare Workers AI, which does not use it to train models. Voice notes are transcribed by a speech-to-text model on Cloudflare Workers AI, and only the transcript is kept. When the agent hands you over to a person, those notes reach the lab\u2019s WhatsApp. Payment receipts (images or PDFs) are read by a vision model on Cloudflare Workers AI: the file is forwarded to the person who checks your payment and is not kept afterwards, only the extracted details (amount, date, method, reference and payee). After answering what you wrote, the agent asks once whether you want news from UniverLab; only a yes gives permission to send them, and you can withdraw at any time by writing STOP NEWS. The first message of a conversation states that an automated agent answers, that a person at the lab steps in when needed, and how your data is handled; continuing the conversation is your authorisation for the processing described here. To ask for erasure from the chat, write DELETE MY DATA: it deletes your messages, your conversation state, the stored notes, and your contact record with its trail.',
        '<strong>Workbench audits.</strong> What you share for the audit (repositories, configurations, flows) and the emails allowed to read it. It lives in a private Cloudflare R2 bucket, served only to those emails behind Cloudflare Access. An audit you choose to publish lives at a public address instead, with its badge, its date and its scope.',
        '<strong>Reports.</strong> Bug reports and catalogue reports are GitHub issues in public repositories: whatever you write there is public under GitHub\u2019s terms.',
      ],
    },
    {
      id: 'first-call-booking',
      title: 'Booking the free first call',
      paras: [
        'To book the free first call on this site we collect your name, your email address and the note you write about what you want to talk about. We use them only to book and hold the call: your booking lives in the lab’s Google Calendar, and the invitation we email you carries a link to cancel the call.',
        'Before the form is sent, Cloudflare Turnstile checks that the visitor is not a robot.',
        'To ask for deletion, write to <a href="mailto:{email}">{email}</a> with the subject “Delete my data”. We confirm the deletion within 15 business days (Ley 1581, article 15).',
      ],
    },
    {
      id: 'purposes',
      title: 'Purposes',
      paras: ['One line per service:'],
      items: [
        'univerlab.org and the feed: publishing the lab\u2019s pages and logbook, with aggregate funnel counts of campaign landings and install, Workbench and booking actions.',
        'graphs.univerlab.org: serving a catalogue of public community graphs and counting installs in aggregate.',
        'install.univerlab.org (get.univerlab.org): redirecting installer requests to the scripts on GitHub and counting redirects in aggregate.',
        'remote.univerlab.org: keeping you signed in for 12 hours so your browser can reach your own canopy host.',
        'quorum.univerlab.org: serving the app; each room is held up by its participants\u2019 own browsers.',
        'canopy CLI and daemon: running your graphs on your machine; contacting UniverLab services only for the fetch or pairing you asked for.',
        'Workbench on WhatsApp: answering your questions about the services, preparing and booking your session, and handing your case to a person at the lab.',
        'Workbench audits: delivering the commissioned audit.',
      ],
    },
    {
      id: 'legal-bases',
      title: 'Legal bases',
      paras: [
        'Under Ley 1581 de 2012, we process your data on these bases. For readers under the GDPR, the equivalent basis follows in brackets.',
        'The sign-in is your authorisation (<em>autorizaci\u00f3n</em>): signing in with GitHub authorises the 12-hour session cookie [GDPR: consent].',
        'Catalogue data is data of a public nature published by its author (Ley 1581, article 10): public repositories its owners chose to tag, processed for the catalogue only [GDPR: legitimate interest in running a public catalogue of public data].',
        'Writing to the Workbench is your authorisation for us to process that conversation for the purposes above; if you book a session, processing is also necessary to provide the service [GDPR: consent and performance of a contract].',
        'Workbench audit data is processed to perform the audit contract [GDPR: performance of a contract].',
        'The install counters — the graphs catalogue installs, the univerlab.org funnel counts and the install.univerlab.org redirect counts — are the lab\u2019s legitimate interest in aggregate, non-identifying statistics about which documents get installed and which campaigns bring visitors [GDPR: legitimate interest].',
      ],
    },
    {
      id: 'processors-transfer',
      title: 'Processors and international transfer',
      paras: [
        'Three providers process data on our behalf, all three based in the United States, so your data leaves Colombia when you use the services (the public WebTorrent trackers Quorum uses are not our processors: independent third parties run them, and they only introduce the browsers of a room to each other):',
      ],
      items: [
        'Cloudflare: hosting, caching, Analytics Engine install and funnel counts, and TURN relaying.',
        'GitHub: sign-in identity and the public source data the catalogue reads.',
        'Meta (WhatsApp Business Platform): delivering the messages between you and the Workbench.',
      ],
      links: [
        { label: 'Cloudflare privacy statement', href: 'https://www.cloudflare.com/privacypolicy/' },
        { label: 'GitHub privacy statement', href: 'https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement' },
        { label: 'WhatsApp privacy policy', href: 'https://www.whatsapp.com/legal/privacy-policy' },
      ],
    },
    {
      id: 'retention',
      title: 'Retention',
      paras: ['How long each figure above lasts:'],
      items: [
        'univerlab.org: no accounts and no tracking cookies, so nothing of yours is retained; campaign tags in sessionStorage clear when the tab closes, and funnel counts are 90-day totals; Cloudflare keeps its own request logs under its policy.',
        // 30-minute bound vs TTL in canopy-web apps/graphs/src/github.ts (and the planned index cron).
        'Catalogue copies: temporary, refreshed from GitHub; removals leave the catalogue within 30 minutes.',
        // 90 days vs DOWNLOAD_WINDOW_DAYS in canopy-web apps/graphs/src/analytics.ts.
        'Install counts: 90-day totals for the graphs catalogue, the univerlab.org funnel and install.univerlab.org redirects, with no IP address, no full user-agent and no cookie behind them.',
        // 12 hours vs SESSION_TTL_S in canopy-web apps/remote/worker/src/auth.ts.
        'Quorum: your name, theme and stories stay in your browser until you clear them; UniverLab keeps nothing.',
        'Remote session cookie: 12 hours, then it expires; the sign-in token is discarded at once and the relay stores nothing.',
        'canopy CLI and daemon: your data stays in ~/.canopy until you remove it.',
        'Workbench on WhatsApp: the conversation and the notes are deleted automatically 6 months after your last message, or sooner if you ask. A contact without news permission, with its trail, is deleted 6 months after that person\u2019s last message; a contact with permission is kept until the person withdraws or asks for deletion, and after withdrawing the 6 months from their last message apply again. The details extracted from a payment proof and the records of a payment are kept for as long as Colombian accounting and tax law requires.',
        'Workbench audits: the report, the evidence, the client data and the audit repository are deleted 6 months after delivery, or sooner if you ask. The only exception is a private audit with a signed publication authorisation that is not yet published: it is kept until it is published or the publication process closes.',
        'Signed contracts, orders and authorisations, with their signature evidence, are kept for 10 years as proof of the agreement, apart from the audit-data deletion described above.',
      ],
    },
    {
      id: 'rights',
      title: 'Your rights',
      paras: [
        'As a data subject (<em>titular</em>) you hold the rights of Ley 1581, article 8: to know, update and rectify your data; to request proof of your authorisation; to be informed of how your data is used; to revoke your authorisation and request deletion; and to complain to the Superintendencia de Industria y Comercio (SIC). Access is free.',
        'Under the GDPR you equivalently hold access, rectification, erasure, restriction, portability and objection, and you may withdraw consent at any time.',
      ],
    },
    {
      id: 'procedure',
      title: 'How to exercise them',
      paras: [
        'Write to <a href="mailto:{email}">{email}</a>. Queries (<em>consultas</em>) are answered within 10 business days, extendable once by 5; claims (<em>reclamos</em>) within 15 business days, extendable once by 8 (Ley 1581, articles 14 and 15).',
        'Complaints and claims go by email to <a href="mailto:{email}">{email}</a>: there is no claims form. A privacy request that arrives through another channel is answered by pointing to the WhatsApp agent or the email, and the lab handles it by hand.',
        'Catalogue data has a shorter path too: the author removes a document by dropping the <code>canopy-graph</code> topic or the repository, or anyone may report a document by opening an issue in UniverLab/canopy-web.',
      ],
    },
    {
      id: 'data-deletion',
      title: 'Deleting your data',
      paras: [
        'You can ask us to delete your data at any time, without giving a reason.',
        '<strong>On the Workbench WhatsApp</strong>, write <strong>DELETE MY DATA</strong> in the conversation. The agent deletes your messages, your conversation state, the stored notes and your contact record with its trail right away, and confirms in the same chat.',
        '<strong>For any other service</strong>, or if you prefer a person to do it, write to <a href="mailto:{email}">{email}</a> with the subject \u201cDelete my data\u201d and the phone number or account it concerns. We confirm the deletion within 15 business days (Ley 1581, article 15).',
        'We keep only what the law requires us to keep, such as the accounting records of a payment, and in that case we tell you what remains and for how long. Messages you already sent stay in your own WhatsApp and with Meta under WhatsApp\u2019s policy.',
      ],
    },
    {
      id: 'security-children-changes',
      title: 'Security, children, changes',
      paras: [
        '<strong>Security.</strong> The services rely on Cloudflare and GitHub safeguards, the signed session cookie and end-to-end encrypted relay sessions. No internet service can guarantee security, and you should not send sensitive data through reports or issues, which are public.',
        '<strong>Children.</strong> The services ask no one their age and do not knowingly collect data from minors. If you believe a minor left data with us, write to us and we will delete it.',
        '<strong>Changes.</strong> This policy changes by dated revision: the date above moves and the effective date moves with it.',
      ],
    },
  ],
};

export const termsEn: LegalDoc = {
  title: 'Terms of Use — UniverLab services',
  description:
    'The rules for using UniverLab sites and tools: acceptable use, community graphs, code licences, disclaimers, liability, and Colombian law.',
  kicker: 'Legal',
  heading: 'Terms of Use',
  intro:
    'These terms govern univerlab.org, the announcements feed, the graphs catalogue, the remote relay, Quorum and the canopy tools. They are written in plain language: use the services lawfully, install community graphs at your own judgement, and know what UniverLab does and does not promise.',
  updatedLabel: 'Last updated',
  effectiveLabel: 'Effective from',
  prevails:
    'UniverLab is a Colombian project and these terms exist in Spanish and English. If the two disagree, the Spanish version prevails.',
  credit:
    'Based on templates by General Legal (general.legal), released under CC0 1.0, adapted to Colombian law and to what UniverLab services actually do.',
  sections: [
    {
      id: 'using-the-services',
      title: 'Using the services',
      paras: [
        'UniverLab grants you a limited, non-exclusive, non-transferable, revocable licence to access and use the services for your own lawful purposes.',
        'UniverLab may modify, suspend or discontinue any free and open-source tool or site it publishes, or your access to it, at any time, with or without notice, with no support obligation for them: they run as an open laboratory, not a contracted product.',
        'Paid Workbench services — consultation, agentic solutions and audits — are delivered as described on the Workbench pages and in the written scope agreed before starting, including the support period and the verification of fixes, and the lab cannot change that scope on its own. Audits and agentic solutions are paid 50 % when the order is signed and 50 % on delivery. A refund for dissatisfaction is exceptional and is arranged with the client.',
        'Your use of the services is also governed by the <a href="/privacy/">Privacy Policy</a>, which describes what data each service records. If these terms and the policy disagree about data, the policy controls.',
      ],
    },
    {
      id: 'workbench-bookings',
      title: en.workbench.policy.terms,
      paras: [
        'These conditions apply to paid Workbench sessions booked through WhatsApp. The free first call can be cancelled at any time.',
      ],
      items: en.workbench.policy.items,
    },
    {
      id: 'published-audits',
      title: 'Published audits',
      paras: [
        'An audit is only published with your signed authorisation of what is shown, and once the critical and high findings are verified as fixed. Nothing from your private audit is published without your signature.',
        'The publication discount is a percentage of the price, taken off the delivery payment and never paid out afterwards: 50 % for founding audits, whose authorisation is signed with the order and reserves the founding spot then, and 20 % for the rest, whose authorisation is signed at delivery. Discounts do not stack: the largest one applies. Auditing the same system again, with a new date, costs 30 % less when it is charged.',
        'The fixes to critical and high findings get one verification within 6 months of delivery. If an audit with a signed publication authorisation still has unfixed critical or high findings 6 months after delivery, the lab writes to you with two options: pay the discount that was applied, or publish now with the risks found. You have 15 calendar days from that message to pay; if you do not pay, the audit is published anyway, and the findings still unfixed are shown with their title, severity and status only, without reproduction steps, endpoints or anything that would let someone exploit them. Those details are added when the fix is verified.',
        'What is shown is the audit with its date, its validity and its scope, plus the badge for your site. The badge attests that UniverLab audited a scope on a date: it does not attest ongoing security and is not a certification. The date is how the reader judges how current the audit is, and each re-audit issues a new badge. A published audit is also deposited permanently in Zenodo, a public research repository, and cannot be removed from there afterwards. Personal data such as employee names never goes into the deposited files.',
        'An audit repository belongs to the lab and is never transferred: the lab gives access to the accounts the client names, and the client keeps their own copy before the deletion date. For a private audit, the report, the evidence, the client data and the audit repository are deleted 6 months after delivery, or sooner if the client asks. The only exception is an audit with a signed publication authorisation that is not yet published: it is kept until it is published or the publication process closes. A published audit stays public: the lab may take its page down at any time, but the permanent deposit stays published.',
      ],
    },
    {
      id: 'acceptable-use',
      title: 'Acceptable use',
      paras: ['When you use the services, you agree not to:'],
      items: [
        'Break the law, or use the services to harm, harass, deceive or exploit anyone.',
        'Probe, disrupt or overload the services: no scraping the catalogue to evade its limits, no flooding the relay, no forging session cookies.',
        'Impersonate UniverLab, its maintainers or another user, or misrepresent a community graph as lab-reviewed.',
        'Post unlawful or abusive content in public reports and issues.',
      ],
    },
    {
      id: 'community-graphs',
      title: 'Community graphs and nodes',
      paras: [
        'The graphs catalogue lists community documents that UniverLab does not review. A catalogue entry is third-party content: its code, commands and agent instructions come from its author, not from the lab.',
        'Installing a graph lets canopy run its commands and agent instructions on your machine with your permissions. Read a document before you install it, the way you would read a script before piping it to a shell. You are responsible for what you install and run.',
        'Anyone can report a document by opening an issue in the UniverLab/canopy-web repository on GitHub. UniverLab\u2019s maintainers may remove reported documents from the catalogue. An author removes their own document by dropping the <code>canopy-graph</code> topic or the repository.',
      ],
    },
    {
      id: 'third-party',
      title: 'Third-party content and services',
      paras: [
        'The services lean on third parties: GitHub for sign-in and source data, Cloudflare for hosting, caching, analytics and relaying, and the agent-harness providers whose models run inside canopy. Their own terms and privacy practices apply when you use them.',
        'Links and catalogue entries may point outside UniverLab. We do not control, endorse or take responsibility for third-party content and services; you use them at your own risk.',
      ],
    },
    {
      id: 'intellectual-property',
      title: 'Intellectual property',
      paras: [
        'The sites and their content belong to UniverLab or its contributors; these terms transfer no ownership to you. The open-source code stays under its repositories\u2019 licences: the platform repositories under Apache-2.0 and the CLIs under MIT. Those licences, not these terms, govern what you may do with the code.',
        'If you send feedback or suggestions, you grant UniverLab a perpetual, worldwide, royalty-free licence to use it freely, without attribution. Do not send anything you consider confidential.',
      ],
    },
    {
      id: 'disclaimers',
      title: 'Disclaimer of warranties',
      paras: [
        'The services are provided \u201cas is\u201d and \u201cas available\u201d. To the fullest extent permitted by law, UniverLab disclaims all warranties, express or implied, including merchantability, fitness for a particular purpose, title and non-infringement. We do not warrant that the services will be uninterrupted, error-free, secure or free of harmful code.',
      ],
    },
    {
      id: 'liability',
      title: 'Limitation of liability',
      paras: [
        'To the maximum extent permitted by law, UniverLab is not liable for lost profits or data, the cost of substitutes, or any indirect, incidental, special or consequential damages arising from your use of the services.',
        'Nothing in these terms limits rights that consumer law (Ley 1480 de 2011) or data-protection law makes non-waivable.',
      ],
    },
    {
      id: 'termination',
      title: 'Termination of access',
      paras: [
        'These terms apply while you use the services. UniverLab may suspend or terminate your access at any time, including when it believes you have violated these terms. The intellectual-property, disclaimer, liability and governing-law sections survive termination.',
      ],
    },
    {
      id: 'changes',
      title: 'Changes to the terms',
      paras: [
        'UniverLab may update these terms; material changes are announced and dated. Your continued use of the services after a change means you accept the updated terms. The date above always shows the current revision and the day it took effect.',
      ],
    },
    {
      id: 'general',
      title: 'General provisions',
      paras: [
        'These terms, with the Privacy Policy, are the whole agreement between you and UniverLab for the services. If any provision is invalid, the rest stand; a failure to enforce one provision is not a waiver of it.',
        'These terms are governed by the laws of the Republic of Colombia, and disputes go to its competent courts.',
      ],
    },
  ],
};
