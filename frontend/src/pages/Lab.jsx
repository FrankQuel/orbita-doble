import { useState } from 'react';
import { Activity, CheckCircle2, Database, Fingerprint, Hash, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { ErrorBox, PageTitle, useAction } from '../components/ui';

const sections = [
  { id: 'access', title: 'Confidencialidad', icon: LockKeyhole },
  { id: 'integrity', title: 'Integridad', icon: Hash },
  { id: 'availability', title: 'Disponibilidad', icon: Activity },
  { id: 'factor', title: 'Autenticación MFA', icon: Fingerprint },
  { id: 'password', title: 'Contraseñas', icon: KeyRound },
  { id: 'db', title: 'Base de datos', icon: Database },
];

function Output({ children }) {
  return <div className="lab-output" aria-live="polite">{children}</div>;
}

function Access({ perform, busy, result }) {
  return <>
    <h2>Confidencialidad</h2>
    <p>El servidor compara la cuenta de la sesión con la propietaria del recurso antes de devolver sus datos. Los dos escenarios usan la misma comprobación que protege las partidas.</p>
    <div className="button-row">
      <button className="button primary" disabled={busy} onClick={() => perform(async () => ({ ...(await api('/demo/access/allow')), status: 200 }))}>Leer recurso propio</button>
      <button className="button secondary" disabled={busy} onClick={() => perform(async () => {
        try { return await api('/demo/access/deny'); }
        catch (error) { if (error.status === 404) return { status: error.status, message: error.message }; throw error; }
      })}>Leer recurso ajeno</button>
    </div>
    {result && <Output><span className={'http-code ' + (result.status === 200 ? 'pass' : '')}>HTTP {result.status}</span>
      <p>{result.message}</p>{result.sample && <blockquote>{result.sample}</blockquote>}</Output>}
  </>;
}

function Integrity({ perform, busy, result }) {
  return <>
    <h2>Integridad</h2>
    <p>El servidor calcula un SHA-256 para cada texto. Las partidas terminadas usan SHA-256 para la huella y HMAC para autenticarla.</p>
    <form className="form-stack" onSubmit={(event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      perform(() => api('/demo/integrity', data));
    }}>
      <div className="lab-pair"><label>Dato original<textarea name="original" maxLength={600} required defaultValue="Ruta 3 · balizas 2, 6 y 8" /></label>
        <label>Dato de prueba editado<textarea name="modified" maxLength={600} required defaultValue="Ruta 3 · balizas 2, 6 y 9" /></label></div>
      <button className="button primary" disabled={busy}>Comparar SHA-256</button>
    </form>
    {result && <Output><dl className="hashes"><dt>SHA-256 original</dt><dd><code>{result.originalHash}</code></dd>
      <dt>SHA-256 editado</dt><dd><code>{result.modifiedHash}</code></dd></dl>
      <p>{result.changed ? 'Se detectó una modificación.' : 'Ambas huellas son iguales.'}</p></Output>}
  </>;
}

function Availability({ perform, busy, result }) {
  return <>
    <h2>Disponibilidad</h2>
    <p>La prueba admite tres solicitudes cada 12 segundos y usa el mismo limitador que las rutas de autenticación. Puedes provocar un fallo controlado y consultar el estado guardado de una partida activa.</p>
    <div className="button-row">
      <button className="button primary" disabled={busy} onClick={() => perform(async () => {
        try { return { ...(await api('/demo/availability', {})), status: 200 }; }
        catch (error) { if (error.status === 429) return error; throw error; }
      })}>Enviar solicitud de prueba</button>
      <button className="button secondary" disabled={busy} onClick={() => perform(async () => {
        try { return await api('/demo/failure'); }
        catch (error) { if (error.status === 503) return error; throw error; }
      })}>Simular fallo</button>
      <button className="button secondary" disabled={busy} onClick={() => perform(() => api('/demo/recovery'))}>Consultar partida activa</button>
    </div>
    {result && <Output>
      {result.status && <span className={'http-code ' + (result.status === 200 ? 'pass' : '')}>HTTP {result.status}</span>}
      {result.remaining !== undefined && <p>Solicitudes disponibles en esta ventana: {result.remaining} de {result.max}.</p>}
      {result.message && <p>{result.message} Retry-After: {result.retry} s.</p>}
      {result.state !== undefined && <p>{result.state
        ? <>Partida guardada. Último turno iniciado: {result.turn} de 12. <a href="#/jugar">Continuar duelo</a></>
        : 'La cuenta no tiene una partida en curso.'}</p>}
    </Output>}
  </>;
}

function Factor({ perform, busy, result }) {
  return <>
    <h2>Autenticación multifactor</h2>
    <p>Tu contraseña es algo que sabes. El código TOTP lo genera el autenticador que tienes en tu dispositivo. Para comprobar el flujo completo, abre tu cuenta, escanea su QR y verifica un código de seis dígitos.</p>
    <div className="button-row">
      <a className="button primary" href="#/cuenta">Abrir mi autenticador</a>
      <button className="button secondary" disabled={busy} onClick={() => perform(() => api('/demo/totp'))}>Comprobar TOTP ficticio</button>
    </div>
    {result && <Output><code className="token-sample">{result.sample}</code>
      <p>Primer uso: {result.verified ? 'válido' : 'rechazado'}. Reutilización: {result.replayRejected ? 'rechazada' : 'permitida'}.</p></Output>}
  </>;
}

function Password({ perform, busy, result }) {
  return <>
    <h2>Protección de contraseñas</h2>
    <p>Argon2id usa un salt aleatorio y parámetros de memoria y tiempo. El sistema coteja el hash para verificar la contraseña. El texto de prueba se procesa en memoria.</p>
    <form className="form-stack" onSubmit={(event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      perform(() => api('/demo/password', values));
    }}>
      <label>Contraseña ficticia<input name="sample" minLength={4} maxLength={128} required defaultValue="BalizaFicticia-28" autoComplete="off" /></label>
      <button className="button primary" disabled={busy}>Generar hash Argon2id</button>
    </form>
    {result && <Output><code>{result.hash}</code><p>Vuelve a ejecutar la prueba con el mismo texto para ver otro salt.</p></Output>}
  </>;
}

const descriptions = {
  users: 'Cuentas, hash Argon2id y configuración del autenticador.',
  sessions: 'Huellas de sesiones, etapa y vencimiento.',
  enrollments: 'Secretos de vinculación cifrados y temporales.',
  recovery_codes: 'Huellas de recuperación y fecha de consumo.',
  games: 'Partidas, ganador y huella de resultados.',
  players: 'Pilotos, emblemas y puntuaciones.',
  rounds: 'Rutas, respuestas y tiempos para validar o reanudar.',
  security_events: 'Registro de operaciones y rechazos.',
  rate_windows: 'Contadores con vencimiento para limitar solicitudes.',
};

function Tables({ perform, busy, result }) {
  return <>
    <h2>Base de datos</h2>
    <p>La prueba lee los nombres de las tablas de SQLite y ejecuta Argon2id y AES-256-GCM sobre datos ficticios. Los secretos del autenticador se cifran con una clave del servidor.</p>
    <button className="button primary" disabled={busy} onClick={() => perform(() => api('/demo/database'))}>Consultar y verificar</button>
    {result && <Output><dl className="schema-list">{result.tables.map((table) => <div key={table}><dt>{table}</dt>
      <dd>{descriptions[table]}</dd></div>)}</dl>
      <p>Verificación Argon2id: {result.recognized ? 'correcta' : 'fallida'}.</p><code>{result.sampleHash}</code>
      <p>Cifrado y descifrado AES-256-GCM: {result.encrypted ? 'correctos' : 'fallidos'}.</p></Output>}
  </>;
}

const demos = { access: Access, integrity: Integrity, availability: Availability, factor: Factor, password: Password, db: Tables };

function Demo({ section }) {
  const { run, busy, error } = useAction();
  const [result, setResult] = useState(null);
  const Component = demos[section];
  return <article className="lab-demo">
    <Component busy={busy} result={result} perform={(operation) => run(async () => setResult(await operation()))} />
    <ErrorBox error={error} />
  </article>;
}

export function Lab() {
  const [section, setSection] = useState('access');
  return <section className="container lab">
    <PageTitle label="DEMOSTRACIÓN TÉCNICA" title="Laboratorio de seguridad">Ejecuta las pruebas con datos ficticios y observa las respuestas reales del servidor.</PageTitle>
    <div className="lab-layout">
      <nav className="lab-nav" aria-label="Pruebas de seguridad">
        {sections.map(({ id, title, icon: Icon }) => <button key={id} type="button" aria-pressed={id === section} onClick={() => setSection(id)}>
          <Icon size={19} />{title}{id === section && <CheckCircle2 className="lab-active" size={17} />}</button>)}
      </nav>
      <Demo section={section} key={section} />
    </div>
  </section>;
}

export function LabGate() {
  return <section className="container lab">
    <PageTitle label="DEMOSTRACIÓN TÉCNICA" title="Laboratorio de seguridad">Comprueba cómo se protegen las cuentas y las partidas del juego.</PageTitle>
    <div className="empty-state"><ShieldCheck size={34} /><h2>Acceso con cuenta</h2>
      <p>Inicia sesión para ejecutar las pruebas de la API y observar el control de acceso.</p><a className="button primary" href="#/acceso">Iniciar sesión</a></div>
  </section>;
}
