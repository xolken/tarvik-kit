import type { ContextItem as Item, ContextPackage as SealedPackage } from '@tarvik/contract';

import { locale, t } from './i18n/index.js';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000; // Colombia has no daylight saving time

const TAGS = { en: 'en-US', pt: 'pt-BR' } as const;
/** «12 nov 2026, 2:31 p. m.» in Bogotá; the client ships alone, so it keeps its own copy of the web's formatter. */
export function formatMoment(iso: string): string {
  const l = locale();
  if (l !== 'es') {
    const at = new Date(iso);
    const day = new Intl.DateTimeFormat(TAGS[l], { timeZone: 'America/Bogota', day: 'numeric', month: 'short', year: 'numeric' }).format(at);
    const time = new Intl.DateTimeFormat(TAGS[l], { timeZone: 'America/Bogota', hour: l === 'pt' ? '2-digit' : 'numeric', minute: '2-digit' }).format(at);
    return `${day}, ${time.replace(/\u202f/g, ' ')}`;
  }
  const d = new Date(new Date(iso).getTime() + BOGOTA_OFFSET_MS);
  const hours = d.getUTCHours();
  const time = `${hours % 12 === 0 ? 12 : hours % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${hours < 12 ? 'a. m.' : 'p. m.'}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''} ${d.getUTCFullYear()}, ${time}`;
}

/** A fence longer than any run of tildes in the content, so external text can never close it (V0b review). */
export function fenceFor(content: string): string {
  const longest = Math.max(0, ...(content.match(/~+/g) ?? []).map((run) => run.length));
  return '~'.repeat(Math.max(4, longest + 1));
}

function item(record: Item): string {
  const id = record.ref ?? record.record_id;
  const authority = record.authority === null ? '' : ` · ${t().package.authority}: ${record.authority}`;
  const body = record.excerpts.map((e) => e.content).join('\n\n');
  return `### ${id} — ${record.title}\n_${record.type} · ${record.corpus}${authority}_\n\n${body}`;
}

const SECTIONS = ['normative', 'negative', 'support', 'provisional'] as const;

/** The session package as Markdown for the agent, with its seal; external content fenced as data (V0b §6.3). */
export function renderPackage(pkg: SealedPackage, note?: string): string {
  const w = t().package;
  const scope = pkg.scope.map((s) => (s.via === 'inherited' ? `${s.corpus} ${w.inherited}` : s.corpus)).join(', ');
  const parts = [
    ...(note === undefined ? [] : [`> ${note}`]),
    `# ${w.title(scope)}`,
    `${w.sealed} \`${pkg.package_id}\` · \`${pkg.hash}\` · ${formatMoment(pkg.created_at)}`,
  ];
  for (const key of SECTIONS) {
    if (pkg[key].length > 0) parts.push(`## ${w[key]}`, ...pkg[key].map(item));
  }
  if (pkg.untrusted.length > 0) {
    parts.push(`## ${w.external}`, w.externalNote,
      fenced(pkg.untrusted.map((r) => `[${r.title} · ${r.origin_ref ?? w.noOrigin}]\n${r.excerpts.map((e) => e.content).join('\n')}`).join('\n')));
  }
  if (pkg.corpora !== undefined && pkg.corpora.length > 0) {
    // RES-056: the agent writes only to these slugs and never invents one.
    parts.push(`## ${w.corpora}`, w.corporaNote,
      pkg.corpora.map((c) => `- \`${c.slug}\` · ${c.name}${c.inherits.length > 0 ? ` · ${w.inherits(c.inherits.join(', '))}` : ''}${c.can_propose ? '' : ` · ${w.readOnly}`}`).join('\n'));
  }
  if (pkg.omitted.length > 0) parts.push(`_${w.omitted}: ${pkg.omitted.map((o) => `${o.ref ?? o.record_id} (${o.reason})`).join(', ')}_`);
  return parts.join('\n\n');
}

function fenced(content: string): string {
  const fence = fenceFor(content);
  return `${fence}text\n${content}\n${fence}`;
}
