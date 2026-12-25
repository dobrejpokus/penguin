const router = require('express').Router();
const { User, Key, Grant } = require('../models');
const { owner, str, token, fail } = require('../lib/util');
router.use(owner);

router.get('/users', async (req, res) => res.render('users', { page: 'access-users', users: await User.find().sort('username'), bans: false }));
router.get('/bans', async (req, res) => res.render('users', { page: 'access-bans', users: await User.find({ status: 'banned' }), bans: true }));
router.post('/users/:id/:action', async (req, res) => {
  const { id, action } = req.params;
  if (id === req.user.id) return fail(res, 400, 'You cannot change yourself');
  const changes = {
    role: { role: req.body.role === 'owner' ? 'owner' : 'user' },
    ban: { status: 'banned', banReason: str(req.body.reason) },
    revoke: { status: 'revoked' },
    restore: { status: 'active', banReason: '' }
  };
  if (action !== 'delete' && !Object.hasOwn(changes, action)) return fail(res, 404, 'Unknown action');
  if (action === 'delete') await User.findByIdAndDelete(id);
  else await User.findByIdAndUpdate(id, changes[action]);
  if (action !== 'restore') await Grant.deleteMany({ user: id });
  res.redirect('/access/users');
});
router.get('/keys', async (req, res) => res.render('keys', { page: 'access-keys', keys: await Key.find().sort('-createdAt') }));
router.post('/keys', async (req, res) => {
  const days = +req.body.days;
  await Key.create({ code: 'PNG-' + token(18), note: str(req.body.note), role: req.body.role === 'owner' ? 'owner' : 'user', maxUses: Math.max(1, parseInt(req.body.maxUses) || 1), expiresAt: days > 0 ? Date.now() + days * 864e5 : null });
  res.redirect('/access/keys');
});
router.post('/keys/:id/delete', async (req, res) => { await Key.findByIdAndDelete(req.params.id); res.redirect('/access/keys'); });
module.exports = router;
