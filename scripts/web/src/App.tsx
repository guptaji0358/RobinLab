import Header from './components/Header';
import Hero from './components/Hero';
import Marquee from './components/Marquee';
import Bento from './components/Bento';
import Projects from './components/Projects';
import About from './components/About';
import Contact from './components/Contact';
import Footer from './components/Footer';

export default function App() {
  return (
    <>
      <Header />
      <main>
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
