# Solución de problemas

Empieza siempre con `! tarvik doctor`. Esto es lo que significa cada aviso, como sale en español; en inglés y portugués dice lo mismo ([idioma del kit](configuracion.md#idioma)).

| Aviso o síntoma | Causa | Qué hacer |
|---|---|---|
| `✗ sesión de prod (sin sesión…)` | No hay credenciales, o están dañadas. | `! tarvik login` |
| `✗ sesión de prod (autorización vencida…)` o «La autorización de Tarvik venció» | La autorización caduca tras 30 días sin uso o 90 desde que la diste, o la revocaron (tú o tu organización). | `! tarvik login` para volver a autorizar. |
| «Tu organización <x> cerró tus sesiones» | Esa organización cerró tus sesiones. Tus otras organizaciones siguen funcionando. | Entra otra vez a la app y `! tarvik login`. |
| «Tu organización <x> exige verificación en dos pasos» | Esa organización exige la verificación en dos pasos y este equipo se autorizó sin verificar (`mfa_required`). Tus otras organizaciones siguen funcionando. | Entra a la app: si no tienes la verificación, actívala en Tu cuenta › Seguridad; si la tienes, verifica (passkey o código). Después `! tarvik login`. |
| «La autorización de este equipo venció en tu organización <x>» | Esa organización fijó una duración más corta para las autorizaciones de agentes y la de este equipo ya pasó (`authorization_expired`). | `! tarvik login` |
| «No eres miembro de la organización <x>» | El tenant que indicaste (o el del proyecto) no es uno de los tuyos. | Corrige el tenant o pide una invitación. |
| «Tu cuenta no pertenece a ninguna organización de Tarvik» | Tu cuenta no tiene ninguna organización. | Pide una invitación o entra a la app. |
| «Perteneces a varias organizaciones» | El comando no dijo cuál. | Repítelo con `--tenant <t>`. |
| «Esta acción es solo para personas y Tarvik recibió una llave de API» | La llamada llegó con una llave `tvk_`, no con tu sesión. | `! tarvik login` |
| «<acción>: <código> · <detalle>» o «Tarvik respondió: <código> · <detalle>» | Tarvik rechazó la llamada sin un motivo que el kit conozca, o falló. El detalle es el del servidor. | Repite; si sigue, avísale a quien administre Tarvik con ese texto. |
| «Mapa guardado en este equipo, pero no en tu cuenta. …» | Tu cuenta rechazó el mapa; el resto del aviso dice por qué. | Resuelve el motivo y corre `! tarvik project sync`. |
| `✗ sesión de prod (sin red…)` | Hay credenciales, pero no hubo red para renovar el token. | Revisa la conexión y repite. |
| `✗ sesión de prod (Tarvik respondió con un error al renovar…)` | Tarvik está ocupado o falló al renovar el token. La autorización sigue siendo válida. | Repite en un momento. |
| `✗ mapa de proyectos` | No existe `~/.config/tarvik/projects.json`, o está mal formado. | `! tarvik project add …`. Si la carpeta ya trae `.claude/tarvik.json`, no lo necesitas. |
| `✗ MCP alcanzable` | No hay red, o hay un proxy que bloquea `api.tarvik.co`. | Revisa la conexión. El arranque sigue funcionando con la copia local. |
| «Carpeta sin proyecto en Tarvik» | La carpeta no está en el mapa ni tiene `.claude/tarvik.json`. | `! tarvik project add --tenant <t> --corpus <c>` |
| «no dice de qué tenant es; nombra el tenant…» | `.claude/tarvik.json` no trae `tenant` y perteneces a varios. | Agrega `"tenant"` al archivo del repo, o asocia la carpeta en el mapa. |
| «el corpus de .claude/tarvik.json no es válido» | El corpus no es un slug (minúsculas, números y guiones). | Corrige el archivo. |
| «no hay sesión ni copia local del corpus…» | Primera vez en esa fuente, y sin sesión. | `! tarvik login` y abre una sesión nueva. |
| «Sin conexión con Tarvik: copia del …» | Tarvik no respondió en 3 s o no hubo red. Si Tarvik respondió con un error, el arranque lo dice con su motivo y usa la copia igual. | Nada: es la copia local. La próxima sesión la renueva. |
| «Las reglas vigentes no caben en el presupuesto…» | Hay tantas reglas que no queda espacio para las fichas. | Pide en tu organización que consoliden reglas. |
| No aparece el contexto al arrancar | El plugin no está instalado o la sesión es anterior a la instalación. | `/plugin` para revisar, y reinicia la sesión. |
| `tarvik: command not found` en la terminal | El plugin solo lo pone en el `PATH` de Claude Code. | Usa `!` dentro de Claude Code, o el alias de [comandos.md](comandos.md#el-comando-tarvik-fuera-de-claude-code). |
| Las herramientas `tarvik_*` dicen «needs you to sign in again» | El servidor de autorización del MCP pasó de `tarvik.co` a `app.tarvik.co` (diciembre de 2026). Claude Code guarda el anterior y no acepta el emisor nuevo. Pasa una sola vez por máquina. | `/mcp` → `tarvik` → autentícate. `tarvik login` del kit no se ve afectado. |
| El agente insiste en capturar | Es el recordatorio del hook `Stop`: sale una vez y, después, como mucho cada 40 herramientas sin capturas. | `TARVIK_CAPTURE_REMINDER=0` |

Si nada de esto lo resuelve, abre un issue en [xolken/tarvik-kit](https://github.com/xolken/tarvik-kit/issues) con la salida de `tarvik doctor`, **sin** tus credenciales ni el contenido de tus paquetes.
