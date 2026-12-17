/**
 * Typed domain errors for application services and Lambda handlers.
 * Handlers map these errors to structured responses without exposing internal stacks.
 */

export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'GROUP_FULL'
  | 'INVITE_EXPIRED'
  | 'INFEASIBLE'
  | 'INTERNAL_ERROR';

export interface DomainErrorPayload {
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly details?: Record<string, unknown>;
}

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }

  toPayload(): DomainErrorPayload {
    return this.details
      ? { code: this.code, message: this.message, details: this.details }
      : { code: this.code, message: this.message };
  }
}

export function asDomainError(err: unknown): DomainError {
  if (err instanceof DomainError) {
    return err;
  }
  return new DomainError('INTERNAL_ERROR', 'An unexpected error occurred.');
}
