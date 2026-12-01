import { useState } from 'react';
import { Fingerprint, KeyRound, LockKeyhole, LogIn, Orbit, QrCode, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '../api';
import { ErrorBox, PageTitle, useAction } from '../components/ui';

const pageContent = {
  login: { title: 'Entra a la órbita', detail: 'Accede a tu consola de juego y a tus partidas guardadas.', icon: LogIn, button: 'Iniciar sesión' },
  register: { title: 'Crea tu cuenta', detail: 'Con una cuenta basta para que dos pilotos jueguen en esta consola.', icon: UserPlus, button: 'Crear cuenta' },
  factor: { title: 'Verifica el acceso', detail: 'Introduce el código de seis dígitos de tu aplicación autenticadora.', icon: Fingerprint, button: 'Verificar código' },
  recovery: { title: 'Recupera el acceso', detail: 'Usa uno de los códigos que guardaste al activar el autenticador. Cada código funciona una sola vez.', icon: KeyRound, button: 'Usar código de recuperación' },
};

export function Auth({ mode, onAuth }) {
  const { title, detail, icon: Icon, button } = pageContent[mode];
  const { busy, error, run } = useAction();
  const isFactor = mode === 'factor' || mode === 'recovery';

  function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      const data = isFactor
        ? await api('/auth/mfa/login', { ...fields, method: mode === 'factor' ? 'totp' : 'recovery' })
        : await api('/auth/' + mode, fields);
      onAuth(data);
    });
  }

  return <section className="auth-layout container">
    <div className="auth-visual"><span><Orbit size={28} /> ÓRBITA DOBLE</span></div>
    <div className="auth-content">
      <PageTitle label="CUENTA DE PILOTO" title={title}>{detail}</PageTitle>
      <form className="form-stack" onSubmit={submit}>
        {isFactor ? <label>{mode === 'factor' ? 'Código del autenticador' : 'Código de recuperación'}
          <input name="code" type="text" autoFocus required maxLength={mode === 'factor' ? 6 : 23}
            inputMode={mode === 'factor' ? 'numeric' : 'text'} autoComplete="one-time-code"
            pattern={mode === 'factor' ? '[0-9]{6}' : undefined} className="code-field" />
        </label> : <>
          {mode === 'register' && <label>Alias<input autoComplete="nickname" name="handle" required minLength={2} maxLength={24} /></label>}
          <label>Correo electrónico<input name="email" required type="email" autoComplete="email" maxLength={254} /></label>
          <label>Contraseña
            <input name="password" type="password" required autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              minLength={mode === 'register' ? 12 : 1} maxLength={128} />
            {mode === 'register' && <small>Usa al menos 12 caracteres.</small>}
          </label>
        </>}
        <ErrorBox error={error} />
        <button className="button primary" disabled={busy}><Icon size={18} />{busy ? 'Comprobando…' : button}</button>
      </form>
      <div className="form-links">
        {mode === 'login' && <a href="#/registro">Crear una cuenta</a>}
        {mode === 'register' && <a href="#/acceso">Ya tengo una cuenta</a>}
        {mode === 'factor' && <a href="#/recuperar">Usar un código de recuperación</a>}
        {mode === 'recovery' && <a href="#/verificar">Usar mi autenticador</a>}
        {isFactor && <a href="#/acceso">Volver al inicio de sesión</a>}
      </div>
    </div>
  </section>;
}

export function Account({ user, setUser }) {
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState([]);
  const [reset, setReset] = useState(false);
  const [method, setMethod] = useState('totp');
  const [status, setStatus] = useState(null);
  const { busy, error, setError, run } = useAction();

  function transact(event, operation) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    run(() => operation(data));
  }

  return <section className="container account-page">
    <PageTitle label="CUENTA DE PILOTO" title={user.handle}>Gestiona el acceso a tu cuenta y a las partidas guardadas.</PageTitle>
    <div className="account-panel">
      <aside className="account-aside">
        <LockKeyhole size={34} /><h2>Autenticador</h2><p>{user.email}</p>
        <span className={'status-tag ' + (user.mfa ? 'positive' : '')}>{user.mfa ? 'MFA activo' : 'MFA desactivado'}</span>
      </aside>
      <div className="account-content">
        {codes.length > 0 && <div className="recovery-sheet">
          <h3>Códigos de recuperación</h3>
          <p>Guárdalos fuera de esta página. Se muestran una sola vez y cada uno permite un solo acceso.</p>
          <ul className="code-list">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
          <button className="button secondary" onClick={() => { setCodes([]); setStatus(codes.length); }}>Ya guardé mis códigos</button>
        </div>}
        {user.mfa && codes.length === 0 && <>
          <h3>Autenticador activo</h3>
          <p>Los próximos accesos requieren tu contraseña y el código de tu aplicación.</p>
          <div className="button-row">
            <button className="button secondary" disabled={busy} onClick={() => run(async () => setStatus((await api('/auth/mfa/status')).unused))}>Consultar códigos disponibles</button>
            <button className="button text-button" onClick={() => { setReset(!reset); setError(null); }}>{reset ? 'Cancelar' : 'Restablecer autenticador'}</button>
          </div>
          {status !== null && <p role="status">Códigos sin usar: {status}</p>}
          {reset && <form className="form-stack" onSubmit={(event) => transact(event, async ({ password, code }) => {
            const data = await api('/auth/mfa/reset', { password, factor: { method, code } });
            setUser(data.user);
            setReset(false);
            setStatus(null);
          })}>
            <p>Para cambiar de aplicación, confirma tu contraseña y un código válido. Configura el nuevo autenticador al terminar.</p>
            <label>Contraseña<input name="password" required type="password" autoComplete="current-password" maxLength={128} /></label>
            <label>Método<select value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="totp">Código temporal</option><option value="recovery">Código de recuperación</option>
            </select></label>
            <label>Código<input name="code" inputMode={method === 'totp' ? 'numeric' : 'text'} required maxLength={23} /></label>
            <button className="button primary" disabled={busy}>Restablecer MFA</button>
          </form>}
        </>}
        {!user.mfa && !setup && <form className="form-stack" onSubmit={(event) => transact(event, async (data) => setSetup(await api('/auth/mfa/enroll', data)))}>
          <h3>Activa la verificación en dos pasos</h3>
          <p>Confirma tu contraseña para vincular Google Authenticator, Microsoft Authenticator u otra aplicación TOTP.</p>
          <label>Contraseña<input name="password" required type="password" autoComplete="current-password" maxLength={128} /></label>
          <button className="button primary" disabled={busy}><QrCode size={19} /> Generar código QR</button>
        </form>}
        {!user.mfa && setup && <form className="form-stack" onSubmit={(event) => transact(event, async (data) => {
          const result = await api('/auth/mfa/confirm', data);
          setSetup(null);
          setCodes(result.codes);
          setUser(result.user);
        })}>
          <h3>Vincula tu aplicación</h3>
          <p>Escanea el código QR y confirma con el código temporal de la aplicación.</p>
          <div className="qr-layout"><img src={setup.qr} alt="Código QR de vinculación con tu autenticador" width="188" height="188" />
            <details><summary>Introducir la clave manualmente</summary><code>{setup.manual}</code></details>
          </div>
          <label>Código del autenticador<input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} /></label>
          <div className="button-row"><button className="button primary" disabled={busy}><ShieldCheck size={19} /> Activar MFA</button>
            <button type="button" className="button text-button" disabled={busy} onClick={() => { setSetup(null); setError(null); }}>Cancelar</button></div>
        </form>}
        <ErrorBox error={error} />
      </div>
    </div>
  </section>;
}
