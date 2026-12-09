/** Typed errors for Space calls. Everything the PDS returns as `{error, message}` maps to one of these. */
export class SpaceRecordsError extends Error {
  constructor(
    message: string,
    /** The XRPC error name, e.g. `SpaceNotFound`; `HttpError` when the body had none. */
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class SpaceNotFoundError extends SpaceRecordsError {}
export class SpaceAlreadyExistsError extends SpaceRecordsError {}
/** The sign-in did not grant the Space scope this call needs. People must sign in again. */
export class ScopeMissingError extends SpaceRecordsError {}
export class RecordNotFoundError extends SpaceRecordsError {}
export class RecordAlreadyExistsError extends SpaceRecordsError {}
export class NotAuthorizedError extends SpaceRecordsError {}
export class RepoNotFoundError extends SpaceRecordsError {}
export class BlobNotFoundError extends SpaceRecordsError {}
export class PolicyMismatchError extends SpaceRecordsError {}
export class InvalidDelegationTokenError extends SpaceRecordsError {}
/** The PDS session itself is not accepted (expired or revoked). Not a Space problem. */
export class UnauthorizedError extends SpaceRecordsError {}

const BY_CODE: Record<string, new (message: string, code: string, status: number) => SpaceRecordsError> = {
  SpaceNotFound: SpaceNotFoundError,
  SpaceAlreadyExists: SpaceAlreadyExistsError,
  ScopeMissingError: ScopeMissingError,
  InsufficientScope: ScopeMissingError,
  RecordNotFound: RecordNotFoundError,
  RecordAlreadyExists: RecordAlreadyExistsError,
  NotAuthorized: NotAuthorizedError,
  AccountNotAuthorized: NotAuthorizedError,
  AppNotAuthorized: NotAuthorizedError,
  RepoNotFound: RepoNotFoundError,
  BlobNotFound: BlobNotFoundError,
  PolicyMismatch: PolicyMismatchError,
  InvalidDelegationToken: InvalidDelegationTokenError,
  AuthMissing: UnauthorizedError,
  InvalidToken: UnauthorizedError,
  ExpiredToken: UnauthorizedError,
  AuthenticationRequired: UnauthorizedError,
};

/** Turns a non-2xx response into a typed error. Reads the body. */
export async function errorFromResponse(res: Response, what: string): Promise<SpaceRecordsError> {
  const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
  const code = typeof body?.error === 'string' ? body.error : 'HttpError';
  const message = `${what} failed (${res.status} ${code}${body?.message ? `: ${body.message}` : ''})`;
  const Type = BY_CODE[code] ?? (res.status === 401 ? UnauthorizedError : SpaceRecordsError);
  return new Type(message, code, res.status);
}
