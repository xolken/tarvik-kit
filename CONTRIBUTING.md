# Contribuir

## Estructura

```
.claude-plugin/marketplace.json   el marketplace xolken-tarvik
plugins/tarvik/                   el plugin que instala Claude Code
  .claude-plugin/plugin.json      nombre y versión
  hooks/hooks.json                SessionStart y Stop
  .mcp.json                       el servidor MCP
  skills/<skill>/SKILL.md         las seis skills
  bin/tarvik, bin/tarvik.mjs      el cliente empaquetado (generado)
client/                           el código del cliente (TypeScript)
docs/                             la documentación de uso
```

## Desarrollo

Requiere Node 24.

```
npm ci
npm run typecheck
npm test
npm run bundle   # reescribe plugins/tarvik/bin/tarvik.mjs
npm run check    # todo lo anterior y que el bundle esté al día
```

**Reglas para un cambio:**

- **El bundle va con el código.** Todo cambio en `client/` se sube junto con su `plugins/tarvik/bin/tarvik.mjs` regenerado: la CI falla si no corresponden.
- **El contrato manda.** El cliente habla con la API según [`@tarvik/contract`](https://www.npmjs.com/package/@tarvik/contract), y sus pruebas leen las fixtures publicadas del contrato. Si la API cambia, primero se publica el contrato y después se actualiza el kit.
- **Los datos de las pruebas son ficticios.** Nada de personas, organizaciones ni proyectos reales.
- **Las skills no se debilitan.** Deben conservar sus invariantes («Nunca escribes vigente» y respetar las exclusiones), y las pruebas lo verifican.

## Probar contra QA

```
node plugins/tarvik/bin/tarvik.mjs login --env qa
node plugins/tarvik/bin/tarvik.mjs doctor --env qa
```

Para probar los hooks, pon `"env": "qa"` en el `.claude/tarvik.json` de un repo de prueba.

Para probar el plugin local en Claude Code:

```
/plugin marketplace add ./ruta/a/tarvik-kit
/plugin install tarvik@xolken-tarvik
```

## Publicar una versión

1. Sube `version` en `plugins/tarvik/.claude-plugin/plugin.json` según [SemVer](https://semver.org/lang/es/).
2. Haz merge a `main` con la CI en verde.
3. Crea el tag `vX.Y.Z` en ese commit (`git tag v1.4.0 && git push origin v1.4.0`). La CI comprueba que el tag coincide con la versión del plugin.

Quien tenga el plugin instalado recibe la versión nueva con `/plugin marketplace update xolken-tarvik`.
