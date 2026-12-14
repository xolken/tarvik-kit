# Referencia del CLI `tarvik`

Todos los comandos aceptan `--env qa|prod`. Sin esa opción usan `prod`. Desde Claude Code, antepón `!`.

## Sesión

| Comando | Qué hace |
|---|---|
| `tarvik login` | Abre sesión con el flujo de dispositivo: imprime un enlace y un código para confirmar en el navegador. |
| `tarvik logout` | Revoca el token de refresco en Tarvik (si responde) y borra las credenciales locales. |
| `tarvik doctor` | Revisa que la sesión funcione (renueva el token como los demás comandos y dice si no hay sesión, si la autorización venció o si no hay red), el mapa de proyectos y que el MCP responda. Sale con código 1 si algo falla. |

## Proyectos: qué memoria carga cada carpeta

| Comando | Qué hace |
|---|---|
| `tarvik project add --tenant <t> --corpus <c>` | Asocia la carpeta actual (o la de `--path <carpeta>`) a `t/c`. Si la carpeta ya tenía fuentes, la nueva va primero. |
| `… --capture <t>/<c>` | Define dónde van las capturas del agente en esa carpeta. |
| `… --default <t>/<c>` | Define la fuente para carpetas que no están en el mapa, normalmente tu memoria personal. |
| `tarvik project list` | Muestra el mapa: cada carpeta, sus fuentes y adónde van sus capturas. |
| `tarvik project remove [--path <carpeta>]` | Quita la carpeta del mapa. |
| `tarvik project where` | Imprime en JSON lo que leen las skills: fuentes de la carpeta, destino de las capturas y fuente personal. |

El formato del mapa y el orden en que se resuelven las fuentes están en [configuracion.md](configuracion.md).

## Estado

| Comando | Qué hace |
|---|---|
| `tarvik status [--json]` | Salud de cada fuente de la carpeta: propuestas en la cola, provisionales por vencer, contradicciones, enlaces rotos y fichas viejas. Solo una sesión rechazada corta todas las fuentes. Una fuente que no se pudo leer sale con su motivo (en `--json`, como `{ source, error: { tenant, corpus, status, code, reason, message } }`) y el comando termina con código 1. |
| `tarvik statusline` | Una línea para la barra de estado de Claude Code, leída solo de archivos locales: `tvk ● copia 2 h · cola 3 · prov 1`. |

Para usar la barra de estado, agrega esto en `~/.claude/settings.json`:

```json
{ "statusLine": { "type": "command", "command": "tarvik statusline" } }
```

`tarvik` tiene que estar en tu `PATH` (ver más abajo). Los contadores salen de la última ejecución de `tarvik status`.

## Fuentes, importación y exportación

| Comando | Qué hace |
|---|---|
| `tarvik source add <archivo> --tenant <t>` | Sube un archivo original como fuente e imprime su id `src_…`. Lo usa `tarvik-ingest`. |
| `tarvik import <carpeta> --tenant <t> --map <map.json> --authority <quién>` | Importa una carpeta de Markdown u Obsidian. |
| `… --dry-run` | Muestra qué se importaría, sin escribir nada. |
| `… --verify` | Compara la carpeta con lo que ya está en Tarvik. Sale con código 1 si algo difiere. |
| `… --batch <n>` | Tamaño del lote (notas por petición). |
| `tarvik export --tenant <t> --out <archivo.zip>` | Descarga todo el tenant como Markdown con frontmatter. Se puede volver a importar. |

### El mapa de importación

```json
{ "default": "personal", "folders": { "projects/atlas": "atlas", "clientes": "comercial" } }
```

Cada nota va al corpus del prefijo de carpeta más largo que coincida, y si ninguno coincide, a `default`.

- **Tipo de cada nota.** Lo da el `type` del frontmatter: `gotcha` pasa a `mistake`, `pattern` a `pattern`, `tool` a `playbook` y `decision` a `decision`; cualquier otro, a `note`. Los archivos `_card.md` son fichas de proyecto, y lo que está en `_system/rules/` son reglas.
- **Qué se conserva.** El título, `status`, `supersedes`, los enlaces `[[…]]`, la fecha (`created`), `sources` como procedencia y `tags`.
- **Qué se omite.** Las notas con el cuerpo vacío, `_templates/`, `_inbox/`, `_sources/`, y `index.md` y `dashboard.md` en la raíz.
- **Repetir es seguro.** Lo que ya está importado se omite, así que puedes repetir la importación.

## Otros agentes

| Comando | Qué hace |
|---|---|
| `tarvik install codex` | Configura Codex CLI: skills, hooks de arranque y cierre, y el MCP. |
| `tarvik install opencode` | Configura OpenCode: skills, plugin de contexto y recordatorio, y el MCP. |
| `tarvik mcp [--tenant <t>]` | Servidor MCP por stdio que reenvía al MCP de Tarvik con tu sesión del CLI. Lo lanzan los agentes; no se usa a mano. |

Ver [otros-agentes.md](otros-agentes.md).

## El comando `tarvik` fuera de Claude Code

La forma recomendada es instalar el cliente con `npm install -g @tarvik/cli`. Sin él, dentro de Claude Code el plugin pone `tarvik` en el `PATH` de los comandos `!`, y para tu terminal puedes apuntar un alias al binario del marketplace:

```sh
alias tarvik="$HOME/.claude/plugins/marketplaces/xolken-tarvik/plugins/tarvik/bin/tarvik"
```

## Comandos internos

Los hooks del plugin llaman a `tarvik hook session-start`, `tarvik hook stop` y `tarvik hook refresh`. No hace falta ejecutarlos a mano.
