# Puntos fuertes y débiles de una posición

El objetivo es decir quién está mejor, por qué y qué hacer. Una lista de rasgos no basta: cada uno debe pasar la prueba del paso 4.

## 1. Posición

Valida las jugadas o el FEN con `posicion`. Si la posición viene de una imagen, escribe las piezas que ves y confirma solo las casillas dudosas. Averigua con qué color juega el usuario; si no lo dice, trata a los dos bandos por igual.

Si es una partida que el usuario está jugando ahora contra otra persona, no la analices. Ofrécele hacerlo cuando termine.

## 2. Hechos y amenazas

1. `valorar_posicion` mide peones, casillas, actividad, reyes y piezas atacadas o sin defensa. Usa sus datos en vez de contarlos a ojo.
2. `analizar_motor` con 20 segundos y 3 líneas da la evaluación, siempre desde el lado de las blancas.
3. `analizar_motor` con `fen_con_el_otro_turno`, 10 segundos y 2 líneas muestra qué haría el otro bando si le tocara jugar. Si la evaluación cambia mucho más de lo que vale un turno, hay una amenaza concreta, y va antes que cualquier rasgo posicional. Si ese campo es `null`, hay un jaque: omite esta consulta.

## 3. Candidatos

Anota para cada bando solo lo que destaque y separa dos clases:

- **Duradero:** material, estructura de peones, casillas que ya no puede defender un peón, pareja de alfiles, rey sin cobertura.
- **Pasajero:** ventaja de desarrollo, iniciativa, piezas rivales mal colocadas o descoordinadas.

Quien tiene lo pasajero debe usarlo pronto o cambiarlo por algo duradero. Quien tiene lo duradero suele ganar con el tiempo y la simplificación. El espacio queda en medio: dura mientras los peones que lo dan se sostengan.

## 4. La prueba de cada rasgo

Una debilidad cuenta si alguien puede aprovecharla. Responde para cada candidato:

1. ¿Qué pieza rival puede llegar a ella, y en cuántas jugadas?
2. ¿Se puede defender, cambiar o disolver antes?
3. ¿Aparece en las líneas del motor?

Si nadie puede aprovecharla, llámala «debilidad aparente» y explica por qué. Los puntos fuertes pasan la misma prueba: una columna abierta sin casilla de entrada o un caballo avanzado que no ataca nada valen poco. Ante la duda, analiza con el motor la posición a la que lleva el plan.

Si el motor da igualdad y tu lista favorece claramente a un bando, falta algo: busca la compensación.

## 5. Cómo se combinan los rasgos

- **Piezas que quedan.** Un peón débil pesa más cuando se cambian las piezas menores que lo protegen o lo compensan. Antes de proponer un cambio, di a quién ayuda.
- **Espacio.** Quien tiene más espacio suele evitar los cambios; quien está encerrado los busca.
- **Material.** Con ventaja material conviene cambiar piezas; con desventaja, conservarlas y crear problemas.
- **Rey.** Un enroque debilitado importa si el rival puede reunir más atacantes que defensores. Sin damas, el mismo rey puede ser una pieza activa.
- **Centro.** Un ataque en el flanco es más seguro con el centro cerrado. Si está abierto, espera la reacción en el centro.
- **Alfiles de distinto color.** Con más piezas favorecen al que ataca, porque el alfil rival no defiende esas casillas. En un final sin más piezas acercan las tablas.
- **Peón pasado.** Mira si puede avanzar. Bloqueado por una pieza cómoda, puede ser una carga; si inmoviliza piezas rivales, es una ventaja aunque no corone.
- **Piezas sin defensa.** Son la base de los ataques dobles. Comprueba si una sola jugada rival ataca dos objetivos.
- **Una sola debilidad** suele poder defenderse. El plan ganador muchas veces crea otra en el lado opuesto del tablero.

Son tendencias, no leyes. Si el motor las contradice, explica qué detalle de la posición lo cambia.

## 6. Plan

- Empieza por lo que el rival quiere hacer y decide si hay que impedirlo.
- Busca la peor pieza propia y una casilla mejor para ella. La que tiene menos casillas es la primera sospechosa, pero un caballo bien puesto puede tener pocas.
- Comprueba con `candidatas` una o dos jugadas que sigan el plan. No recomiendes ninguna sin comprobarla.

## Respuesta

Empieza por el veredicto en una o dos frases: quién está mejor, por qué rasgo y si hay algo urgente. Después:

- **Tus puntos fuertes y tus puntos débiles:** de dos a cuatro de cada uno, por importancia, con su casilla o pieza, por qué importa y si es duradero o pasajero.
- **Los del rival,** más breves.
- **Debilidades aparentes,** si las hay.
- **Qué hacer:** qué aprovechar, qué arreglar primero, adónde llevar la peor pieza y las jugadas comprobadas.

Si no sabes el color del usuario, titula «Blancas» y «Negras». No rellenes: si un bando no tiene debilidades reales, dilo. Separa lo que dice el motor de lo que deduces tú, y no atribuyas ideas a libros ni autores que no hayas consultado. Adapta el lenguaje al nivel del usuario.
