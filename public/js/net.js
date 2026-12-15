// Room connection between two phones.
// Default: PeerJS (WebRTC, direct phone-to-phone; the free PeerJS cloud only does the introduction).
// With ?relay in the URL: the local dev server's WebSocket relay (/ws), for LAN play without internet.
//
// Events emitted (same for both transports):
//   joined {peers}  peer-joined  peer-left  full  error {message}  disconnected  + game messages

const PEERJS_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const ID_PREFIX = 'arshooter-v1-';
const USE_RELAY = new URLSearchParams(location.search).has('relay');

let peerJsLoading = null;
function loadPeerJs() {
  if (window.Peer) return Promise.resolve(window.Peer);
  peerJsLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PEERJS_URL;
    s.onload = () => resolve(window.Peer);
    s.onerror = () => { peerJsLoading = null; reject(new Error('Could not load the multiplayer library. Check your internet.')); };
    document.head.appendChild(s);
  });
  return peerJsLoading;
}

export class Net {
  constructor() {
    this.handlers = {};
    this.ws = null;
    this.peer = null;
    this.conn = null;
    this.session = 0; // ignore events from an old connection after close()
  }

  on(type, fn) {
    (this.handlers[type] ||= []).push(fn);
    return this;
  }

  _emit(type, msg = {}) {
    for (const fn of this.handlers[type] || []) fn(msg);
  }

  /** host = true for the phone that created the room. */
  connect(room, { host }) {
    this.close();
    const session = ++this.session;
    if (USE_RELAY) this._connectRelay(room, session);
    else this._connectPeer(room, host, session).catch((e) => {
      if (session === this.session) this._emit('error', { message: e.message });
    });
  }

  send(obj) {
    if (this.conn && this.conn.open) this.conn.send(obj);
    else if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  close() {
    this.session++;
    clearTimeout(this.joinTimer);
    try { this.conn?.close(); } catch { /* ignore */ }
    try { this.peer?.destroy(); } catch { /* ignore */ }
    try { this.ws?.close(); } catch { /* ignore */ }
    this.conn = null; this.peer = null; this.ws = null;
  }

  // ---------- PeerJS ----------
  async _connectPeer(room, host, session) {
    const Peer = await loadPeerJs();
    if (session !== this.session) return;
    const live = () => session === this.session;
    const hostId = ID_PREFIX + room;
    const peer = host ? new Peer(hostId, { debug: 1 }) : new Peer({ debug: 1 });
    this.peer = peer;

    peer.on('error', (err) => {
      if (!live()) return;
      const t = err && err.type;
      if (t === 'unavailable-id') this._emit('error', { message: 'That room code is taken. Create a new room.' });
      else if (t === 'peer-unavailable') this._emit('error', { message: `Room ${room} not found. Check the code, and make sure your friend's room is open.` });
      else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') this._emit('net-error', {});
      else if (t === 'browser-incompatible') this._emit('error', { message: 'This browser does not support multiplayer (WebRTC).' });
      else console.warn('peer error', err);
    });
    peer.on('disconnected', () => {
      // Lost the introduction server; the direct link may still be fine. Try to get back.
      if (live() && !peer.destroyed) setTimeout(() => { if (live() && !peer.destroyed) peer.reconnect(); }, 1000);
    });

    if (host) {
      peer.on('open', () => { if (live()) this._emit('joined', { peers: 0 }); });
      peer.on('connection', (conn) => {
        if (!live()) return;
        if (this.conn && this.conn.open) {
          conn.on('open', () => { conn.send({ type: 'full' }); setTimeout(() => conn.close(), 500); });
          return;
        }
        this._useConn(conn, session, () => this._emit('peer-joined'));
      });
    } else {
      peer.on('open', () => {
        if (!live()) return;
        const conn = peer.connect(hostId, { reliable: true, serialization: 'json' });
        this._useConn(conn, session, () => {
          clearTimeout(this.joinTimer);
          this._emit('joined', { peers: 1 });
        });
        this.joinTimer = setTimeout(() => {
          if (live() && !(this.conn && this.conn.open)) {
            this._emit('error', { message: 'Could not reach the other phone. Try again, or switch one phone between Wi-Fi and mobile data.' });
          }
        }, 15000);
      });
    }
  }

  _useConn(conn, session, onOpen) {
    const live = () => session === this.session;
    this.conn = conn;
    conn.on('open', () => { if (live()) onOpen(); });
    conn.on('data', (msg) => { if (live() && msg && typeof msg.type === 'string') this._emit(msg.type, msg); });
    conn.on('close', () => {
      if (!live() || this.conn !== conn) return;
      this.conn = null;
      this._emit('peer-left');
    });
    conn.on('error', (e) => console.warn('conn error', e));
  }

  // ---------- WebSocket relay (local server) ----------
  _connectRelay(room, session) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    const live = () => session === this.session;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', room }));
    ws.onmessage = (ev) => {
      if (!live()) return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg && msg.type) this._emit(msg.type, msg);
    };
    ws.onclose = () => { if (live()) this._emit('disconnected'); };
    ws.onerror = () => { if (live()) this._emit('net-error'); };
  }
}

export function randomRoomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
}
