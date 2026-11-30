import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { specimens } from './data/specimens';
import Home from './pages/Home.jsx';
import SpecimenPage from './pages/SpecimenPage.jsx';
import './style.css';

// Enrutador mínimo por hash (funciona en hosting estático):
// "#/" es el inicio y "#/<id-de-especie>" abre el visor de esa flor.
function currentRoute() {
  return window.location.hash.replace(/^#\/?/, '');
}

function App() {
  const [route, setRoute] = useState(currentRoute);

  useEffect(() => {
    const onHashChange = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const specimenIndex = specimens.findIndex(({ id }) => id === route);
  if (specimenIndex === -1) return <Home />;
  return <SpecimenPage key={route} initialIndex={specimenIndex} />;
}

createRoot(document.getElementById('root')).render(<MotionConfig reducedMotion="user"><App /></MotionConfig>);
