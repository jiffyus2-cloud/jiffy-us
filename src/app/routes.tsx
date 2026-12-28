import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router';
import LandingPage from './components/LandingPage';
import Creator from './components/Creator';
import UserDashboard from './components/UserDashboard';
import Checkout from './components/Checkout';
import CartPage from './components/cart/CartPage';
import Success from './components/Success';
import OwnerDashboard from './components/OwnerDashboard';
import { LoginForm } from './components/auth/LoginForm';
import { RegisterForm } from './components/auth/RegisterForm';
import { Header } from './components/navigation/Header';
import { ResumeEditingPrompt } from './components/ResumeEditingBanner';
import RouteCrash from './components/RouteCrash';
import ProtectedRoute from './components/ProtectedRoute';
import { SupportFab } from './components/support/SupportFab';
import OneclicLabPage, { ONECLIC_LAB_PATH } from './components/oneclic/OneclicLabPage';
import OrderReviewPage, { ORDER_REVIEW_PATH } from './components/review/OrderReviewPage';
import LegalPage from './components/legal/LegalPage';
import { ADMIN_PANEL_PATH, LEGACY_ADMIN_PANEL_PATH } from './utils/adminPanelPath';
import { LEGAL_PATHS } from './components/legal/legalContent';

const AuthLayout = ({ children }: { children: React.ReactNode }) => (
  <div className="min-h-screen bg-gray-50 flex flex-col">
    <Header />
    <div className="flex-1 flex items-center justify-center p-4">
      {children}
    </div>
  </div>
);

/**
 * Envoltorio de todas las rutas: cuelga el botón de soporte de la app entera,
 * para que se pueda pedir ayuda en cualquier punto del proceso. Va dentro del
 * router (y no en App) porque SupportFab necesita saber en qué ruta está.
 */
const RootLayout = () => (
  <>
    <Outlet />
    <ResumeEditingPrompt />
    <SupportFab />
  </>
);

/** El enlace antiguo del panel sigue funcionando: lleva al nuevo sin perder parámetros. */
const LegacyAdminPanelRedirect = () => {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: ADMIN_PANEL_PATH, search, hash }} replace />;
};

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteCrash />,
    children: [
  {
    path: '/',
    element: <LandingPage />,
  },
  {
    path: '/login',
    element: (
      <AuthLayout>
        <LoginForm />
      </AuthLayout>
    ),
  },
  {
    path: '/registro',
    element: (
      <AuthLayout>
        <RegisterForm />
      </AuthLayout>
    ),
  },
  {
    path: '/create',
    element: <Creator />,
  },
  {
    path: '/dashboard',
    element: (
      <ProtectedRoute>
        <UserDashboard />
      </ProtectedRoute>
    ),
  },
  {
    path: '/checkout',
    element: (
      <ProtectedRoute>
        <Checkout />
      </ProtectedRoute>
    ),
  },
  {
    path: '/carrito',
    element: (
      <ProtectedRoute>
        <CartPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/success',
    element: <Success />,
  },
  {
    path: LEGAL_PATHS.privacy,
    element: <LegalPage kind="privacy" />,
  },
  {
    path: LEGAL_PATHS.terms,
    element: <LegalPage kind="terms" />,
  },
  {
    path: ADMIN_PANEL_PATH,
    element: <OwnerDashboard />,
  },
  {
    path: LEGACY_ADMIN_PANEL_PATH,
    element: <LegacyAdminPanelRedirect />,
  },
  {
    // Huérfana a propósito: no la enlaza nada. Panel de la conexión con 1clic.ai
    // para probarlo sin exponerlo en el dashboard.
    path: ONECLIC_LAB_PATH,
    element: <OneclicLabPage />,
  },
  {
    // Huérfana a propósito: modo de revisión de pedidos (garantías), con contraseña.
    path: ORDER_REVIEW_PATH,
    element: <OrderReviewPage />,
  },
    ],
  },
]);
