# Skills y MCP

## Skills

No hace falta invocarlas por nombre. El agente las elige por lo que dices, en español, inglés o portugués, y responde en el idioma en que le hablas:

| Skill | Cuándo se activa | Qué hace |
|---|---|---|
| `tarvik-capture` | «recuerda que…», «guarda esto», «anota», «no olvides», o por iniciativa propia después de resolver algo no trivial | Busca si ya existe algo equivalente, escribe una nota atómica y la propone en el destino de captura de la carpeta. |
| `tarvik-rule` | «de ahora en adelante…», «siempre…», «nunca…», «quita la regla…» | Compara con las reglas vigentes, muestra el diff, espera tu sí y propone la regla. La aprueba una persona en la Cola. |
| `tarvik-ingest` | «documenta esto», «ingesta estos archivos», «saca conocimiento de este PDF» | Sube el original como fuente y propone una nota por idea, cada una con la sección del original de la que sale. |
| `tarvik-promote` | «esto sirve para otros proyectos», «hazlo global», «compártelo con el equipo» | Lleva un registro a un corpus ancestro, o una nota personal a la organización, siempre como propuesta. |
| `tarvik-recall` | «¿qué sabemos de…?», «¿cómo resolvimos…?», «busca en mis notas», y antes de decidir algo que pudo resolverse en otro proyecto | Busca en todas las fuentes de la carpeta y responde citando cada registro, distinguiendo lo vigente de lo provisional. |
| `tarvik-status` | «¿cómo está la memoria?», «estado de Tarvik», o cuando el arranque avisa que falta algo | Corre `tarvik doctor` y `tarvik status`, y recomienda hasta tres acciones. |

Reglas comunes a todas:

- **Nunca escriben vigente.** Todo entra como propuesta.
- **Respetan las exclusiones** de contenido de la organización y las tuyas.
- **No guardan secretos.**

## MCP

El plugin registra el servidor `tarvik` (HTTP, `https://api.tarvik.co/mcp`). Claude Code lo autoriza con OAuth la primera vez; si no te lo pide, usa `/mcp`.

| Herramienta | Qué hace |
|---|---|
| `tarvik_session` | El paquete de sesión de un corpus: las reglas vigentes completas y su ficha. |
| `tarvik_context` | Un paquete de contexto para una pregunta o una tarea. |
| `tarvik_search` | Busca registros en un tenant y un corpus. |
| `tarvik_propose` | Propone un registro nuevo o una versión nueva. Nunca escribe vigente. |
| `tarvik_proposal_status` | El estado de una propuesta: en la Cola, aprobada o rechazada. |
| `tarvik_health` | La salud de un corpus: la Cola, los provisionales, las contradicciones y los enlaces rotos. |

Cada llamada lleva el tenant. Tarvik verifica tu membresía y tu rol en cada petición, y los tenants están aislados entre sí.
