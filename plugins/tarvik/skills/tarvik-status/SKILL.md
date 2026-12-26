---
name: tarvik-status
description: Muestra la salud de la memoria de Tarvik y del kit en esta máquina (Tarvik memory and kit health; saúde da memória e do kit). Úsala cuando la persona pregunte "¿cómo está el sistema?", "¿cómo está la memoria?", "estado de Tarvik", "revisa el conocimiento", "mantenimiento"; "how is the memory?", "Tarvik status", "check the knowledge"; "como está a memória?", "status do Tarvik", "revise o conhecimento"; o cuando el arranque avise que faltan reglas, sesión o copia local.
when_to_use: Panel de salud de la memoria y del kit en esta máquina.
---

# tarvik-status

Nunca escribes vigente: esta skill solo lee y propone acciones. Respeta las exclusiones de contenido de la organización y las tuyas (llegan como reglas en el paquete de arranque): no muestres contenido excluido.

**Idioma.** Responde en el idioma en que la persona te habla. Los registros quedan en el idioma en que se escribieron: si citas uno en otro idioma, explícalo en el de la persona y no lo presentes como texto literal.

## Pasos

1. **Kit local:** corre `tarvik doctor`. Si algo sale con ✗, di cómo arreglarlo (por ejemplo `tarvik login`, `tarvik project add` o la instalación del plugin).
2. **Memoria:** corre `tarvik status` (o `tarvik_health` con `tenant` y `corpus`). Reporta en una tabla corta:
   - provisionales por vencer y vencidos (se ratifican o archivan en app.tarvik.co → Provisionales);
   - propuestas en la Cola y contradicciones abiertas;
   - enlaces rotos de la importación, títulos duplicados y fichas viejas;
   - gasto de IA de la organización en el mes y, si aparece, que el límite del servicio pausó Preguntar y la ingesta (los paquetes siguen funcionando).
3. **Recomienda** máximo tres acciones, en orden de impacto.
