import { Router } from 'express';
import { requirePermission } from '../middleware/auth';
import { logFromRequest } from '../services/activity';
import {
  addSupplierPayment,
  cancelPurchase,
  createPurchase,
  getPurchaseDetail,
  listPurchases,
  receivePurchase,
  sendPurchase,
  updatePurchase,
  type PurchaseInput,
} from '../services/purchases';
import { notFound } from '../utils/errors';

const router = Router();

router.get('/', requirePermission('purchases.view'), (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  res.json({
    items: listPurchases({
      status: q.status || undefined,
      supplier_id: q.supplier_id ? Number(q.supplier_id) : undefined,
      from: q.from || undefined,
      to: q.to || undefined,
      search: q.search || undefined,
    }),
  });
});

router.post('/', requirePermission('purchases.manage'), (req, res) => {
  const result = createPurchase(req.body as PurchaseInput, req.user!);
  logFromRequest(req, 'Commande créée', 'Approvisionnements', 'purchase', result.id, { reference: result.reference, total: result.total_amount, status: result.status });
  res.status(201).json(result);
});

router.get('/:id', requirePermission('purchases.view'), (req, res) => {
  res.json(getPurchaseDetail(Number(req.params.id)));
});

router.put('/:id', requirePermission('purchases.manage'), (req, res) => {
  const id = Number(req.params.id);
  const result = updatePurchase(id, req.body as PurchaseInput, req.user!);
  logFromRequest(req, 'Commande modifiée', 'Approvisionnements', 'purchase', id, { reference: result.reference, total: result.total_amount });
  res.json(result);
});

router.post('/:id/send', requirePermission('purchases.manage'), (req, res) => {
  const id = Number(req.params.id);
  const result = sendPurchase(id, req.user!);
  logFromRequest(req, 'Commande envoyée', 'Approvisionnements', 'purchase', id, { reference: result.reference });
  res.json(result);
});

router.post('/:id/cancel', requirePermission('purchases.manage'), (req, res) => {
  const id = Number(req.params.id);
  const result = cancelPurchase(id, String(req.body?.reason ?? ''), req.user!);
  logFromRequest(req, 'Commande annulée', 'Approvisionnements', 'purchase', id, { reference: result.reference, reason: req.body?.reason });
  res.json(result);
});

router.post('/:id/receive', requirePermission('purchases.receive'), (req, res) => {
  const id = Number(req.params.id);
  const result = receivePurchase(id, req.body ?? {}, req.user!);
  logFromRequest(req, 'Marchandises réceptionnées', 'Approvisionnements', 'purchase', id, result);
  res.status(201).json(result);
});

router.post('/:id/payments', requirePermission('purchases.pay'), (req, res) => {
  const id = Number(req.params.id);
  const result = addSupplierPayment(id, req.body ?? {}, req.user!);
  logFromRequest(req, 'Paiement fournisseur', 'Approvisionnements', 'purchase', id, result);
  res.status(201).json(result);
});

export function purchaseDetailOr404(id: number) {
  try {
    return getPurchaseDetail(id);
  } catch {
    throw notFound('Commande introuvable.');
  }
}

export default router;
