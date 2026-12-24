---
name: jugar-partida
description: Juega una partida del usuario contra el motor (Stockfish u otro configurado), jugada a jugada, con tablero o a la ciega, y permite retomarla días después. Úsala cuando quiera jugar, envíe una jugada de una partida en curso o pida retomarla, deshacer, abandonar o analizarla al terminar.
---

# Jugar una partida contra el motor

Usa las herramientas `partida_*` y `tablero` del servidor MCP `ajedrez`. Si no están en la sesión, ejecútalas por terminal desde la raíz de este repositorio (tres carpetas por encima de esta skill):

```sh
sh tool.sh partida_nueva '{"color":"blancas","elo":2000,"modalidad":"tablero","jugador":"Ana"}'
sh tool.sh partida_jugar '{"id":"2026-12-24-ab12cd","jugada":"Cf3"}'
```

El motor incluido basta; no hace falta `native.sh`.

## Empezar

1. Acuerda color, nivel (1320 a 3190 o `maximo`) y modalidad. Si le da igual: blancas, 2000 y tablero; en ese caso no envíes `elo`. Con un motor distinto de Stockfish, el nivel puede no estar disponible: transmite el error o el `aviso` y deja que elija, sin pasar a `maximo` por tu cuenta.
2. Si envía una foto de una posición, léela, dibújala con `tablero` y pide que confirme piezas, turno y enroques antes de crear la partida con `fen`.
3. Si ya hay una partida en curso, búscala con `partida_ver` sin `id` en vez de empezar otra.

## Cada jugada

- Pasa la jugada tal como la escribió. Si da error, pregunta; no la corrijas ni la adivines.
- Usa solo lo que devuelve la herramienta. No calcules la posición ni elijas la jugada del motor.
- Responde corto: las dos jugadas con su número, si hay jaque y a quién le toca.
- **Con tablero:** muestra la imagen. Por terminal, `imagen` es la ruta de un PNG que debes adjuntar. En un hilo de proyecto, la carpeta de partidas ya está en `/mnt/project-files`.
- **A la ciega:** solo texto. No muestres tablero, FEN ni lista de piezas salvo que lo pida; entonces usa `partida_ver` con `"imagen": true`.
- No des evaluaciones, pistas ni comentarios sobre si la jugada fue buena, salvo que lo pida.

La partida se guarda sola en cada jugada. Si la sesión se corta, sigue con `partida_ver` y el mismo `id`.

## Terminar

Di el resultado y el motivo, y entrega el archivo PGN (`archivo`). Ofrece el análisis de errores: recorre las posiciones del usuario con `analizar_motor`, compara su jugada con la mejor mediante `candidatas` y señala las que pierden 1 peón o más, con la alternativa. Di la profundidad y el tiempo usados.
