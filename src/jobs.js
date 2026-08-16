import crypto from 'node:crypto';

const busyMessage = '目前正在整理上一段訊息，請稍後再試～';

export function createJobRunner({ db, lineApi, summarizer, config, decrypt, logger }) {
  const queued = [];
  const queuedIds = new Set();
  const activeIds = new Set();

  function errorCode(error) {
    if (error?.code === 'TOO_MANY_CHUNKS') return 'TOO_MANY_CHUNKS';
    if (error?.message === 'GEMINI_EMPTY_RESPONSE') return 'GEMINI_EMPTY_RESPONSE';
    if (String(error?.code || '').startsWith('LINE_HTTP_')) return error.code;
    if (error?.status === 429 || error?.statusCode === 429) return 'GEMINI_RATE_LIMIT';
    if (String(error?.message || '').includes('Gemini')) return 'GEMINI_API';
    return 'SUMMARY_FAILED';
  }

  function publicError(code) {
    const messages = {
      TOO_MANY_CHUNKS: '摘要失敗 [ERR-TOO_MANY_CHUNKS]：訊息量太大，請縮短 n。',
      GEMINI_RATE_LIMIT: '摘要失敗 [ERR-GEMINI_RATE_LIMIT]：Gemini API 額度或速率限制。',
      GEMINI_EMPTY_RESPONSE: '摘要失敗 [ERR-GEMINI_EMPTY_RESPONSE]：Gemini 沒有回傳內容。',
      GEMINI_API: '摘要失敗 [ERR-GEMINI_API]：Gemini API 回應失敗。',
      LINE_HTTP_400: '摘要失敗 [ERR-LINE_400]：LINE 請求格式被拒絕。',
      LINE_HTTP_401: '摘要失敗 [ERR-LINE_401]：LINE Channel access token 無效。',
      LINE_HTTP_403: '摘要失敗 [ERR-LINE_403]：LINE BOT 沒有權限發送訊息。',
      LINE_HTTP_429: '摘要失敗 [ERR-LINE_429]：LINE API 請求過於頻繁。',
      SUMMARY_FAILED: '摘要失敗 [ERR-SUMMARY_FAILED]：摘要處理發生技術錯誤。',
    };
    return messages[code] || messages.SUMMARY_FAILED;
  }

  async function process(jobId) {
    activeIds.add(jobId);
    try {
      const job = await db.getJob(jobId);
      if (!job) return;

      await db.setJobRunning(jobId);
      const requestedAt = new Date(job.requested_at);
      const from = new Date(requestedAt.getTime() - job.requested_hours * 60 * 60 * 1000);
      const messages = await db.getMessages(job.chat_type, job.chat_id, from, requestedAt);
      const summary = await summarizer.summarize(messages);

      await lineApi.push(job.chat_id, summary);
      await db.setJobSucceeded(jobId);
      logger.info('summary_succeeded', {
        jobId,
        chatType: job.chat_type,
        durationMs: Date.now() - requestedAt.getTime(),
      });
    } catch (error) {
      const code = errorCode(error);
      logger.error('summary_failed', { jobId, errorCode: code });
      try {
        const job = await db.getJob(jobId);
        if (job) {
          await db.setJobFailed(jobId, code);
          await lineApi.push(job.chat_id, publicError(code));
        }
      } catch (deliveryError) {
        logger.error('summary_error_delivery_failed', {
          jobId,
          errorCode: 'LINE_PUSH_FAILED',
        });
      }
    } finally {
      activeIds.delete(jobId);
      pump();
    }
  }

  function pump() {
    while (activeIds.size < config.maxGlobalJobs && queued.length > 0) {
      const jobId = queued.shift();
      queuedIds.delete(jobId);
      void process(jobId);
    }
  }

  return {
    busyMessage,

    enqueue(jobId) {
      if (queuedIds.has(jobId) || activeIds.has(jobId)) return;
      queued.push(jobId);
      queuedIds.add(jobId);
      pump();
    },

    newJobId() {
      return crypto.randomUUID();
    },
  };
}
