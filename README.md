# PoolBoard

Un estudio de música en el navegador, al estilo de un FL Studio simplificado y pensado para jugar con voces: alargarlas, acortarlas, afinarlas, doblarlas, trocearlas y distorsionarlas.

**Abrir la app:** https://thepoolsch.github.io/PoolBoard/

![Editor de samples con una curva de pitch bend sobre una voz](docs/sample-editor.png)

Todo ocurre en tu navegador. No hay servidor ni cuentas, y tus audios no salen de tu ordenador.

## Qué incluye

- **Channel rack:** secuenciador por pasos y patterns.
- **Piano roll:** con tus propios sonidos, escala resaltada, teclado del PC y MIDI. La franja inferior edita, nota por nota, **Velocity**, **Slide in** y **Fade in**.
- **Sample editor:** stretch sin cambiar el tono, pitch, formantes, curva de pitch bend, warp, slices, reverse, drive y crush. También graba del micrófono.
- **Sintetizador:** dos osciladores, unison, FM, filtro, wobble, vibrato y glide entre notas que se tocan.
- **Playlist:** patterns, audio estirable y automatización.
- **Mixer:** EQ, filtro, distorsión, bitcrusher, chorus, delay, reverb, compresor, limitador y sidechain (con **Hold**, la pista sigue baja mientras dura la nota que lo dispara).
- **Proyecto:** autoguardado, deshacer, archivo `.poolboard` con los audios dentro y exportación a WAV de 24 bits.

## Primeros pasos con una voz

1. Pulsa **Import** (o arrastra el archivo) para cargar una acapella, o **Record** para grabarte.
2. En **Sample editor**, recorta con los tiradores amarillos y usa **Fit to…** para encajarla en compases.
3. En **Pitch bend**, haz clic sobre la onda para dibujar cómo sube o baja el tono.
4. En **Slices**, pulsa **Detect** y luego **Send to piano roll**: cada sílaba queda en una tecla desde C4.
5. Arrastra sonidos y patterns a la playlist. Con la herramienta **Stretch**, tira del borde derecho para alargarlos.

Para ver todas estas técnicas en uso, abre **File → Load vocal demo** (*Corner Pocket*). Su voz es sintetizada por código.

## Que una nota no entre de golpe

En el piano roll, elige qué edita la franja de abajo:

- **Slide in:** semitonos desde los que la nota sube (o baja) hasta su tono. Arrastra por debajo de la línea central para que suba.
- **Fade in:** tiempo que tarda en llegar a todo su volumen. También es lo que dura el **Slide in**.

El clic derecho sobre la franja quita el valor. Funciona con sintetizadores y con tus propios sonidos. La pista *Melody* de la canción usa las dos.

## La canción que se abre por defecto

La primera vez se abre *In for the Kill (remake)*: una recreación instrumental del remix que hizo Skrillex de *In for the Kill*, de La Roux. Son 184 compases a 145 BPM en sol# menor. Un sintetizador toca la melodía de la voz.

- **Créditos:** la canción es de Elly Jackson y Ben Langmaid (La Roux), y el remix, de Skrillex. Esta versión no es oficial ni tiene relación con ellos.
- **Qué contiene:** ni un fragmento de audio del original. Todo se genera en tu navegador al abrir la app.
- **Cómo se hizo:** las notas se transcribieron del remix. Los growls, los acordes y los hats salen de tablas de volumen por bandas y de tono, medidas en la grabación (`src/audio/songTables.ts`).
- **Para volver a ella:** **File → Load demo song**.

### Hasta dónde llega el stretch

Ningún algoritmo estira sin pérdida. Entre 50% y 200% la voz debería sonar limpia; más allá se oyen artefactos, que en este género suelen usarse como efecto. Siempre se parte del audio original, así que editar muchas veces no degrada el sonido.

La app no separa la voz de una canción ya mezclada: necesitas una acapella o una grabación.

## Desarrollo

Requiere Node 22.

```bash
npm install
npm run dev
```

| Comando | Qué hace |
|---|---|
| `npm test` | Pruebas unitarias, incluida la precisión del stretch |
| `npm run e2e` | Pruebas en Chromium (antes: `npx playwright install chromium`) |
| `npm run build` | Genera `dist/`, que se puede servir desde cualquier hosting estático |

### Cómo está hecho

| Carpeta | Contenido |
|---|---|
| `src/audio/stretchCore.ts` | Stretch y pitch sobre el WASM de [signalsmith-stretch](https://signalsmith-audio.co.uk/code/stretch/) (MIT), ejecutado en Web Workers |
| `src/audio/scheduler.ts` | Qué suena en cada momento, sin depender de Web Audio |
| `src/audio/graph.ts` | Grafo de audio, el mismo en directo y al exportar |
| `src/audio/effects/`, `src/audio/instruments/` | Efectos, sampler y sintetizador |
| `src/audio/formantSynth.ts`, `src/audio/songSounds.ts` | Sonidos de la canción por defecto, sintetizados en Web Workers |
| `src/state/killSong.ts`, `src/state/demo.ts` | La canción por defecto y la demo vocal |
| `src/state/`, `src/storage/` | Proyecto, historial y guardado |
| `src/ui/` | Interfaz (React y canvas) |

Cada push a `main` pasa las pruebas y publica en GitHub Pages. La primera vez hay que activarlo en **Settings → Pages → Source: GitHub Actions**.
