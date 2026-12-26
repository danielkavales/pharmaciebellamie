import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, LicenseProvider, Loader, LogoMark, MoneyProvider, ThemeProvider, ToastProvider, useAuth } from './lib';
import { tr, useLang } from './i18n';
import Layout from './Layout';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import POS from './pages/POS';
import Sales, { InvoicesPage } from './pages/Sales';
import Products from './pages/Products';
import Stock from './pages/Stock';
import Purchases, { SuppliersPage } from './pages/Purchases';
import Cash from './pages/Cash';
import Reports from './pages/Reports';
import { SettingsPage, UsersPage } from './pages/Admin';
import { AboutPage, HelpPage } from './pages/Help';

function Splash() {
  return (
    <div className="min-h-screen grid place-items-center" style={{ background: 'var(--bg)' }}>
      <div className="text-center"><div className="mx-auto mb-4 flex justify-center"><LogoMark size={54} /></div><div className="font-extrabold text-[17px]">PHARMACIE BELLAMIE</div><div className="mt-3 flex justify-center"><Loader /></div></div>
    </div>
  );
}

function Forbidden() {
  return (
    <div className="card card-pad max-w-lg mx-auto text-center py-12 mt-8">
      <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center mb-4" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}><ShieldAlert size={26} /></div>
      <h1 className="text-[19px] font-extrabold m-0">{tr('Accès refusé')}</h1>
      <p className="muted text-[13px] mt-2">{tr('Votre rôle ne vous autorise pas à consulter cette page. Contactez un administrateur si vous pensez qu’il s’agit d’une erreur.')}</p>
    </div>
  );
}

function Guard({ perms, any, children }: { perms: string[]; any?: boolean; children: React.ReactNode }) {
  const { can } = useAuth();
  const ok = any ? perms.some((p) => can(p)) : perms.every((p) => can(p));
  return ok ? <>{children}</> : <Forbidden />;
}

function HomeGate() {
  const { can } = useAuth();
  const order: [string[], string][] = [
    [['dashboard.view'], '/'],
    [['pos.use'], '/pos'], [['sales.view'], '/sales'], [['products.view'], '/products'], [['stock.view'], '/stock'],
    [['purchases.view'], '/purchases'], [['suppliers.view'], '/suppliers'], [['cash.view', 'expenses.view'], '/cash'],
    [['reports.view'], '/reports'], [['users.manage', 'audit.view'], '/users'], [['settings.manage', 'backup.manage'], '/settings'],
  ];
  const loc = useLocation();
  if (can('dashboard.view')) return <Dashboard />;
  const next = order.find(([ps]) => ps.some((p) => can(p)))?.[1];
  if (next && next !== '/') return <Navigate to={next} replace />;
  void loc;
  return <Forbidden />;
}

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  return <Layout />;
}

function LoginGate() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (user) return <Navigate to="/" replace />;
  return <Login />;
}

export default function App() {
  useLang(); // re-render toute l'application quand la langue change
  return (
    <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <LicenseProvider>
            <MoneyProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/login" element={<LoginGate />} />
                  <Route path="/register" element={<Register />} />
                  <Route element={<Protected />}>
                    <Route index element={<HomeGate />} />
                    <Route path="pos" element={<Guard perms={['pos.use']}><POS /></Guard>} />
                    <Route path="sales" element={<Guard perms={['sales.view']}><Sales /></Guard>} />
                    <Route path="invoices" element={<Guard perms={['sales.view']}><InvoicesPage /></Guard>} />
                    <Route path="products" element={<Guard perms={['products.view']}><Products /></Guard>} />
                    <Route path="stock" element={<Guard perms={['stock.view']}><Stock /></Guard>} />
                    <Route path="purchases" element={<Guard perms={['purchases.view']}><Purchases /></Guard>} />
                    <Route path="suppliers" element={<Guard perms={['suppliers.view']}><SuppliersPage /></Guard>} />
                    <Route path="cash" element={<Guard perms={['cash.view', 'expenses.view']} any><Cash /></Guard>} />
                    <Route path="reports" element={<Guard perms={['reports.view']}><Reports /></Guard>} />
                    <Route path="users" element={<Guard perms={['users.manage', 'audit.view']} any><UsersPage /></Guard>} />
                    <Route path="settings" element={<Guard perms={['settings.manage', 'backup.manage']} any><SettingsPage /></Guard>} />
                    <Route path="help" element={<HelpPage />} />
                    <Route path="about" element={<AboutPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </BrowserRouter>
            </MoneyProvider>
            </LicenseProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
  );
}
