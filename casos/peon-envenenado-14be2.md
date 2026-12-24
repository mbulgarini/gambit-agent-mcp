# Peón Envenenado: 14.Ae2, la jugada que los maestros no hacen

*[English version](peon-envenenado-14be2.en.md)*

En la línea principal con 10.f5, los maestros llegan a esta posición y responden siempre lo mismo: 14.Axf6, en las 535 partidas de la base consultada. La alternativa tranquila **14.Ae2** no aparece ni una vez.

No es una novedad ni mejora la teoría: ya se juega en línea y, con respuestas exactas, las negras igualan. Su interés es práctico: exige precisión enseguida, y casi una de cada cuatro respuestas de jugadores fuertes en línea pierde.

![Posición tras 14.Ae2](peon-envenenado-14be2.png)

```
1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.Bg5 e6 7.f4 Qb6 8.Qd2 Qxb2
9.Rb1 Qa3 10.f5 Nc6 11.fxe6 fxe6 12.Nxc6 bxc6 13.e5 dxe5 14.Be2
```

**FEN:** `r1b1kb1r/6pp/p1p1pn2/4p1B1/8/q1N5/P1PQB1PP/1R2K2R b Kkq - 1 14`

## Qué hacen los jugadores

Partidas tras 14.Ae2, consultadas el 24 de diciembre de 2026 en el explorador de Lichess:

| Base | Partidas |
|---|---|
| Maestros | 0 (de 535 que llegan a la posición anterior) |
| Retransmisiones de torneos | 1, ganada por las negras |
| Lichess, 2200 o más | 245 |

En Lichess, 14.Ae2 suma un 56,3 % de victorias blancas. La habitual 14.Axf6 suma un 59 %, así que **la estadística no demuestra que 14.Ae2 dé mejor resultado**.

## Las respuestas negras

Las evaluaciones son de Stockfish 19, desde el punto de vista de las blancas. La frecuencia es la de esas 245 partidas.

| Respuesta | Veces | Evaluación | Qué ocurre |
|---|---|---|---|
| 14...Ae7 | 145 | 0,00 | Tras 15.Axf6 se llega a una posición ya conocida por los maestros |
| **14...Dd6** | 30 | 0,00 | La réplica independiente que iguala |
| 14...Cd5 | 6 | +0,59 | Las blancas presionan |
| 14...Dc5 | 9 | +1,29 | 15.Axf6 gxf6 16.Ce4 Dd4 17.Cxf6+ |
| 14...Ab4 | 24 | +4,94 | 15.Tb3 Da5 16.Axf6 gxf6 17.Ah5+ Re7 18.O-O |
| 14...h5 | 14 | +5,59 | 15.Ad3 Ae7 16.Ag6+ Rf8 17.O-O |
| 14...Ac5 | 12 | +6,35 | 15.Axf6 O-O 16.Tb3 Da5 17.Ce4 |

Las cuatro últimas suman 59 de 245 partidas, un 24 %. No se evaluaron 14...Da5 (4 partidas) ni 14...Ad7 (1).

## La línea crítica: 14...Dd6 15.De3

Las blancas evitan el cambio de damas. Aquí hay otra trampa: el desarrollo más natural pierde.

- **15...Ae7? 16.Axf6! Axf6 17.Ce4 De7 18.Cxf6+ Dxf6 19.De4** (+2,10). La mejor defensa es 19...Ad7.
  - Si las negras enrocan, **19...O-O 20.Tf1!** gana: 20...Dd8 21.Txf8+ Rxf8 22.Dxh7 (+4,87). Es la única jugada: capturar en c6 pierde, 20.Dxc6?? Df2+ 21.Rd1 Ad7, y la segunda mejor, 20.Ad3, solo iguala.
- **15...Cd5? 16.Df3** (+1,87), con Ce4 a continuación.
- **15...Dc5** y **15...Dd4** mantienen la igualdad (0,00).

Tras 15...Dd4 16.Dg3, Stockfish da 16...Ab4 (0,00) y 16...a5 (-0,12). Contra 16...a5, la única buena es 17.Td1; la alternativa 17.Tb3 cae a -1,20.

**Posible novedad:** 16...a5 no tiene ninguna partida en las tres bases. Es un indicio, no una prueba: pueden faltar partidas por correspondencia, de motores o recientes. A 16.Dg3 solo habían llegado 7 partidas en línea, así que su ausencia sorprende poco.

## Conclusión

- **Con blancas:** es un arma de sorpresa, sobre todo en ritmos rápidos. Contra 14...Dd6 y juego exacto no hay ventaja.
- **Con negras:** basta recordar 14...Ae7 o 14...Dd6. En este último caso, tras 15.De3 no hay que jugar 15...Ae7.

## Cómo se hizo

Se usó este mismo proyecto, [gambit-agent-mcp](../README.md), en la nube, con Stockfish 19 nativo y 4 hilos:

1. Un barrido automático de 90 segundos recorrió 205 posiciones del Peón Envenenado. Cruzó la base de maestros con las evaluaciones guardadas en Lichess y señaló jugadas aceptables que los maestros apenas usan.
2. De esa lista se eligió 14.Ae2.
3. Se comprobó con siete análisis de Stockfish: 6 minutos en total, a profundidades entre 24 y 35.

| Posición | Tiempo | Profundidad |
|---|---|---|
| Tras 14.Ae2, siete respuestas | 75 s | 24 |
| Tras 14...Ae7 | 30 s | 34 |
| Tras 14...Dd6 | 60 s | 35 |
| Tras 15.De3 | 60 s | 29 |
| Tras 15...Ae7 | 30 s | 29 |
| Tras 16.Dg3 | 45 s | 31 |
| Tras 16...a5 | 60 s | 35 |

La evaluación de 14...Ae7 es la del análisis dedicado; en la comparación de siete respuestas, menos profunda, daba +0,50. Para repetir la comparación principal:

```sh
sh tool.sh analizar_motor '{"fen":"r1b1kb1r/6pp/p1p1pn2/4p1B1/8/q1N5/P1PQB1PP/1R2K2R b Kkq - 1 14","segundos":75,"candidatas":["Qd6","Be7","Nd5","Qc5","Bb4","Bc5","h5"]}'
```

La defensa 19...O-O se añadió el mismo día, a partir de la pregunta de un lector, con dos análisis más de 25 s (profundidades 24 y 26).

Los números pueden variar un poco entre ejecuciones. Las evaluaciones y las variantes son del motor y los recuentos, de las bases. Las explicaciones las redactó una IA a partir de esos datos.
