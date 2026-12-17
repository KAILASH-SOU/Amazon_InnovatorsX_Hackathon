/**
 * Production runtime adapters for Clock, IdGenerator, and RandomSource using Node/Web Crypto.
 * Never uses Math.random().
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { Clock, IdGenerator } from '../ports';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class CryptoIdGenerator implements IdGenerator {
  newId(): string {
    return randomUUID();
  }

  newInviteCode(): string {
    let code = '';
    for (let i = 0; i < 10; i++) {
      const idx = randomInt(0, INVITE_ALPHABET.length);
      code += INVITE_ALPHABET[idx] ?? 'A';
    }
    return code;
  }

  newSalt(): string {
    return randomBytes(16).toString('hex');
  }
}
