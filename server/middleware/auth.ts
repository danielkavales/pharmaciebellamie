import type { NextFunction, Request, Response } from 'express';
import { resolveSession, type SessionUser } from '../security/auth';
import { forbidden, unauthorized } from '../utils/errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const user = resolveSession(req);
  if (!user) {
    next(unauthorized('Votre session a expiré ou vous n’êtes pas connecté. Veuillez vous reconnecter.', 'SESSION_EXPIRED'));
    return;
  }
  req.user = user;
  next();
}

export function requirePermission(code: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      next(unauthorized('Authentification requise.'));
      return;
    }
    if (!user.permissions.includes(code)) {
      next(forbidden("Vous n'avez pas l'autorisation d'effectuer cette action."));
      return;
    }
    next();
  };
}

export function hasPermission(req: Request, code: string): boolean {
  return !!req.user?.permissions.includes(code);
}

/** Adresse IP du client (derrière un proxy local, on prend la première valeur). */
export function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '';
}
