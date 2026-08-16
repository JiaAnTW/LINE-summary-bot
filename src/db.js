import pg from 'pg';

const { Pool } = pg;

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  chat_type TEXT NOT NULL CHECK (chat_type IN ('group', 'room')),
  chat_id TEXT NOT NULL,
  webhook_event_id TEXT UNIQUE,
  line_message_id TEXT,
  message_type TEXT NOT NULL,
  is_text BOOLEAN NOT NULL DEFAULT FALSE,
  is_command BOOLEAN NOT NULL DEFAULT FALSE,
  user_id_ciphertext TEXT NOT NULL,
  display_name_ciphertext TEXT NOT NULL,
  text_ciphertext TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS messages_chat_time_idx
  ON messages (chat_type, chat_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS summary_jobs (
  id UUID PRIMARY KEY,
  chat_type TEXT NOT NULL CHECK (chat_type IN ('group', 'room')),
  chat_id TEXT NOT NULL,
  requested_hours NUMERIC(12, 8) NOT NULL
    CHECK (requested_hours >= (1.0 / 60.0) AND requested_hours <= 168),
  requested_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  error_code TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS summary_jobs_active_chat_idx
  ON summary_jobs (chat_type, chat_id)
  WHERE status IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS summary_jobs_status_idx
  ON summary_jobs (status, created_at);

ALTER TABLE summary_jobs
  ALTER COLUMN requested_hours TYPE NUMERIC(12, 8)
  USING requested_hours::numeric;

ALTER TABLE summary_jobs
  DROP CONSTRAINT IF EXISTS summary_jobs_requested_hours_check;

ALTER TABLE summary_jobs
  ADD CONSTRAINT summary_jobs_requested_hours_check
  CHECK (requested_hours >= (1.0 / 60.0) AND requested_hours <= 168);
`;

export function createDatabase(databaseUrl, nodeEnv) {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    // Supabase PostgreSQL requires SSL in both local development and Render.
    // Keep the parameter for API compatibility with the caller.
    ssl: { rejectUnauthorized: false },
  });

  return {
    pool,

    async migrate() {
      await pool.query(MIGRATION_SQL);
      await pool.query(`
        UPDATE summary_jobs
        SET status = 'failed',
            error_code = 'SERVICE_RESTART',
            finished_at = NOW()
        WHERE status IN ('queued', 'running')
      `);
    },

    async healthCheck() {
      await pool.query('SELECT 1');
    },

    async cleanupOldMessages(retentionDays) {
      await pool.query(
        `DELETE FROM messages WHERE occurred_at < NOW() - ($1::text || ' days')::interval`,
        [retentionDays],
      );
    },

    async insertMessage(message) {
      const result = await pool.query(
        `
          INSERT INTO messages (
            chat_type, chat_id, webhook_event_id, line_message_id,
            message_type, is_text, is_command,
            user_id_ciphertext, display_name_ciphertext, text_ciphertext,
            occurred_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          ON CONFLICT (webhook_event_id) DO NOTHING
          RETURNING id
        `,
        [
          message.chatType,
          message.chatId,
          message.webhookEventId,
          message.lineMessageId,
          message.messageType,
          message.isText,
          message.isCommand,
          message.userIdCiphertext,
          message.displayNameCiphertext,
          message.textCiphertext,
          message.occurredAt,
        ],
      );
      return result.rows[0] || null;
    },

    async getMessages(chatType, chatId, from, to) {
      const result = await pool.query(
        `
          SELECT message_type, is_text, is_command,
                 user_id_ciphertext, display_name_ciphertext,
                 text_ciphertext, occurred_at
          FROM messages
          WHERE chat_type = $1
            AND chat_id = $2
            AND occurred_at >= $3
            AND occurred_at <= $4
            AND is_command = FALSE
          ORDER BY occurred_at ASC, id ASC
        `,
        [chatType, chatId, from, to],
      );
      return result.rows;
    },

    async createJob(job) {
      try {
        const result = await pool.query(
          `
            INSERT INTO summary_jobs (
              id, chat_type, chat_id, requested_hours,
              requested_at, status
            )
            VALUES ($1, $2, $3, $4, $5, 'queued')
            RETURNING *
          `,
          [job.id, job.chatType, job.chatId, job.requestedHours, job.requestedAt],
        );
        return result.rows[0];
      } catch (error) {
        if (error.code === '23505') return null;
        throw error;
      }
    },

    async getJob(jobId) {
      const result = await pool.query('SELECT * FROM summary_jobs WHERE id = $1', [jobId]);
      return result.rows[0] || null;
    },

    async setJobRunning(jobId) {
      await pool.query(
        `UPDATE summary_jobs SET status = 'running', started_at = NOW() WHERE id = $1`,
        [jobId],
      );
    },

    async setJobSucceeded(jobId) {
      await pool.query(
        `UPDATE summary_jobs SET status = 'succeeded', finished_at = NOW() WHERE id = $1`,
        [jobId],
      );
    },

    async setJobFailed(jobId, errorCode) {
      await pool.query(
        `
          UPDATE summary_jobs
          SET status = 'failed', error_code = $2, finished_at = NOW()
          WHERE id = $1
        `,
        [jobId, errorCode],
      );
    },

    async close() {
      await pool.end();
    },
  };
}
