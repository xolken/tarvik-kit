# Instalación

## Requisitos

- **Claude Code**, con soporte de plugins.
- **Node.js 22 o superior** en el `PATH`. El cliente `tarvik` es un solo archivo JavaScript dentro del plugin y no necesita `npm install`.
- **Una cuenta con acceso a Tarvik.** Tarvik está en acceso anticipado: por ahora solo entran las personas y los equipos invitados, con su cuenta de Google. Para la memoria de tu organización, alguien de ella tiene que invitarte. Si aún no tienes acceso, pídeselo a quien administra tu organización.

## 1. Instala el plugin

Desde Claude Code:

```
/plugin marketplace add xolken/tarvik-kit
/plugin install tarvik@xolken-tarvik
```

`xolken-tarvik` es el nombre del marketplace y `tarvik` el del plugin. Reinicia la sesión para que carguen los hooks, las skills y el MCP.

## 2. Inicia sesión

En una sesión nueva:

```
! tarvik login
```

El cliente usa el flujo de dispositivo de OAuth (RFC 8628). Imprime un enlace y un código: ábrelo, entra con tu cuenta y confirma que el código coincide. Al terminar dice «Listo: sesión de Tarvik abierta.» y guarda las credenciales en `~/.config/tarvik/credentials.prod.json`.

El MCP se autoriza aparte, desde Claude Code. La primera vez que el agente lo use, Claude Code te pide autorizarlo; si no lo hace, abre `/mcp`, elige `tarvik` y autentícalo.

> El `!` ejecuta el comando dentro de la sesión de Claude Code, donde el plugin deja `tarvik` en el `PATH`. Para usarlo en una terminal normal, consulta «El comando `tarvik` fuera de Claude Code» en [comandos.md](comandos.md#el-comando-tarvik-fuera-de-claude-code).

## 3. Asocia tus carpetas

Tarvik decide qué memoria cargar según la carpeta en la que abres Claude Code:

- **Repos que ya traen `.claude/tarvik.json`:** no hay que hacer nada.
- **Cualquier otra carpeta:** ejecuta, dentro de ella:
  ```
  ! tarvik project add --tenant <tenant> --corpus <corpus>
  ```
- **Fuera de cualquier proyecto**, para cargar tu memoria personal:
  ```
  ! tarvik project add --tenant <tenant> --corpus <corpus> --default <tu-slug>/personal
  ```

El *tenant* es la organización (o tu espacio personal) y el *corpus* es el proyecto dentro de ella. Los encuentras en app.tarvik.co. Detalles en [configuracion.md](configuracion.md).

## 4. Comprueba

```
! tarvik doctor
✓ sesión de prod
✓ mapa de proyectos (~/.config/tarvik/projects.json)
✓ MCP alcanzable (https://api.tarvik.co/mcp)
```

Abre una sesión nueva en un repo asociado: el contexto que inyecta el arranque empieza con `# Contexto de Tarvik`.

## Actualizar

```
/plugin marketplace update xolken-tarvik
```

Después reinicia la sesión. Cada versión es un tag `vX.Y.Z` del repo.

## Desinstalar

```
! tarvik logout                  # revoca la sesión en Tarvik y borra las credenciales locales
/plugin uninstall tarvik@xolken-tarvik
```

Si además quieres borrar la configuración, el mapa de proyectos y la copia local, elimina `~/.config/tarvik/`. También puedes revocar el dispositivo desde **app.tarvik.co → Tu cuenta → Agentes y dispositivos**.
