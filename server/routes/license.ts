import { Router } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import { activateLicense, getLicenseStatus } from '../services/license';
import { badRequest } from '../utils/errors';

const router = Router();

router.get('/', requireAuth, (_req, res) => {
  res.json({ license: getLicenseStatus() });
});

router.post('/', requireAuth, requirePermission('settings.manage'), (req, res) => {
  try {
    const license = activateLicense(String(req.body?.key ?? ''));
    logFromRequest(req, 'Licence activée', 'Administration', 'license', null, {
      expires_at: license.expires_at,
      perpetual: license.perpetual,
    });
    res.json({ license });
  } catch (err) {
    if (err instanceof Error && !(err as { status?: number }).status) throw badRequest(err.message, 'INVALID_LICENSE');
    throw err;
  }
});

export default router;
