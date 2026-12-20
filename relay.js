// Online link for Hand Cricket: free public MQTT relays over secure WebSockets.
// It offers the small part of the PeerJS API the game uses (Peer, peer.connect, conn.send...),
// but every message goes through a relay, so players on any two networks (Wi-Fi, mobile data)
// can reach each other. Each player connects to two relays at once and sends on both;
// duplicates are dropped, so the game keeps working if one relay is down.
(function () {
  "use strict";
  const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"];
  const ROOT = "hand-cricket-school/v1/";
  const te = new TextEncoder(), td = new TextDecoder();

  class Emitter {
    constructor() { this._h = {}; }
    on(e, f) { (this._h[e] = this._h[e] || []).push(f); return this; }
    emit(e, ...a) { for (const f of (this._h[e] || []).slice()) { try { f(...a); } catch (err) { console.error(err); } } }
  }

  // ----- minimal MQTT 3.1.1 (QoS 0) -----
  function mstr(s) { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  function packet(head, body) {
    const len = []; let n = body.length;
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; len.push(d); } while (n > 0);
    const out = new Uint8Array(1 + len.length + body.length);
    out[0] = head; out.set(len, 1); out.set(body, 1 + len.length);
    return out;
  }

  // One relay connection; reconnects by itself until closed.
  class Link {
    constructor(url, clientId, topic, onMsg, onChange) {
      Object.assign(this, { url, clientId, topic, onMsg, onChange });
      this.up = false; this.dead = false; this.fails = 0;
      this.connect();
    }
    connect() {
      if (this.dead) return;
      let ws;
      try { ws = new WebSocket(this.url, "mqtt"); } catch { return this.retry(); }
      ws.binaryType = "arraybuffer";
      this.ws = ws; this.buf = new Uint8Array(0); this.lastRx = Date.now();
      ws.onopen = () => ws.send(packet(0x10, [...mstr("MQTT"), 4, 2, 0, 30, ...mstr(this.clientId)]));
      ws.onmessage = (e) => { if (this.ws === ws) this.feed(new Uint8Array(e.data)); };
      ws.onclose = ws.onerror = () => {
        if (this.ws !== ws) return;
        this.ws = null; clearInterval(this.ping);
        const was = this.up; this.up = false;
        if (was) this.onChange();
        this.retry();
      };
    }
    retry() {
      if (this.dead) return;
      clearTimeout(this.rt);
      this.rt = setTimeout(() => this.connect(), Math.min(8000, 800 * ++this.fails));
    }
    feed(chunk) {
      const b = new Uint8Array(this.buf.length + chunk.length);
      b.set(this.buf); b.set(chunk, this.buf.length);
      let i = 0;
      while (b.length - i >= 2) {
        let len = 0, mul = 1, j = i + 1, ok = false;
        while (j < b.length && j < i + 5) { const d = b[j++]; len += (d & 127) * mul; mul *= 128; if (!(d & 128)) { ok = true; break; } }
        if (!ok || b.length - j < len) break;
        this.handle(b[i], b.subarray(j, j + len));
        i = j + len;
      }
      this.buf = b.slice(i);
      this.lastRx = Date.now();
    }
    handle(head, body) {
      const type = head >> 4;
      if (type === 2) { // CONNACK
        if (body[1] !== 0) { try { this.ws.close(); } catch {} return; }
        this.raw(packet(0x82, [0, 1, ...mstr(this.topic), 0]));
      } else if (type === 9) { // SUBACK
        this.up = true; this.fails = 0;
        clearInterval(this.ping);
        // Ping often and drop a link that has gone quiet, so a stalled relay is replaced within seconds.
        this.ping = setInterval(() => {
          if (Date.now() - this.lastRx > 12000) { try { this.ws.close(); } catch {} return; }
          this.raw(new Uint8Array([0xc0, 0]));
        }, 5000);
        this.onChange();
      } else if (type === 3) { // PUBLISH
        const tl = (body[0] << 8) | body[1];
        let off = 2 + tl;
        if ((head >> 1) & 3) off += 2;
        this.onMsg(td.decode(body.subarray(off)));
      }
    }
    // The page is back in front: check the link now instead of waiting for the next ping.
    wake() {
      if (this.dead) return;
      if (this.up && this.ws && this.ws.readyState === 1 && Date.now() - this.lastRx < 6000) { this.raw(new Uint8Array([0xc0, 0])); return; }
      const ws = this.ws; this.ws = null; this.up = false;
      clearInterval(this.ping); clearTimeout(this.rt);
      if (ws) { try { ws.close(); } catch {} }
      this.fails = 0; this.onChange(); this.connect();
    }
    raw(bytes) { try { if (this.ws && this.ws.readyState === 1) { this.ws.send(bytes); return true; } } catch {} return false; }
    publish(topic, text) { return this.up && this.raw(packet(0x30, [...mstr(topic), ...te.encode(text)])); }
    close() {
      this.dead = true; this.up = false;
      clearTimeout(this.rt); clearInterval(this.ping);
      const ws = this.ws; this.ws = null;
      if (ws) { try { if (ws.readyState === 1) ws.send(new Uint8Array([0xe0, 0])); ws.close(); } catch {} }
    }
  }

  const rid = () => Math.random().toString(36).slice(2, 12);
  const livePeers = new Set();

  class Conn extends Emitter {
    constructor(peer, peerId, id) { super(); this._p = peer; this.peer = peerId; this.id = id; this.open = false; this.closed = false; }
    send(d) {
      if (!this.open) throw new Error("connection is not open");
      this._p._send(this.peer, { t: "data", c: this.id, d });
    }
    close() {
      if (this.closed) return;
      this._p._send(this.peer, { t: "close", c: this.id });
      this._closed();
    }
    _closed() {
      if (this.closed) return;
      this.closed = true; this.open = false;
      clearInterval(this._knock); clearTimeout(this._giveUp);
      this._p.conns.delete(this.id);
      this.emit("close");
    }
  }

  class Peer extends Emitter {
    constructor(id) {
      super();
      this.id = String(id);
      this.open = false; this.destroyed = false; this.disconnected = false;
      this.conns = new Map(); this.seen = new Set(); this.seenQ = []; this.queue = [];
      this.uid = rid(); this.n = 0;
      const clientId = "hc" + rid() + rid().slice(0, 6); // MQTT allows up to 23 characters
      this.links = BROKERS.map((u) => new Link(u, clientId, ROOT + this.id, (t) => this._rx(t), () => this._change()));
      this.failTimer = setTimeout(() => { if (!this.open && !this.destroyed) this.emit("error", { type: "network" }); }, 12000);
      livePeers.add(this);
    }
    _change() {
      if (this.destroyed) return;
      const up = this.links.some((l) => l.up);
      if (up && !this.open) { this.open = true; clearTimeout(this.failTimer); setTimeout(() => !this.destroyed && this.emit("open", this.id), 0); }
      this.disconnected = this.open && !up;
      if (up && this.queue.length) { const q = this.queue; this.queue = []; for (const [to, txt] of q) this._out(to, txt); }
    }
    _out(to, txt) {
      let sent = false;
      for (const l of this.links) sent = l.publish(ROOT + to, txt) || sent;
      if (!sent && this.queue.length < 60) this.queue.push([to, txt]);
    }
    _send(to, msg) {
      if (this.destroyed && msg.t !== "close") return;
      msg.f = this.id; msg.m = this.uid + "." + ++this.n;
      this._out(to, JSON.stringify(msg));
    }
    _rx(txt) {
      if (this.destroyed) return;
      let m; try { m = JSON.parse(txt); } catch { return; }
      if (!m || typeof m !== "object" || typeof m.m !== "string" || typeof m.c !== "string" || typeof m.f !== "string") return;
      if (this.seen.has(m.m)) return; // same message through the other relay
      this.seen.add(m.m); this.seenQ.push(m.m);
      if (this.seenQ.length > 600) this.seen.delete(this.seenQ.shift());
      let c = this.conns.get(m.c);
      if (m.t === "open") {
        if (!c) {
          c = new Conn(this, m.f, m.c); c.open = true;
          this.conns.set(m.c, c);
          this.emit("connection", c);
        }
        this._send(m.f, { t: "ack", c: m.c });
        return;
      }
      if (!c) {
        // A connection this page doesn't know (e.g. from before a refresh): tell the sender it's gone.
        if (m.t === "data") this._send(m.f, { t: "close", c: m.c });
        return;
      }
      if (m.t === "ack") {
        if (!c.open && !c.closed) { c.open = true; clearInterval(c._knock); clearTimeout(c._giveUp); c.emit("open"); }
      } else if (m.t === "data") {
        if (c.open) c.emit("data", m.d);
      } else if (m.t === "close") {
        c._closed();
      }
    }
    wake() { if (!this.destroyed) this.links.forEach((l) => l.wake()); }
    connect(peerId, opts = {}) {
      const c = new Conn(this, String(peerId), this.uid + "-" + ++this.n);
      this.conns.set(c.id, c);
      const knock = () => this._send(c.peer, { t: "open", c: c.id });
      knock();
      c._knock = setInterval(knock, 1500);
      c._giveUp = setTimeout(() => {
        if (c.open || c.closed) return;
        c.closed = true; clearInterval(c._knock); this.conns.delete(c.id);
        this.emit("error", { type: "peer-unavailable" });
      }, opts.wait || 8000);
      return c;
    }
    reconnect() {} // relays reconnect by themselves
    destroy() {
      if (this.destroyed) return;
      for (const c of [...this.conns.values()]) { try { c.close(); } catch {} }
      this.destroyed = true; this.open = false;
      clearTimeout(this.failTimer);
      livePeers.delete(this);
      setTimeout(() => this.links.forEach((l) => l.close()), 400); // let the goodbyes go out
    }
  }

  // Closing the tab: say goodbye so the other player knows right away.
  addEventListener("pagehide", () => {
    for (const p of livePeers) for (const c of [...p.conns.values()]) { try { c.close(); } catch {} }
  });

  window.Peer = Peer;
  window.relayWake = () => livePeers.forEach((p) => p.wake());
})();
