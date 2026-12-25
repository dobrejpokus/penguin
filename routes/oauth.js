const router = require('express').Router();
const { App, Grant } = require('../models');
const { token, sha, str, list, auth, owner, fail } = require('../lib/util');

const SCOPES = { identify: 'Username and ID', email: 'E-mail address', role: 'Penguin role' };
const fields = (b) => ({
  name: str(b.name).slice(0, 60) || 'Unnamed', description: str(b.description).slice(0, 200),
  avatar: /^data:image\/(png|jpeg|webp);base64,/.test(b.avatar) ? b.avatar : undefined,
  redirects: str(b.redirects).split(/\s+/).filter((u) => /^https?:\/\//.test(u) && URL.canParse(u) && !u.includes('#')),
  scopes: list(b.scopes).filter((s) => Object.hasOwn(SCOPES, s))
});
const form = (res, app, secret) => res.render('app-form', { page: app ? 'oauth-apps' : 'oauth-new', app, secret, SCOPES });

router.get('/apps', owner, async (req, res) => res.render('apps', { page: 'oauth-apps', apps: await App.find().sort('name') }));
router.get('/create', owner, (req, res) => form(res, null));
router.post('/create', owner, async (req, res) => {
  const secret = token();
  const app = await App.create({ scopes: ['identify'], ...fields(req.body), clientId: token(16), secretHash: sha(secret) });
  form(res, app, secret);
});
router.get('/apps/:id', owner, async (req, res) => form(res, await App.findById(req.params.id).orFail()));
router.post('/apps/:id', owner, async (req, res) => {
  const app = await App.findById(req.params.id).orFail();
  const data = fields(req.body);
  if (!data.avatar) delete data.avatar;
  await app.set(data).save();
  res.redirect('/oauth/apps/' + app.id);
});
router.post('/apps/:id/secret', owner, async (req, res) => {
  const secret = token();
  const app = await App.findByIdAndUpdate(req.params.id, { secretHash: sha(secret) }, { new: true }).orFail();
  await Grant.deleteMany({ app: app.id });
  form(res, app, secret);
});
router.post('/apps/:id/delete', owner, async (req, res) => {
  await Grant.deleteMany({ app: req.params.id });
  await App.findByIdAndDelete(req.params.id);
  res.redirect('/oauth/apps');
});

// --- authorization code flow (+ optional PKCE S256) ---
async function check(q) {
  const app = await App.findOne({ clientId: str(q.client_id) });
  const redirectUri = str(q.redirect_uri);
  const scopes = str(q.scope || 'identify').split(' ').filter(Boolean);
  const ok = app && app.redirects.includes(redirectUri) && q.response_type === 'code' &&
    scopes.every((s) => app.scopes.includes(s)) && (!q.code_challenge || q.code_challenge_method === 'S256');
  return ok ? { app, redirectUri, scopes } : null;
}
router.get('/authorize', auth, async (req, res) => {
  const r = await check(req.query);
  r ? res.render('consent', { ...r, query: req.query, SCOPES }) : fail(res, 400, 'Invalid authorization request');
});
router.post('/authorize', auth, async (req, res) => {
  const r = await check(req.body);
  if (!r) return fail(res, 400, 'Invalid authorization request');
  const url = new URL(r.redirectUri);
  if (str(req.body.state)) url.searchParams.set('state', req.body.state);
  if (req.body.decision === 'allow') {
    const code = token();
    await Grant.create({ type: 'code', hash: sha(code), app: r.app.id, user: req.user.id, scopes: r.scopes, redirectUri: r.redirectUri, challenge: str(req.body.code_challenge), expiresAt: Date.now() + 3e5 });
    url.searchParams.set('code', code);
  } else url.searchParams.set('error', 'access_denied');
  res.redirect(url.href);
});
router.post('/token', async (req, res) => {
  const b = req.body || {};
  let id = str(b.client_id), secret = str(b.client_secret);
  const basic = /^Basic (.+)$/.exec(req.get('authorization') || '');
  if (basic) [id, secret] = Buffer.from(basic[1], 'base64').toString().split(':');
  const app = await App.findOne({ clientId: id });
  if (!app || app.secretHash !== sha(secret)) return res.status(401).json({ error: 'invalid_client' });
  if (b.grant_type !== 'authorization_code') return res.status(400).json({ error: 'unsupported_grant_type' });
  const g = await Grant.findOneAndDelete({ type: 'code', hash: sha(str(b.code)), app: app.id });
  if (!g || g.expiresAt < Date.now() || g.redirectUri !== b.redirect_uri || (g.challenge && g.challenge !== sha(str(b.code_verifier))))
    return res.status(400).json({ error: 'invalid_grant' });
  const access = token();
  await Grant.create({ type: 'token', hash: sha(access), app: app.id, user: g.user, scopes: g.scopes, expiresAt: Date.now() + 36e5 });
  res.set('Cache-Control', 'no-store').json({ access_token: access, token_type: 'Bearer', expires_in: 3600, scope: g.scopes.join(' ') });
});
router.get('/userinfo', async (req, res) => {
  const t = (req.get('authorization') || '').replace(/^Bearer /, '');
  const g = await Grant.findOne({ type: 'token', hash: sha(t) }).populate('user');
  if (!g || g.expiresAt < Date.now() || g.user?.status !== 'active') return res.status(401).json({ error: 'invalid_token' });
  const u = g.user, has = (s) => g.scopes.includes(s);
  res.json({ sub: u.id, ...(has('identify') && { username: u.username }), ...(has('email') && { email: u.email }), ...(has('role') && { role: u.role }) });
});
module.exports = router;
