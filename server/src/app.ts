import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineRoom, defineServer, matchMaker, type Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM } from '@reincarnate/shared';
import compression from 'compression';
import express from 'express';
import { WorldRoom } from './world-room';

/** Opens the first world before anybody asks, so simultaneous arrivals meet in the same one. */
export async function openServer(port: number): Promise<Server> {
  const server = createServer();
  await server.listen(port);
  await matchMaker.createRoom(ROOM, { permanent: true });
  return server;
}

/** Game server, which also serves the built client when there is one. */
function createServer(): Server {
  const site = fileURLToPath(new URL('../../client/dist', import.meta.url));
  return defineServer({
    greet: false,
    // Players send a few dozen bytes at a time; nothing larger is legitimate.
    transport: new WebSocketTransport({ maxPayload: 4096, pingInterval: 5000, pingMaxRetries: 3 }),
    rooms: { [ROOM]: defineRoom(WorldRoom) },
    express: (app) => {
      app.disable('x-powered-by');
      app.get('/health', (_req, res) => {
        res.json({ ok: true, players: matchMaker.stats.local.ccu, rooms: matchMaker.stats.local.roomCount, slowestStepMs: Math.round(WorldRoom.slowest * 10) / 10 });
      });
      if (!existsSync(site)) return;
      app.use(compression());
      app.use('/assets', express.static(`${site}/assets`, { immutable: true, maxAge: '1y' }));
      app.use(express.static(site));
    },
  }) as Server;
}
