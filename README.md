# Gambit Agent MCP

**Un analista de aperturas para tu asistente de IA.** Conecta Claude, u otro cliente MCP, con Stockfish 19 y con las bases de partidas de Lichess para investigar líneas, preparar rivales y jugar contra el motor conversando en lenguaje normal.

Creado por **[Marco Bulgarini Torres](https://www.linkedin.com/in/marco-bulgarini-torres-918a34249/)**.

[![Pruebas](https://github.com/mbulgarini/gambit-agent-mcp/actions/workflows/pruebas.yml/badge.svg)](https://github.com/mbulgarini/gambit-agent-mcp/actions/workflows/pruebas.yml)
[![Licencia: GPL-3.0](https://img.shields.io/badge/licencia-GPL--3.0-blue.svg)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933.svg)](https://nodejs.org)

*In English: an MCP server that gives your AI assistant Stockfish 19, the Lichess databases and a research method for chess openings. Tool names and docs are in Spanish; ask your assistant in any language. [Read a sample report in English](casos/peon-envenenado-14be2.en.md).*

[Qué hace](#qué-puedes-hacer) · [Ejemplo real](#ejemplo-real) · [Instalación](#instalación) · [Herramientas](#herramientas) · [Cómo funciona](#cómo-funciona) · [Desarrollo](#desarrollo) · [Guía completa](CAPACIDADES.md)

## Qué puedes hacer

| Pide esto | Y obtienes |
|---|---|
| «Investiga 1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.h3 para las blancas» | Un informe con recomendación, evaluación, práctica de maestros, línea crítica y qué memorizar |
| «Busca ideas poco jugadas para las negras en el Dragón Acelerado» | Candidatas que el motor aprueba y los maestros apenas usan |
| «Llevo blancas contra este jugador de Lichess: ¿qué le planteo?» | Su repertorio, dónde se desvía, qué ha cambiado y dónde puntúa peor |
| «¿Con qué aperturas puntúo peor en Chess.com?» | El mismo análisis sobre tus propias partidas |
| «Hazme un set de tests con mis partidas de Lichess» | Diez posiciones tuyas, de una en una: «¿Quién está mejor?», con la solución al contestar |
| «Llevo blancas aquí: ¿qué tengo bien, qué tengo mal y qué hago?» | Puntos fuertes y débiles de los dos bandos, y un plan comprobado con el motor |
| «Juguemos a la ciega, llevo negras, nivel 1800» | Una partida contra Stockfish que puedes retomar otro día |

### Por qué no basta con preguntarle a una IA

- **Los datos salen de herramientas.** El método prohíbe dar jugadas, evaluaciones o porcentajes de memoria, y `posicion` rechaza las jugadas ilegales.
- **«Novedad» no se dice a la ligera.** Antes de guardar un informe con la etiqueta `posible novedad`, el servidor consulta tres bases y lo rechaza si encuentra partidas.
- **Mira a los rivales, no solo al motor.** El informe calcula cuántos jugadores de 2200 o más se equivocan en la posición.
- **Separa hechos e interpretación.** Distingue lo que dice el motor, lo que muestran las partidas y lo que explica la IA.

## Ejemplo real

<img src="casos/peon-envenenado-14be2.png" alt="Siciliana Najdorf, Peón Envenenado, posición tras 14.Ae2" width="360">

En el Peón Envenenado de la Najdorf, los maestros llegan a esta posición y juegan siempre 14.Axf6: 535 de 535 partidas. La investigación encontró **14.Ae2**. No es una novedad ni da ventaja contra el juego exacto, pero casi una de cada cuatro respuestas de jugadores de 2200 o más en línea pierde.

Informe completo: [español](casos/peon-envenenado-14be2.md) · [English](casos/peon-envenenado-14be2.en.md)

## Instalación

Necesitas [Node.js](https://nodejs.org) 22 o posterior, [Git](https://git-scm.com) y unos 230 MB libres, casi todos de Stockfish.

### 1. Consigue tu token de Lichess

1. Entra en Lichess y abre <https://lichess.org/account/oauth/token>. También está en Preferencias → Tokens de acceso a la API.
2. Crea un token **sin marcar ningún permiso**.
3. Cópialo: Lichess no lo vuelve a mostrar.

Es gratis y sirve para consultar partidas. Sin token funcionan el motor, el tablero y el modo partida.

### 2. Descarga el servidor

```sh
git clone https://github.com/mbulgarini/gambit-agent-mcp.git
cd gambit-agent-mcp
npm ci --omit=dev
node src/cli.js posicion
```

La última orden comprueba la instalación: debe responder con la posición inicial y sus jugadas legales.

### 3. Conéctalo a tu cliente

<details open>
<summary><strong>Claude Desktop</strong></summary>

Abre Configuración → Desarrollador → Editar configuración y añade el servidor con la ruta completa de tu copia:

```json
{
  "mcpServers": {
    "ajedrez": {
      "command": "node",
      "args": ["/ruta/completa/gambit-agent-mcp/src/server.js"],
      "env": { "LICHESS_TOKEN": "pega_aqui_tu_token" }
    }
  }
}
```

En Windows, escribe la ruta con barras dobles: `"C:\\Users\\tu_usuario\\gambit-agent-mcp\\src\\server.js"`. Después cierra el programa del todo y ábrelo de nuevo.

</details>

<details>
<summary><strong>Claude Code</strong></summary>

Desde la carpeta `gambit-agent-mcp`, con la ruta completa de tu copia:

```sh
claude mcp add --env LICHESS_TOKEN=pega_aqui_tu_token --transport stdio ajedrez -- node /ruta/completa/gambit-agent-mcp/src/server.js
```

Abre Claude Code en esa misma carpeta para tener también las [skills](#skills).

</details>

<details>
<summary><strong>Otro cliente MCP</strong></summary>

Es un servidor stdio: ejecuta `node /ruta/completa/gambit-agent-mcp/src/server.js` con la variable `LICHESS_TOKEN` en su entorno.

</details>

El token va en la configuración del cliente: el servidor no lee archivos `.env`. No compartas esa configuración ni la subas a un repositorio. Si el token se filtra, revócalo en la misma página de Lichess.

**Por npm:** todavía no está publicado. Cuando lo esté, bastará con `"command": "npx"` y `"args": ["-y", "gambit-agent-mcp"]`, sin descargar el repositorio.

**Para actualizar:** `git pull`, `npm ci --omit=dev` y reinicia el cliente.

### 4. Haz tu primera investigación

Elige el prompt `investigar-apertura` si tu cliente muestra los prompts de los servidores, o copia el texto de [PROMPT.md](PROMPT.md). También puedes pedirlo con tus palabras.

## Herramientas

Veinte herramientas. Parámetros, valores por defecto y casos de uso en [CAPACIDADES.md](CAPACIDADES.md).

| Grupo | Herramienta | Uso |
|---|---|---|
| **Método** | `director_metodo` | Qué herramienta usar, cuándo y con qué formato de informe |
| **Investigar** | `posicion` | Valida jugadas y devuelve FEN y jugadas legales |
| | `analizar_motor` | Varias líneas, comparación de candidatas, evaluación y WDL |
| | `valorar_posicion` | Peones, casillas, actividad, reyes y piezas sin defensa de los dos bandos |
| | `explorar_partidas` | Estadísticas y partidas: maestros, retransmisiones y Lichess |
| | `evaluacion_nube` | Evaluaciones ya guardadas en Lichess |
| | `buscar_novedad` | Primera posición de una línea sin partidas de maestros, contrastada con otras bases |
| **Informes** | `informe_guardar`, `informe_ver` | Guarda y consulta informes en Markdown |
| **Rivales** | `buscar_jugador` | Id FIDE por nombre, o datos de una cuenta de Chess.com |
| | `preparar_rival` | Repertorio, desvíos, cambios recientes y dónde puntúa peor |
| **Jugar** | `partida_nueva` | Color, nivel (1320 a 3190 Elo o máximo), con tablero o a la ciega |
| | `partida_jugar` | Hace tu jugada y devuelve la respuesta del motor |
| | `partida_ver` | Lista las partidas guardadas o retoma una, con su PGN |
| | `partida_gestionar` | Deshacer, abandonar, ofrecer tablas o continuar |
| **Entrenar** | `test_generar` | Set de 10 tests «¿Quién está mejor?» con tus partidas de Lichess y la dificultad que elijas |
| | `test_siguiente` | Muestra el siguiente test, sin la respuesta |
| | `test_responder` | Guarda tu respuesta y da la solución, la línea y el enlace a tu partida |
| | `test_ver` | Lista los sets guardados, o da el resultado y los fallos de uno |
| **Tablero** | `tablero` | Imagen PNG de una posición |

En las partidas, las jugadas van en notación española (`Cf3`, `0-0`; `Rg1` es rey). Para usar la inglesa, dilo al empezar. Las demás herramientas usan notación inglesa o UCI; tu asistente se encarga de traducir.

## Cómo funciona

```mermaid
flowchart LR
    U[Tu petición] --> C[Cliente MCP]
    C <--> G[Gambit Agent]
    D[Método<br>src/director.md] --> G
    G <--> S[Stockfish 19<br>en tu equipo]
    G <--> L[Lichess<br>maestros, torneos, en línea]
    G <--> H[Chess.com<br>partidas públicas]
    G --> R[Informes .md, partidas .pgn<br>y tests .json]
```

El [método de investigación](src/director.md) viaja dentro del servidor, así que funciona en cualquier cliente. Sus fases:

1. **Validar** la línea y buscar informes anteriores.
2. **Consultar la práctica:** maestros, retransmisiones y Lichess de 2200 o más.
3. **Evaluar** con la nube de Lichess y con Stockfish.
4. **Contrastar** la jugada del motor con la habitual, en una misma búsqueda.
5. **Clasificar:** posible novedad, rareza prometedora, arma práctica, variante crítica o línea principal.
6. **Medir la dificultad práctica:** cuántos rivales fallan.
7. **Comprobar la línea crítica** hasta su posición final.

### Skills

En `.claude/skills/` hay cinco guías que Claude Code carga al abrirse en esta carpeta:

| Skill | Para qué |
|---|---|
| `investigar-apertura` | Aplicar el método y guardar los hallazgos en `repertorio/` |
| `preparar-rival` | Preparar una partida contra un jugador concreto |
| `jugar-partida` | Jugar contra el motor, retomar la partida y analizarla al terminar |
| `entrenar-evaluacion` | Servir los tests de uno en uno, salir, retomar y repasar los fallos |
| `valorar-posicion` | Explicar quién está mejor, qué puntos fuertes y débiles hay y qué plan seguir |

## Configuración

| Variable | Significado |
|---|---|
| `LICHESS_TOKEN` | Token personal de Lichess, sin permisos. Necesario para consultar partidas |
| `STOCKFISH_PATH` | Ruta de un Stockfish nativo, más rápido, o de otro motor UCI. Si falta, se usa el Stockfish WebAssembly incluido |
| `ENGINE_THREADS`, `ENGINE_HASH_MB` | Recursos del motor. Por defecto, todos los núcleos (máximo 16) y 256 MB |
| `REPERTORIO_DIR` | Carpeta de los informes. Por defecto, `.gambit-agent-mcp/repertorio` en tu carpeta de usuario; `repertorio/` si se arranca con `tool.sh` o `start.sh` |
| `PARTIDAS_DIR` | Carpeta de las partidas. Por defecto, `.gambit-agent-mcp/partidas` en tu carpeta de usuario |
| `TESTS_DIR` | Carpeta de los sets de tests. Por defecto, `.gambit-agent-mcp/tests` en tu carpeta de usuario |

**Motor más rápido.** En Linux, `sh native.sh` compila Stockfish para tu máquina y el servidor lo usa solo: de 2,1 a 2,8 veces más posiciones por segundo en nuestras pruebas. En Windows o Mac, descarga Stockfish e indica su ruta en `STOCKFISH_PATH`.

**Otros motores UCI.** `STOCKFISH_PATH` admite también otros motores; hemos probado Berserk 20261210 y Ethereal 14.40. Los análisis y las partidas guardadas llevan el nombre del motor que trabajó. El nivel de juego solo funciona si el motor tiene la opción `UCI_Elo`, y esos dos no la tienen: si pides 1800, el servidor te avisa en vez de jugar a plena fuerza sin decirlo. Para jugar con nivel, quita `STOCKFISH_PATH` y usa el Stockfish incluido.

**Privacidad.** El motor, los informes, las partidas y los tests se quedan en tu equipo. El servidor solo se conecta a `lichess.org`, `explorer.lichess.org` y `api.chess.com`, para enviar la posición, el jugador o la cuenta que consultas. Tu asistente de IA sí recibe los resultados.

## Problemas frecuentes

| Síntoma | Solución |
|---|---|
| «Lichess exige un token personal válido» | Falta `LICHESS_TOKEN` en la configuración del cliente, o el token caducó o se revocó |
| «Lichess limitó las consultas» | Espera un minuto y repite |
| El servidor no aparece en el cliente | Usa la ruta completa a `src/server.js`, comprueba `node --version` (22 o posterior) y reinicia el cliente |
| El motor va lento | Usa un Stockfish nativo, como se explica en [Configuración](#configuración) |
| No veo la imagen del tablero | Algunos clientes solo se la muestran al modelo, o hay que desplegar el resultado de la herramienta |

## Límites

- Cero partidas en estas bases no demuestra que una jugada sea nueva: pueden faltar partidas recientes, por correspondencia o privadas.
- El motor dice qué jugada es mejor, no por qué. Las explicaciones las escribe la IA y conviene que las revise un jugador fuerte.
- El WDL del motor estima partidas entre motores, no entre personas.
- Lichess admite una consulta a la vez y puede limitar el uso.
- Revisa las condiciones de Chess.com antes de usar sus datos con IA o con fines comerciales.

La lista de lo que está probado y lo que no está en [CAPACIDADES.md](CAPACIDADES.md#qué-está-probado).

## Desarrollo

Node.js sin compilación ni TypeScript, con el SDK oficial de MCP. Los datos externos se simulan en las pruebas; el motor es real.

```sh
npm ci
npm test                 # Lichess y Chess.com simulados, motor real
npm run test:package     # instala el paquete en una carpeta vacía y lo arranca con npx
npm run tool -- analizar_motor '{"jugadas":"1.e4 c5 2.Nf3 d6","segundos":30}'
```

| Ruta | Contenido |
|---|---|
| `src/tools.js` | Definición y parámetros de las herramientas |
| `src/director.md` | Método de investigación y formato del informe |
| `src/valorar.md`, `src/valoracion.js` | Método para valorar una posición y medición de sus rasgos |
| `src/engine.js`, `src/lichess.js`, `src/chesscom.js` | Motor y fuentes de datos |
| `src/rival.js`, `src/partida.js`, `src/informes.js`, `src/tests.js` | Preparación de rivales, partidas, informes y tests |
| `test/` | Pruebas; GitHub Actions las ejecuta en Linux y Windows |
| `casos/` | Investigaciones publicadas |

- **Claude Code en esta carpeta:** `.mcp.json` conecta el servidor y `start.sh` instala las dependencias la primera vez. Necesita `sh`; en Windows, o para indicar el token, usa `claude mcp add`.
- **Sin cliente MCP:** `sh tool.sh <herramienta> '<json>'` ofrece lo mismo por terminal.
- **Por HTTP:** `npm run start:http` publica el servidor en `/mcp` (Streamable HTTP). Exige `MCP_AUTH_TOKEN`, debe ir detrás de HTTPS, y quien tenga ese secreto ve todos los informes y partidas.

Los errores y las propuestas son bienvenidos en [Issues](https://github.com/mbulgarini/gambit-agent-mcp/issues). Incluye la línea o el FEN y, si puedes, la salida de la herramienta.

## Apoya el proyecto

Gambit Agent es gratuito y de código abierto. Si te sirve, puedes [apoyarlo en GitHub Sponsors](https://github.com/sponsors/mbulgarini) para ayudar a mantenerlo y mejorarlo.

## Autor

**Marco Bulgarini Torres** · [LinkedIn](https://www.linkedin.com/in/marco-bulgarini-torres-918a34249/) · [GitHub](https://github.com/mbulgarini)

## Licencia

Copyright © 2026 Marco Bulgarini Torres. Publicado bajo la licencia [GPL-3.0](LICENSE). Usa [Stockfish.js](https://github.com/nmrugg/stockfish.js), también GPL-3.0, que npm instala como dependencia. Las piezas del tablero son las «cburnett», de Colin M.L. Burnett (GPL v2 o posterior), y la imagen se genera con [resvg-wasm](https://github.com/thx/resvg-js) (MPL-2.0).

Proyecto independiente, sin relación con Lichess, Chess.com, Stockfish ni Anthropic.
