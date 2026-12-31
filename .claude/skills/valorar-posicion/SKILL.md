---
name: valorar-posicion
description: Explica los puntos fuertes y débiles de los dos bandos en una posición, quién está mejor y qué plan seguir. Úsala ante «¿quién está mejor y por qué?», «¿qué debilidades tengo?» o «¿qué plan sigo aquí?». Para estudiar una línea de apertura, usa investigar-apertura.
---

# Valorar una posición

Usa las herramientas del servidor MCP `ajedrez`. Si no están disponibles en la sesión, ejecuta las mismas por terminal desde la raíz de este repositorio (tres carpetas por encima de esta skill):

```sh
sh tool.sh valorar_posicion '{"fen":"<FEN>"}'
sh tool.sh analizar_motor '{"fen":"<FEN>","segundos":20,"lineas":3}'
sh tool.sh analizar_motor '{"fen":"<fen_con_el_otro_turno>","segundos":10,"lineas":2}'
```

El método está en `src/valorar.md`, la misma guía que el servidor entrega con `director_metodo` y tema `valorar`. **Léela antes de empezar y sigue sus pasos.** Lanza las búsquedas del motor de una en una, porque cada una usa todos los núcleos.

Si el usuario da una partida entera, no valores todas las posiciones: localiza con el motor los momentos en que cambió la evaluación y aplica el método a los dos o tres más importantes.
