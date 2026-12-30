// Read-only counts over the tables of several modules, like the admin screens' queries (S12-05).
// Each part uses an index, because this runs every minute over tables that only grow.
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

const paymentsSince = (interval) => `
  (SELECT coalesce(json_object_agg(status, n), '{}'::json)
   FROM (SELECT status, count(*)::int AS n FROM payments
         WHERE created_at > now() - interval '${interval}' GROUP BY status) t)`;

// Seconds the most overdue PENDING row has been waiting past its time; 0 when none is late.
const waiting = (table) => `
  (SELECT json_build_object('pending', count(*)::int, 'overdueSeconds',
     coalesce(greatest(extract(epoch FROM now() - min(next_attempt_at)), 0), 0)::int)
   FROM ${table} WHERE status = 'PENDING')`;

/**
 * `needPerson`: money the automatic jobs could not settle within `settleSeconds`.
 * @param {{ settleSeconds: number }} params
 */
export async function getStats({ settleSeconds }) {
  const [row] = await sequelize.query(
    `SELECT
       ${paymentsSince('24 hours')} AS "paymentsLastDay",
       ${paymentsSince('1 hour')} AS "paymentsLastHour",
       json_build_object(
         'payments',
         (SELECT count(*)::int FROM payments
          WHERE status = 'REQUIRES_RECONCILIATION'
            AND created_at < now() - make_interval(secs => :settleSeconds))
         + (SELECT count(*)::int FROM payments p
            WHERE p.status = 'SUCCEEDED' AND p.booking_id IS NULL
              AND p.created_at < now() - make_interval(secs => :settleSeconds)
              AND NOT EXISTS (SELECT 1 FROM refunds f WHERE f.payment_id = p.id)),
         'refunds',
         (SELECT count(*)::int FROM refunds
          WHERE status = 'REQUIRES_RECONCILIATION'
            AND created_at < now() - make_interval(secs => :settleSeconds))
       ) AS "needPerson",
       (SELECT coalesce(json_object_agg(status, n), '{}'::json)
        FROM (SELECT status, count(*)::int AS n FROM refunds
              WHERE status <> 'SUCCEEDED' GROUP BY status) t) AS "openRefunds",
       (SELECT count(*)::int FROM webhook_events
        WHERE status IN ('RECEIVED', 'FAILED')) AS "unfinishedWebhooks",
       ${waiting('outbox_events')} AS outbox,
       ${waiting('notifications')} AS notifications`,
    { replacements: { settleSeconds }, type: QueryTypes.SELECT },
  );
  return row;
}
