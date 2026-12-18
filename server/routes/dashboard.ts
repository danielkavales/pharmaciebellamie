import { Router } from 'express';
import { requirePermission } from '../middleware/auth';
import { getDashboard } from '../services/dashboard';

const router = Router();

router.get('/', requirePermission('dashboard.view'), (_req, res) => {
  res.json(getDashboard());
});

export default router;
