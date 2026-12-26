# @tarvik/cli

El cliente de [Tarvik](https://tarvik.co), la memoria gobernada para personas, equipos y sus agentes de IA: inicio de sesión, contexto al arrancar cada sesión, recordatorio de captura, skills y un puente stdio al MCP de Tarvik.

```
npm install -g @tarvik/cli
tarvik login
tarvik install codex      # o: tarvik install opencode
```

En Claude Code no hace falta: el [plugin](https://github.com/xolken/tarvik-kit) trae este mismo cliente.

Speaks English, Spanish and Portuguese: it follows the language of your Tarvik account, then your system’s (`TARVIK_LANG=en|es|pt` to set it). Docs: [docs.tarvik.co/en](https://docs.tarvik.co/en).

Guía: [Tarvik en otros agentes](https://github.com/xolken/tarvik-kit/blob/main/docs/otros-agentes.md). Licencia MIT.
