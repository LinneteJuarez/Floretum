import { useEffect, useState } from 'react';
import * as Tone from 'tone';
import { loadPointCloud } from './pointCloud.js';
import { getSoundProfile } from './soundProfile.js';
import { loadInstrument } from './instruments.js';
import { playFlower } from './flowerPlayer.js';

export default function SpecimenAudio({
  specimen, hostRef, viewerRef, ready, enabled, onEnabledChange,
}) {
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const host = hostRef.current;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.intersectionRatio >= 0.2);
    }, { threshold: 0.2 });
    observer.observe(host);
    return () => observer.disconnect();
  }, [hostRef]);

  useEffect(() => {
    if (!enabled || !visible || !ready) return;

    const controller = new AbortController();
    const host = hostRef.current;
    let pointer = null;
    let stopPlayback = null;

    function trackPointer(event) {
      const overButton = event.target.closest('.viewer-sound-toggle');
      pointer = event.pointerType === 'mouse' && !overButton
        ? { x: event.clientX, y: event.clientY }
        : null;
    }

    function clearPointer() {
      pointer = null;
    }

    host.addEventListener('pointermove', trackPointer);
    host.addEventListener('pointerleave', clearPointer);
    host.addEventListener('pointercancel', clearPointer);

    async function prepare() {
      try {
        const profile = getSoundProfile(specimen.dataId);
        if (!profile) throw new Error('Esta flor todavía no tiene perfil sonoro.');
        const names = [profile.sonido.instrumento, profile.sonido.instrumentoSecundario].filter(Boolean);
        const [points, ...instruments] = await Promise.all([
          loadPointCloud(specimen, controller.signal),
          ...names.map((name) => loadInstrument(name, controller.signal)),
        ]);
        if (controller.signal.aborted) {
          instruments.forEach((instrument) => instrument.dispose());
          return;
        }
        stopPlayback = playFlower({
          profile, instruments, points, specimen, host, viewerRef, getPointer: () => pointer,
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        controller.abort();
        console.error('Error de reproducción de la dalia', error);
        setError(error.message);
      }
    }

    prepare();
    return () => {
      controller.abort();
      stopPlayback?.();
      host.removeEventListener('pointermove', trackPointer);
      host.removeEventListener('pointerleave', clearPointer);
      host.removeEventListener('pointercancel', clearPointer);
    };
  }, [enabled, visible, ready, specimen, hostRef, viewerRef]);

  async function toggleSound() {
    if (enabled) {
      onEnabledChange(false);
      return;
    }
    setError('');
    try {
      await Tone.start();
      onEnabledChange(true);
    } catch (error) {
      console.error('No se pudo activar el audio', error);
      setError('No se pudo activar el audio.');
    }
  }

  return (
    <>
      <button
        type="button"
        className="viewer-sound-toggle"
        onClick={toggleSound}
        aria-label="Sonido de la dalia"
        aria-pressed={enabled}
        title={enabled ? 'Silenciar sonido' : 'Activar sonido'}
      >
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4" />
          {!enabled && <path className="viewer-sound-slash" d="M3 3l18 18" />}
        </svg>
      </button>
      {error && <p className="viewer-sound-error" role="alert">{error}</p>}
    </>
  );
}
