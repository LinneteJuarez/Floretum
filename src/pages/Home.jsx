import { useEffect } from 'react';
import { motion } from 'motion/react';
import { specimens } from '../data/specimens';
import FlowerCard from '../components/FlowerCard.jsx';

export default function Home() {
  useEffect(() => {
    document.title = 'Floretum';
  }, []);

  return (
    <main className="home">
      <motion.h1 className="home-title" initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
        Floretum
      </motion.h1>
      <ul className="flower-grid">
        {specimens.map((specimen, index) => (
          <motion.li key={specimen.id} initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.25 + index * 0.1, ease: [0.22, 1, 0.36, 1] }}>
            <FlowerCard specimen={specimen} />
          </motion.li>
        ))}
      </ul>
    </main>
  );
}
