const { Schema, model } = require('mongoose');
const make = (name, def) => model(name, new Schema(def, { timestamps: true }));
const ref = (r) => ({ type: Schema.Types.ObjectId, ref: r });

exports.User = make('User', {
  username: { type: String, unique: true, required: true }, email: String, password: String,
  role: { type: String, default: 'user' }, status: { type: String, default: 'active' }, banReason: String
});
exports.Key = make('Key', { code: { type: String, unique: true }, note: String, role: String, maxUses: Number, uses: { type: Number, default: 0 }, expiresAt: Date });
exports.Audit = make('Audit', { user: String, action: String, target: String });
exports.App = make('App', { name: String, description: String, avatar: String, clientId: { type: String, unique: true }, secretHash: String, redirects: [String], scopes: [String] });
exports.Grant = make('Grant', { type: String, hash: { type: String, unique: true }, app: ref('App'), user: ref('User'), scopes: [String], redirectUri: String, challenge: String, expiresAt: { type: Date, expires: 0 } });
exports.Lead = make('Lead', { company: String, ico: String, web: String, email: String, phone: String, address: String, status: String, note: String });
exports.Call = make('Call', { lead: ref('Lead'), date: Date, result: String, note: String });
exports.Campaign = make('Campaign', { name: String, status: String, start: Date, end: Date, leads: [ref('Lead')], goal: String });
exports.Script = make('Script', { title: String, scenario: String, body: String });
exports.DiscordConfig = make('DiscordConfig', {
  processName: { type: String, unique: true, required: true },
  channelId: { type: String, default: '' }
});
