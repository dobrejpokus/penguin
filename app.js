require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const { User } = require('./models');
const { fail } = require('./lib/util');

const { PORT = 3000, MONGODB_URI = 'mongodb://127.0.0.1:27017/penguin', SESSION_SECRET, TRUST_PROXY } = process.env;
if (!SESSION_SECRET) { console.error('Set SESSION_SECRET in .env'); process.exit(1); }

const app = express();
if (TRUST_PROXY) app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json());
app.use(session({
  secret: SESSION_SECRET, resave: false, saveUninitialized: false,
  store: MongoStore.create({ mongoUrl: MONGODB_URI }),
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 7 * 864e5 }
}));
app.use(async (req, res, next) => {
  res.set('X-Frame-Options', 'DENY');
  // CSRF: browser POSTs must come from this host (token endpoint is server-to-server)
  const origin = req.get('origin');
  if (req.method === 'POST' && origin && req.path !== '/oauth/token') {
    if (!URL.canParse(origin) || new URL(origin).host !== req.get('host')) return res.status(403).send('Bad origin');
  }
  const user = req.session.uid && await User.findById(req.session.uid);
  req.user = user && user.status === 'active' ? user : null;
  Object.assign(res.locals, { user: req.user, page: '' });
  next();
});

app.use(require('./routes/auth'));
app.use('/pm2', require('./routes/pm2'));
app.use('/oauth', require('./routes/oauth'));
app.use('/crm', require('./routes/crm'));
app.use('/access', require('./routes/access'));
app.use((req, res) => fail(res, 404, 'Page not found'));
app.use((err, req, res, next) => { console.error(err); fail(res, 500, 'Something went wrong'); });

mongoose.connect(MONGODB_URI)
  .then(async () => {
    app.listen(PORT, () => console.log(`Penguin → http://localhost:${PORT}`));
    // Discord notifications (optional – needs DISCORD_BOT_TOKEN)
    try {
      const discord = require('./lib/discord');
      const pm = require('./lib/pm2');
      await discord.start();
      pm.status.on('change', ({ event, proc }) => discord.notify(event, proc));
      await pm.connect().catch(() => {});
      pm.startPoller(15000);
    } catch (e) {
      console.error('[discord] init:', e.message);
    }
  })
  .catch((e) => { console.error('MongoDB error:', e.message); process.exit(1); });
