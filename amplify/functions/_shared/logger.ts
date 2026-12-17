/**
 * Structured logger that automatically redacts sensitive fields (assignments, emails, wishlists, secrets)
 * so CloudWatch logs can never leak who drew whom or participant contact info.
 */

const SENSITIVE_KEYS = new Set([
  'email',
  'emails',
  'receiversub',
  'receiver_sub',
  'assignments',
  'assignment',
  'shippingnote',
  'shipping_note',
  'items',
  'wishlist',
  'invitecode',
  'invite_code',
  'password',
  'token',
  'salt',
  'changedgivers',
]);

export interface LogEntry {
  readonly level: 'INFO' | 'WARN' | 'ERROR';
  readonly event: string;
  readonly timestamp: string;
  readonly metadata?: Record<string, unknown>;
}

export interface LogSink {
  write(entry: LogEntry): void;
}

export class ConsoleLogSink implements LogSink {
  write(entry: LogEntry): void {
    const line = JSON.stringify(entry);
    if (entry.level === 'ERROR') {
      console.error(line);
    } else if (entry.level === 'WARN') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }
}

export class InMemoryLogSink implements LogSink {
  readonly entries: LogEntry[] = [];

  write(entry: LogEntry): void {
    this.entries.push(entry);
  }
}

export class StructuredLogger {
  private readonly sink: LogSink;
  private readonly now: () => Date;

  constructor(sink: LogSink = new ConsoleLogSink(), now: () => Date = () => new Date()) {
    this.sink = sink;
    this.now = now;
  }

  info(event: string, metadata?: Record<string, unknown>): void {
    this.emit('INFO', event, metadata);
  }

  warn(event: string, metadata?: Record<string, unknown>): void {
    this.emit('WARN', event, metadata);
  }

  error(event: string, metadata?: Record<string, unknown>): void {
    this.emit('ERROR', event, metadata);
  }

  private emit(
    level: 'INFO' | 'WARN' | 'ERROR',
    event: string,
    metadata?: Record<string, unknown>,
  ): void {
    this.sink.write({
      level,
      event,
      timestamp: this.now().toISOString(),
      metadata: metadata ? (redactValue(metadata) as Record<string, unknown>) : undefined,
    });
  }
}

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (value instanceof Map) {
    return '[REDACTED_MAP]';
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = redactValue(val, depth + 1);
      }
    }
    return output;
  }
  return value;
}
