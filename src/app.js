import express from 'express';
import { middleware } from '@line/bot-sdk';
import { loadConfig } from './config.js';
import { createCipher, pseudonym } from './crypto.js';
import { createDatabase } from './db.js';
import { createLineApi } from './line-api.js';
import {
  getChat,
  nonTextLabel,
  parseMentionCommand,
  textWithoutBotMention,
  usageMessage,
} from './commands.js';
import { createSummarizer } from './gemini.js';
import { createJobRunner } from './jobs.js';

const config = loadConfig();
const cipher = createCipher(config.messageEncryptionKey);
const db = createDatabase(config.databaseUrl, config.nodeEnv);
const lineApi = createLineApi(config.lineChannelAccessToken);
const summarizer = createSummarizer(config, cipher.decrypt);

const logger = {
  info(event, metadata = {}) {
    console.log(JSON.stringify({ level: 'info', event, ...metadata }));
  },
  error(event, metadata = {}) {
    console.error(JSON.stringify({ level: 'error', event, ...metadata }));
  },
};

const jobRunner = createJobRunner({
  db,
  lineApi,
  summarizer,
  config,
  decrypt: cipher.decrypt,
  logger,
});

const app = express();

app.get('/', (_request, response) => {
  response.json({ name: 'line-summary-bot', status: 'ok' });
});

app.get('/health', async (_request, response) => {
  try {
    await db.healthCheck();
    response.status(200).json({ status: 'ok' });
  } catch {
    response.status(503).json({ status: 'error' });
  }
});

function getUserId(event) {
  return event.source?.userId || 'unknown-user';
}

async function getDisplayName(event, chat) {
  const userId = getUserId(event);
  if (userId === 'unknown-user') return `成員-${pseudonym(userId)}`;

  try {
    const profile = await lineApi.getChatMemberProfile(chat.chatType, chat.chatId, userId);
    return profile.displayName || `成員-${pseudonym(userId)}`;
  } catch {
    try {
      const profile = await lineApi.getProfile(userId);
      return profile.displayName || `成員-${pseudonym(userId)}`;
    } catch {
      return `成員-${pseudonym(userId)}`;
    }
  }
}

async function persistEvent(event, command) {
  const chat = getChat(event);
  if (!chat) return;

  const userId = getUserId(event);
  const isText = event.message?.type === 'text';
  const messageText = isText
    ? textWithoutBotMention(event)
    : nonTextLabel(event.message?.type);
  const displayName = await getDisplayName(event, chat);

  await db.insertMessage({
    chatType: chat.chatType,
    chatId: chat.chatId,
    webhookEventId: event.webhookEventId || null,
    lineMessageId: event.message?.id || null,
    messageType: event.message?.type || 'unknown',
    isText,
    isCommand: Boolean(command),
    userIdCiphertext: cipher.encrypt(userId),
    displayNameCiphertext: cipher.encrypt(displayName),
    textCiphertext: cipher.encrypt(messageText),
    occurredAt: new Date(event.timestamp || Date.now()),
  });
}

async function safeReply(event, text) {
  if (!event.replyToken) return;
  try {
    await lineApi.reply(event.replyToken, text);
  } catch (error) {
    logger.error('line_reply_failed', {
      errorCode: error?.code?.startsWith('LINE_HTTP_') ? error.code : 'LINE_REPLY_FAILED',
    });
  }
}

async function handleEvent(event) {
  if (event.type !== 'message') return;
  const chat = getChat(event);
  if (!chat) return;

  const command = parseMentionCommand(event);
  await persistEvent(event, command);
  await db.cleanupOldMessages(config.retentionDays);

  if (command?.kind === 'invalid') {
    await safeReply(event, usageMessage());
    return;
  }
  if (command?.kind !== 'valid') return;

  const requestedAt = new Date(event.timestamp || Date.now());
  const job = await db.createJob({
    id: jobRunner.newJobId(),
    chatType: chat.chatType,
    chatId: chat.chatId,
    requestedHours: command.hours,
    requestedAt,
  });

  if (!job) return;

  await safeReply(event, '整理中，等我一下下～');
  jobRunner.enqueue(job.id);
}

app.post(
  '/webhook',
  middleware({ channelSecret: config.lineChannelSecret }),
  (request, response) => {
    response.sendStatus(200);
    const events = Array.isArray(request.body?.events) ? request.body.events : [];
    for (const event of events) {
      void handleEvent(event).catch((error) => {
      logger.error('event_processing_failed', {
          eventType: event.type,
          errorCode: 'EVENT_PROCESSING_FAILED',
        });
      });
    }
  },
);

export async function start() {
  await db.migrate();
  const server = app.listen(config.port, '0.0.0.0', () => {
    logger.info('server_started', { port: config.port });
  });

  const shutdown = async (signal) => {
    logger.info('server_shutdown', { signal });
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

export { app };
