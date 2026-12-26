---
name: tarvik-promote
description: Lleva un registro de un proyecto a un corpus ancestro, o comparte una nota personal con la organización (promotes or shares a Tarvik record; promove ou compartilha um registro). Úsala cuando la persona diga "esto sirve para otros proyectos", "hazlo global", "promueve esta nota", "súbelo a la empresa", "compártelo con el equipo"; "this is useful for other projects", "make it global", "promote this note", "share it with the team"; "isto serve para outros projetos", "torne global", "promova esta nota", "compartilhe com a equipe".
when_to_use: Conocimiento, no reglas de comportamiento (para eso, tarvik-rule).
---

# tarvik-promote

Nunca escribes vigente: promover es proponer de nuevo en el destino, y lo decide una persona. Respeta las exclusiones de contenido de la organización y las tuyas (llegan como reglas en el paquete de arranque): nunca promuevas contenido excluido.

**Idioma.** Responde en el idioma en que la persona te habla. Escribe el contenido que propones en ese mismo idioma, salvo que sus reglas o la persona pidan otro; no traduzcas lo que cita literalmente.

## Pasos

1. **Encuentra el registro** con `tarvik_search` y confirma con la persona cuál es (título y `record_id`).
2. **Dentro del mismo tenant** (de `portal` a `acme`, por ejemplo): propón el mismo contenido en el corpus ancestro con `tarvik_propose`, citando el registro original en el texto. Un owner puede moverlo con la arista `promoted_from` usando `records:promote`.
3. **De lo personal a la organización:** propón una copia en el tenant de la organización con `tarvik_propose` y `origin_ref: tarvik:<tenant personal>:<record_id>`. Los tenants están aislados, así que no se crea arista entre ellos.
4. **Confirma en una línea:** qué se propuso, dónde y en qué estado quedó.
