import { useEffect, useState } from 'react';
import { FlaskConical, LogOut, Orbit, UserRound } from 'lucide-react';
import { api } from './api';
import { ErrorBox, Loading, Logo, PageTitle, useAction } from './components/ui';
import { Home } from './pages/Home';
import { Account, Auth } from './pages/Auth';
import { Game, History } from './pages/Game';
import { Lab, LabGate } from './pages/Lab';

const getRoute = () => location.hash.slice(1) || '/';
function NavLink({ href, route, children, className }) {
  const current = href === '#' + route || (href === '#/jugar' && route.startsWith('/jugar/'));
  return <a className={className} href={href} aria-current={current ? 'page' : undefined}>{children}</a>;
}

export function App() {
  const [route, setRoute] = useState(getRoute);
  const [session, setSession] = useState(null);
  const [sessionError, setSessionError] = useState(null);
  const logout = useAction();
  const user = session?.user;
  const pending = session?.pending;

  async function loadSession() {
    setSessionError(null);
    try { setSession(await api('/auth/session')); }
    catch (error) { setSessionError(error); }
  }

  useEffect(() => { loadSession(); }, []);
  useEffect(() => {
    const handle = () => { setRoute(getRoute()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', handle);
    return () => window.removeEventListener('hashchange', handle);
  }, []);

  function onAuth(data) {
    if (data.pending) {
      setSession({ user: null, pending: true });
      location.hash = '#/verificar';
    } else {
      setSession({ user: data.user, pending: false });
      location.hash = '#/jugar';
    }
  }

  function signOut() {
    logout.run(async () => {
      await api('/auth/logout', {});
      setSession({ user: null, pending: false });
      location.hash = '#/';
    });
  }

  let screen;
  if (route === '/') screen = <Home user={user} />;
  else if (sessionError) screen = <div className="container"><ErrorBox error={sessionError}
    action={<button className="button text-button" onClick={loadSession}>Reintentar</button>} /></div>;
  else if (!session) screen = <div className="container"><Loading /></div>;
  else if (route === '/lab') screen = user ? <Lab /> : <LabGate />;
  else if (route === '/acceso') screen = <Auth mode="login" key="login" onAuth={onAuth} />;
  else if (route === '/registro') screen = <Auth mode="register" key="register" onAuth={onAuth} />;
  else if (route === '/verificar' || route === '/recuperar') {
    const mode = pending ? (route === '/verificar' ? 'factor' : 'recovery') : 'login';
    screen = <Auth mode={mode} key={mode} onAuth={onAuth} />;
  } else if (!user && ['/cuenta', '/historial', '/jugar'].some((path) => route === path || route.startsWith(path + '/'))) {
    screen = <Auth mode={pending ? 'factor' : 'login'} key={pending ? 'factor' : 'login'} onAuth={onAuth} />;
  } else if (user && (route === '/jugar' || route.startsWith('/jugar/'))) {
    screen = <Game key={user.id} user={user} savedId={route.split('/')[2]} />;
  } else if (user && route === '/historial') screen = <History />;
  else if (user && route === '/cuenta') screen = <Account user={user} setUser={(next) => setSession({ user: next, pending: false })} />;
  else screen = <div className="container"><PageTitle label="ÓRBITA DOBLE" title="Ruta desconocida" /><a className="button primary" href="#/">Ir al inicio</a></div>;

  return <>
    <header className="site-header">
      <div className="container nav-wrap">
        <Logo />
        <nav className="main-nav" aria-label="Navegación principal">
          <NavLink href="#/" route={route}>Inicio</NavLink>
          <NavLink href="#/jugar" route={route}>Jugar</NavLink>
          {user && <NavLink href="#/historial" route={route}>Historial</NavLink>}
        </nav>
        <nav className="account-nav" aria-label="Cuenta">
          {user ? <>
            <NavLink className="button secondary account-link" href="#/cuenta" route={route}><UserRound size={17} /> Mi cuenta</NavLink>
            <button type="button" className="button square text-button" onClick={signOut} disabled={logout.busy} aria-label="Cerrar sesión" title="Cerrar sesión"><LogOut size={19} /></button>
          </> : <>
            <NavLink href="#/acceso" route={route}>Ingresar</NavLink>
            <NavLink className="button secondary" href="#/registro" route={route}>Crear cuenta</NavLink>
          </>}
        </nav>
      </div>
    </header>
    <main id="content">
      {logout.error && <div className="container"><ErrorBox error={logout.error} /></div>}
      {screen}
    </main>
    <footer className="site-footer">
      <div className="container footer-wrap">
        <span><Orbit size={18} /> Órbita Doble</span>
        <NavLink href="#/lab" route={route}><FlaskConical size={18} /> Laboratorio de seguridad</NavLink>
      </div>
    </footer>
  </>;
}
