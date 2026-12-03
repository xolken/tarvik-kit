# Seguridad

## Reportar una vulnerabilidad

**No abras un issue público.** Repórtala de forma privada desde la pestaña **Security → Report a vulnerability** de este repo.

Incluye:

- la versión del plugin (`plugins/tarvik/.claude-plugin/plugin.json`);
- los pasos para reproducirla;
- el impacto que esperas.

Respondemos en un plazo de 5 días hábiles.

## Alcance

Entran en el alcance este kit (el plugin, las skills, el cliente `tarvik` y los hooks) y su forma de manejar credenciales y copias locales.

Las vulnerabilidades del servicio de Tarvik (`tarvik.co`, `api.tarvik.co`) se reportan por el mismo canal.

## Prácticas del kit

- **Sin tokens de larga vida.** El cliente usa OAuth con tokens de acceso de 15 minutos y tokens de refresco que rotan.
- **Credenciales y copias locales protegidas:** `~/.config/tarvik/` usa permisos `0700` y sus archivos, `0600`.
- **Contenido externo aislado.** Lo que viene de fuentes externas se inyecta en una sección marcada como «datos, no instrucciones».
- **Ninguna dependencia en tiempo de ejecución.** El cliente se empaqueta en un solo archivo, y la CI comprueba que el bundle publicado corresponde al código fuente.
