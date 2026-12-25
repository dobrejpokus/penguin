const router = require('express').Router();
const bcrypt = require('bcryptjs');
const os = require('os');
const pm = require('../lib/pm2');
const { User, Key, Lead, App, Call, Campaign, Audit } = require('../models');
const { str, auth } = require('../lib/util');

const hits = new Map();
const limited = (ip) => {
  const h = hits.get(ip);
  if (!h || h.until < Date.now()) { hits.set(ip, { n: 1, until: Date.now() + 9e5 }); return false; }
  return ++h.n > 15;
};
const page = (res, mode, error) => res.render('auth', { mode, error });
const signIn = (req, res, user) => {
  const to = req.session.returnTo || '/';
  req.session.regenerate(() => { req.session.uid = user.id; req.session.save(() => res.redirect(to)); });
};

router.get('/', auth, async (req, res) => {
  if (req.user.role !== 'owner') return res.render('home', { page: 'home', d: null });
  const [processes, byStatus, calls, audit, campaigns, apps, users] = await Promise.all([
    pm.list().catch(() => null),
    Lead.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Call.find().sort('-date').limit(5).populate('lead', 'company'),
    Audit.find().sort('-createdAt').limit(6),
    Campaign.find({ status: 'active' }).sort('end').limit(5),
    App.countDocuments(), User.countDocuments()
  ]);
  const pipeline = ['new', 'contacted', 'interested', 'won', 'lost'].map((s) => [s, byStatus.find((x) => x._id === s)?.n || 0]);
  const server = { load: os.loadavg()[0].toFixed(2), cores: os.cpus().length, used: (os.totalmem() - os.freemem()) / 1073741824, total: os.totalmem() / 1073741824, days: Math.floor(os.uptime() / 86400), hours: Math.floor(os.uptime() / 3600) % 24 };
  res.render('home', { page: 'home', d: { processes, pipeline, calls, audit, campaigns, apps, users, server } });
});
router.get('/login', (req, res) => page(res, 'login'));
router.get('/register', (req, res) => page(res, 'register'));
router.post('/login', async (req, res) => {
  if (limited(req.ip)) return page(res, 'login', 'Too many attempts, try again later');
  const user = await User.findOne({ username: str(req.body.username).toLowerCase() });
  if (!user || !(await bcrypt.compare(str(req.body.password), user.password))) return page(res, 'login', 'Wrong username or password');
  if (user.status !== 'active') return page(res, 'login', user.status === 'banned' ? `Banned: ${user.banReason || 'no reason'}` : 'Access revoked');
  signIn(req, res, user);
});
router.post('/register', async (req, res) => {
  if (limited(req.ip)) return page(res, 'register', 'Too many attempts, try again later');
  const username = str(req.body.username).toLowerCase(), password = str(req.body.password), code = str(req.body.key);
  if (!/^[a-z0-9_.-]{3,32}$/.test(username) || password.length < 8) return page(res, 'register', 'Username 3–32 chars (a-z 0-9 _.-), password at least 8');
  if (await User.exists({ username })) return page(res, 'register', 'Username taken');
  let role;
  if (!(await User.exists({}))) {
    if (!process.env.SETUP_KEY || code !== process.env.SETUP_KEY) return page(res, 'register', 'Invalid setup key');
    role = 'owner';
  } else {
    // atomic: a key can't be used more times than allowed
    const key = await Key.findOneAndUpdate(
      { code, $expr: { $lt: ['$uses', '$maxUses'] }, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
      { $inc: { uses: 1 } });
    if (!key) return page(res, 'register', 'Invalid or expired key');
    role = key.role;
  }
  signIn(req, res, await User.create({ username, email: str(req.body.email), password: await bcrypt.hash(password, 12), role }));
});
router.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));
module.exports = router;
