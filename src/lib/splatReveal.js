// Revelado del Gaussian de abajo hacia arriba.
// Un modificador de Spark (dyno) controla en GPU qué splats son visibles según
// su altura, con un umbral algo aleatorio por splat para que el frente no sea
// una línea recta y los puntos "broten" con un pequeño desplazamiento.
export const SPLAT_REVEAL_DURATION_MS = 8000;

const BAND = 0.16; // ancho (fracción de la altura) del frente de aparición
const JITTER = 0.25; // aleatoriedad del umbral por splat
const SCATTER = 0.35; // desplazamiento lateral inicial (unidades de escena)
const RISE = 0.6; // cuánto suben los splats al aparecer

export async function createSplatReveal() {
  const { dyno } = await import('@sparkjsdev/spark');
  const progress = dyno.dynoFloat(0);
  const minY = dyno.dynoFloat(0);
  const maxY = dyno.dynoFloat(1);

  const reveal = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, t: 'float', minY: 'float', maxY: 'float' },
    outTypes: { gsplat: dyno.Gsplat },
    globals: () => [
      dyno.unindent(`
        vec3 splatRevealHash(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }
      `),
    ],
    statements: ({ inputs, outputs }) => dyno.unindentLines(`
      ${outputs.gsplat} = ${inputs.gsplat};
      {
        vec3 rnd = splatRevealHash(${inputs.gsplat}.center * 41.0);
        float h = clamp((${inputs.gsplat}.center.y - ${inputs.minY}) / max(${inputs.maxY} - ${inputs.minY}, 0.0001), 0.0, 1.0);
        float threshold = h + (rnd.x - 0.5) * 2.0 * ${JITTER.toFixed(3)};
        float front = ${inputs.t} * (1.0 + ${BAND.toFixed(3)} + ${JITTER.toFixed(3)});
        float a = clamp((front - threshold) / ${BAND.toFixed(3)}, 0.0, 1.0);
        a = a * a * (3.0 - 2.0 * a);
        if (a <= 0.0) {
          ${outputs.gsplat}.flags = 0u;
        } else {
          float rest = 1.0 - a;
          ${outputs.gsplat}.center += vec3(rnd.y - 0.5, -${RISE.toFixed(3)} * rnd.z, rnd.z - 0.5) * ${SCATTER.toFixed(3)} * rest
            + vec3(0.0, -${RISE.toFixed(3)} * rest, 0.0);
          ${outputs.gsplat}.scales *= mix(0.35, 1.0, a);
          ${outputs.gsplat}.rgba.a *= a;
        }
      }
    `),
  });

  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => ({
    gsplat: reveal.apply({ gsplat, t: progress, minY, maxY }).gsplat,
  }));

  return {
    modifier,
    setRange(min, max) {
      minY.value = min;
      maxY.value = max;
    },
    setProgress(value) {
      progress.value = value;
    },
  };
}

// Rango vertical robusto (ignora flotantes sueltos) a partir de una muestra.
export function sampleHeightRange(splats, stride = 8) {
  const samples = [];
  let counter = 0;
  splats.forEachSplat((_index, center) => {
    if (counter++ % stride === 0) samples.push(center.y);
  });
  if (!samples.length) return [0, 1];
  const sorted = Float32Array.from(samples).sort();
  return [sorted[Math.floor(sorted.length * 0.003)], sorted[Math.floor(sorted.length * 0.997)]];
}

export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
