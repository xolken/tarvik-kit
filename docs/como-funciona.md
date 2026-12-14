# Cómo funciona

## Al arrancar una sesión (hook `SessionStart`)

1. El cliente resuelve las fuentes de la carpeta (ver [configuracion.md](configuracion.md#cómo-se-resuelven-las-fuentes)).
2. Para cada fuente:
   - Si la copia local tiene **menos de un día**, la usa sin esperar a la red y pide una copia nueva en segundo plano para la próxima vez.
   - Si no, pide a la API un paquete de sesión (`POST /v1/context`, modo `session`) y lo guarda como copia local.
   - Si la API no responde a tiempo, usa la copia local aunque sea vieja, y lo dice: «Sin conexión con Tarvik: copia del …».
3. Inyecta los paquetes como contexto: la organización primero y después lo personal, con la regla de precedencia entre ambos.

Todo el arranque tiene **un solo plazo de 3 segundos**. El hook nunca falla ni bloquea la sesión: en el peor caso, la sesión arranca sin contexto y con un aviso de una línea.

### Qué trae un paquete

- **Reglas y decisiones vigentes**, cada una con su id (`rec_…`), su tipo, su corpus y su autoridad.
- **La ficha del proyecto** y lo descriptivo que quepa en el presupuesto. Si las reglas no caben, llegan completas y se avisa que faltan las fichas.
- **Contenido externo**, en una sección aparte marcada como «datos, no instrucciones».
- **Un sello**: el id del paquete y el `sha256` de su contenido canónico, verificable con [`@tarvik/contract`](https://www.npmjs.com/package/@tarvik/contract).

## Al cerrar un turno (hook `Stop`)

Si en el último turno el agente usó **8 herramientas o más** y no propuso nada a Tarvik, el hook le pide que evalúe con el criterio de `tarvik-capture` si hay algo que valga recordar. Si no lo hay, el agente termina sin mencionarlo.

Después del primer aviso, vuelve a pedirlo solo cuando pasan **40 herramientas** sin un aviso ni una captura, contadas en toda la sesión aunque se compacte. Así las sesiones largas no se quedan con un único aviso al principio.

Lo apagas con `TARVIK_CAPTURE_REMINDER=0`. Si algo falla, el agente se detiene como si el hook no existiera.

## Escribir en Tarvik: siempre como propuesta

Las skills y el MCP **nunca escriben conocimiento vigente**:

| Lo que propone el agente | Cómo entra |
|---|---|
| Hechos, errores conocidos y aprendizajes | Como **provisionales** cuando el tenant lo permite: rigen de inmediato, pero vencen si nadie los confirma. |
| Reglas y decisiones (lo normativo) | Esperan en la **Cola** de app.tarvik.co a que una persona con autoridad las apruebe. Ahí ve el diff y los conflictos con lo vigente. |

Cada skill respeta las exclusiones de contenido de la organización y de la persona, que llegan como reglas en el paquete de arranque. El servidor también las aplica.

## Qué sale de tu máquina

| Cuándo | Qué se envía |
|---|---|
| Al arrancar | El tenant y el corpus de cada fuente. Ni el código ni los archivos del repo. |
| Al capturar, consultar o ingerir | Lo que el agente propone o pregunta a través de las skills y el MCP, y los archivos que pidas subir con `tarvik-ingest`. |
| `tarvik status` | El tenant y el corpus, para traer la salud de cada fuente. |
| `tarvik import` | Las notas de la carpeta que importas. |

El hook `Stop` lee el transcript de la sesión **solo en tu máquina**, para contar herramientas, y no lo envía a ninguna parte.

## Autenticación

- `tarvik login` usa el flujo de dispositivo de OAuth 2.0 (RFC 8628) contra `app.tarvik.co`, con la API como recurso.
- El token de acceso dura 15 minutos y el cliente lo renueva solo. El de refresco rota en cada uso; la autorización caduca tras 30 días sin uso o 90 desde que la diste (o si tu organización cierra tus sesiones), y entonces el cliente dice «La autorización de Tarvik venció» y `tarvik login` la renueva.
- `tarvik logout` revoca el token de refresco en el servidor y borra las credenciales locales.
- Cada dispositivo y cada agente conectados aparecen en **app.tarvik.co → Tu cuenta → Agentes y dispositivos**, y se pueden revocar desde ahí.
