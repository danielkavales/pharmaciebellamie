import type { NextFunction, Response, Request } from 'express';
import { getLicenseStatus } from '../services/license';
import { ApiError } from '../utils/errors';

/** Bloque les routes protégées quand la période d'essai est terminée sans licence valide. */
export function licenseGate(_req: Request, _res: Response, next: NextFunction): void {
  const status = getLicenseStatus();
  if (status.status === 'expired') {
    next(new ApiError(403, "La période d'essai de 30 jours est terminée. Activez le produit avec une clé de licence.", 'TRIAL_EXPIRED'));
    return;
  }
  next();
}
