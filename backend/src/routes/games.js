import { Router } from 'express';
import { z } from 'zod';
import { input } from '../middleware.js';

const player = z.strictObject({
  name: z.string().trim().min(2, 'Escribe un nombre de al menos 2 caracteres.').max(20)
    .regex(/^[\p{L}\p{N} ._'-]+$/u, 'Usa letras, números o espacios en el nombre.'),
  avatar: z.enum(['sol', 'luna', 'nova', 'cometa']),
});
const expected = z.strictObject({ turn: z.number().int().min(0).max(11) });
const response = z.strictObject({ turn: z.number().int().min(1).max(12),
  cells: z.array(z.number().int().min(0).max(8)).min(3).max(5)
    .refine((cells) => new Set(cells).size === cells.length, 'Cada baliza se visita una vez.') });

export function gameRoutes({ games, guards }) {
  const router = Router();
  router.use(guards.requireStage('full'));
  router.use((req, _res, next) => {
    guards.limit('games', req.identity.user_id, 240, 60_000, req.identity.user_id);
    next();
  });
  router.param('id', (req, _res, next, id) => {
    req.gameId = input(z.uuid('Identificador de partida inválido.'), id);
    next();
  });
  const playerId = (req) => req.identity.user_id;
  router.get('/active', (req, res) => res.json({ game: games.active(playerId(req)) }));
  router.get('/history', (req, res) => res.json({ games: games.history(playerId(req)) }));
  router.get('/:id', (req, res) => res.json(games.state(req.gameId, playerId(req))));
  router.post('/', (req, res) => res.status(201).json(games.create(playerId(req), input(player, req.body))));
  router.post('/:id/join', (req, res) => res.json(games.join(req.gameId, playerId(req), input(player, req.body))));
  router.post('/:id/start', (req, res) => res.json(games.launch(req.gameId, playerId(req), input(expected, req.body).turn)));
  router.post('/:id/answer', (req, res) => res.json(games.submit(req.gameId, playerId(req), input(response, req.body))));
  router.post('/:id/abandon', (req, res) => res.json(games.abandon(req.gameId, playerId(req))));
  return router;
}
