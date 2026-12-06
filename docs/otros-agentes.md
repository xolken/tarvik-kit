# Tarvik en otros agentes

El plugin de Claude Code es una forma de usar Tarvik. Para los demás agentes de código, el mismo cliente se instala desde npm como `@tarvik/cli`, y un comando deja configurado cada agente.

## Niveles de soporte

| Agente | Nivel | Contexto al arrancar | Recordatorio de captura | Skills | MCP |
|---|---|---|---|---|---|
| Claude Code | Completo | Hook `SessionStart` | Hook `Stop` | Sí | Sí |
| Codex CLI | Completo, por confirmar en una sesión real | Hook `SessionStart` | Hook `Stop` | `~/.agents/skills` | `tarvik mcp` |
| OpenCode | Completo, por confirmar en una sesión real | Plugin | Plugin: al quedar inactiva la sesión | `~/.agents/skills` | `tarvik mcp` |
| Antigravity CLI (antes Gemini CLI) | Por verificar | | | | |
| Copilot CLI y Cursor | Después | | | | |
| claude.ai, ChatGPT y otros clientes de solo MCP | Solo MCP | Las `instructions` del servidor | No | No | Conector remoto |

«Por confirmar» significa que la configuración está probada en el CI y en los CLI de cada agente, pero aún falta una sesión real con su modelo.

## 1. Instala el cliente

Requisito: Node.js 22 o superior.

```
npm install -g @tarvik/cli
tarvik login
```

Instálalo de forma global y no con `npx`: el arranque de cada sesión tiene un límite de 3 s y la primera descarga de `npx` puede pasarse.

## 2. Configura tu agente

```
tarvik install codex
tarvik install opencode
```

Cada uno:

- copia las skills de Tarvik a `~/.agents/skills`, que Codex y OpenCode leen;
- registra el MCP `tarvik` como `tarvik mcp`, un puente local que usa tu sesión del CLI, para que inicies sesión una sola vez;
- en **Codex**, agrega los hooks de arranque y de cierre a `~/.codex/hooks.json`. Codex no ejecuta un hook nuevo hasta que lo apruebas: abre Codex y apruébalos con `/hooks`;
- en **OpenCode**, escribe el plugin `~/.config/opencode/plugins/tarvik/index.js`, que agrega el contexto al prompt de sistema y recuerda capturar cuando la sesión queda inactiva tras un tramo largo de trabajo. Si ya tenías un MCP llamado `tarvik`, lo deja como está.

Volver a correr `tarvik install` reemplaza lo que escribió Tarvik y conserva lo demás.

## 3. Asocia tus carpetas

Igual que en Claude Code: `tarvik project add --tenant <tenant> --corpus <corpus>` dentro de la carpeta, o un `.claude/tarvik.json` en el repo. Ver [configuracion.md](configuracion.md).

## Actualizar

```
npm install -g @tarvik/cli@latest
tarvik install codex     # o opencode
```

## Diferencias con Claude Code

- **OpenCode** no puede detener el cierre de un turno: el recordatorio llega como un mensaje nuevo cuando la sesión queda inactiva.
- **Codex y OpenCode** usan `tarvik mcp` en lugar de autorizar el MCP por OAuth en el propio agente. Si prefieres el conector remoto, registra `https://api.tarvik.co/mcp` en el agente y autorízalo allí.
