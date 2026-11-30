import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { specimens } from '../data/specimens';
import OrbitMenu from '../components/OrbitMenu.jsx';
import Dock from '../components/Dock.jsx';
import GeniusLoci from '../components/GeniusLoci.jsx';
import SplatViewer from '../components/SplatViewer.jsx';
import { TOPICS, useGeniusLoci } from '../lib/useGeniusLoci';

export default function SpecimenPage({ initialIndex = 0 }) {
  // Una sola pantalla: título fijo, la flor al centro y todo lo demás en el anillo de botones.
  // Cada botón le pide a Genius Loci que cuente ese tema; el panel lateral es su conversación.
  const [specimenIndex, setSpecimenIndex] = useState(initialIndex);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [activeId, setActiveId] = useState('genius');
  const [focus, setFocus] = useState(null);
  const specimen = specimens[specimenIndex];
  const guide = useGeniusLoci(specimen);

  // Los comentarios sobre la experiencia solo llegan si el panel está abierto.
  const live = useRef({});
  live.current = { dockOpen, soundEnabled, guide };

  const items = useMemo(() => [
    { id: 'genius', label: 'Genius Loci', primary: true },
    ...TOPICS.map(({ id, label }) => ({ id, label, visited: guide.explored.includes(id) })),
  ], [guide.explored]);

  useEffect(() => {
    document.title = `Floretum · ${specimen.name}`;
  }, [specimen.name]);

  useEffect(() => {
    if (soundEnabled && live.current.dockOpen) live.current.guide.react('sonido', true);
  }, [soundEnabled]);

  const handleReady = useCallback(() => {
    setDockOpen(true);
    setActiveId('genius');
    live.current.guide.introduce();
  }, []);

  const handleExperience = useCallback((event) => {
    if (live.current.dockOpen) live.current.guide.react(event, live.current.soundEnabled);
  }, []);

  const selectItem = (id) => {
    if (id === 'genius') {
      setDockOpen(!(dockOpen && activeId === 'genius'));
      setActiveId('genius');
      return;
    }
    setDockOpen(true);
    setActiveId(id);
    const { existing } = guide.openTopic(id);
    if (existing) setFocus({ id: existing });
  };

  const selectSpecimen = (nextIndex) => {
    const index = (nextIndex + specimens.length) % specimens.length;
    setSpecimenIndex(index);
    window.history.replaceState(null, '', `#/${specimens[index].id}`);
    setDockOpen(false);
    guide.reset();
  };

  return (
    <main className={`workspace ${dockOpen ? 'is-docked' : ''}`}>
      <motion.header className="topbar" initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
        <div className="topbar-inner">
          <a href="#/" className="brand" aria-label="Floretum, volver al inicio">Floretum</a>
          <span className="nav-status" aria-label="Estado del archivo">Archivo {specimen.number} / {String(specimens.length).padStart(2, '0')}</span>
          {specimens.length > 1 && (
            <div className="specimen-switcher" aria-label="Cambiar de espécimen">
              <button type="button" aria-label="Espécimen anterior" onClick={() => selectSpecimen(specimenIndex - 1)}>←</button>
              <button type="button" aria-label="Siguiente espécimen" onClick={() => selectSpecimen(specimenIndex + 1)}>→</button>
            </div>
          )}
        </div>
      </motion.header>

      <section className="stage" aria-label={`Espécimen ${specimen.number}: ${specimen.name}`}>
        <motion.div className="stage-title" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.9, delay: 0.15 }}>
          <p className="eyebrow">Archivo floral · espécimen {specimen.number}</p>
          <h1>{specimen.name}</h1>
        </motion.div>
        <motion.div className="orbit-zone" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 0.3 }}>
          <OrbitMenu items={items} activeId={dockOpen ? activeId : null} onSelect={selectItem}>
            <SplatViewer
              key={specimen.id}
              specimen={specimen}
              soundEnabled={soundEnabled}
              onSoundEnabledChange={setSoundEnabled}
              onReady={handleReady}
              onExperience={handleExperience}
            />
          </OrbitMenu>
        </motion.div>
      </section>

      {dockOpen && (
        <Dock eyebrow="Guía del archivo" title="Genius Loci" onClose={() => setDockOpen(false)}>
          <GeniusLoci thread={guide.thread} busy={guide.busy} focus={focus} onAsk={guide.ask} onTopic={selectItem} />
        </Dock>
      )}
    </main>
  );
}

