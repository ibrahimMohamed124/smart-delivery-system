import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { AppLayout } from './components/AppLayout';
import { AdminRoute, ProtectedRoute } from './components/ProtectedRoute';
import { LocaleProvider } from './i18n/LocaleProvider';

const AccessDeniedPage = lazy(() =>
  import('./pages/AccessDeniedPage').then((page) => ({ default: page.AccessDeniedPage })),
);
const DevicesPage = lazy(() =>
  import('./pages/DevicesPage').then((page) => ({ default: page.DevicesPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((page) => ({ default: page.DashboardPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((page) => ({ default: page.LoginPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((page) => ({ default: page.NotFoundPage })),
);
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then((page) => ({ default: page.OrdersPage })),
);
const OrderDetailsPage = lazy(() =>
  import('./pages/OrderDetailsPage').then((page) => ({ default: page.OrderDetailsPage })),
);
const LockersPage = lazy(() =>
  import('./pages/LockersPage').then((page) => ({ default: page.LockersPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((page) => ({ default: page.NotificationsPage })),
);
const AuditLogPage = lazy(() =>
  import('./pages/AuditLogPage').then((page) => ({ default: page.AuditLogPage })),
);
const ProductsPage = lazy(() =>
  import('./pages/ProductsPage').then((page) => ({ default: page.ProductsPage })),
);
const PeoplePage = lazy(() =>
  import('./pages/PeoplePage').then((page) => ({ default: page.PeoplePage })),
);
const CategoriesPage = lazy(() =>
  import('./pages/CategoriesPage').then((page) => ({ default: page.CategoriesPage })),
);
const PickupLocationsPage = lazy(() =>
  import('./pages/PickupLocationsPage').then((page) => ({ default: page.PickupLocationsPage })),
);
const LockerSimulatorPage = lazy(() =>
  import('./pages/LockerSimulatorPage').then((page) => ({ default: page.LockerSimulatorPage })),
);
const DigitalTwinPage = lazy(() =>
  import('./pages/DigitalTwinPage').then((page) => ({ default: page.DigitalTwinPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((page) => ({ default: page.ProfilePage })),
);

function IndexRedirect() {
  const { user, isAdmin, ready } = useAuth();
  if (!ready) return <div className="loading-page"><div><div className="loading-mark" /><span>Preparing workspace</span></div></div>;
  return <Navigate to={user ? (isAdmin ? '/dashboard' : '/access-denied') : '/login'} replace />;
}

function App() {
  return (
    <LocaleProvider>
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<div className="loading-page"><div><div className="loading-mark" /><span>Loading page</span></div></div>}>
        <Routes>
          <Route path="/" element={<IndexRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/access-denied" element={<AccessDeniedPage />} />
            <Route element={<AdminRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/orders" element={<OrdersPage />} />
                <Route path="/products" element={<ProductsPage />} />
                <Route path="/categories" element={<CategoriesPage />} />
                <Route path="/pickup-locations" element={<PickupLocationsPage />} />
                <Route path="/people" element={<PeoplePage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/orders/:publicId" element={<OrderDetailsPage />} />
                <Route path="/lockers" element={<LockersPage />} />
                <Route path="/devices" element={<DevicesPage />} />
                <Route path="/digital-twin" element={<DigitalTwinPage />} />
                <Route path="/locker-simulator" element={<LockerSimulatorPage />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/audit-log" element={<AuditLogPage />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
    </LocaleProvider>
  );
}

export default App;
