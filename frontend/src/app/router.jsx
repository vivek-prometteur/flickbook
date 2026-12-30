import { createBrowserRouter } from 'react-router';
import { AppLayout } from '@/components/layout/AppLayout';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { RouteErrorPage } from '@/components/common/RouteErrorPage';
import { HomePage } from '@/features/movies/pages/HomePage';
import { MovieDetailPage } from '@/features/movies/pages/MovieDetailPage';
import { ShowPage } from '@/features/shows/pages/ShowPage';
import { PaymentResultPage } from '@/features/payments/pages/PaymentResultPage';
import { GuestOnly } from '@/features/auth/components/GuestOnly';
import { RequireAuth } from '@/features/auth/components/RequireAuth';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { AccountPage } from '@/features/auth/pages/AccountPage';
import { AdminHomePage } from '@/features/admin/pages/AdminHomePage';
import { AdminMoviesPage } from '@/features/admin/movies/AdminMoviesPage';
import { MovieCreatePage } from '@/features/admin/movies/MovieCreatePage';
import { MovieEditPage } from '@/features/admin/movies/MovieEditPage';
import { AdminCitiesPage } from '@/features/admin/locations/AdminCitiesPage';
import { AdminTheatresPage } from '@/features/admin/locations/AdminTheatresPage';
import { AdminScreensPage } from '@/features/admin/screens/AdminScreensPage';
import { ScreenCreatePage } from '@/features/admin/screens/ScreenCreatePage';
import { ScreenDetailPage } from '@/features/admin/screens/ScreenDetailPage';
import { BookingsPage } from '@/features/bookings/pages/BookingsPage';
import { BookingDetailPage } from '@/features/bookings/pages/BookingDetailPage';
import { ScanPage } from '@/features/tickets/pages/ScanPage';
import { AdminAuditLogPage } from '@/features/admin/support/AdminAuditLogPage';
import { AdminBookingPage } from '@/features/admin/support/AdminBookingPage';
import { AdminBookingsPage } from '@/features/admin/support/AdminBookingsPage';
import { AdminPaymentPage } from '@/features/admin/support/AdminPaymentPage';
import { AdminPaymentsPage } from '@/features/admin/support/AdminPaymentsPage';
import { AdminReconciliationPage } from '@/features/admin/support/AdminReconciliationPage';
import { AdminFailedJobsPage } from '@/features/admin/jobs/AdminFailedJobsPage';
import { AdminMonitoringPage } from '@/features/admin/monitoring/AdminMonitoringPage';
import { Roles } from '@/features/auth/roles';

// Route table, exported separately so tests can mount it in a memory router.
export const routes = [
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'movies/:movieId', element: <MovieDetailPage /> },
      { path: 'shows/:showId', element: <ShowPage /> },
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [{ path: 'account', element: <AccountPage /> }],
      },
      {
        element: <RequireAuth roles={[Roles.CUSTOMER]} />,
        children: [
          { path: 'payments/:paymentId', element: <PaymentResultPage /> },
          { path: 'bookings', element: <BookingsPage /> },
          { path: 'bookings/:bookingId', element: <BookingDetailPage /> },
        ],
      },
      {
        element: <RequireAuth roles={[Roles.THEATRE_STAFF]} />,
        children: [{ path: 'scan', element: <ScanPage /> }],
      },
      {
        element: <RequireAuth roles={[Roles.ADMIN]} />,
        children: [
          { path: 'admin', element: <AdminHomePage /> },
          { path: 'admin/movies', element: <AdminMoviesPage /> },
          { path: 'admin/movies/new', element: <MovieCreatePage /> },
          { path: 'admin/movies/:movieId/edit', element: <MovieEditPage /> },
          { path: 'admin/cities', element: <AdminCitiesPage /> },
          { path: 'admin/cities/:cityId/theatres', element: <AdminTheatresPage /> },
          { path: 'admin/theatres/:theatreId/screens', element: <AdminScreensPage /> },
          { path: 'admin/theatres/:theatreId/screens/new', element: <ScreenCreatePage /> },
          { path: 'admin/screens/:screenId', element: <ScreenDetailPage /> },
          { path: 'admin/bookings', element: <AdminBookingsPage /> },
          { path: 'admin/bookings/:bookingId', element: <AdminBookingPage /> },
          { path: 'admin/payments', element: <AdminPaymentsPage /> },
          { path: 'admin/payments/:paymentId', element: <AdminPaymentPage /> },
          { path: 'admin/reconciliation', element: <AdminReconciliationPage /> },
          { path: 'admin/audit-log', element: <AdminAuditLogPage /> },
          { path: 'admin/jobs/failed', element: <AdminFailedJobsPage /> },
          { path: 'admin/monitoring', element: <AdminMonitoringPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
