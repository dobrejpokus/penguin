# Discord notifications (Penguin)

Sends embeds to Discord channels when a PM2 process goes **online**, **offline**, **errored**, or **restarts**.

## 1. Create the bot

1. Go to [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**.
2. Open **Bot** → **Reset Token** → copy the token.
3. Under **OAuth2 → URL Generator**:
   - Scopes: `bot`
   - Bot permissions: **Send Messages**, **Embed Links**, **View Channels**
4. Open the generated URL, pick your server, authorize.

## 2. Environment variables

Add to `.env`:

```env
DISCORD_BOT_TOKEN=your_bot_token_here
DISCORD_DEFAULT_CHANNEL=123456789012345678
```

`DISCORD_DEFAULT_CHANNEL` is optional – used when a process has no specific channel mapping.

How to get a channel ID: Discord Settings → Advanced → Developer Mode ON → right-click channel → **Copy Channel ID**.

## 3. Restart Penguin

```bash
npm install
pm2 restart penguin   # or: node app.js
```

You should see in logs: `[discord] Logged in as YourBot#1234`

## 4. Map channels (UI)

Owner → sidebar **PM2 → Discord**:

- Set **default channel**
- Add **per-process** mappings (`process name` → `channel ID`)
- **Send test** to verify

Mappings are stored in MongoDB (`DiscordConfig` collection) and survive restarts.

## What gets notified

| Event     | When                                      |
|-----------|-------------------------------------------|
| online    | process starts / comes back               |
| stopped   | process stops or disappears               |
| errored   | process crashes / error state             |
| restart   | restart count increases while online      |

Penguin itself is never notified (skipped via `pm_id`).

Notifications are debounced (4 s) so rapid flaps do not spam the channel.
