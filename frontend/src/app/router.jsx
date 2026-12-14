import { createBrowserRouter } from 'react-router';
import { AppLayout } from '@/components/layout/AppLayout';
import { NotFoundPage } from '@/components/common/NotFoundPage';
import { RouteErrorPage } from '@/components/common/RouteErrorPage';
import { HomePage } from '@/features/movies/pages/HomePage';

// Route table, exported separately so tests can mount it in a memory router.
export const routes = [
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <HomePage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
