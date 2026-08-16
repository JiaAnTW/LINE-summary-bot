import crypto from 'node:crypto';

const PREFIX = 'v1';

export function createCipher(messageEncryptionKey) {
  if (!messageEncryptionKey) {
    throw new Error('MESSAGE_ENCRYPTION_KEY is required');
  }

  const key = /^[0-9a-f]{64}$/i.test(messageEncryptionKey)
    ? Buffer.from(messageEncryptionKey, 'hex')
    : crypto.createHash('sha256').update(messageEncryptionKey, 'utf8').digest();

  return {
    encrypt(value) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([
        cipher.update(String(value), 'utf8'),
        cipher.final(),
      ]);
      const tag = cipher.getAuthTag();
      return [
        PREFIX,
        iv.toString('base64url'),
        tag.toString('base64url'),
        ciphertext.toString('base64url'),
      ].join(':');
    },

    decrypt(payload) {
      const [version, ivValue, tagValue, ciphertextValue] = String(payload).split(':');
      if (version !== PREFIX || !ivValue || !tagValue || !ciphertextValue) {
        throw new Error('Unsupported encrypted value');
      }

      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(ivValue, 'base64url'),
      );
      decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertextValue, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    },
  };
}

export function pseudonym(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').slice(0, 8);
}
