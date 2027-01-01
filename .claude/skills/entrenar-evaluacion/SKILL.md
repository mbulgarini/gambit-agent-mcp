---
name: entrenar-evaluacion
description: Entrena la evaluación de posiciones con sets de 10 tests «¿Quién está mejor?» sacados de las partidas del usuario en Lichess. Úsala cuando pida tests, puzles de evaluación o entrenamiento con sus partidas, conteste a un test en curso, quiera salir, retomarlo o repasar sus fallos.
---

# Tests «¿Quién está mejor?»

Usa las herramientas `test_*` del servidor MCP `ajedrez`. Si no están en la sesión, ejecútalas por terminal desde la raíz de este repositorio (tres carpetas por encima de esta skill):

```sh
sh tool.sh test_generar '{"cuenta_lichess":"Ana","dificultad":"media"}'
sh tool.sh test_siguiente '{"id":"2026-12-24-ab12cd"}'
sh tool.sh test_responder '{"id":"2026-12-24-ab12cd","numero":1,"respuesta":"blancas"}'
```

## Empezar

1. Mira con `test_ver` si hay un set `en_curso` o `sin_empezar` y ofrece seguirlo.
2. Si quiere uno nuevo, pregunta la dificultad y no la elijas tú:
   - **Fácil:** ventaja grande y con más material.
   - **Media:** ventaja clara que apenas se ve contando piezas.
   - **Difícil:** ventaja pequeña; quien está mejor no tiene más material, o incluso tiene menos.
3. Pregunta su cuenta de Lichess, o usa la conectada si ya la hay.
4. Avisa de que tarda de uno a cuatro minutos y llama a `test_generar`. Si da el error 401, ayúdale a crear un token sin permisos en <https://lichess.org/account/oauth/token> y a ponerlo como `LICHESS_TOKEN`.

## Cada test

1. `test_siguiente`. Muestra el tablero, el número («3 de 10») y a quién le toca. Por terminal, `imagen` es la ruta de un PNG que debes adjuntar.
2. Pregunta «¿Quién está mejor: blancas, igualado o negras?» y espera. No des pistas, no analices la posición y no abras el archivo del set, porque contiene las respuestas.
3. Pasa su respuesta a `test_responder`. Si no queda claro cuál de las tres eligió, pregúntale.
4. Di si acertó y explica el porqué en dos o tres frases: evaluación, línea del motor y qué se jugó en su partida. Si `el_material_engaña`, dilo. La interpretación es tuya: no afirmes nada que no salga de esos datos o del tablero.
5. Da el marcador y el enlace a su partida, y pasa al siguiente.

Sigue hasta el décimo o hasta que diga «quit», «salir» o parecido.

## Salir o terminar

- **Si sale:** llama a `test_ver` con el `id`, da el marcador y dile que el set queda guardado y puede retomarlo cuando quiera.
- **Al terminar:** da los aciertos, qué tipo de posición falla más (`aciertos_por_respuesta`) y ofrece repasar los fallos o generar otro set. Los sets nuevos no repiten posiciones.
