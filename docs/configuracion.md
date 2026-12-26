# Configuración

Tarvik decide qué memoria cargar según la carpeta en la que abres Claude Code. Combina dos fuentes: el archivo del repo y tu mapa de proyectos.

## Conceptos

- **Tenant:** una organización, o tu espacio personal. Tu espacio personal usa el slug de tu correo.
- **Corpus:** un proyecto o área dentro del tenant. Un corpus puede heredar de otro: el de un producto hereda el de la organización.
- **Fuente:** un par `tenant/corpus`. Al arrancar, cada fuente aporta un paquete sellado de contexto.

Los slugs usan minúsculas, números y guiones (`^[a-z0-9][a-z0-9-]{0,62}$`).

## `.claude/tarvik.json`: la configuración del repo

Es un archivo versionado en el repo, así que todo el equipo arranca igual:

```json
{ "tenant": "acme", "corpus": "portal" }
```

| Campo | Obligatorio | Qué es |
|---|---|---|
| `corpus` | sí | El corpus del repo. |
| `tenant` | recomendado | El tenant del corpus. Si falta, se toma del mapa, y si el mapa tampoco lo tiene, de tu única membresía. |
| `env` | no | `"qa"` para que este repo use el entorno de QA. |

El cliente busca el archivo desde la carpeta actual hacia arriba hasta la raíz del repo. Si el corpus no es un slug válido, el arranque lo avisa y no inyecta nada.

## `~/.config/tarvik/projects.json`: tu mapa de proyectos

Es personal, de tu máquina. Lo escribe `tarvik project add` y lo puedes editar a mano:

```json
{
  "env": "prod",
  "default": [{ "tenant": "ana", "corpus": "personal" }],
  "paths": [
    {
      "prefix": "~/Projects/portal",
      "sources": [{ "tenant": "acme", "corpus": "portal" }, { "tenant": "ana", "corpus": "personal" }],
      "capture": { "tenant": "acme", "corpus": "portal" },
      "remote": "github.com/acme/portal"
    }
  ]
}
```

| Campo | Qué es |
|---|---|
| `env` | El entorno por defecto (`prod` o `qa`). |
| `default` | Las fuentes de las carpetas que no están en el mapa. La primera indica cuál es tu tenant personal. |
| `paths[].prefix` | La carpeta. Acepta `~`, y cubre también sus subcarpetas. |
| `paths[].sources` | Lo que se carga en esa carpeta. |
| `paths[].capture` | Adónde van las capturas del agente. Es opcional. |
| `paths[].remote` | El repositorio de la carpeta, sin usuario ni token. Lo escribe `tarvik project add` cuando la carpeta es la raíz de un repositorio git (no una subcarpeta), y sirve para encontrar el proyecto en otro equipo aunque esté en otra ruta. |

Si el archivo está mal formado, se trata como si no existiera: el arranque nunca se rompe por él.

### Copia en tu cuenta

El mapa también se guarda en tu cuenta de Tarvik, para que otro equipo lo recupere:

- `tarvik project add` y `tarvik project remove` lo suben después de cada cambio. Sin sesión o sin red, el cambio queda solo en este equipo. Si tu cuenta lo rechaza, el aviso dice por qué.
- En un equipo sin mapa, el arranque lo trae de tu cuenta (como mucho una vez al día si tu cuenta no tiene uno).
- `tarvik project sync` trae el de tu cuenta y **reemplaza** el de este equipo; si tu cuenta no tiene mapa, sube el de este equipo.
- Si otro equipo lo cambió después de tu última sincronización, el cambio local no se sube: corre `tarvik project sync` y repítelo.

Si editas el archivo a mano, el cambio se sube con el siguiente `tarvik project add` o `remove`.

## Cómo se resuelven las fuentes

1. Se toma la entrada del mapa con el prefijo **más largo** que contenga la carpeta.
   Si ninguna la contiene y la carpeta está en un repositorio git, se toma la primera entrada con ese mismo `remote`.
2. Las fuentes son la del `.claude/tarvik.json` del repo más las de esa entrada, sin repetir.
3. Si no hay archivo ni entrada, se usa `default`, y el arranque sugiere `tarvik project add`.
4. Las fuentes de la organización van **antes** que las personales. Si una regla de la organización choca con una personal, gana la de la organización: las personales solo pueden agregar exigencias.
5. **Capturas:** van a `capture` si la carpeta lo define; si no, a la primera fuente que no sea personal; y si no hay ninguna, a la personal.

`tarvik project where` muestra el resultado para la carpeta actual.

## Cambiar de equipo

Casi todo lo que usa Tarvik vive en tu cuenta, no en tu equipo. Al pasar a otro equipo:

| Qué | Dónde vive | En el equipo nuevo |
|---|---|---|
| Reglas, decisiones, fichas y aprendizajes | En Tarvik | Llegan en el primer arranque. |
| Tu mapa de proyectos | En tu cuenta (copia en `projects.json`) | El arranque lo trae solo. |
| Tu sesión (`credentials.<entorno>.json`) | En el equipo | Abres sesión otra vez. |
| La copia para arrancar sin red (`cache/`) | En el equipo | Se regenera sola. |

Pasos:

1. Instala el kit.
2. Corre `! tarvik login`.
3. Abre Claude Code en uno de tus proyectos: el arranque trae tu mapa y las reglas del proyecto.

**Tus repositorios pueden estar en otra ruta.** Cuando asocias una carpeta que es un repositorio git, el mapa guarda también su repositorio (`"remote": "github.com/acme/portal"`). Si en el equipo nuevo el repositorio está en otra ruta, el arranque lo reconoce por el repositorio y carga sus fuentes igual. Solo se guarda en la entrada de la raíz del repositorio: en un monorepo, las entradas de sus subcarpetas no lo llevan.

Las entradas que asociaste antes se completan solas la próxima vez que abras ese proyecto en el equipo viejo con el kit actualizado, siempre que ese equipo ya haya sincronizado el mapa con tu cuenta. Si no, corre `! tarvik project sync` una vez. Si tu cuenta no acepta el cambio, por ejemplo sin red, se reintenta en el siguiente arranque.

Detalles:
- Actualiza el kit en todos tus equipos: una versión anterior a la 1.11.0 que guarde el mapa borra los repositorios.
- Si clonas con un alias de ssh propio (`github-trabajo:acme/portal`), el repositorio no coincide con el de un equipo que clona por https. Usa la misma URL en los dos.

## Entornos: producción y QA

| Entorno | App (login y panel) | API y MCP |
|---|---|---|
| `prod` | `https://app.tarvik.co` | `https://api.tarvik.co` |
| `qa` | `https://qa.app.tarvik.co` | `https://qa.api.tarvik.co` |

Desde la versión 1.6.0 el kit inicia sesión en `app.tarvik.co`. Las sesiones que abriste antes contra `tarvik.co` siguen sirviendo: no hace falta volver a correr `tarvik login`.

Para usar QA:

- **En un repo:** pon `"env": "qa"` en `.claude/tarvik.json`.
- **En toda la máquina:** pon `"env": "qa"` en el mapa.
- **En un comando:** `--env qa`, por ejemplo `tarvik login --env qa`. Cada entorno tiene su propia sesión.

El MCP del plugin apunta a producción. Para QA, agrega en tu configuración de Claude Code un servidor MCP HTTP con `https://qa.api.tarvik.co/mcp`.

## Variables de entorno

| Variable | Efecto |
|---|---|
| `TARVIK_CAPTURE_REMINDER=0` | Apaga el recordatorio de captura del hook `Stop`. Puedes ponerla en `env` de `~/.claude/settings.json`. |
| `TARVIK_LANG=es` | Fija el idioma del kit: `es`, `en` o `pt`. |

## Idioma

El comando `tarvik`, los avisos del arranque y el recordatorio de captura salen en español, inglés o portugués. El kit usa el primero que encuentre:

1. `TARVIK_LANG`.
2. El idioma que elegiste en la app. Se lee al iniciar sesión y en segundo plano, y se guarda en `locale.<env>.json`: un cambio en la app se ve en las sesiones siguientes.
3. El idioma de tu sistema (`LC_ALL`, `LC_MESSAGES`, `LANG`).
4. Inglés.

Las reglas y las notas llegan en el idioma en que se escribieron. Los comandos, sus opciones y los campos de `--json` no cambian; de un error en `--json`, solo su `message` sale en tu idioma. En OpenCode, el recordatorio queda en el idioma que tenías al instalar: repite `tarvik install opencode` para cambiarlo.

## Archivos locales

Todo vive en `~/.config/tarvik/`, con permisos `0700` para la carpeta y `0600` para los archivos:

| Archivo | Contenido |
|---|---|
| `credentials.<env>.json` | Los tokens de la sesión de ese entorno. |
| `locale.<env>.json` | El idioma de tu cuenta, para no consultarlo en cada arranque. |
| `projects.json` | Tu mapa de proyectos. |
| `projects.sync.<env>.json` | La versión del mapa de tu cuenta que vio este equipo y cuándo la consultó. |
| `cache/<env>/<tenant>/<corpus>.json` | La última copia del paquete de cada fuente, para arrancar sin red. |
| `cache/<env>/health.json` | Los totales de `tarvik status` que muestra `tarvik statusline`. |
| `reminders/<sesión>` | La marca de que ya se recordó capturar en esa sesión. Se borra a los 7 días. |
