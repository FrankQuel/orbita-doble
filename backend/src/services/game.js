import { randomInt, randomUUID } from 'node:crypto';
import { transaction } from '../database/index.js';
import { assertOwner, audit, HttpError } from '../middleware.js';
import { safeHexEqual, sha256 } from '../security/crypto.js';

export const matchRules = Object.freeze({ turns: 12, preview: 5000, answer: 11_000, feedback: 2000 });
const { turns, preview, answer, feedback } = matchRules;
const duration = preview + answer + feedback;
const lengthFor = (number) => 3 + Math.floor((number - 1) / 4);
const newRoute = (size) => {
  const choices = Array.from({ length: 9 }, (_, index) => index);
  return Array.from({ length: size }, () => choices.splice(randomInt(choices.length), 1)[0]);
};
const conflict = (message) => new HttpError(409, 'GAME_STATE', message);

export function gameService({ db, crypto, clock }) {
  const byId = db.prepare('SELECT * FROM games WHERE id=?');
  const activeGame = db.prepare("SELECT id FROM games WHERE owner_id=? AND status IN ('lobby','ready','playing')");
  const participants = db.prepare('SELECT slot,name,avatar,points FROM players WHERE game_id=? ORDER BY slot');
  const currentRound = db.prepare('SELECT * FROM rounds WHERE game_id=? AND number=?');
  const allRounds = db.prepare('SELECT number,slot,route,opened_at,answer,answered_at,earned,matches,elapsed FROM rounds WHERE game_id=? ORDER BY number');

  function owned(id, owner) {
    const game = byId.get(id);
    assertOwner(db, clock(), game?.owner_id, owner, 'game_access_denied');
    return game;
  }

  function snapshot(game) {
    const { id, owner_id, created_at, started_at, finished_at, initiative, winner, tie_break } = game;
    return { version: 1, id, owner_id, created_at, started_at, finished_at, initiative, winner, tie_break,
      players: participants.all(id), rounds: allRounds.all(id) };
  }

  function verified(game) {
    const digest = sha256(JSON.stringify(snapshot(game)));
    const signature = crypto.mac('game-result', digest);
    return safeHexEqual(digest, game.result_hash) && safeHexEqual(signature, game.result_mac);
  }

  function metrics(gameId) {
    const players = participants.all(gameId);
    const rounds = allRounds.all(gameId);
    return players.map((player) => {
      const played = rounds.filter((round) => round.slot === player.slot);
      return { ...player, perfect: played.filter((round) => round.matches === lengthFor(round.number)).length,
        totalMatched: played.reduce((sum, round) => sum + round.matches, 0),
        totalCells: played.reduce((sum, round) => sum + lengthFor(round.number), 0),
        elapsed: played.reduce((sum, round) => sum + (round.elapsed ?? answer), 0) };
    });
  }

  function finish(game, now) {
    const [first, second] = metrics(game.id);
    const comparison = [
      ['points', first.points - second.points],
      ['perfect', first.perfect - second.perfect],
      ['time', second.elapsed - first.elapsed],
      ['initiative', game.initiative === 1 ? 1 : -1],
    ];
    const [tieBreak, delta] = comparison.find(([, value]) => value !== 0);
    const winner = delta > 0 ? 1 : 2;
    db.prepare("UPDATE games SET status='finished',finished_at=?,winner=?,tie_break=? WHERE id=?")
      .run(now, winner, tieBreak, game.id);
    const digest = sha256(JSON.stringify(snapshot(byId.get(game.id))));
    db.prepare('UPDATE games SET result_hash=?,result_mac=? WHERE id=?')
      .run(digest, crypto.mac('game-result', digest), game.id);
    audit(db, now, 'game_finished', game.owner_id, game.id);
  }

  function reconcile(id, now) {
    const game = byId.get(id);
    if (game.status !== 'playing') return game;
    const round = currentRound.get(id, game.turn);
    if (now < round.opened_at + duration) return game;
    transaction(db, () => {
      const latest = byId.get(id);
      if (latest.status !== 'playing' || latest.turn !== round.number) return;
      if (latest.turn === turns) finish(latest, round.opened_at + duration);
      else db.prepare("UPDATE games SET status='ready' WHERE id=?").run(id);
    });
    return byId.get(id);
  }

  function serialize(game, now) {
    const result = { id: game.id, status: game.status, turn: game.turn, turns, serverNow: now,
      players: participants.all(game.id), nextSlot: (game.turn % 2) + 1 };
    if (game.status === 'finished') {
      if (!verified(game)) {
        audit(db, now, 'game_integrity_failed', game.owner_id, game.id);
        throw new HttpError(409, 'RESULT_INTEGRITY', 'El resultado no superó la verificación de integridad.');
      }
      return { ...result, players: metrics(game.id), winner: game.winner, tieBreak: game.tie_break,
        finishedAt: game.finished_at, elapsed: game.finished_at - game.started_at, integrity: game.result_hash };
    }
    if (game.status !== 'playing') return result;
    const round = currentRound.get(game.id, game.turn);
    const previewEnd = round.opened_at + preview;
    const answerEnd = previewEnd + answer;
    const end = answerEnd + feedback;
    const phase = now < previewEnd ? 'preview' : round.answered_at !== null || now >= answerEnd ? 'feedback' : 'answer';
    return { ...result, round: { slot: round.slot, length: lengthFor(round.number), phase,
      deadline: phase === 'preview' ? previewEnd : phase === 'answer' ? answerEnd : end,
      duration: phase === 'preview' ? preview : phase === 'answer' ? answer : duration,
      route: phase === 'answer' ? undefined : JSON.parse(round.route),
      submitted: phase === 'feedback' && round.answer ? JSON.parse(round.answer) : undefined,
      earned: phase === 'feedback' ? round.earned : undefined,
      matches: phase === 'feedback' ? round.matches : undefined } };
  }

  function state(id, owner) {
    const now = clock();
    owned(id, owner);
    return serialize(reconcile(id, now), now);
  }

  function create(owner, player) {
    const now = clock();
    const id = randomUUID();
    transaction(db, () => {
      if (activeGame.get(owner)) throw conflict('Ya tienes una partida en curso.');
      db.prepare("INSERT INTO games (id,owner_id,status,created_at,initiative) VALUES (?,?,'lobby',?,?)")
        .run(id, owner, now, randomInt(1, 3));
      db.prepare('INSERT INTO players (game_id,slot,name,avatar) VALUES (?,1,?,?)').run(id, player.name, player.avatar);
      audit(db, now, 'game_created', owner, id);
    });
    return state(id, owner);
  }

  function join(id, owner, player) {
    owned(id, owner);
    transaction(db, () => {
      const game = byId.get(id);
      if (game.status !== 'lobby') throw conflict('El segundo puesto ya está ocupado.');
      const [first] = participants.all(id);
      if (first.avatar === player.avatar) throw conflict('Cada piloto debe elegir un emblema distinto.');
      if (first.name.localeCompare(player.name, 'es', { sensitivity: 'base' }) === 0) {
        throw conflict('Los pilotos deben usar nombres distintos.');
      }
      db.prepare('INSERT INTO players (game_id,slot,name,avatar) VALUES (?,2,?,?)').run(id, player.name, player.avatar);
      db.prepare("UPDATE games SET status='ready' WHERE id=?").run(id);
    });
    return state(id, owner);
  }

  function launch(id, owner, expectedTurn) {
    owned(id, owner);
    const now = clock();
    reconcile(id, now);
    transaction(db, () => {
      const game = byId.get(id);
      if (game.status !== 'ready' || game.turn !== expectedTurn) throw conflict('El turno cambió. Recarga el estado.');
      const number = game.turn + 1;
      const slot = (game.turn % 2) + 1;
      db.prepare('INSERT INTO rounds (game_id,number,slot,route,opened_at) VALUES (?,?,?,?,?)')
        .run(id, number, slot, JSON.stringify(newRoute(lengthFor(number))), now);
      db.prepare("UPDATE games SET status='playing',turn=?,started_at=coalesce(started_at,?) WHERE id=?").run(number, now, id);
    });
    return state(id, owner);
  }

  function submit(id, owner, data) {
    owned(id, owner);
    const now = clock();
    reconcile(id, now);
    transaction(db, () => {
      const game = byId.get(id);
      if (game.status !== 'playing' || game.turn !== data.turn) throw conflict('El turno ya terminó.');
      const round = currentRound.get(id, game.turn);
      if (round.answered_at !== null) {
        if (round.answer === JSON.stringify(data.cells)) return;
        throw conflict('Ya se registró una respuesta para este turno.');
      }
      const elapsed = now - round.opened_at - preview;
      if (elapsed < 0 || elapsed >= answer) throw conflict('La ventana de respuesta está cerrada.');
      const route = JSON.parse(round.route);
      if (data.cells.length !== route.length) throw new HttpError(400, 'INVALID_ROUTE', 'Completa la ruta antes de enviarla.');
      const matches = route.filter((cell, index) => data.cells[index] === cell).length;
      const score = matches * 10 + (matches === route.length ? 20 : 0);
      db.prepare('UPDATE rounds SET answer=?,answered_at=?,earned=?,matches=?,elapsed=? WHERE game_id=? AND number=?')
        .run(JSON.stringify(data.cells), now, score, matches, elapsed, id, game.turn);
      db.prepare('UPDATE players SET points=points+? WHERE game_id=? AND slot=?').run(score, id, round.slot);
    });
    return state(id, owner);
  }

  function abandon(id, owner) {
    owned(id, owner);
    const now = clock();
    reconcile(id, now);
    transaction(db, () => {
      const update = db.prepare("UPDATE games SET status='abandoned' WHERE id=? AND status IN ('lobby','ready','playing')").run(id);
      if (!update.changes && byId.get(id).status !== 'abandoned') throw conflict('La partida ya terminó.');
      if (update.changes) audit(db, now, 'game_abandoned', owner, id);
    });
    return { ok: true };
  }

  function active(owner) {
    const current = activeGame.get(owner);
    return current ? state(current.id, owner) : null;
  }

  function history(owner) {
    const current = activeGame.get(owner);
    if (current) reconcile(current.id, clock());
    const finished = db.prepare("SELECT * FROM games WHERE owner_id=? AND status='finished' ORDER BY finished_at DESC,id DESC LIMIT 50").all(owner);
    return finished.map((game) => {
      if (!verified(game)) {
        audit(db, clock(), 'game_integrity_failed', owner, game.id);
        return { id: game.id, verified: false };
      }
      return { id: game.id, winner: game.winner, finishedAt: game.finished_at, players: participants.all(game.id), verified: true };
    });
  }

  return { create, join, launch, submit, abandon, active, state, history };
}
