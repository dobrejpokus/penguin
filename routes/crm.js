const router = require('express').Router();
const { Lead, Call, Campaign, Script } = require('../models');
const { owner, str, list, fail } = require('../lib/util');
router.use(owner);

// [name, label, type, options]
const TYPES = {
  leads: { M: Lead, title: 'Leads', main: 'company', fields: [['company', 'Company', 'text'], ['ico', 'IČO', 'text'], ['web', 'Website', 'text'], ['email', 'E-mail', 'email'], ['phone', 'Phone', 'text'], ['address', 'Address', 'text'], ['status', 'Status', 'select', ['new', 'contacted', 'interested', 'won', 'lost']], ['note', 'Note', 'textarea']], cols: ['company', 'ico', 'email', 'phone', 'status'] },
  'call-logs': { M: Call, title: 'Call logs', main: 'note', fields: [['lead', 'Lead', 'lead'], ['date', 'Date', 'datetime-local'], ['result', 'Result', 'select', ['answered', 'no answer', 'call back', 'meeting', 'rejected']], ['note', 'Note', 'textarea']], cols: ['lead', 'date', 'result', 'note'], page: 'crm-calls' },
  campaigns: { M: Campaign, title: 'Campaigns', main: 'name', fields: [['name', 'Name', 'text'], ['status', 'Status', 'select', ['planned', 'active', 'paused', 'done']], ['start', 'Start', 'date'], ['end', 'End', 'date'], ['leads', 'Leads', 'leads'], ['goal', 'Goal', 'textarea']], cols: ['name', 'status', 'start', 'end', 'leads'] },
  scripts: { M: Script, title: 'Scripts', main: 'title', fields: [['title', 'Title', 'text'], ['scenario', 'Scenario', 'text'], ['body', 'Script', 'textarea']], cols: ['title', 'scenario'] }
};
router.param('type', (req, res, next, t) => {
  if (!Object.hasOwn(TYPES, t)) return fail(res, 404, 'Page not found');
  req.t = { ...TYPES[t], slug: t };
  res.locals.page = req.t.page || 'crm-' + t;
  next();
});
const data = (t, b = {}) => Object.fromEntries(t.fields.map(([n, , type]) => [n, type === 'leads' ? list(b[n]) : str(b[n]) || (type === 'select' ? undefined : null)]));
const form = async (req, res, item) => res.render('form', {
  t: req.t, item,
  leads: await Lead.find().sort('company'),
  calls: req.t.slug === 'leads' && !item.isNew ? await Call.find({ lead: item.id }).sort('-date') : null
});

// company lookup in the Czech ARES registry
router.get('/ares/:ico', async (req, res) => {
  if (!/^\d{8}$/.test(req.params.ico)) return res.status(400).json({});
  try {
    const r = await fetch('https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/' + req.params.ico, { signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    res.status(r.status).json({ company: j.obchodniJmeno, address: j.sidlo?.textovaAdresa });
  } catch { res.status(502).json({}); }
});
router.get('/:type', async (req, res) => {
  const { M, main } = req.t, q = str(req.query.q);
  const filter = q ? { [main]: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } } : {};
  let query = M.find(filter).sort('-createdAt');
  if (M === Call) query = query.populate('lead', 'company');
  res.render('list', { t: req.t, q, items: await query });
});
router.get('/:type/new', (req, res) => form(req, res, new req.t.M({ lead: str(req.query.lead) || undefined, ...(req.t.M === Call && { date: new Date() }) })));
router.post('/:type/new', async (req, res) => {
  const item = await req.t.M.create(data(req.t, req.body));
  res.redirect(`/crm/${req.t.slug}/${item.id}`);
});
router.get('/:type/:id', async (req, res) => form(req, res, await req.t.M.findById(req.params.id).orFail()));
router.post('/:type/:id', async (req, res) => {
  await req.t.M.findByIdAndUpdate(req.params.id, data(req.t, req.body));
  res.redirect(`/crm/${req.t.slug}/${req.params.id}`);
});
router.post('/:type/:id/delete', async (req, res) => {
  await req.t.M.findByIdAndDelete(req.params.id);
  if (req.t.M === Lead) {
    await Call.deleteMany({ lead: req.params.id });
    await Campaign.updateMany({}, { $pull: { leads: req.params.id } });
  }
  res.redirect('/crm/' + req.t.slug);
});
module.exports = router;
