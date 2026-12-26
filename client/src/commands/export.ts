import { t } from '../i18n/index.js';
import { writeFile } from 'node:fs/promises';
import { apiFetch, loginHint, refusalMessage, type CommandArgs, type CommandIo } from './io.js';

/** `tarvik export --tenant t --out file.zip` (RES-016). */
export async function exportCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const out = args.flags['out'];
  if (out === undefined) { io.print(t().export.usage); return 2; }
  const tenant = args.flags['tenant'] ?? null;
  const res = await apiFetch(io, args.env, tenant, '/v1/export');
  if (typeof res === 'string') { io.print(loginHint(args.env, res)); return 1; }
  if (!res.ok) { io.print(await refusalMessage(args.env, tenant, res, t().export.failed)); return 1; }
  await writeFile(out, new Uint8Array(await res.arrayBuffer()), { mode: 0o600 });
  io.print(t().export.saved(out));
  return 0;
}
