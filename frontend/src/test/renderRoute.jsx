import { render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Providers } from '@/app/providers';
import { routes } from '@/app/router';

/** Renders the real route table at `path`, with the real providers, in a memory router. */
export function renderRoute(path, routeTable = routes) {
  const router = createMemoryRouter(routeTable, { initialEntries: [path] });
  return {
    router,
    ...render(
      <Providers>
        <RouterProvider router={router} />
      </Providers>,
    ),
  };
}
