/**
 * Blind Zero-Knowledge Ciphertext Relay & LAN IP Discovery Middleware for Vite / VitePress.
 *
 * Stores ONLY opaque encrypted wire envelopes (`ciphertext`, `nonce`, `tag`, serialized RLWE
 * ciphertexts, and Lucas-L313 receipts) in an bounded in-memory ring buffer per room so a
 * physical mobile device scanning the Desktop QR code over Wi-Fi LAN can exchange encrypted
 * chat messages and FHE calculator ciphertexts with Desktop JS/WebGPU.
 */
import os from 'node:os';

const rooms = new Map();
const MAX_ROOMS = 64;
const MAX_ITEMS_PER_ROOM = 128;

function getLanIPv4Addresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if ((net.family === 'IPv4' || net.family === 4) && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function getOrCreateRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      const oldestKey = rooms.keys().next().value;
      rooms.delete(oldestKey);
    }
    room = { nextSeq: 1, items: [] };
    rooms.set(roomId, room);
  }
  return room;
}

export function createCryptoBlindRelayPlugin() {
  const middleware = (req, res, next) => {
    if (!req.url || !req.url.startsWith('/__numerak_crypto_relay__/')) return next();

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const parsed = new URL(req.url, 'http://localhost');
    const subPath = parsed.pathname.slice('/__numerak_crypto_relay__/'.length);

    if (req.method === 'GET' && subPath === 'lan-info') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true, lanIps: getLanIPv4Addresses() }));
      return;
    }

    if (subPath.startsWith('room/')) {
      const roomId = subPath.slice('room/'.length).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
      if (!roomId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: 'Invalid room ID' }));
        return;
      }
      const room = getOrCreateRoom(roomId);

      if (req.method === 'GET') {
        const after = Number(parsed.searchParams.get('after') || '0') || 0;
        const items = room.items.filter((it) => it.seq > after);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ ok: true, latestSeq: room.nextSeq - 1, items }));
        return;
      }

      if (req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 512 * 1024) req.destroy();
        });
        req.on('end', () => {
          try {
            const envelope = JSON.parse(body);
            const item = {
              seq: room.nextSeq++,
              serverTs: Date.now(),
              envelope
            };
            room.items.push(item);
            if (room.items.length > MAX_ITEMS_PER_ROOM) {
              room.items.splice(0, room.items.length - MAX_ITEMS_PER_ROOM);
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: true, seq: item.seq }));
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: 'Malformed JSON envelope' }));
          }
        });
        return;
      }
    }

    next();
  };

  return {
    name: 'numerak-crypto-blind-relay',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    }
  };
}
