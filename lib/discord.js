const { Client, GatewayIntentBits, EmbedBuilder, ChannelType } = require('discord.js');
const { DiscordConfig } = require('../models');

let client = null;
let ready = false;
let defaultChannelId = process.env.DISCORD_DEFAULT_CHANNEL || '';
const channelMap = new Map();
const lastStatus = new Map();
const lastNotify = new Map();
const DEBOUNCE_MS = 4000;

const COLORS = {
  online: 0x22c55e,
  stopped: 0xef4444,
  errored: 0xdc2626,
  stopping: 0xf59e0b,
  launching: 0x3b82f6,
  restart: 0xf97316,
  default: 0x64748b
};

const TITLES = {
  online: '🟢 Process online',
  stopped: '🔴 Process offline',
  errored: '💥 Process errored',
  stopping: '🟠 Process stopping',
  launching: '🔵 Process launching',
  restart: '🔄 Process restarted'
};

async function loadConfig() {
  try {
    const docs = await DiscordConfig.find();
    channelMap.clear();
    for (const d of docs) {
      if (d.processName === '__default__') {
        if (d.channelId) defaultChannelId = d.channelId;
      } else if (d.channelId) {
        channelMap.set(d.processName, d.channelId);
      }
    }
  } catch (e) {
    console.error('[discord] loadConfig:', e.message);
  }
}

function channelFor(name) {
  return channelMap.get(name) || defaultChannelId || null;
}

async function start() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    console.log('[discord] DISCORD_BOT_TOKEN not set – notifications disabled');
    return;
  }

  await loadConfig();

  client = new Client({
    intents: [GatewayIntentBits.Guilds]
  });

  const onReady = () => {
    ready = true;
    console.log(`[discord] Logged in as ${client.user.tag}`);
  };
  client.once('clientReady', onReady);
  client.once('ready', onReady);

  client.on('error', (e) => console.error('[discord]', e.message));

  try {
    await client.login(token);
  } catch (e) {
    console.error('[discord] login failed:', e.message);
    client = null;
  }
}

function buildEmbed(event, proc) {
  const status = event === 'restart' ? 'restart' : (proc.status || event);
  const color = COLORS[status] || COLORS.default;
  const title = TITLES[status] || `Process ${status}`;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(`**${proc.name}**`)
    .addFields(
      { name: 'Status', value: String(proc.status || status), inline: true },
      { name: 'PID', value: String(proc.pid || '—'), inline: true },
      { name: 'Restarts', value: String(proc.restarts ?? '—'), inline: true }
    )
    .setTimestamp();

  if (proc.cpu != null) {
    embed.addFields(
      { name: 'CPU', value: `${Number(proc.cpu).toFixed(1)}%`, inline: true },
      { name: 'Memory', value: `${((proc.memory || 0) / 1048576).toFixed(1)} MB`, inline: true }
    );
  }
  if (proc.script) {
    embed.addFields({ name: 'Script', value: `\`${proc.script}\``, inline: false });
  }
  return embed;
}

async function notify(event, proc) {
  if (!ready || !client || !proc?.name) return;

  if (process.env.pm_id !== undefined && String(proc.id) === process.env.pm_id) return;

  const key = proc.name;
  const now = Date.now();
  if (lastNotify.has(key) && now - lastNotify.get(key) < DEBOUNCE_MS) return;

  const isTest = proc.script === 'manual-test';
  if (event !== 'restart' && !isTest) {
    const prev = lastStatus.get(key);
    if (prev === (proc.status || event)) return;
    lastStatus.set(key, proc.status || event);
  }

  const channelId = channelFor(proc.name);
  if (!channelId) return;

  lastNotify.set(key, now);

  try {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) {
      console.error(`[discord] bad channel ${channelId} for ${proc.name}`);
      return;
    }
    await channel.send({ embeds: [buildEmbed(event, proc)] });
  } catch (e) {
    console.error('[discord] send failed:', e.message);
  }
}

async function setChannel(processName, channelId) {
  const name = processName || '__default__';
  const id = String(channelId || '').trim();
  await DiscordConfig.findOneAndUpdate(
    { processName: name },
    { processName: name, channelId: id },
    { upsert: true, new: true }
  );
  if (name === '__default__') defaultChannelId = id;
  else if (id) channelMap.set(name, id);
  else channelMap.delete(name);
}

async function removeChannel(processName) {
  await DiscordConfig.deleteOne({ processName });
  if (processName === '__default__') defaultChannelId = process.env.DISCORD_DEFAULT_CHANNEL || '';
  else channelMap.delete(processName);
}

async function listConfig() {
  await loadConfig();
  return {
    enabled: ready && !!client,
    botTag: client?.user?.tag || null,
    defaultChannelId,
    mappings: Object.fromEntries(channelMap)
  };
}

function isReady() {
  return ready && !!client;
}

module.exports = { start, notify, setChannel, removeChannel, listConfig, isReady, loadConfig };