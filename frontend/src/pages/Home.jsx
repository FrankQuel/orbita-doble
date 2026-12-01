import { Crosshair, Grid3X3, Orbit, Play, Radar, ScanLine, Timer, UsersRound } from 'lucide-react';

const steps = [
  { title: 'Observa', detail: 'Memoriza el orden de las balizas encendidas.', icon: ScanLine },
  { title: 'Reconstruye', detail: 'Toca las mismas balizas antes de que se acabe el tiempo.', icon: Grid3X3 },
  { title: 'Toma el relevo', detail: 'Cede el control. Gana el piloto con más puntos.', icon: Radar },
];

export function Home({ user }) {
  return <>
    <section className="hero container">
      <div className="hero-art">
        <img src="/orbita-hero.webp" alt="Dos naves, coral y menta, sobrevolando una luna violeta" fetchPriority="high" />
      </div>
      <div className="hero-copy">
        <div className="eyebrow"><Orbit size={17} /> DUELO DE MEMORIA ESPACIAL</div>
        <h1>ÓRBITA<br /><em>DOBLE</em><span className="hero-dot">.</span></h1>
        <p>Dos pilotos, una consola. Memoriza la ruta de las balizas y repítela antes de que se apague la señal.</p>
        <a className="button primary hero-button" href={user ? '#/jugar' : '#/acceso'}><Play size={21} fill="currentColor" /> Jugar duelo</a>
        <div className="hero-facts">
          <span><UsersRound size={17} /> 2 jugadores</span>
          <span><Timer size={17} /> 3–5 minutos</span>
        </div>
      </div>
    </section>
    <section className="guide container" aria-labelledby="guide-title">
      <div className="guide-title"><Crosshair size={25} /><h2 id="guide-title">Cómo jugar</h2></div>
      <ol className="guide-steps">
        {steps.map(({ title, detail, icon: Icon }) => <li key={title}><Icon size={24} /><div><h3>{title}</h3><p>{detail}</p></div></li>)}
      </ol>
    </section>
  </>;
}
