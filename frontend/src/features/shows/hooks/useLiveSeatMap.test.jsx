// S10-03: what the page does with live events. The socket is a stand-in the test talks through;
// the real one is tested with the server in backend/tests/integration/realtime.test.js.
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useLiveSeatMap } from './useLiveSeatMap';

const SHOW = 'show-1';
const net = vi.hoisted(() => ({ handlers: {}, joins: 0, closed: 0, created: 0 }));

vi.mock('@/lib/socket', () => ({
  createSocket: () => {
    net.created += 1;
    net.handlers = {};
    const socket = {
      connected: true,
      on: (name, handler) => (net.handlers[name] = handler),
      connect: () => {},
      timeout: () => ({
        emit: (_name, _message, reply) => {
          net.joins += 1;
          reply(null, { ok: true });
        },
      }),
    };
    return { socket, close: () => (net.closed += 1) };
  },
}));

let server; // the seat map the API would return now
let fetchSeatMap;

beforeEach(() => {
  Object.assign(net, { handlers: {}, joins: 0, closed: 0, created: 0 });
  server = { version: 5, seats: [seat('A1'), seat('A2')] };
  fetchSeatMap = vi.fn(async () => structuredClone(server));
});

const seat = (seatId, status = 'AVAILABLE') => ({ seatId, status });
const event = (version, seatId, status) => ({ showId: SHOW, version, seatIds: [seatId], status });
const receive = (name, payload) => act(async () => net.handlers[name](payload));

function Page({ enabled }) {
  const seatMap = useQuery({ queryKey: ['shows', 'seats', SHOW], queryFn: fetchSeatMap });
  useLiveSeatMap(SHOW, { enabled, seatMap });
  if (!seatMap.data) return null;
  return <p>{seatMap.data.seats.map((s) => `${s.seatId}=${s.status}`).join(' ')}</p>;
}

async function open({ enabled = true } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const page = render(
    <QueryClientProvider client={queryClient}>
      <Page enabled={enabled} />
    </QueryClientProvider>,
  );
  await screen.findByText('A1=AVAILABLE A2=AVAILABLE');
  fetchSeatMap.mockClear();
  return page;
}

it('applies the next event without a request, and ignores one the map already includes', async () => {
  await open();
  await receive('seat:reserved', event(6, 'A2', 'RESERVED'));
  expect(await screen.findByText('A1=AVAILABLE A2=RESERVED')).toBeInTheDocument();
  await receive('seat:booked', event(5, 'A1', 'BOOKED'));
  await receive('seat:released', { ...event(7, 'A2', 'AVAILABLE'), showId: 'another' });
  expect(screen.getByText('A1=AVAILABLE A2=RESERVED')).toBeInTheDocument();
  expect(fetchSeatMap).not.toHaveBeenCalled();
});

it('fetches the map again when events were missed', async () => {
  await open();
  server = { version: 8, seats: [seat('A1', 'BOOKED'), seat('A2', 'RESERVED')] };
  await receive('seat:reserved', event(8, 'A2', 'RESERVED'));
  expect(await screen.findByText('A1=BOOKED A2=RESERVED')).toBeInTheDocument();
  expect(fetchSeatMap).toHaveBeenCalledTimes(1);
});

it('joins and fetches the map again on every connect', async () => {
  await open();
  await receive('connect');
  expect(net.joins).toBe(1);
  await waitFor(() => expect(fetchSeatMap).toHaveBeenCalledTimes(1));
  server = { version: 9, seats: [seat('A1', 'RESERVED'), seat('A2')] };
  await receive('connect'); // the connection had dropped
  expect(net.joins).toBe(2);
  expect(await screen.findByText('A1=RESERVED A2=AVAILABLE')).toBeInTheDocument();
});

it('fetches once more when the answer on its way turns out older than an event', async () => {
  await open();
  let answer;
  fetchSeatMap.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  await receive('connect');
  const old = structuredClone(server); // read just before the change
  server = { version: 6, seats: [seat('A1', 'RESERVED'), seat('A2')] };
  await receive('seat:reserved', event(6, 'A1', 'RESERVED'));
  await act(async () => answer(old));
  expect(await screen.findByText('A1=RESERVED A2=AVAILABLE')).toBeInTheDocument();
  expect(fetchSeatMap).toHaveBeenCalledTimes(2);
});

it('opens no connection for a signed-out visitor and closes it when the page is left', async () => {
  const signedOut = await open({ enabled: false });
  expect(net.created).toBe(0);
  signedOut.unmount();
  const page = await open();
  page.unmount();
  expect(net).toMatchObject({ created: 1, closed: 1 });
});
