import { writeFile } from 'node:fs/promises';
import { apiFetch, loginHint, refusalMessage, type CommandArgs, type CommandIo } from './io.js';

/** `tarvik export --tenant t --out file.zip` (RES-016). */
export async function exportCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const out = args.flags['out'];
  if (out === undefined) { io.print('Uso: tarvik export --tenant <t> --out <archivo.zip>'); return 2; }
  const tenant = args.flags['tenant'] ?? null;
  const res = await apiFetch(io, args.env, tenant, '/v1/export');
  if (typeof res === 'string') { io.print(loginHint(args.env, res)); return 1; }
  if (!res.ok) { io.print(await refusalMessage(args.env, tenant, res, 'No se exportó')); return 1; }
  await writeFile(out, new Uint8Array(await res.arrayBuffer()), { mode: 0o600 });
  io.print(`Exportación guardada en ${out}.`);
  return 0;
}
