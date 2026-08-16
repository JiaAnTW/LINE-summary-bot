const MIN_HOURS = 1 / 60;
const MAX_HOURS = 168;

function getChatSource(source) {
  if (source?.type === 'group' && source.groupId) {
    return { chatType: 'group', chatId: source.groupId };
  }
  if (source?.type === 'room' && source.roomId) {
    return { chatType: 'room', chatId: source.roomId };
  }
  return null;
}

export function getChat(event) {
  return getChatSource(event.source);
}

export function parseMentionCommand(event) {
  if (event.type !== 'message' || event.message?.type !== 'text') return null;

  const mentions = event.message.mention?.mentionees || [];
  const botMention = mentions.find((mention) => mention.isSelf === true);
  if (!botMention) return null;

  const suffix = event.message.text
    .slice(botMention.index + botMention.length)
    .replace(/[ \u3000\n\r\t]+/g, ' ')
    .trim();

  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(suffix)) {
    return { kind: 'invalid', reason: 'INVALID_FORMAT' };
  }

  const hours = Number(suffix);
  if (!Number.isFinite(hours) || hours < MIN_HOURS || hours > MAX_HOURS) {
    return { kind: 'invalid', reason: 'OUT_OF_RANGE' };
  }

  return { kind: 'valid', hours };
}

export function textWithoutBotMention(event) {
  const text = event.message?.type === 'text' ? event.message.text : '';
  const selfMentions = (event.message?.mention?.mentionees || [])
    .filter((mention) => mention.isSelf === true)
    .sort((left, right) => right.index - left.index);

  let cleanedText = text;
  for (const mention of selfMentions) {
    cleanedText = `${cleanedText.slice(0, mention.index)}${cleanedText.slice(
      mention.index + mention.length,
    )}`;
  }

  return cleanedText.trim();
}

export function usageMessage() {
  return '用法：@BOT 小時數（最低 1 分鐘、最高 168 小時），例如：@BOT 0.5';
}

export function nonTextLabel(messageType) {
  const labels = {
    sticker: '貼圖',
    image: '圖片',
    video: '影片',
    audio: '音訊',
    file: '檔案',
    location: '位置',
    template: '模板訊息',
    flex: 'Flex 訊息',
  };
  return `（成員傳送了${labels[messageType] || '非文字訊息'}）`;
}
