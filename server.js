// AR Shooter dev server
// - Serves ./public over HTTP (localhost, for desktop testing) and HTTPS (LAN, for phones).
// - WebSocket relay at /ws: players join a room by code; messages are relayed to the other player.
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const selfsigned = require('selfsigned');

const HTTP_PORT = Number(process.env.HTTP_PORT) || 8080;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 8443;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CERT_DIR = path.join(__dirname, 'certs');
const MAX_PLAYERS = 2; // v1 is 1v1

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

async function loadOrCreateCert(ips) {
  const keyFile = path.join(CERT_DIR, 'key.pem');
  const certFile = path.join(CERT_DIR, 'cert.pem');
  const ipsFile = path.join(CERT_DIR, 'ips.json');
  const wanted = JSON.stringify([...ips].sort());
  if (fs.existsSync(keyFile) && fs.existsSync(certFile) && fs.existsSync(ipsFile) &&
      fs.readFileSync(ipsFile, 'utf8') === wanted) {
    return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
  }
  const notAfter = new Date();
  notAfter.setFullYear(notAfter.getFullYear() + 1);
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'ar-shooter.local' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate: notAfter,
    extensions: [{
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        { type: 7, ip: '127.0.0.1' },
        ...ips.map((ip) => ({ type: 7, ip })),
      ],
    }],
  });
  fs.mkdirSync(CERT_DIR, { recursive: true });
  fs.writeFileSync(keyFile, pems.private);
  fs.writeFileSync(certFile, pems.cert);
  fs.writeFileSync(ipsFile, wanted);
  return { key: pems.private, cert: pems.cert };
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

// ---- Rooms / relay ----
const rooms = new Map(); // code -> Set<ws>

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcastOthers(ws, obj) {
  const room = rooms.get(ws.room);
  if (!room) return;
  for (const other of room) if (other !== ws) send(other, obj);
}

function leave(ws) {
  const room = rooms.get(ws.room);
  if (!room) return;
  room.delete(ws);
  broadcastOthers(ws, { type: 'peer-left' });
  // broadcastOthers uses ws.room; still valid here
  if (room.size === 0) rooms.delete(ws.room);
  ws.room = null;
}

function attachRelay(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.room = null;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'join') {
        const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        if (!code) { send(ws, { type: 'error', message: 'Invalid room code' }); return; }
        if (ws.room) leave(ws);
        let room = rooms.get(code);
        if (!room) { room = new Set(); rooms.set(code, room); }
        if (room.size >= MAX_PLAYERS) { send(ws, { type: 'full' }); return; }
        room.add(ws);
        ws.room = code;
        send(ws, { type: 'joined', room: code, peers: room.size - 1 });
        broadcastOthers(ws, { type: 'peer-joined' });
        return;
      }
      if (!ws.room) return;
      // Relay game messages to the other player(s).
      broadcastOthers(ws, msg);
    });
    ws.on('close', () => leave(ws));
  });
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15000);
  wss.on('close', () => clearInterval(timer));
}

(async () => {
  const ips = lanIPs();
  const httpServer = http.createServer(serveStatic);
  attachRelay(httpServer);
  httpServer.listen(HTTP_PORT, () => {});

  const creds = await loadOrCreateCert(ips);
  const httpsServer = https.createServer(creds, serveStatic);
  attachRelay(httpsServer);
  httpsServer.listen(HTTPS_PORT, () => {
    console.log('\n  AR Shooter is running\n');
    console.log(`  Desktop (this PC):   http://localhost:${HTTP_PORT}`);
    console.log(`  Desktop test mode:   http://localhost:${HTTP_PORT}/?mock`);
    for (const ip of ips) console.log(`  Phones (same Wi-Fi): https://${ip}:${HTTPS_PORT}`);
    console.log('\n  On phones, accept the certificate warning ("Advanced" -> "Proceed").\n');
  });
})();
