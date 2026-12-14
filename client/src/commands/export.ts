import { writeFile } from 'node:fs/promises';
import { apiFetch, loginHint, type CommandArgs, type CommandIo } from './io.js';

/** `tarvik export --tenant t --out file.zip` (RES-016). */
export async function exportCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const out = args.flags['out'];
  if (out === undefined) { io.print('Uso: tarvik export --tenant <t> --out <archivo.zip>'); return 2; }
  const res = await apiFetch(io, args.env, args.flags['tenant'] ?? null, '/v1/export');
  if (typeof res === 'string') { io.print(loginHint(args.env, res)); return 1; }
  if (!res.ok) { io.print(`No se exportó: ${res.status}`); return 1; }
  await writeFile(out, new Uint8Array(await res.arrayBuffer()), { mode: 0o600 });
  io.print(`Exportación guardada en ${out}.`);
  return 0;
}
