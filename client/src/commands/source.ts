import { t } from '../i18n/index.js';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { apiFetch, loginHint, refusalMessage, type CommandArgs, type CommandIo } from './io.js';

/** `tarvik source add <file> --tenant t`: uploads an original for tarvik-ingest and prints its src_ id (spec V1a §6.5). */
export async function sourceCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const [file] = args.positional;
  const tenant = args.flags['tenant'] ?? null;
  if (file === undefined) { io.print(t().source.usage); return 2; }
  const form = new FormData();
  form.set('file', new File([await readFile(file)], basename(file)));
  const res = await apiFetch(io, args.env, tenant, '/v1/sources', { method: 'POST', body: form });
  if (typeof res === 'string') { io.print(loginHint(args.env, res)); return 1; }
  if (!res.ok) { io.print(await refusalMessage(args.env, tenant, res, t().source.failed)); return 1; }
  io.print(((await res.json()) as { source_id: string }).source_id); // shape of POST /v1/sources
  return 0;
}
