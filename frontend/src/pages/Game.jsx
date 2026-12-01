import { useEffect, useRef, useState } from 'react';
import { Check, CircleDot, Crosshair, Flag, Grid3X3, House, Play, RotateCcw, Sparkles, Timer, Trophy, Undo2, X } from 'lucide-react';
import { api, gamePath } from '../api';
import { Avatar, avatars, ErrorBox, Loading, PageTitle, useAction } from '../components/ui';

function PilotPicker({ slot, player, update, locked, taken }) {
  const ready = player.name.trim().length >= 2 && player.avatar !== taken;
  return <section className={'pilot-picker pilot-' + slot} aria-label={'Piloto ' + slot}>
    <div className="picker-head">
      <Avatar name={player.avatar} size="large" />
      <div><span className="mono">PILOTO 0{slot}</span><h2>{avatars[player.avatar].title}</h2></div>
      <span className={'ready-state' + (ready ? ' is-ready' : '')}>{ready ? <Check size={16} /> : <CircleDot size={15} />}
        {ready ? 'Listo' : 'Por preparar'}</span>
    </div>
    <label>Nombre de piloto<input value={player.name} required minLength={2} maxLength={20} readOnly={locked}
      onChange={(event) => update({ ...player, name: event.target.value })} /></label>
    <div className="avatar-strip" role="group" aria-label="Elige un emblema">
      {Object.entries(avatars).map(([key, options]) => <button key={key} className="avatar-choice" type="button"
        disabled={locked || taken === key} aria-pressed={player.avatar === key} aria-label={options.title}
        onClick={() => update({ ...player, avatar: key })}><Avatar name={key} /><span>{options.title}</span></button>)}
    </div>
  </section>;
}

function Lobby({ game, preset, change, abandon, user }) {
  const { busy, error, run } = useAction();
  const firstSaved = game?.players[0];
  const [first, setFirst] = useState(preset?.[0] ?? { name: user.handle.slice(0, 20), avatar: 'sol' });
  const [second, setSecond] = useState(preset?.[1] ?? { name: '', avatar: firstSaved?.avatar === 'luna' ? 'nova' : 'luna' });
  const expectedFirst = firstSaved ?? first;

  function submit(event) {
    event.preventDefault();
    run(async () => {
      if (expectedFirst.avatar === second.avatar) throw new Error('Elige emblemas distintos para los dos pilotos.');
      if (expectedFirst.name.trim().localeCompare(second.name.trim(), 'es', { sensitivity: 'base' }) === 0)
        throw new Error('Elige nombres distintos para los dos pilotos.');
      const host = game ?? await api('/games', first);
      if (!game) change(host);
      change(await api(gamePath(host.id, 'join'), second));
    });
  }
  return <section className="container game-shell">
    <PageTitle label="MODO LOCAL · DOS PILOTOS" title="Prepara el duelo">Elijan su emblema y compartan la consola por turnos.</PageTitle>
    <form onSubmit={submit}>
      <div className="pickers">
        <PilotPicker slot={1} player={expectedFirst} update={setFirst} locked={Boolean(firstSaved) || busy} taken={second.avatar} />
        <PilotPicker slot={2} player={second} update={setSecond} locked={busy} taken={expectedFirst.avatar} />
      </div>
      <ErrorBox error={error} />
      <div className="lobby-actions">
        <button className="button primary" disabled={busy}><Play size={20} fill="currentColor" />{busy ? 'Preparando…' : 'Iniciar duelo'}</button>
        {game && <button className="button text-button" type="button" disabled={busy} onClick={() => run(abandon)}>Abandonar partida</button>}
      </div>
    </form>
  </section>;
}

function PilotScore({ player, active }) {
  return <div className={'pilot-score pilot-' + player.slot + (active ? ' active' : '')}>
    <Avatar name={player.avatar} /><div><span className="mono">PILOTO 0{player.slot}</span><strong>{player.name}</strong></div>
    <span className="score-value">{player.points}</span><span className="sr-only"> puntos</span>
  </div>;
}

function BeaconGrid({ phase, route, selection, onCell }) {
  return <div className="beacon-grid" role="group" aria-label="Cuadrícula de balizas">
    {Array.from({ length: 9 }, (_, cell) => {
      const expected = route?.indexOf(cell) ?? -1;
      const picked = selection.indexOf(cell);
      const marker = phase === 'preview' ? expected : picked;
      const tone = phase === 'feedback'
        ? (expected >= 0 && picked === expected ? ' right' : picked >= 0 ? ' wrong' : expected >= 0 ? ' missed' : '')
        : marker >= 0 ? ' lit' : '';
      return <button key={cell} className={'beacon' + tone} type="button" disabled={phase !== 'answer'}
        aria-label={'Baliza ' + (cell + 1) + (marker >= 0 ? ', posición ' + (marker + 1) : '')}
        aria-pressed={phase === 'answer' ? picked >= 0 : undefined} onClick={() => onCell(cell)}>
        {marker >= 0 ? <span>{marker + 1}</span> : phase === 'feedback' && expected >= 0
          ? <span>{expected + 1}</span> : <Crosshair size={24} strokeWidth={1.4} />}
        {phase === 'feedback' && picked >= 0 && <small>{picked === expected ? <Check size={15} /> : <X size={15} />}</small>}
      </button>;
    })}
  </div>;
}

function Countdown({ target, duration }) {
  const [current, setCurrent] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setCurrent(Date.now());
    refresh();
    const timer = setInterval(refresh, 100);
    return () => clearInterval(timer);
  }, [target]);
  const remaining = Math.min(duration, Math.max(0, target - current));
  return <div className="countdown">
    <div className="timer-value"><Timer size={17} /><span aria-label="Segundos restantes">{Math.ceil(remaining / 1000)} s</span></div>
    <div className="meter" aria-hidden="true"><span style={{ width: (remaining / duration) * 100 + '%' }} /></div>
  </div>;
}

function Arena({ game, change, refresh, abandon, readError, deadline }) {
  const [selection, setSelection] = useState([]);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const { busy, error, setError, run } = useAction();
  const round = game.round;
  const phase = round?.phase ?? 'ready';
  const slot = round?.slot ?? game.nextSlot;
  const active = game.players[slot - 1];
  const currentTurn = phase === 'ready' ? game.turn + 1 : game.turn;
  const phaseTitles = {
    ready: game.turn === 0 ? 'Empezamos' : 'Cambio de piloto',
    preview: 'Memoriza la ruta',
    answer: 'Repite la secuencia',
    feedback: round?.submitted ? '+' + round.earned + ' puntos' : 'Tiempo agotado',
  };

  useEffect(() => {
    setSelection([]);
    setError(null);
  }, [game.turn, phase, setError]);

  function choose(cell) {
    if (busy) return;
    setSelection((current) => {
      if (current.includes(cell)) return current.filter((value) => value !== cell);
      if (current.length === round.length) return current;
      return [...current, cell];
    });
  }

  function command(action, body) {
    run(async () => {
      try {
        change(await api(gamePath(game.id, action), body));
      } catch (failure) {
        if (failure.code === 'GAME_STATE') await refresh();
        throw failure;
      }
    });
  }

  return <section className={'container game-shell arena phase-' + phase}>
    <div className="arena-header">
      <div className="eyebrow"><Flag size={16} /> DUELO EN CURSO</div>
      <div className="turn-marker">Turno <strong>{currentTurn}</strong> / {game.turns}</div>
      <div className="pip-row" aria-hidden="true">{Array.from({ length: game.turns }, (_, index) => <i key={index} className={index + 1 <= currentTurn ? 'filled' : ''} />)}</div>
    </div>
    <div className="scoreboard">{game.players.map((player) => <PilotScore key={player.slot} player={player} active={slot === player.slot} />)}</div>
    <div className="arena-layout">
      <div className="arena-side">
        <p className="eyebrow">TURNO DE {active.name}</p>
        <h1 aria-live="polite">{phaseTitles[phase]}</h1>
        {phase === 'ready' && <><p>Entrega el control a {active.name}. El reloj empieza al abrir el turno.</p>
          <button className="button primary" disabled={busy} onClick={() => command('start', { turn: game.turn })}><Play size={19} fill="currentColor" /> Abrir turno</button></>}
        {phase === 'preview' && <p>Los números indican el orden de las balizas. Obsérvalas antes de que se oculten.</p>}
        {phase === 'answer' && <><p>Selecciona {round.length} balizas en el orden que recuerdes.</p>
          <div className="answer-sequence" aria-label="Progreso de la secuencia">{Array.from({ length: round.length }, (_, index) =>
            <span key={index} className={index < selection.length ? 'selected' : ''}>{index < selection.length ? index + 1 : '·'}</span>)}</div>
          <div className="button-row">
            <button className="button primary" disabled={busy || selection.length !== round.length}
              onClick={() => command('answer', { turn: game.turn, cells: selection })}><Check size={19} /> Confirmar</button>
            <button className="button square secondary" aria-label="Deshacer última baliza" title="Deshacer última baliza"
              disabled={busy || !selection.length} onClick={() => setSelection(selection.slice(0, -1))}><Undo2 size={20} /></button>
          </div></>}
        {phase === 'feedback' && <p>{round.matches} de {round.length} balizas en la posición correcta.</p>}
        {round && <Countdown target={deadline} duration={round.duration} />}
        <ErrorBox error={error} />
        <ErrorBox error={readError} action={<button className="button text-button" onClick={refresh}>Reintentar</button>} />
      </div>
      <BeaconGrid phase={phase} route={round?.route} selection={phase === 'feedback' ? round.submitted ?? [] : selection} onCell={choose} />
    </div>
    <div className="arena-footer">
      {confirmAbandon ? <>
        <span>¿Terminar este duelo? Se descartará la partida en curso.</span>
        <button className="button text-button" disabled={busy} onClick={() => run(abandon)}>Sí, terminar</button>
        <button className="button text-button" onClick={() => setConfirmAbandon(false)}>Continuar duelo</button>
      </> : <button className="button text-button" onClick={() => setConfirmAbandon(true)}>Abandonar partida</button>}
    </div>
  </section>;
}

const tieCopy = {
  points: 'Mayor puntuación', perfect: 'Más rutas perfectas', time: 'Menor tiempo de respuesta', initiative: 'Sorteo de desempate fijado al crear el duelo',
};

function Results({ game, rematch }) {
  const winner = game.players[game.winner - 1];
  return <section className="container game-shell results">
    <div className="result-banner">
      <div className="result-stars" aria-hidden="true"><Sparkles /><Sparkles /><Sparkles /><Sparkles /></div>
      <span className="eyebrow"><Trophy size={18} /> VICTORIA</span>
      <Avatar name={winner.avatar} size="large" />
      <h1>{winner.name}</h1>
      <p>{tieCopy[game.tieBreak]} · {Math.round(game.elapsed / 1000)} segundos de partida</p>
    </div>
    <div className="result-table">
      {game.players.map((player) => <section key={player.slot} className={'pilot-' + player.slot}>
        <PilotScore player={player} active={player.slot === game.winner} />
        <dl><div><dt>Rutas perfectas</dt><dd>{player.perfect} / 6</dd></div>
          <div><dt>Balizas acertadas</dt><dd>{player.totalMatched} / {player.totalCells}</dd></div>
          <div><dt>Tiempo de respuesta</dt><dd>{(player.elapsed / 1000).toFixed(1)} s</dd></div></dl>
      </section>)}
    </div>
    <div className="result-actions"><button className="button primary" onClick={() => rematch(game.players.map(({ name, avatar }) => ({ name, avatar })))}>
      <RotateCcw size={19} /> Revancha</button><a className="button secondary" href="#/"><House size={19} /> Menú principal</a></div>
  </section>;
}

export function Game({ user, savedId }) {
  const [view, setView] = useState(null);
  const [preset, setPreset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState(null);
  const version = useRef(0);
  const active = view?.game;
  const deadline = view?.deadline;
  const localChange = (game) => setView({
    game,
    deadline: game?.round ? Date.now() + Math.max(0, game.round.deadline - game.serverNow) : null,
  });

  function change(game) {
    version.current++;
    setLoading(false);
    setReadError(null);
    localChange(game);
  }

  async function refresh(id = savedId ?? active?.id) {
    const request = ++version.current;
    try {
      const data = id ? await api(gamePath(id)) : (await api('/games/active')).game;
      if (request === version.current) change(data);
    } catch (error) {
      if (request === version.current) {
        setLoading(false);
        setReadError(error);
      }
    }
  }

  useEffect(() => {
    setView(null);
    setLoading(true);
    setReadError(null);
    refresh(savedId ?? null);
    return () => { version.current++; };
  }, [savedId]);

  useEffect(() => {
    if (!deadline) return undefined;
    const timer = setTimeout(() => refresh(active.id), Math.max(160, deadline - Date.now() + 160));
    return () => clearTimeout(timer);
  }, [deadline, active?.id]);

  useEffect(() => {
    const reconnect = () => refresh(active?.id ?? savedId);
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [active?.id, savedId]);

  async function abandon() {
    await api(gamePath(active.id, 'abandon'), {});
    change(null);
    if (savedId) location.hash = '#/jugar';
  }

  function rematch(players) {
    setPreset(players);
    change(null);
    if (savedId) location.hash = '#/jugar';
  }

  if (loading) return <div className="container"><Loading>Buscando partida…</Loading></div>;
  if (!active && readError) return <section className="container"><ErrorBox error={readError}
    action={<button className="button text-button" onClick={() => refresh()}>Reintentar</button>} />
    <a className="button secondary" href="#/historial">Ver historial</a></section>;
  if (!active || ['lobby', 'abandoned'].includes(active.status)) return <Lobby game={active?.status === 'lobby' ? active : null}
    preset={preset} user={user} change={change} abandon={abandon} />;
  if (active.status === 'finished') return <Results game={active} rematch={rematch} />;
  return <Arena game={active} deadline={deadline} change={change} abandon={abandon} refresh={() => refresh()} readError={readError} />;
}

export function History() {
  const [items, setItems] = useState(null);
  const { busy, error, run } = useAction();
  const load = () => run(async () => setItems((await api('/games/history')).games));
  useEffect(() => { load(); }, []);
  return <section className="container history-page">
    <PageTitle label="REGISTRO DE VUELO" title="Partidas anteriores">Consulta los resultados guardados en tu cuenta.</PageTitle>
    <ErrorBox error={error} action={<button className="button text-button" onClick={load}>Reintentar</button>} />
    {busy && !items && <Loading />}
    {items?.length === 0 && <div className="empty-state"><Grid3X3 size={34} /><h2>La bitácora está vacía</h2>
      <p>Los duelos completados aparecerán aquí.</p><a className="button primary" href="#/jugar"><Play size={17} /> Jugar duelo</a></div>}
    {items?.length > 0 && <ul className="history-list">{items.map((game) => <li key={game.id}>
      {game.verified ? <a href={'#/jugar/' + game.id}>
        <div className="history-avatars">{game.players.map((player) => <Avatar key={player.slot} name={player.avatar} />)}</div>
        <div><strong>{game.players.map((player) => player.name).join(' vs. ')}</strong><span>{new Date(game.finishedAt).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
        <span className="history-score">{game.players.map((player) => player.points).join(' – ')}</span>
      </a> : <div className="history-invalid">Resultado retenido por verificación de integridad.</div>}
    </li>)}</ul>}
  </section>;
}
