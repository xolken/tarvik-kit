---
name: tarvik-capture
description: Guarda un aprendizaje en Tarvik como propuesta atómica (saves a lesson to Tarvik; guarda um aprendizado no Tarvik). Úsala cuando la persona diga "recuerda", "recuerda que", "guarda esto", "anota", "no olvides", "toma nota", "documenta este aprendizaje"; "remember this", "save this", "note this down", "don't forget"; "lembre disso", "guarde isso", "anote", "não esqueça"; y por iniciativa propia después de resolver algo no trivial (un bug con causa no obvia, una decisión con alternativas, una configuración difícil de encontrar).
when_to_use: Hechos y aprendizajes. Si la frase dice cómo debe comportarse el agente ("de ahora en adelante", "siempre", "nunca"; "from now on", "always", "never"; "daqui em diante", "sempre"), usa tarvik-rule. Para documentos o archivos largos, usa tarvik-ingest.
---

# tarvik-capture

Nunca escribes vigente: propones. Lo descriptivo y los errores (`mistake`, `anti_pattern`) entran como **provisionales** cuando el tenant lo permite, y lo normativo espera a una persona en la Cola. Respeta las exclusiones de contenido de la organización y las tuyas (llegan como reglas en el paquete de arranque): nunca captures contenido excluido, aunque te lo pidan; el servidor también lo bloquea.

**Idioma.** Responde en el idioma en que la persona te habla. Escribe el contenido que propones en ese mismo idioma, salvo que sus reglas o la persona pidan otro; no traduzcas lo que cita literalmente.

## Pasos

1. **Dónde va.** Corre `tarvik project where`. Devuelve en JSON el destino de captura de la carpeta (`capture`) y el corpus personal (`personal`):
   - por defecto, la captura va a `capture`; en un repo de la organización, ese destino es la organización (por ejemplo `acme/portal`);
   - solo si la nota es claramente saber técnico general, que serviría igual en cualquier proyecto (un gotcha de Postgres, una herramienta), y `capture` no es el personal, pregunta en una línea si va a `personal`;
   - nunca muevas por tu cuenta algo de la organización al tenant personal ni al revés;
   - el corpus tiene que estar en «Corpus disponibles» (*Available corpora*, *Corpus disponíveis*) del paquete de arranque o en `tarvik_corpus_list`. Nunca inventes uno: si el que hace falta no existe, ofrece crearlo con `tarvik_corpus_create` (Owner o Admin) y espera a que la persona diga que sí.
2. **Consulta antes de escribir:** `tarvik_search` con el tema en ese tenant. Si ya existe algo equivalente, no dupliques: propone la versión nueva con el mismo título y di qué cambió.
3. **Escribe una nota atómica** en el idioma de la persona, con identificadores y código en inglés: título, contexto, qué pasó o qué se decidió, cómo se resuelve, y de dónde salió (sesión, PR, repo). Una idea por nota, sin secretos (guarda el patrón, nunca el valor).
4. **Propón** con `tarvik_propose`: `tenant`, `corpus`, `title`, `content` y `type_hint` (`lesson`, `mistake`, `pattern`, `playbook`, `note`, `decision`).
5. **Confirma en una línea:** «Propuse <título> en <tenant>/<corpus>: <estado>». Si quedó `queued`, consulta una vez `tarvik_proposal_status` antes de cerrar tu respuesta.
