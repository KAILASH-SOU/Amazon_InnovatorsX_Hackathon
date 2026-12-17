/**
 * Shared Lambda handler bootstrap: extracts Cognito sub, builds DynamoDB adapters from env,
 * and maps DomainErrors to structured responses without leaking internal stacks or secrets.
 */
import { createDynamoAdapters, type DynamoPortBundle } from './adapters/dynamoStore';
import { CryptoIdGenerator, SystemClock } from './adapters/systemAdapters';
import { DomainError, asDomainError } from './errors';
import { StructuredLogger } from './logger';

export interface HandlerRuntime {
  readonly ports: DynamoPortBundle;
  readonly clock: SystemClock;
  readonly ids: CryptoIdGenerator;
  readonly logger: StructuredLogger;
}

let cachedRuntime: HandlerRuntime | undefined;

export function getHandlerRuntime(): HandlerRuntime {
  if (cachedRuntime) {
    return cachedRuntime;
  }

  const clock = new SystemClock();
  const ids = new CryptoIdGenerator();
  const logger = new StructuredLogger(undefined, () => clock.now());

  const ports = createDynamoAdapters(
    {
      eventTable: requireEnv('EVENT_TABLE_NAME'),
      memberTable: requireEnv('MEMBER_TABLE_NAME'),
      wishlistTable: requireEnv('WISHLIST_TABLE_NAME'),
      exclusionTable: requireEnv('EXCLUSION_TABLE_NAME'),
      assignmentTable: requireEnv('ASSIGNMENT_TABLE_NAME'),
      notificationTable: process.env.NOTIFICATION_TABLE_NAME,
      messageTable: process.env.MESSAGE_TABLE_NAME,
      commitmentTable: process.env.COMMITMENT_TABLE_NAME,
      rateLimitTable: process.env.RATE_LIMIT_TABLE_NAME,
    },
    ids,
    clock,
  );

  cachedRuntime = { ports, clock, ids, logger };
  return cachedRuntime;
}

export function extractCallerSub(identity: unknown): string {
  if (typeof identity === 'object' && identity !== null) {
    if ('sub' in identity && typeof (identity as { sub?: unknown }).sub === 'string') {
      const sub = (identity as { sub: string }).sub;
      if (sub.length > 0) return sub;
    }
    if ('claims' in identity) {
      const claims = (identity as { claims?: unknown }).claims;
      if (typeof claims === 'object' && claims !== null && 'sub' in claims) {
        const sub = (claims as { sub?: unknown }).sub;
        if (typeof sub === 'string' && sub.length > 0) return sub;
      }
    }
  }
  throw new DomainError('UNAUTHORIZED', 'Authentication required.');
}

export function formatErrorResponse(
  err: unknown,
  logger: StructuredLogger,
  operation: string,
): {
  readonly ok: false;
  readonly errorCode: string;
  readonly errorMessage: string;
} {
  const domainErr = asDomainError(err);
  logger.warn(`${operation}.failed`, { code: domainErr.code });
  return {
    ok: false,
    errorCode: domainErr.code,
    errorMessage: domainErr.message,
  };
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}
