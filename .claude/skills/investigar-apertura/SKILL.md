---
name: investigar-apertura
description: Investiga una línea de apertura con motor y bases de partidas, y guarda los hallazgos en el repertorio. Úsala para evaluar variantes, comparar candidatas, buscar posibles novedades o consultar hallazgos guardados.
---

# Investigar una apertura

Usa las herramientas del servidor MCP `ajedrez`. Si no están disponibles en la sesión, ejecuta las mismas por terminal desde la raíz de este repositorio (tres carpetas por encima de esta skill); la primera vez instala sus dependencias:

```sh
sh tool.sh analizar_motor '{"jugadas":"1.e4 c5","segundos":30,"lineas":3}'
sh tool.sh explorar_partidas '{"jugadas":"1.e4 c5","base":"masters"}'
```

Antes de una investigación que necesite el motor, ejecuta `sh native.sh` una vez por sesión: compila Stockfish nativo, más rápido, y las herramientas lo usan solas. Si falla, sigue con la versión WebAssembly y dilo en el informe.

El método, las etiquetas y el formato del informe están en `src/director.md`, la misma guía que el servidor entrega con `director_metodo`. **Léela antes de empezar y sigue sus fases.** Parámetros: `src/tools.js`. Lanza las búsquedas del motor de una en una, porque cada una usa todos los núcleos.

## Qué añade trabajar en este repositorio

1. Antes de la fase 1, ejecuta `git pull` si el repositorio tiene un remoto, para ver los informes más recientes.
2. Guarda con `informe_guardar`: por `tool.sh` o `start.sh`, los informes van a `repertorio/`. Si el informe es largo, escribe el JSON en un archivo temporal y pásalo con `"$(cat archivo.json)"`.
3. Guarda solo lo que aporte: una etiqueta distinta de `línea principal`, o un informe completo que el usuario haya pedido. Si no hay nada que lo merezca, dilo.

## Subir los hallazgos

Si el repositorio es del usuario, sube cada hallazgo a GitHub sin incluir otros cambios; los archivos de una sesión en la nube se pierden si no se suben. Si es una copia de un repositorio ajeno, deja el archivo en `repertorio/` y di dónde está.

```sh
git add repertorio/ && git commit -m "Repertorio: <apertura>, <jugada clave>" -- repertorio/
git pull --rebase && git push
```

Trabaja en la rama principal, salvo que la tarea ya use otra. Si no puedes subirlo, dilo y entrega el archivo; no digas que quedó guardado.

Termina con el enlace al archivo guardado, si lo hay.
