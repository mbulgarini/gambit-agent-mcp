# Capacidades del servidor de ajedrez

Guía de `gambit-agent-mcp`, versión 0.1.0, revisada el 31 de diciembre de 2026.

El servidor ofrece a Claude veinte herramientas para investigar aperturas, valorar posiciones, guardar informes, preparar partidas, jugar contra el motor y entrenar la evaluación de posiciones. El método incorporado y las skills `investigar-apertura`, `preparar-rival`, `jugar-partida`, `entrenar-evaluacion` y `valorar-posicion` indican en qué orden usarlas y cómo informar de los resultados. Los hallazgos se guardan en `repertorio/` y las partidas, en archivos PGN. Puede usarse en la nube, en un proyecto de Claude, o instalado en el equipo del usuario.

## Qué conecta

| Conexión | Qué aporta | Acceso |
|---|---|---|
| Stockfish 19 nativo | Evaluación y variantes calculadas en el momento | Se compila con `native.sh`, una vez por sesión; tarda unos 30 segundos |
| Stockfish 19 (WebAssembly) | Lo mismo, a menor velocidad; se usa si no está el nativo | Incluido |
| Lichess, base `masters` | Partidas presenciales de maestros | Exige token según Lichess (marzo de 2026), aunque respondió sin él en una prueba |
| Lichess, base `broadcasts` | Partidas presenciales retransmitidas; base experimental | Exige token según Lichess (marzo de 2026), aunque respondió sin él en una prueba |
| Lichess, partidas por jugador | Retransmisiones de un jugador por su id FIDE, o partidas de una cuenta de Lichess | Probado con el token configurado |
| Chess.com, partidas por cuenta | Todas las partidas públicas de una cuenta; API de solo lectura | Sin clave ni inicio de sesión; probado con una cuenta real de unas 900 partidas (menos de un minuto por color) |
| Lichess, base `lichess` | Partidas en línea, con filtros de nivel y ritmo | Exige token |
| Evaluaciones en la nube de Lichess | Análisis ya guardados, a menudo profundos | No exige token |

Las reglas del juego, la notación y las jugadas legales se comprueban con la biblioteca `chess.js`.

## Cómo se indica una posición

Las herramientas de investigación, salvo `buscar_jugador`, y `tablero` aceptan `jugadas`, `fen` o ambas:

- `jugadas`: en notación inglesa (`Nf3`) o UCI (`g1f3`), con o sin números. Ejemplo: `1.e4 c5 2.Nf3 d6`.
- `fen`: posición de partida. Si falta, se usa la inicial.

Una jugada ilegal o ambigua devuelve un error que indica cuál es. No se admiten variantes entre paréntesis, cabeceras PGN ni notación española (`Cf3`), que solo se acepta en las partidas contra el motor.

## Herramientas

### `posicion`

Valida una secuencia de jugadas.

- **Devuelve:** FEN, turno, jugadas normalizadas, jugadas legales y si la partida terminó.
- **Necesita:** nada más; funciona sin red.

### `analizar_motor`

Analiza una posición con Stockfish 19 o con el motor UCI que indique `STOCKFISH_PATH`.

- **Devuelve:** varias líneas con evaluación, profundidad, variante y reparto estimado de victoria, tablas y derrota por mil. Todo desde el punto de vista de las blancas.
- **Necesita:** una posición no terminada.

| Parámetro | Valores | Por defecto |
|---|---|---|
| `segundos` | 0,1 a 300 | 10 |
| `profundidad` | 1 a 100; detiene antes la búsqueda | sin límite |
| `lineas` | 1 a 10 | 3 |
| `candidatas` | hasta 10 jugadas; analiza solo esas | todas |

El servidor elige el motor en este orden: el binario de `STOCKFISH_PATH`, el que compila `native.sh` y la versión WebAssembly. Usa todos los núcleos, hasta 16, y 256 MB de hash; `ENGINE_THREADS` y `ENGINE_HASH_MB` lo cambian. El campo `motor` de la respuesta dice cuál trabajó. Un motor que no calcule WDL deja ese dato vacío (`null`).

Tiempos medidos en la nube con 4 hilos, en una posición de la Najdorf y con una sola línea:

| Profundidad | Nativo | WebAssembly |
|---|---|---|
| 30 | 13 a 15 s | 20 s |
| 35 | 40 s | sin medir |
| 40 | 153 s | sin medir |

El nativo analiza entre 2,1 y 2,8 veces más posiciones por segundo. Comparar varias jugadas a la vez tarda más.

Las búsquedas se hacen de una en una. Los resultados pueden variar un poco entre ejecuciones porque el motor usa varios hilos.

### `valorar_posicion`

Mide los rasgos de una posición para los dos bandos. Son hechos calculados, no un veredicto: el método dice cómo leerlos y pide comprobarlos con el motor.

- **Material y peones:** diferencia en puntos, islas, peones aislados, doblados, retrasados y pasados.
- **Casillas:** puestos avanzados, casillas débiles, columnas abiertas y semiabiertas, y casillas controladas en campo rival.
- **Piezas:** casillas útiles de cada una, de menos a más, y peones propios en el color de cada alfil.
- **Objetivos:** piezas atacadas, clavadas o sin defensa, con sus atacantes y defensores.
- **Rey:** enroques disponibles, peones que lo cubren y piezas rivales que miran su zona.
- **`fen_con_el_otro_turno`:** la misma posición con el turno cambiado, para que el motor muestre la amenaza del rival. Es `null` si hay jaque.
- **Necesita:** una posición legal y no terminada; funciona sin red.

Límites: cuenta ataques directos, no los que pasan a través de otra pieza, y las casillas útiles no tienen en cuenta las clavadas.

### `explorar_partidas`

Consulta qué se ha jugado en una posición.

- **Devuelve:** nombre de la apertura, número de partidas, porcentajes de resultado, continuaciones con Elo medio y hasta 4 partidas destacadas.
- **Necesita:** conexión con Lichess y, para la base `lichess`, el token.

| Parámetro | Valores | Bases |
|---|---|---|
| `base` | `masters`, `broadcasts`, `lichess` | por defecto, `masters` |
| `desde`, `hasta` | `AAAA` o `AAAA-MM` | todas |
| `ratings` | 0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500 | `broadcasts`, `lichess` |
| `ritmos` | `ultraBullet`, `bullet`, `blitz`, `rapid`, `classical`, `correspondence` | `broadcasts`, `lichess` |
| `max_jugadas` | 1 a 50 | todas; por defecto, 12 |

Cada valor de `ratings` es un grupo que llega hasta el siguiente: `2200` cubre de 2200 a 2499 y `2500`, de 2500 en adelante.

### `evaluacion_nube`

Busca una evaluación ya guardada en Lichess, sin gastar cálculo propio.

- **Devuelve:** hasta 5 líneas con evaluación y profundidad, o `disponible: false`.
- **Necesita:** conexión con Lichess y que alguien haya analizado antes esa posición. Es habitual en posiciones comunes y rara en líneas laterales.

### `buscar_novedad`

Recorre una línea y localiza la primera posición sin partidas de maestros. Después busca esa posición en `broadcasts` y en las partidas en línea de 2200 o más.

- **Devuelve:** el recorrido con el número de partidas, la jugada encontrada, las alternativas de los maestros y un estado.
- **Necesita:** una línea en `jugadas`, conexión con Lichess y el token para completar la comprobación.
- **Opción:** `desde_media_jugada` omite las primeras jugadas conocidas y reduce las consultas. Una media jugada es el movimiento de un solo bando.

| Estado | Significado |
|---|---|
| `toda_la_linea_tiene_partidas` | Todas las posiciones revisadas aparecen en maestros |
| `jugada_en_otras_bases` | No está en maestros, pero sí en otra base |
| `sin_partidas_en_bases_consultadas` | Posible novedad |
| `verificacion_incompleta` | Falló alguna consulta y no se puede concluir |

Compara posiciones, no solo el orden de jugadas, así que reconoce transposiciones. Se detiene en la primera posición sin partidas de maestros.

### `buscar_jugador`

Busca un jugador por `nombre`, o comprueba una cuenta de Chess.com con `cuenta_chesscom` (usuario exacto).

- **Devuelve:** hasta 10 candidatos con id FIDE, país, título, año de nacimiento y Elo. De una cuenta de Chess.com: nombre, título, país y Elo por ritmo, según su perfil.

### `preparar_rival`

Reconstruye lo que juega un rival con un color y lo compara con los maestros y con sus propias partidas anteriores.

- **Devuelve:** muestra con fechas y ritmos, repertorio por posiciones, desvíos, cambios recientes, líneas donde puntúa peor y enlaces a partidas.
- **Necesita:** `color_rival` y uno de los tres: `fide_id`, `cuenta_lichess` o `cuenta_chesscom`.

| Parámetro | Uso | Por defecto |
|---|---|---|
| `jugadas`, `fen` | Empezar desde una línea concreta | posición inicial |
| `desde`, `hasta`, `ritmos` | Filtrar las partidas del rival | todas |
| `ratings` | Elo de los oponentes; solo con `fide_id` | todos |
| `cambios_desde` | Mes que separa lo reciente de lo anterior | hace 12 meses |
| `maestros_desde` | Primer año de la comparación con maestros | hace 10 años |
| `min_partidas` | Partidas para seguir una línea o señalar una jugada | 3 |
| `umbral_maestros_pct` | Por debajo de este uso entre maestros, la jugada es un desvío | 5 |
| `hasta_jugada` | Profundidad máxima, en jugadas completas | 12 |
| `max_consultas` | Límite de consultas del recorrido; al final añade las de los desvíos | 150 |

Cómo se calcula cada parte:

- **Puntuación:** victorias más media por tablas, desde el punto de vista del rival, con un intervalo del 95 %.
- **Desvío:** jugada repetida por el rival en una posición con al menos 30 partidas de maestros y que ellos casi no eligen. Si la posición resultante sí es habitual, se marca como `otro_orden_de_jugadas`.
- **Cambio reciente:** diferencia de uso entre los dos periodos que difícilmente se debe al azar, con al menos 8 partidas en cada uno.
- **Dónde puntúa peor:** líneas con 5 partidas o más por debajo de su media. `claro` si todo el intervalo queda por debajo; `indicio` en otro caso.

El recorrido abre primero las posiciones con más partidas. Si se agota `max_consultas`, lo indica con `completo: false`. Con un id FIDE tarda cerca de medio minuto; con una cuenta de Lichess puede tardar varios minutos, y con la cuenta de Chess.com probada, de unas 900 partidas, entre 35 y 45 segundos por color.

Con `cuenta_chesscom` se descargan las partidas una vez, mes a mes, y el recorrido se hace en memoria; solo la comparación con maestros consulta Lichess. Los ritmos son los de Chess.com: `rapid` (10 minutos o más, incluidas las partidas largas), `blitz`, `bullet` y `correspondence` (diarias). Se omiten las variantes y las partidas que no parten de la posición inicial, y `partidas_omitidas` dice cuántas son.

### `tablero`

Dibuja una posición como imagen PNG de 800 por 800, con coordenadas y con la última jugada y el jaque resaltados. `orientacion` (`blancas` o `negras`) indica quién queda abajo.

Por MCP, la imagen acompaña a la respuesta. Por terminal, se guarda en `tableros/`, dentro de la carpeta de partidas, y la respuesta da la ruta.

### Partidas contra el motor

| Herramienta | Qué hace |
|---|---|
| `partida_nueva` | Crea la partida y devuelve su id; si le toca al motor, juega primero |
| `partida_jugar` | Hace la jugada del usuario y devuelve la respuesta del motor |
| `partida_ver` | Sin `id`, lista las partidas; con `id`, da el estado y el PGN |
| `partida_gestionar` | `deshacer`, `abandonar`, `ofrecer_tablas` o `continuar` (el motor juega si le toca) |

Opciones de `partida_nueva`:

| Parámetro | Valores | Por defecto |
|---|---|---|
| `color` | `blancas`, `negras` | `blancas` |
| `elo` | 1320 a 3190 con Stockfish, o `maximo` | 2000 |
| `modalidad` | `tablero`, `ciega` | `tablero` |
| `notacion` | `es` (`Cf3`), `en` (`Nf3`) | `es` |
| `segundos` | 0,1 a 120 por jugada del motor | 3 |
| `jugador` | nombre para el PGN | `Jugador` |
| `fen` | posición inicial distinta de la normal | posición inicial |

- **Nivel:** es el ajuste `UCI_Elo` de Stockfish. Sus autores lo calibraron a 120 segundos más 1 por jugada, frente a la lista de motores CCRL, así que no equivale exactamente al Elo de una persona.
- **Otros motores:** el nivel funciona, dentro del rango de cada uno, si tienen la opción `UCI_Elo`. Si no la tienen, pedir un nivel da un error que explica las opciones; sin pedirlo, juegan a plena fuerza con un `aviso`. Berserk 20261210 y Ethereal 14.40 no la tienen.
- **Nombre del motor:** el PGN y el campo `motor` llevan el del que juega. Si retomas la partida con otro motor, el PGN se actualiza y un `aviso` lo dice; si el nuevo no puede jugar al nivel de la partida, no se juega nada.
- **Jugadas:** admite `Cf3`, `exd5`, `0-0`, `e8=D` y `g1f3`, y tolera la mayúscula inicial del teclado del teléfono (`E4`). En español, `R` es siempre el rey. Una jugada ilegal o ambigua da un error y no cambia la partida.
- **Final:** detecta mate, ahogado, material insuficiente, triple repetición y 50 jugadas, y termina la partida sin que haya que reclamar.
- **Tablas:** el motor las acepta desde la jugada 20 si no se cree mejor por más de 0,3 peones.
- **A la ciega:** no devuelve la imagen salvo que se pida con `imagen: true`.
- **Guardado:** un PGN por partida, con el nivel y la modalidad en sus cabeceras. En los hilos de un proyecto de Claude va a `/mnt/project-files/partidas`; en otros equipos, a `.gambit-agent-mcp/partidas` en la carpeta del usuario. `PARTIDAS_DIR` lo cambia. La jugada y la respuesta se guardan juntas: si el motor falla, basta con repetirla.

### Tests «¿Quién está mejor?»

| Herramienta | Qué hace |
|---|---|
| `test_generar` | Crea un set de 10 posiciones de las partidas del usuario y lo guarda |
| `test_siguiente` | Da el primer test sin contestar, con el tablero y sin la respuesta |
| `test_responder` | Guarda la respuesta y devuelve la solución, la línea del motor y el enlace a la partida |
| `test_ver` | Sin `id`, lista los sets; con `id`, da el resultado y los fallos |

Opciones de `test_generar`: `cuenta_lichess` (si falta, la del token conectado), `dificultad` (obligatoria) y `ritmos`.

| Dificultad | Ventaja, en peones | Material de quien está mejor |
|---|---|---|
| `facil` | 2 a 8 | Al menos un punto más |
| `media` | 1,2 a 3 | Igual, o un punto de diferencia |
| `dificil` | 0,7 a 2,5 | Igual o menos |

- **De dónde salen:** de las 100 partidas más recientes, sin variantes. Usa las evaluaciones que Lichess ya tenga y, si faltan, una criba rápida del motor. Cada elegida se analiza 4 segundos más.
- **Qué se descarta:** la teoría (antes de la jugada 10), los jaques, las capturas recién hechas, las posiciones que se deciden con un golpe táctico y las que quedan entre 0,35 y 0,7 peones, donde la respuesta sería discutible. Igualado es 0,35 o menos.
- **Reparto:** cuatro posiciones de una respuesta y tres de cada una de las otras, sin tres iguales seguidas. Un set nuevo no repite posiciones de los anteriores.
- **Tiempo:** de uno a cuatro minutos. Si no reúne diez, da un error y no guarda nada.
- **Salir y retomar:** cada respuesta se guarda al momento; `test_siguiente` sigue donde quedó. La primera respuesta es la que cuenta.
- **Guardado:** un JSON por set, con las soluciones dentro. En los hilos de un proyecto de Claude va a `/mnt/project-files/tests`; en otros equipos, a `.gambit-agent-mcp/tests` en la carpeta del usuario. `TESTS_DIR` lo cambia.

## Director de investigación

El método está en `src/director.md` y viaja dentro del servidor, también en el paquete npm. Llega al modelo por cuatro vías:

| Vía | Qué entrega |
|---|---|
| Instrucciones del servidor | Resumen de qué usar y reglas básicas, al conectarse. Depende de que el cliente las pase al modelo |
| Herramienta `director_metodo` | El método completo; funciona en cualquier cliente. Con `tema: valorar`, el de valorar posiciones (`src/valorar.md`) |
| Prompt `investigar-apertura` | El método con el encargo ya escrito: `linea`, `color`, `busca`, `nivel` |
| Skill `investigar-apertura` | El mismo método, más el guardado en GitHub |

Fases: exploración si el objetivo es abierto, validación, práctica en tres bases, evaluación, contraste en una sola búsqueda, clasificación, dificultad práctica y línea crítica. Las etiquetas son `posible novedad`, `rareza prometedora`, `arma práctica`, `variante crítica` y `línea principal`.

### `informe_guardar` e `informe_ver`

- **Guardar:** valida la línea, añade cabecera, FEN y nombre de archivo, y no pisa un informe salvo con `reemplazar`.
- **Etiqueta comprobada:** con `posible novedad` consulta de nuevo las tres bases. Si hay partidas, o si falla alguna consulta, no guarda.
- **Ver:** sin `id`, lista los informes con su línea; con `id`, devuelve el texto.
- **Dónde:** `REPERTORIO_DIR`; por defecto, `.gambit-agent-mcp/repertorio` en la carpeta del usuario. Con `tool.sh` y `start.sh`, `repertorio/` de la copia.
- **Por HTTP**, quien tenga el secreto ve y puede reemplazar todos los informes del servidor.

## Skill `investigar-apertura`

Aplica el método anterior desde este repositorio y sube los hallazgos a GitHub.

Pide «¿qué tenemos guardado?» o usa `informe_ver` para ver la lista. Ejemplo publicado de una investigación: [Peón Envenenado, 14.Be2](casos/peon-envenenado-14be2.md).

[PROMPT.md](PROMPT.md) contiene un texto listo para pedir una investigación completa.

## Skill `preparar-rival`

Identifica al rival, elige ritmos parecidos a los de la partida, reconstruye su repertorio, revisa las partidas enlazadas y contrasta con `investigar-apertura` cada línea que vaya a recomendar. Si la cuenta es del propio usuario, presenta el resultado como sus aperturas y sus puntos por mejorar.

## Skill `jugar-partida`

Acuerda color, nivel y modalidad, pasa cada jugada tal como se escribe y muestra el tablero o solo el texto. Durante la partida no da evaluaciones ni consejos si no se piden. Al terminar, entrega el PGN y ofrece un análisis de errores. Una foto de una posición se lee y se confirma antes de empezar.

## Skill `entrenar-evaluacion`

Pregunta la dificultad y la cuenta, genera el set y sirve los tests de uno en uno, sin pistas, hasta el décimo o hasta que el usuario quiera salir. Después de cada respuesta explica la solución; al final, resume qué tipo de posición falla más.

## Skill `valorar-posicion`

Explica quién está mejor y por qué, separa los rasgos duraderos de los pasajeros y descarta las debilidades que nadie puede aprovechar. Termina con un plan y una o dos jugadas comprobadas con el motor. En una partida entera, se centra en los momentos en que cambió la evaluación.

## Casos de uso

| Caso | Ejemplo de petición | Condiciones iniciales |
|---|---|---|
| Evaluar una variante | «¿Cómo están las blancas tras 6.h3 en la Najdorf?» | La línea o un FEN |
| Elegir entre candidatas | «Compara 6.h3, 6.Be3 y 6.Rg1» | Posición y hasta 10 jugadas |
| Medir la práctica reciente | «¿Qué juegan los maestros aquí desde 2024?» | Posición y fechas |
| Contrastar niveles o ritmos | «¿Cambia lo que se juega en blitz de más de 2500?» | Posición, filtros y token |
| Buscar posibles novedades | «¿Dónde se aparta esta línea de la teoría?» | Línea completa y token |
| Encontrar partidas modelo | «Dame partidas destacadas de esta posición» | Posición con partidas en la base |
| Preparar una partida | «Llevo blancas contra este jugador: ¿qué le planteo?» | Nombre o cuenta de Lichess o Chess.com, color y ritmo de la partida |
| Revisar las aperturas propias | «¿Con qué aperturas puntúo peor en Chess.com?» | Usuario y color |
| Consultar lo ya investigado | «¿Qué tenemos guardado sobre la Najdorf?» | Ninguna |
| Valorar una posición | «Llevo blancas: ¿qué tengo bien, qué tengo mal y qué plan sigo?» | FEN o jugadas, y color |
| Jugar contra el motor | «Juguemos a la ciega, llevo negras, nivel 1800» | Color, nivel y modalidad |
| Retomar una partida | «Sigo la partida de ayer: Cf3» | Ninguna |
| Practicar una posición | «Juguemos desde esta foto» | Foto o FEN, confirmado antes de empezar |
| Entrenar la evaluación | «Hazme tests difíciles con mis partidas de Lichess» | Cuenta y dificultad |
| Preparar un informe | «Investiga esta línea para las negras» | Línea, color y objetivo |

Conviene indicar también el color, si se busca ventaja o solidez, y las jugadas que se quieren evitar.

## Condiciones del entorno

- Node.js 22 o posterior y acceso al registro npm en la primera ejecución.
- Acceso a `lichess.org` y `explorer.lichess.org`, y a `api.chess.com` para las cuentas de Chess.com.
- Para compilar el motor nativo: git, make, g++ y acceso a `github.com`, `tests.stockfishchess.org` y `data.stockfishchess.org`. Sin ellos se usa la versión WebAssembly.
- Token de Lichess sin permisos adicionales, guardado como credencial de red de `explorer.lichess.org` o en la variable `LICHESS_TOKEN`.

### Formas de uso

| Forma | Cuándo | Estado |
|---|---|---|
| Terminal, con `tool.sh` | Sesiones en la nube donde el servidor MCP no se conecta, a través de las skills | En uso |
| MCP local a la sesión, con `start.sh` | Sesiones de Claude Code abiertas en el repositorio | Probado con un cliente MCP |
| MCP por HTTP, con `npm run start:http` | Servidor remoto propio | Probado solo dentro de la sesión; no está desplegado |
| Copia del repositorio, con `node src/server.js` | Instalación en el equipo del usuario, descrita en el [README](README.md#instalación) | Probado en Linux con un cliente MCP; sin probar en Claude Desktop |
| Paquete npm, con `npx` | Instalación sin descargar el repositorio | Preparado y probado en Linux y Windows; sin publicar |
| Local en Windows, con `STOCKFISH_PATH` | Motor nativo en el equipo del usuario | Probado el 23 de diciembre de 2026 con una versión anterior del servidor |

En los hilos de un proyecto de Claude, el servidor MCP no se conecta automáticamente. Las skills ejecutan las mismas herramientas por terminal.

Referencia en Windows, con un i5-12500, 6 hilos y 256 MB de hash: unos 3,5 millones de posiciones por segundo y profundidad 35 en 51 segundos en la Najdorf. Sin conexión funcionan `posicion`, `analizar_motor`, `valorar_posicion`, `tablero` y las partidas.

## Límites

- **Cero partidas no demuestra una novedad.** Pueden faltar partidas recientes, por correspondencia o de bases privadas.
- **El motor no explica planes.** La interpretación la aporta Claude y debe revisarla el jugador o su entrenador.
- **La potencia es limitada.** En una prueba corta con 4 núcleos, el motor nativo analizó unos 3,4 millones de posiciones por segundo. Llegar a profundidad 40 lleva minutos; para hacerlo en segundos haría falta un servidor con muchos más núcleos.
- **Lichess limita las consultas.** El servidor las hace de una en una y, tras un aviso de límite, espera 60 segundos antes de permitir otra.
- **Solo recuerda lo que se guarda.** Los hallazgos quedan en `repertorio/` cuando se suben a GitHub, y las partidas, en su archivo PGN; el resto de análisis y consultas no se conserva.
- **Las partidas no tienen reloj.** Sirven para jugar sin prisa, no para blitz.
- **La imagen depende del cliente.** Algunos solo se la muestran al modelo o la dejan dentro del resultado de la herramienta.
- **No entrega partidas completas:** da enlaces a Lichess o a Chess.com.
- **La muestra de un rival es parcial.** Las retransmisiones no incluyen todos los torneos y mezclan algunas partidas en línea, sobre todo blitz y bullet. Lichess tampoco enlaza siempre todas las partidas que cuenta.
- **Chess.com va con retraso.** Actualiza sus datos cada 12 o 24 horas, y puede rechazar consultas (403) si detecta tráfico automático; en ese caso la herramienta da un error, no cero partidas. No tiene un explorador de aperturas público: los maestros y las novedades siguen saliendo de Lichess.
- **El Elo medio puede faltar.** Lichess cuenta como 1500 a los oponentes sin Elo, así que por línea solo se muestra si `ratings` los excluye.

## Qué está probado

| Comprobado | Sin comprobar |
|---|---|
| Las siete herramientas de investigación con datos reales | Uso del director por otro modelo o en un hilo nuevo |
| Una investigación completa con el método del director | Cómo muestra cada cliente las instrucciones y el prompt del servidor |
| Filtros de fecha, nivel y ritmo | Análisis de más de 240 segundos |
| Comparación de candidatas y cambio de hilos y memoria | Preparación de rivales, Chess.com y partidas en Windows, fuera de las pruebas automáticas |
| Treinta y cuatro pruebas automáticas, con motor real, con otro simulado y con Lichess y Chess.com simulados | Despliegue en un servidor remoto |
| Stockfish nativo en la nube, hasta profundidad 41 | Compilación nativa en otras máquinas |
| Stockfish nativo en Windows mediante `STOCKFISH_PATH` | |
| Berserk 20261210 y Ethereal 14.40 en Linux: análisis, nombre y aviso de nivel | Un motor real distinto de Stockfish que sí tenga `UCI_Elo` |
| Preparación real contra una cuenta de Lichess y lectura de una cuenta de Chess.com | |
| Tests: sets de las tres dificultades con cuentas reales de Lichess, por el explorador y por descarga directa con la cuenta conectada en Windows | |
| Guardar y actualizar hallazgos en `repertorio/` | Una partida completa entre una persona y el motor |
| Partidas: guardar, retomar, deshacer, tablas y mate, con el motor real | Cómo muestra la imagen cada cliente MCP |
| Nivel: a 2600 ganó 4 de 4 partidas rápidas contra sí mismo a 1320 | Equivalencia del nivel con el Elo de una persona |
