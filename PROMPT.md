# Prompt para investigar una apertura

El método está dentro del servidor, así que el encargo puede ser corto. Hay dos formas de usarlo:

- **Con un clic:** si tu cliente muestra los prompts de los servidores MCP, elige `investigar-apertura` y rellena la línea, el color, lo que buscas y el nivel. En Claude Code: `/mcp__ajedrez__investigar-apertura`.
- **Copiando este texto** en cualquier cliente conectado al servidor, o en un hilo de un proyecto que tenga este repositorio:

```text
Investiga esta apertura. Llama primero a `director_metodo` y sigue sus fases y su formato de informe. Si no tienes esa herramienta, usa la skill `investigar-apertura`.

Línea, FEN u objetivo: [por ejemplo: 1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.h3, o «busca novedades para las negras en el Dragón Acelerado»]
Juego con: [blancas o negras]
Busco: [ventaja, solidez o una sorpresa práctica]
Nivel y ritmo: [por ejemplo: 2100, partidas lentas]
```

Las jugadas van en notación inglesa (`Nf3`, no `Cf3`), sin variantes entre paréntesis. Para cambiar el método, edita [src/director.md](src/director.md).
