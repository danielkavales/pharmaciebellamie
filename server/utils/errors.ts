export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, code = 'BAD_REQUEST', details?: unknown): ApiError {
  return new ApiError(400, message, code, details);
}
export function unauthorized(message = 'Authentification requise.', code = 'UNAUTHORIZED'): ApiError {
  return new ApiError(401, message, code);
}
export function forbidden(message = "Vous n'avez pas l'autorisation d'effectuer cette action.", code = 'FORBIDDEN'): ApiError {
  return new ApiError(403, message, code);
}
export function notFound(message = 'Élément introuvable.', code = 'NOT_FOUND'): ApiError {
  return new ApiError(404, message, code);
}
export function conflict(message: string, code = 'CONFLICT', details?: unknown): ApiError {
  return new ApiError(409, message, code, details);
}
