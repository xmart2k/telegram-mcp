import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const config = {
  TELEGRAM_BOT_TOKEN: required('TELEGRAM_BOT_TOKEN'),
  TELEGRAM_CHAT_ID: required('TELEGRAM_CHAT_ID'),
  WEBHOOK_PORT: parseInt(process.env.WEBHOOK_PORT || '3100', 10),
  WEBHOOK_HOST: process.env.WEBHOOK_HOST || '0.0.0.0',
  DB_PATH: process.env.DB_PATH || path.resolve(__dirname, '../data/telegram-mcp.db'),
};
