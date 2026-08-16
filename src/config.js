import 'dotenv/config';

const required = [
  'LINE_CHANNEL_ACCESS_TOKEN',
  'LINE_CHANNEL_SECRET',
  'GEMINI_API_KEY',
  'DATABASE_URL',
  'MESSAGE_ENCRYPTION_KEY',
];

export function loadConfig({ requireSecrets = true } = {}) {
  if (requireSecrets) {
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length > 0) {
      throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }
  }

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    port: Number(process.env.PORT || 10000),
    lineChannelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || '',
    lineChannelSecret: process.env.LINE_CHANNEL_SECRET || '',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
    databaseUrl: process.env.DATABASE_URL || '',
    messageEncryptionKey: process.env.MESSAGE_ENCRYPTION_KEY || '',
    retentionDays: 14,
    maxHours: 168,
    maxChunks: 20,
    maxGlobalJobs: 5,
    chunkCharacterLimit: 12000,
  };
}
