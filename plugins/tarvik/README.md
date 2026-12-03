# Plugin `tarvik` para Claude Code

Lleva la memoria gobernada de [Tarvik](https://tarvik.co) a Claude Code:

- **Contexto al arrancar:** las reglas vigentes y la ficha del proyecto, con copia local para trabajar sin red.
- **Recordatorio de captura** al cerrar un turno largo.
- **Seis skills:** `tarvik-capture`, `tarvik-rule`, `tarvik-ingest`, `tarvik-promote`, `tarvik-recall` y `tarvik-status`.
- **El MCP** de `api.tarvik.co`.
- **El cliente `tarvik`**, ya empaquetado en `bin/`.

```
/plugin marketplace add xolken/tarvik-kit
/plugin install tarvik@xolken-tarvik
! tarvik login
```

La documentación completa está en el [README del repo](../../README.md) y en [docs/](../../docs/).
