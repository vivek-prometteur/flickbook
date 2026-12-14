import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { RouteErrorPage } from '@/components/common/RouteErrorPage';
import { renderRoute } from '@/test/renderRoute';

describe('app shell routing', () => {
  it('renders the layout and home page at /', async () => {
    renderRoute('/');
    expect(await screen.findByRole('heading', { name: /book movie tickets/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'FlickBook' })).toHaveAttribute('href', '/');
  });

  it('renders the 404 page for an unknown route, inside the layout', async () => {
    renderRoute('/no/such/page');
    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'FlickBook' })).toBeInTheDocument();
  });

  it('navigates from the 404 page back home', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/missing');

    await user.click(await screen.findByRole('link', { name: /back to home/i }));

    expect(router.state.location.pathname).toBe('/');
    expect(await screen.findByRole('heading', { name: /book movie tickets/i })).toBeInTheDocument();
  });

  it('shows the error page, without the raw error, when a route throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function Broken() {
      throw new Error('secret internal failure');
    }
    renderRoute('/', [
      {
        path: '/',
        element: <AppLayout />,
        errorElement: <RouteErrorPage />,
        children: [{ index: true, element: <Broken /> }],
      },
    ]);

    expect(await screen.findByRole('alert')).toHaveTextContent(/something went wrong/i);
    expect(screen.queryByText(/secret internal failure/)).not.toBeInTheDocument();
  });
});
