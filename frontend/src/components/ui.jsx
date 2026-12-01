import { useRef, useState } from 'react';
import { AlertCircle, CircleDot, LoaderCircle, MoonStar, Orbit, Rocket, Sparkles, Sun } from 'lucide-react';

export const avatars = {
  sol: { title: 'Solar', icon: Sun },
  luna: { title: 'Lunar', icon: MoonStar },
  nova: { title: 'Nova', icon: Sparkles },
  cometa: { title: 'Cometa', icon: Rocket },
};

export function Logo() {
  return <a className="logo" href="#/" aria-label="Órbita Doble, inicio">
    <span className="logo-mark"><Orbit size={25} strokeWidth={2.2} /></span>
    <span>ÓRBITA<span className="logo-second"> DOBLE</span></span>
  </a>;
}

export function Avatar({ name, size = 'normal' }) {
  const { icon: Icon } = avatars[name];
  return <span className={'avatar avatar-' + name + ' avatar-' + size}><Icon size={size === 'large' ? 32 : 21} strokeWidth={1.75} /></span>;
}

export function PageTitle({ label, title, children }) {
  return <header className="page-title">
    <div className="eyebrow"><CircleDot size={15} />{label}</div>
    <h1>{title}</h1>
    {children && <p>{children}</p>}
  </header>;
}

export function ErrorBox({ error, action }) {
  if (!error) return null;
  return <div className="error-box" role="alert">
    <AlertCircle size={19} />
    <span>{typeof error === 'string' ? error : error.message}
      {error.retry > 0 && ' Reintenta en ' + error.retry + ' s.'}</span>
    {action}
  </div>;
}

export function Loading({ children = 'Cargando…' }) {
  return <div className="loading" role="status"><LoaderCircle size={22} />{children}</div>;
}

export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function run(operation) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await operation();
    } catch (problem) {
      setError(problem);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}
