import * as Tone from 'tone';
import { classifyColor, greenPart } from './regions.js';
import {
  HOVER_LEVEL, LOOP_SECONDS, composeHarmony, composeMelody, hoverNote, scaleNote,
} from './composer.js';
import { samplePointCloud } from './samplePointCloud.js';

const SAMPLE_INTERVAL = 85;
const BASE_BPM = 60;
const PULSE_ANGLE = Math.PI / 9;
const toNote = (midi) => Tone.Frequency(midi, 'midi').toNote();
const lerp = (from, to, amount) => from + (to - from) * amount;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Toca la personalidad sonora de una flor: bucle de melodía + armonía por secciones,
// y capas que responden al cursor, al zoom y a la rotación.
export function playFlower({
  profile, instruments, points, specimen, host, viewerRef, getPointer,
}) {
  const { sonido, cuantitativo } = profile;
  const [main, second = main] = instruments;
  const [centerX, , centerZ] = specimen.center;

  const output = new Tone.Gain(0).toDestination();
  const limiter = new Tone.Limiter(-3).connect(output);
  const reverb = new Tone.Freeverb({
    roomSize: 0.55 + 0.3 * sonido.densidad,
    dampening: 2800,
    wet: 0.12 + 0.2 * sonido.densidad,
  }).connect(limiter);
  const panner = new Tone.Panner(0).connect(reverb);
  instruments.forEach((instrument) => instrument.connect(panner));
  const finalGain = Tone.dbToGain(sonido.ganancia + 6);

  const voices = { main, second };
  function play(voice, midi, duration, time, velocity, pan = 0) {
    panner.pan.setValueAtTime(pan, time);
    voices[voice].triggerAttackRelease(toNote(midi), duration, time, clamp(velocity, 0.02, 1));
  }

  // Bucle general: la floración (timbre y melodía) y la armonía de abajo hacia arriba.
  const transport = Tone.getTransport();
  transport.bpm.value = BASE_BPM;
  const events = [...composeMelody(profile), ...composeHarmony(profile)];
  const part = new Tone.Part((time, event) => {
    play(event.voice, event.midi, event.duration, time, event.velocity, event.pan);
  }, events.map((event) => [event.time, event]));
  part.loop = true;
  part.loopEnd = LOOP_SECONDS;
  part.start(transport.seconds + 0.1);
  if (transport.state !== 'started') transport.start();
  output.gain.rampTo(finalGain, 0.2);

  // Estado de interacción.
  let previousPointer = null;
  let pointerSpeed = 0;
  let lastPart = null;
  let lastTrigger = -Infinity;
  let counter = 0;
  let bpmMultiplier = 1;
  let lastAzimuth = null;
  let turned = 0;
  let lastPulse = -Infinity;

  function updateRhythm(camera, now) {
    const { x, y, z } = camera.position;
    const distance = Math.hypot(x - centerX, y - specimen.center[1], z - centerZ);

    // Zoom: más cerca = más lento. A distancia de reposo el ritmo es el de la melodía.
    const multiplier = clamp((distance / specimen.cameraDistance) ** 0.45, 0.55, 1.25);
    if (Math.abs(multiplier - bpmMultiplier) > 0.02) {
      bpmMultiplier = multiplier;
      transport.bpm.rampTo(BASE_BPM * multiplier, 0.4);
    }

    // Rotación: un pulso grave cada cierto ángulo recorrido.
    const azimuth = Math.atan2(x - centerX, z - centerZ);
    if (lastAzimuth !== null) {
      let delta = azimuth - lastAzimuth;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      turned += delta;
    }
    lastAzimuth = azimuth;
    if (Math.abs(turned) >= PULSE_ANGLE) {
      turned = 0;
      if (now - lastPulse > 0.14) {
        lastPulse = now;
        play('main', scaleNote(sonido, -5), 0.5, now + 0.02, sonido.velocidad * 0.5, 0);
      }
    }
  }

  function regionPart(region) {
    const kind = classifyColor(region.red, region.green, region.blue);
    if (kind === 'petalo') return 'petalo';
    if (kind === 'verde') return greenPart(region.world.x, region.world.y, region.world.z, cuantitativo.tallos);
    return null;
  }

  function updateHover() {
    const camera = viewerRef.current?.camera;
    if (!camera || document.hidden) return;
    const now = Tone.now();
    updateRhythm(camera, now);

    const pointer = getPointer();
    const region = pointer
      ? samplePointCloud(points, camera, host.getBoundingClientRect(), pointer)
      : null;
    const hovered = region ? regionPart(region) : null;

    if (!hovered) {
      lastPart = null;
      previousPointer = null;
      pointerSpeed = 0;
      return;
    }

    if (previousPointer) {
      const distance = Math.hypot(pointer.x - previousPointer.x, pointer.y - previousPointer.y);
      pointerSpeed = 0.45 * pointerSpeed + 0.55 * (distance / Math.max(now - previousPointer.time, 0.001));
    }
    previousPointer = { ...pointer, time: now };

    // Textura: moviéndose entre los pétalos las notas son cortas y se encimen;
    // quieto sobre una parte, las notas son largas y espaciadas.
    const motion = clamp(pointerSpeed / 650, 0, 1);
    const interval = lerp(1.1, 0.14, motion) * lerp(1.15, 0.85, sonido.densidad);
    if (hovered === lastPart && now - lastTrigger < interval) return;

    const proximity = Math.min(1, specimen.cameraDistance / Math.max(region.depth, 0.001));
    const weight = Math.min(1, 0.35 + Math.sqrt(region.count) * 0.05);
    const velocity = sonido.velocidad * HOVER_LEVEL[hovered] * weight * (0.5 + 0.5 * proximity);
    const voice = hovered === 'hoja' ? 'second' : 'main';
    const duration = lerp(3, 0.35, motion);
    play(voice, hoverNote(sonido, hovered, counter), duration, now + 0.02, velocity, region.pan * 0.7);
    counter += 1;
    lastPart = hovered;
    lastTrigger = now;
  }

  const timer = window.setInterval(updateHover, SAMPLE_INTERVAL);

  return () => {
    window.clearInterval(timer);
    part.dispose();
    output.gain.rampTo(0, 0.08);
    transport.bpm.value = BASE_BPM;
    window.setTimeout(() => {
      instruments.forEach((instrument) => instrument.dispose());
      panner.dispose();
      reverb.dispose();
      limiter.dispose();
      output.dispose();
    }, 200);
  };
}
