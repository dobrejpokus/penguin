const router = require('express').Router();
const pm = require('../lib/pm2');
const { Audit, User } = require('../models');
const { owner, str, fail } = require('../lib/util');

router.use(owner);
const log = (req, action, target) => Audit.create({ user: req.user.username, action, target });
const self = (id) => process.env.pm_id !== undefined && String(id) === process.env.pm_id;

router.get('/processes', async (req, res) => {
  let processes = [], error = req.query.error;
  try { processes = await pm.list(); } catch (e) { error = e.message; }
  res.render('processes', { page: 'pm2-processes', processes, error });
});
router.get('/processes.json', async (req, res) => res.json(await pm.list()));
router.post('/processes', async (req, res) => {
  const script = str(req.body.script), name = str(req.body.name), cwd = str(req.body.cwd);
  try {
    await pm.start({ script, name: name || undefined, cwd: cwd || undefined });
    await log(req, 'create', name || script);
    res.redirect('/pm2/processes');
  } catch (e) { res.redirect('/pm2/processes?error=' + encodeURIComponent(e.message)); }
});
router.post('/save', async (req, res) => { await pm.save(); await log(req, 'save', 'all'); res.redirect('/pm2/processes'); });
router.get('/audit-log', async (req, res) => res.render('audit', { page: 'pm2-audit', entries: await Audit.find().sort({ createdAt: -1 }).limit(300) }));

router.param('id', async (req, res, next, id) => {
  if (!/^\d+$/.test(id) || !(req.proc = await pm.get(+id))) return fail(res, 404, 'Process not found');
  next();
});
router.get('/processes/:id', (req, res) => res.render('process', { page: 'pm2-processes', p: req.proc }));
router.get('/processes/:id/stream', async (req, res) => {
  const { id } = req.proc;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  for (const l of [...await pm.tail(req.proc.outLog, 'out'), ...await pm.tail(req.proc.errLog, 'err')]) send('log', l);
  const onLog = (l) => send('log', l);
  pm.logs.on(String(id), onLog);
  const timer = setInterval(async () => {
    try {
      const u = await User.findById(req.user.id);
      if (u?.role !== 'owner' || u.status !== 'active') return res.end();
      const p = await pm.get(id);
      p ? send('stats', p) : res.end();
    } catch { res.end(); }
  }, 2000);
  res.on('close', () => { clearInterval(timer); pm.logs.off(String(id), onLog); });
});
router.post('/processes/:id/command', async (req, res) => {
  const line = String(req.body.line ?? '');
  try { await pm.send(req.proc.id, line); await log(req, 'command: ' + line, req.proc.name); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message || String(e) }); }
});
router.post('/processes/:id/:action', async (req, res) => {
  const { action } = req.params, { id, name } = req.proc;
  if (!['start', 'stop', 'restart', 'reload', 'delete', 'flush'].includes(action)) return fail(res, 404, 'Unknown action');
  if (self(id) && ['stop', 'delete'].includes(action)) return fail(res, 400, 'Penguin cannot stop or delete itself');
  await log(req, action, name);
  await pm.action(action === 'start' ? 'restart' : action, id);
  res.redirect(action === 'delete' ? '/pm2/processes' : '/pm2/processes/' + id);
});

// ── Discord notifications ──────────────────────────────────────────
const discord = require('../lib/discord');

router.get('/discord', async (req, res) => {
  const cfg = await discord.listConfig();
  let processes = [];
  try { processes = await pm.list(); } catch {}
  res.render('discord', {
    page: 'pm2-discord',
    cfg,
    processes,
    saved: req.query.saved === '1',
    error: req.query.error || null,
    tokenSet: !!process.env.DISCORD_BOT_TOKEN
  });
});

router.post('/discord', async (req, res) => {
  try {
    const action = str(req.body.action);
    if (action === 'default') {
      await discord.setChannel('__default__', str(req.body.channelId));
      await log(req, 'discord-default', str(req.body.channelId) || '(cleared)');
    } else if (action === 'map') {
      const name = str(req.body.processName);
      const ch = str(req.body.channelId);
      if (!name) return res.redirect('/pm2/discord?error=' + encodeURIComponent('Process name required'));
      await discord.setChannel(name, ch);
      await log(req, 'discord-map', name + ' → ' + (ch || '(cleared)'));
    } else if (action === 'remove') {
      const name = str(req.body.processName);
      if (name) {
        await discord.removeChannel(name);
        await log(req, 'discord-unmap', name);
      }
    } else if (action === 'test') {
      const name = str(req.body.processName) || 'test';
      await discord.notify('online', {
        name, id: 0, pid: process.pid, status: 'online',
        restarts: 0, cpu: 0, memory: 0, script: 'manual-test'
      });
      await log(req, 'discord-test', name);
      return res.redirect('/pm2/discord?saved=1');
    }
    res.redirect('/pm2/discord?saved=1');
  } catch (e) {
    res.redirect('/pm2/discord?error=' + encodeURIComponent(e.message));
  }
});

module.exports = router;

