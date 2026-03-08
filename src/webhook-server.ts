import express from 'express';
import { config } from './config.js';
import { storeInboundMessage } from './database.js';
import { setWebhook, getWebhookInfo } from './telegram-client.js';

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'telegram-pm-webhook', timestamp: new Date().toISOString() });
});

// Webhook info
app.get('/webhook/info', async (_req, res) => {
  try {
    const info = await getWebhookInfo();
    res.json(info);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Register webhook URL (call once)
app.post('/webhook/setup', async (req, res) => {
  const { url } = req.body;
  if (!url) {
    res.status(400).json({ error: 'Missing url in body' });
    return;
  }
  try {
    const result = await setWebhook(url);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Telegram webhook - receives bot updates
app.post('/webhook', (req, res) => {
  const update = req.body;

  const message = update.message;
  if (!message || !message.text) {
    res.sendStatus(200);
    return;
  }

  // Only accept messages from the authorized chat
  const chatId = String(message.chat.id);
  if (chatId !== config.TELEGRAM_CHAT_ID) {
    console.warn(`⚠️ Ignoring message from unauthorized chat: ${chatId}`);
    res.sendStatus(200);
    return;
  }

  const text = message.text.trim();
  const fromUser = message.from?.username || message.from?.first_name || chatId;

  console.log(`📩 Telegram from ${fromUser}: ${text}`);

  storeInboundMessage(text, chatId, String(message.message_id));

  res.sendStatus(200);
});

// Start server
app.listen(config.WEBHOOK_PORT, config.WEBHOOK_HOST, () => {
  console.log(`🌐 Telegram PM webhook server listening on ${config.WEBHOOK_HOST}:${config.WEBHOOK_PORT}`);
  console.log(`   POST /webhook       - Telegram bot updates`);
  console.log(`   POST /webhook/setup - Register webhook URL`);
  console.log(`   GET  /webhook/info  - Current webhook status`);
  console.log(`   GET  /health        - Health check`);
});

export default app;
