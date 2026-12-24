---
name: preparar-rival
description: Prepara una partida contra un rival concreto a partir de sus torneos o de su cuenta de Lichess o Chess.com. Úsala para saber qué aperturas juega, con qué resultados, dónde se desvía y qué líneas conviene plantearle.
---

# Preparar una partida contra un rival

Usa las herramientas del servidor MCP `ajedrez`. Si no están disponibles en la sesión, ejecuta las mismas por terminal desde la raíz de este repositorio (tres carpetas por encima de esta skill):

```sh
sh tool.sh buscar_jugador '{"nombre":"Carlsen"}'
sh tool.sh preparar_rival '{"fide_id":1503014,"color_rival":"negras","ritmos":["classical","rapid"]}'
sh tool.sh preparar_rival '{"cuenta_chesscom":"usuario","color_rival":"negras","ritmos":["rapid","blitz"]}'
```

Parámetros: `src/tools.js`. No completes el repertorio del rival de memoria: di solo lo que muestran las partidas.

1. Identifica al rival con `buscar_jugador`. Si hay varios candidatos, distínguelos por país, título y Elo; si aún hay duda, pregunta.
2. Aclara el color: si el usuario lleva blancas, `color_rival` es `negras`.
3. Ejecuta `preparar_rival` con los ritmos parecidos a los de la partida. Para una partida lenta, `classical` y `rapid`; si quedan pocas partidas, amplía y dilo.
4. Usa `cuenta_lichess` o `cuenta_chesscom` solo si el usuario da la cuenta o el propio jugador la ha hecho pública. De un enlace `chess.com/member/usuario`, pasa solo `usuario`; comprueba la cuenta con `buscar_jugador`. No pidas correo ni contraseña. No mezcles sus cifras con las de torneo.
5. Profundiza en las líneas que interesan pasando `jugadas`, por ejemplo `"jugadas":"1.e4 c5"`. Baja `min_partidas` a 1 para ver partidas sueltas.
6. Abre las partidas enlazadas antes de sacar conclusiones de una muestra pequeña: un mal resultado puede no tener que ver con la apertura.
7. Para cada línea que vayas a recomendar, sigue la skill `investigar-apertura`: lo que le va mal al rival no siempre es bueno objetivamente.

Si la cuenta es del propio usuario, el resultado describe su repertorio, no el de un rival: preséntalo como sus aperturas y sus puntos por mejorar.

## Cómo leer el resultado

- `desvios_de_maestros`: jugadas que él repite y los maestros casi no eligen. `otro_orden_de_jugadas` indica que la posición resultante sí es habitual; no lo presentes como desvío.
- `cambios_recientes`: jugadas cuyo uso ha cambiado respecto a sus propias partidas anteriores.
- `donde_puntua_peor`: `claro` si todo el intervalo queda por debajo de su media; `indicio` si puede ser azar.
- `recorrido.completo: false`: quedan posiciones sin abrir. Aumenta `max_consultas` o parte de una línea concreta.

## Informe

Empieza por qué plantearle y por qué. Después: qué juega, resultados, desvíos y cambios recientes.
Junto a cada porcentaje pon el número de partidas y, en la muestra, las fechas y los ritmos.
Separa los datos, el motor y tu interpretación. Cero partidas en estas fuentes no significa que no juegue la línea.
