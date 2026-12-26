---
name: tarvik-recall
description: Consulta la memoria de Tarvik y responde citando los registros (searches Tarvik's memory; consulta a memória do Tarvik). Úsala cuando la persona pregunte "¿qué sabemos de X?", "¿cómo resolvimos X?", "¿hay algo sobre…?", "busca en mis notas"; "what do we know about X?", "how did we solve X?", "search my notes"; "o que sabemos sobre X?", "como resolvemos X?", "busque nas minhas notas"; y antes de decidir algo que pudo resolverse en otro proyecto (una configuración, un error conocido, un patrón, una decisión previa).
when_to_use: Antes de decidir y cuando la persona pregunta por conocimiento guardado.
---

# tarvik-recall

Nunca escribes vigente: esta skill solo lee. Respeta las exclusiones de contenido de la organización y las tuyas (llegan como reglas en el paquete de arranque): no busques ni muestres contenido excluido.

**Idioma.** Responde en el idioma en que la persona te habla. Los registros quedan en el idioma en que se escribieron: si citas uno en otro idioma, explícalo en el de la persona y no lo presentes como texto literal.

## Pasos

1. **Dónde buscar:** `tarvik project where` dice qué tenants y corpus (`sources`) cubren la carpeta actual. Busca en todos ellos; la organización primero.
2. **Busca** con `tarvik_search` (`tenant`, `corpus`, `query` con las palabras de la pregunta). Si no aparece nada relevante, reformula una vez con sinónimos o el nombre del error.
3. **Responde citando** cada afirmación con su `record_id` (o su `ref`, si tiene). Distingue:
   - lo vigente (normativo, negativo y de soporte);
   - lo provisional (dilo: «provisional, sin ratificar»);
   - lo omitido por reemplazado o derogado (no lo uses como vigente).
4. Si la organización y lo personal chocan, gana la organización; lo personal solo agrega exigencias.
5. Si no hay respaldo, dilo. No inventes y ofrece capturarlo con tarvik-capture cuando se resuelva.
