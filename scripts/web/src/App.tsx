import Header from './components/Header';
import Hero from './components/Hero';
import Marquee from './components/Marquee';
import Bento from './components/Bento';
import Projects from './components/Projects';
import About from './components/About';
import Contact from './components/Contact';
import Footer from './components/Footer';
import BootLoader from './components/BootLoader';
import { startLegacy } from './legacy';
import { useEffect } from 'react';

export default function App() {
  useEffect(() => {
    startLegacy();
  }, []);
  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <BootLoader />
      <Header />
      <main id="main" tabIndex={-1}>
        <Hero />
        <Marquee />
        <Bento />
        <Projects />
        <About />
        <Contact />
      </main>
      <Footer />
    </>
  );
}
