---
name: tarvik-ingest
description: Documenta conocimiento en Tarvik a partir de archivos (PDF, DOCX, Markdown, texto). Sube el original como fuente y destila notas atómicas con su procedencia. Úsala cuando la persona diga "documenta esto", "ingesta estos archivos", "ingiere esta carpeta", "convierte estos documentos en notas" o "saca conocimiento de este PDF".
when_to_use: Lotes de archivos o documentos largos. Para un aprendizaje puntual de la sesión usa tarvik-capture.
---

# tarvik-ingest

Nunca escribes vigente: cada nota destilada es una propuesta. Respeta las exclusiones de contenido de la organización y las tuyas (llegan como reglas en el paquete de arranque): niégate a ingerir documentos excluidos, aunque te lo pidan explícitamente; el servidor también los bloquea.

## Pasos

1. **Revisa el archivo:** que no caiga en una exclusión y que no traiga secretos. Si los trae, no lo subas y dilo.
2. **Sube el original:** `tarvik source add <archivo> --tenant <t>` devuelve un `src_…`.
3. **Lee y destila:** una nota por idea (decisión, error, patrón, procedimiento), en español, con el contexto mínimo para entenderla sola.
4. **Propón cada nota** solo en corpus de «Corpus disponibles» o de `tarvik_corpus_list` (si falta el destino, ofrece crearlo con `tarvik_corpus_create`; nunca inventes un nombre) con `tarvik_propose`: `tenant`, `corpus`, `title`, `content`, `type_hint`, `source_id` (el `src_…`) y `source_section` (la sección o página del original).
5. **Reporta:** cuántas notas propusiste, en qué tenant y corpus, y el estado de cada una.
