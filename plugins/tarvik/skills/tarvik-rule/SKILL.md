---
name: tarvik-rule
description: Crea, cambia o deroga una regla permanente del agente en Tarvik, con detección de conflictos y diff (creates or changes a standing rule; cria ou muda uma regra permanente). Úsala cuando la persona diga "de ahora en adelante…", "a partir de hoy…", "siempre…", "nunca…", "en todos los proyectos…", "en este proyecto siempre…", "quita la regla…", "cambia la regla…"; "from now on…", "always…", "never…", "in every project…", "remove the rule…"; "daqui em diante…", "sempre…", "em todos os projetos…", "remova a regra…".
when_to_use: Instrucciones sobre cómo debe actuar el agente. Si la frase describe un hecho o un aprendizaje, usa tarvik-capture.
---

# tarvik-rule

Nunca escribes vigente: una regla es normativa y siempre espera la aprobación de una persona, con su autoridad, en la Cola de Tarvik. Respeta las exclusiones de contenido de la organización y las tuyas (llegan como reglas en el paquete de arranque): nunca guardes reglas sobre contenido excluido.

**Idioma.** Responde en el idioma en que la persona te habla. Escribe el contenido que propones en ese mismo idioma, salvo que sus reglas o la persona pidan otro; no traduzcas lo que cita literalmente.

## Pasos

1. **Alcance:** ¿la regla es de la organización (todo su equipo y sus agentes) o personal (tu forma de trabajar)? Si es de la organización, va a su corpus raíz o al del proyecto. Si es personal, va al corpus `personal`. Si dudas, pregunta. Usa solo corpus de «Corpus disponibles» (*Available corpora*, *Corpus disponíveis*) o de `tarvik_corpus_list`; nunca inventes uno.
2. **Conflictos:** `tarvik_session` del corpus destino trae las reglas vigentes completas. Busca la que cubre el mismo tema y compárala:
   - si la nueva la reemplaza, muestra el diff línea a línea (quita, agrega) y propón la versión completa nueva con el mismo título;
   - si choca con una regla de la organización desde lo personal, avisa: gana la organización, y lo personal solo puede agregar exigencias.
3. **Confirmación:** muestra a la persona la regla final y el diff, y espera su sí antes de proponer.
4. **Propón** con `tarvik_propose` (`type_hint: rule`, título igual al de la regla que reemplaza, y el texto en el idioma de esa regla). Para derogar sin reemplazo, propone una nota que lo explique y di que la derogación la ejecuta un owner con `records:repeal`.
5. **Enlace a la Cola:** «Queda por aprobar en https://app.tarvik.co/aprobacion/<proposal_id>».
