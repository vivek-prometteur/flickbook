import {
  Activity,
  Building2,
  Clapperboard,
  CreditCard,
  ListX,
  Scale,
  ScrollText,
  Ticket,
} from 'lucide-react';

/**
 * The admin area, for the side navigation and the overview. `paths`: more pages of a section that
 * do not start with its own address.
 */
export const ADMIN_GROUPS = [
  {
    name: 'Catalogue',
    sections: [
      { to: '/admin/movies', name: 'Movies', text: 'Add, edit and archive', Icon: Clapperboard },
      {
        to: '/admin/cities',
        paths: ['/admin/theatres', '/admin/screens'],
        name: 'Cities and theatres',
        text: 'Also screens, seat layouts and shows',
        Icon: Building2,
      },
    ],
  },
  {
    name: 'Support',
    sections: [
      { to: '/admin/bookings', name: 'Bookings', text: 'Find, cancel and refund', Icon: Ticket },
      {
        to: '/admin/payments',
        name: 'Payments',
        text: 'Also those without a booking',
        Icon: CreditCard,
      },
      {
        to: '/admin/reconciliation',
        name: 'Reconciliation',
        text: 'Payments and refunds that need a person',
        Icon: Scale,
      },
      { to: '/admin/audit-log', name: 'Audit log', text: 'Who changed what', Icon: ScrollText },
    ],
  },
  {
    name: 'System',
    sections: [
      {
        to: '/admin/jobs/failed',
        name: 'Failed jobs',
        text: 'Background work that gave up',
        Icon: ListX,
      },
      {
        to: '/admin/monitoring',
        name: 'System status',
        text: 'Payments, queues and requests now',
        Icon: Activity,
      },
    ],
  },
];

/** @param {{ to: string, paths?: string[] }} section @param {string} pathname */
export function isInSection({ to, paths = [] }, pathname) {
  const path = pathname.toLowerCase(); // like the router's own matching
  return [to, ...paths].some((start) => path === start || path.startsWith(`${start}/`));
}
