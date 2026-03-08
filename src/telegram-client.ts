import { config } from './config.js';
import { storeOutboundMessage } from './database.js';

const API_BASE = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}`;

async function telegramApi(method: string, body: Record<string, any>): Promise<any> {
  const response = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}

export async function sendMessage(text: string, parseMode: string = 'Markdown'): Promise<{ success: boolean; messageId?: number; error?: string }> {
  try {
    const result = await telegramApi('sendMessage', {
      chat_id: config.TELEGRAM_CHAT_ID,
      text,
      parse_mode: parseMode,
    });

    if (result.ok) {
      storeOutboundMessage(text, config.TELEGRAM_CHAT_ID, String(result.result.message_id));
      return { success: true, messageId: result.result.message_id };
    } else {
      // Retry without parse_mode if markdown fails
      if (parseMode === 'Markdown') {
        return sendMessage(text, '');
      }
      return { success: false, error: result.description || 'Unknown error' };
    }
  } catch (error: any) {
    console.error('Telegram send error:', error.message);
    return { success: false, error: error.message };
  }
}

export async function sendTaskNotification(taskRef: string, title: string, status: string, message?: string): Promise<{ success: boolean; messageId?: number; error?: string }> {
  const emoji: Record<string, string> = {
    completed: '✅',
    failed: '❌',
    in_progress: '🔄',
    blocked: '🚫',
    pending: '📋',
  };

  let text = `${emoji[status] || '📋'} *Task ${taskRef}*: ${title}\nStatus: *${status}*`;
  if (message) {
    text += `\n\n${message}`;
  }

  return sendMessage(text);
}

export async function setWebhook(url: string): Promise<any> {
  return telegramApi('setWebhook', {
    url,
    allowed_updates: ['message'],
  });
}

export async function deleteWebhook(): Promise<any> {
  return telegramApi('deleteWebhook', {});
}

export async function getWebhookInfo(): Promise<any> {
  const response = await fetch(`${API_BASE}/getWebhookInfo`);
  return response.json();
}
