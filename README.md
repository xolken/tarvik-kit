# Kit de Tarvik

[![ci](https://github.com/xolken/tarvik-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/xolken/tarvik-kit/actions/workflows/ci.yml)
[![licencia MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![@tarvik/contract](https://img.shields.io/npm/v/@tarvik/contract?label=%40tarvik%2Fcontract)](https://www.npmjs.com/package/@tarvik/contract)

[Tarvik](https://tarvik.co) es la memoria gobernada para personas, equipos y sus agentes de IA: las reglas, las decisiones y lo aprendido viven en un solo lugar, con quién lo aprobó y desde cuándo rige. Este kit la lleva a Claude Code y, con el CLI de npm [`@tarvik/cli`](https://www.npmjs.com/package/@tarvik/cli), a Codex y OpenCode ([otros agentes](docs/otros-agentes.md)).

Con el plugin instalado, cada sesión de Claude Code:

- **arranca sabiendo** las reglas vigentes y la ficha del proyecto en el que estás, en un paquete sellado, con la organización primero y después lo tuyo;
- **funciona sin red**, con la última copia local;
- **captura lo que vale la pena**: el agente propone aprendizajes, reglas y documentos, y una persona los aprueba en Tarvik antes de que rijan;
- **consulta** la memoria por el MCP, citando cada registro;
- **te habla en tu idioma**: español, inglés o portugués ([cómo lo elige](docs/configuracion.md#idioma)).

## Empieza en 3 pasos

Requisitos: [Claude Code](https://claude.com/claude-code), Node.js 22 o superior y una cuenta con acceso a Tarvik (por ahora, solo por invitación: está en acceso anticipado).

1. Instala el plugin desde Claude Code:
   ```
   /plugin marketplace add xolken/tarvik-kit
   /plugin install tarvik@xolken-tarvik
   ```
2. Abre una sesión nueva e inicia sesión en Tarvik:
   ```
   ! tarvik login
   ```
   Abre el enlace que imprime, entra con tu cuenta y confirma el código.
3. Comprueba que todo está bien:
   ```
   ! tarvik doctor
   ```

Si el repo ya trae `.claude/tarvik.json`, la próxima sesión arranca con sus reglas. Si no, asócialo con `! tarvik project add --tenant <tenant> --corpus <corpus>`. Guía completa: [docs/instalacion.md](docs/instalacion.md).

## Qué trae

| Pieza | Qué hace |
|---|---|
| Hook `SessionStart` | Inyecta el paquete de contexto de cada fuente de la carpeta. Nunca bloquea el arranque: si Tarvik tarda más de 3 s, usa la copia local. |
| Hook `Stop` | Al cerrar un turno largo, le recuerda al agente que evalúe si hay algo que capturar: una vez y, después, como mucho cada 40 herramientas sin capturas. |
| 6 skills | `tarvik-capture`, `tarvik-rule`, `tarvik-ingest`, `tarvik-promote`, `tarvik-recall` y `tarvik-status`. |
| MCP `tarvik` | Las herramientas para leer y proponer en Tarvik (`https://api.tarvik.co/mcp`). |
| CLI `tarvik` | Inicio de sesión, mapa de proyectos, importación, exportación, diagnóstico, `tarvik mcp` (puente al MCP con tu sesión) y `tarvik install` para otros agentes. Viene empaquetado en el plugin, sin `npm install`, y también se publica como `@tarvik/cli`. |

Lo que dices y lo que hace cada skill: [docs/skills-y-mcp.md](docs/skills-y-mcp.md).

## Documentación

- [Instalación, actualización y desinstalación](docs/instalacion.md)
- [Tarvik en otros agentes: Codex, OpenCode y niveles de soporte](docs/otros-agentes.md)
- [Configuración: `.claude/tarvik.json`, el mapa de proyectos y QA](docs/configuracion.md)
- [Referencia del CLI `tarvik`](docs/comandos.md)
- [Skills y MCP](docs/skills-y-mcp.md)
- [Cómo funciona: arranque, copia local, recordatorio y datos que salen de tu máquina](docs/como-funciona.md)
- [Solución de problemas](docs/problemas.md)

La guía completa de Tarvik (conceptos, uso del panel y preguntas frecuentes) está en [docs.tarvik.co](https://docs.tarvik.co). ¿Dudas o acceso anticipado? Escribe a [hola@tarvik.co](mailto:hola@tarvik.co).

## Seguridad y privacidad

- El agente **nunca escribe vigente**: todo lo que captura entra como propuesta, y lo normativo espera la aprobación de una persona con autoridad.
- Las credenciales viven en `~/.config/tarvik/credentials.<env>.json` con permisos `0600`. El token de acceso dura 15 minutos y el de refresco rota en cada uso; la autorización caduca tras 30 días sin uso o 90 desde que la diste, y entonces `tarvik login` la renueva.
- Puedes revocar cada dispositivo o agente en **app.tarvik.co → Tu cuenta → Agentes y dispositivos**.
- El contenido que llega de fuentes externas se marca como no confiable dentro del paquete.

Para reportar una vulnerabilidad, mira [SECURITY.md](SECURITY.md).

## Desarrollo

```
npm ci
npm run check   # tipos, pruebas, bundle y que el bundle del plugin esté al día
```

Cómo está organizado el repo y cómo se publica una versión: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licencia

MIT © Xolken. Ver [LICENSE](LICENSE).
