import { start } from './app.js';

function startupErrorCode(error) {
  if (String(error?.message || '').startsWith('Missing required environment variables')) {
    return 'CONFIG_MISSING';
  }
  if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error?.code)) {
    return `DATABASE_${error.code}`;
  }
  if (['28P01', '28000'].includes(error?.code)) return 'DATABASE_AUTH';
  if (error?.code === '3D000') return 'DATABASE_NOT_FOUND';
  if (['42P01', '42601'].includes(error?.code)) return 'DATABASE_MIGRATION';
  return 'STARTUP_FAILED';
}

start().catch((error) => {
  console.error(JSON.stringify({
    level: 'error',
    event: 'startup_failed',
    errorCode: startupErrorCode(error),
  }));
  process.exit(1);
});
