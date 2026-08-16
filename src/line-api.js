const LINE_API_BASE = 'https://api.line.me';

function headers(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
}

async function lineRequest(accessToken, path, body) {
  const response = await fetch(`${LINE_API_BASE}${path}`, {
    method: 'POST',
    headers: headers(accessToken),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = new Error(`LINE API request failed with ${response.status}`);
    error.code = `LINE_HTTP_${response.status}`;
    error.status = response.status;
    throw error;
  }

  return response.status === 204 ? null : response.json();
}

export function createLineApi(accessToken) {
  return {
    async reply(replyToken, text) {
      return lineRequest(accessToken, '/v2/bot/message/reply', {
        replyToken,
        messages: [{ type: 'text', text }],
      });
    },

    async push(chatId, text) {
      return lineRequest(accessToken, '/v2/bot/message/push', {
        to: chatId,
        messages: [{ type: 'text', text }],
      });
    },

    async getProfile(userId) {
      const response = await fetch(
        `${LINE_API_BASE}/v2/bot/profile/${encodeURIComponent(userId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) {
        const error = new Error(`LINE profile request failed with ${response.status}`);
        error.code = `LINE_HTTP_${response.status}`;
        error.status = response.status;
        throw error;
      }
      return response.json();
    },

    async getChatMemberProfile(chatType, chatId, userId) {
      const base = chatType === 'group' ? 'group' : 'room';
      const response = await fetch(
        `${LINE_API_BASE}/v2/bot/${base}/${encodeURIComponent(chatId)}/member/${encodeURIComponent(userId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) {
        const error = new Error(`LINE member profile request failed with ${response.status}`);
        error.code = `LINE_HTTP_${response.status}`;
        error.status = response.status;
        throw error;
      }
      return response.json();
    },
  };
}
