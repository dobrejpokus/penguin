const pm2 = require('pm2');
const fs = require('fs/promises');
const { EventEmitter } = require('events');

const logs = new EventEmitter().setMaxListeners(0);
const status = new EventEmitter().setMaxListeners(0);

let ready;
let busAttached = false;

const call = (fn, ...a) => new Promise((ok, no) => pm2[fn](...a, (e, r) => (e ? no(e) : ok(r))));

const info = (p) => {
  const e = p.pm2_env;
  return {
    id: p.pm_id, name: p.name, pid: p.pid, status: e.status, cpu: p.monit?.cpu || 0, memory: p.monit?.memory || 0,
    uptime: e.status === 'online' ? e.pm_uptime : null, restarts: e.restart_time, mode: e.exec_mode, node: e.node_version,
    script: e.pm_exec_path, cwd: e.pm_cwd, version: e.version, watch: !!e.watch, created: e.created_at,
    outLog: e.pm_out_log_path, errLog: e.pm_err_log_path
  };
};

const attachBus = (bus) => {
  if (busAttached) return;
  busAttached = true;
  for (const type of ['out', 'err']) {
    bus.on('log:' + type, (p) => logs.emit(String(p.process.pm_id), { type, text: String(p.data) }));
  }
  bus.on('process:event', (packet) => {
    try {
      const ev = packet.event;
      const raw = packet.process;
      if (!raw) return;
      const proc = {
        id: raw.pm_id,
        name: raw.name,
        pid: raw.pid,
        status: raw.status || (raw.pm2_env && raw.pm2_env.status) || ev,
        restarts: raw.restart_time ?? (raw.pm2_env && raw.pm2_env.restart_time),
        script: raw.pm_exec_path || (raw.pm2_env && raw.pm2_env.pm_exec_path),
        cpu: 0,
        memory: 0
      };
      let event = ev;
      if (ev === 'online' || ev === 'start') event = 'online';
      else if (ev === 'stop' || ev === 'exit') event = 'stopped';
      else if (ev === 'restart') event = 'restart';
      else if (ev === 'error') event = 'errored';
      status.emit('change', { event, proc });
    } catch (e) {
      console.error('[pm2 bus]', e.message);
    }
  });
};

const connect = () => (ready ||= call('connect').then(() => new Promise((ok, no) => pm2.launchBus((e, bus) => {
  if (e) return no(e);
  attachBus(bus);
  ok();
}))).catch((e) => { ready = null; busAttached = false; throw e; }));

const tail = async (file, type) => {
  let h;
  try {
    h = await fs.open(file);
    const { size } = await h.stat(), len = Math.min(size, 32768), buf = Buffer.alloc(len);
    await h.read(buf, 0, len, size - len);
    return buf.toString().split('\n').slice(-150).filter(Boolean).map((text) => ({ type, text: text + '\n' }));
  } catch { return []; } finally { await h?.close(); }
};

let pollTimer = null;
const prevSnapshot = new Map();

function startPoller(intervalMs = 15000) {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    try {
      const list = await module.exports.list();
      const seen = new Set();
      for (const p of list) {
        seen.add(p.name);
        const prev = prevSnapshot.get(p.name);
        if (prev && prev.status !== p.status) {
          let event = p.status;
          if (p.status === 'online' && prev.status !== 'online') event = 'online';
          else if (p.status === 'stopped' || p.status === 'errored') event = p.status;
          status.emit('change', { event, proc: p });
        }
        if (prev && p.restarts > (prev.restarts || 0) && p.status === 'online') {
          status.emit('change', { event: 'restart', proc: p });
        }
        prevSnapshot.set(p.name, { status: p.status, restarts: p.restarts });
      }
      for (const [name, prev] of prevSnapshot) {
        if (!seen.has(name)) {
          status.emit('change', { event: 'stopped', proc: { name, status: 'stopped', id: null, pid: null, restarts: prev.restarts } });
          prevSnapshot.delete(name);
        }
      }
    } catch { /* pm2 temporarily unavailable */ }
  }, intervalMs);
  if (pollTimer.unref) pollTimer.unref();
}

module.exports = {
  logs, status, connect, tail, startPoller,
  list: async () => (await connect(), (await call('list')).map(info)),
  get: async (id) => (await connect(), (await call('describe', id)).map(info)[0]),
  action: async (name, id) => (await connect(), call(name, id)),
  start: async (opts) => (await connect(), call('start', opts)),
  save: async () => (await connect(), call('dump')),
  send: async (id, line) => (await connect(), new Promise((ok, no) =>
    pm2.Client.executeRemote('sendLineToStdin', { pm_id: id, line: line + '\n' }, (e) => (e ? no(e) : ok()))))
};