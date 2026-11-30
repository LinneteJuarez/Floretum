# Floretum

Archivo visual de dalias construido con React, Vite, Three.js y Spark (Gaussian splats).

## Estructura

```
src/
  main.jsx            enrutador por hash: "#/" inicio, "#/<id>" visor de esa flor
  pages/Home.jsx      inicio: título Floretum y cuadrícula de cartas 3D
  pages/SpecimenPage.jsx  visor de la flor con el anillo de botones y Genius Loci
  components/         FlowerCard (carta con inclinación 3D), SplatViewer, OrbitMenu, Dock, GeniusLoci
  style.css           sistema visual y responsive
  data/specimens.js   catálogo de especies (cada una genera una carta en el inicio)
  lib/scanUrl.js      URL de los escaneos (proxy en dev, R2 en producción)
  audio/              sonificación de la nube de puntos (Tone.js)
  shaders/            material GPU de la nube de puntos
public/
  audio/              samples usados por la sonificación
  fonts/              Hatton y Hanken Grotesk
  data/               base de datos biocultural (xlsx)
scripts/              conversión de PLY de Houdini a .spz y .points.bin
```

Los escaneos pesados (`dalia-moco-full.spz` y `dalia-moco-full.points.bin`) no están en el repositorio: se sirven desde el bucket R2.

## Ejecutar en local

```bash
npm install
npm run dev
```

Abre http://localhost:3002. En desarrollo, Vite redirige `/scans/*` al bucket R2 (`VITE_SCAN_BASE_URL`), por lo que el modelo se ve sin configurar CORS en R2.

## Editar una especie

1. Agrega un objeto en `src/data/specimens.js` con `file` (`.spz`) y `pointsFile` (`.points.bin`).
2. Sube ambos archivos al bucket R2.
3. Mantén el mismo `center` para el Gaussian y la nube de puntos.
4. Ajusta `cameraDistance` solo si el encuadre inicial lo necesita.

## Editar el efecto de partículas

Valores al inicio de `src/shaders/pointCloud.js`: `POINT_CLOUD_POINT_SIZE`, `POINT_CLOUD_RENDER_FPS`, `POINT_CLOUD_CAMERA_SCALE`. El ruido corre en la GPU.

## Regenerar los escaneos desde Houdini

```powershell
node scripts/convert-dalia-full.mjs 'D:/CC/TESIS/Gaussians/cleanGaussians/dalia_MOCO.ply'   # .points.bin y .splat
npm run convert:spz                                                                         # .splat -> .spz
```

Los archivos se guardan en `public/scans/` (ignorada por git); súbelos a R2.

## Producción y Cloudflare

- Compilar: `npm run build` (salida en `dist/pages`). Desplegar: `npx wrangler deploy`.
- Define `VITE_SCAN_BASE_URL` con la URL HTTPS del bucket R2. Si se omite, usa el bucket `r2.dev` de prueba.
- En R2, permite `GET` desde el origen del sitio desplegado.
- Genius Loci recupera fragmentos de las hojas `Flores` y `Fuentes` del xlsx, de `server/data/jardonosofia.json` y de las reglas en `server/data/sonificacion.json`. El modelo redacta con lo recuperado y devuelve el id de lo que usó. `node scripts/probe-retrieval.mjs "¿cuánto mide?"` prueba la búsqueda sin llamar al modelo. En local, las preguntas sin respaldo se guardan en `server/logs/preguntas-sin-respuesta.jsonl` (no se versiona).
- Agente de sonido: `node scripts/build-sound-profile.mjs` mezcla el CSV de los Gaussianos con la base biocultural y genera `src/data/soundProfiles.json`. Vuelve a correrlo cuando cambie el xlsx o el CSV.
- Para desarrollo local, copia `.env.example` a `.env` y define `OPENROUTER_API_KEY`. En producción, el Worker `floretum` lee `OPENROUTER_API_KEY` como secreto de ejecución. Si ya aparece como secreto en **Workers & Pages → floretum → Settings → Variables and Secrets**, vuelve a desplegar el código con `npm run build` y `npx wrangler deploy`. Si falta el secreto en ese Worker, configúralo desde el panel o con `npx wrangler secret put OPENROUTER_API_KEY`.
- La ruta del agente es `POST /api/genius-loci` en ambos entornos. `npx wrangler dev` sirve el Worker y los archivos del build para probarlos juntos.
- Para probar el build: `npm run preview -- --mode pages --configLoader native` (requiere permitir `http://localhost:4173` en R2).
