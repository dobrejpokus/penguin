const crypto = require('crypto');
exports.token = (n = 32) => crypto.randomBytes(n).toString('base64url');
exports.sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
exports.str = (v) => (typeof v === 'string' ? v.trim() : '');
exports.list = (v) => [].concat(v || []).filter((x) => typeof x === 'string' && x);
exports.fail = (res, status, message) => res.status(status).render('error', { status, message });
exports.auth = (req, res, next) => {
  if (req.user) return next();
  req.session.returnTo = req.originalUrl;
  res.redirect('/login');
};
exports.owner = [exports.auth, (req, res, next) => (req.user.role === 'owner' ? next() : exports.fail(res, 403, 'Forbidden'))];