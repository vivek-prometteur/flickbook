// S9-01: completes the refunds table of 20261228100000 (spec §7.4, §11.5; D7, D8, D10).
//
// - gateway_refund_id: Razorpay's refund (rfnd_...). UNIQUE: one gateway refund never settles two
//   of our rows. A PENDING refund was never sent, so it cannot have one; a SUCCEEDED refund must
//   (CHECK). In between it may be missing: the refund call was not answered, or was refused.
// - reason: two cancellation reasons. BOOKING_CANCELLED = by the customer (subtotal only, D8);
//   SHOW_CANCELLED = by an admin, with bookings already sold (100% incl. fee, D10).
//   SHOW_NOT_SCHEDULED stays: that payment never became a booking.
// Retry columns come with the worker (S9-03).
//
// down restores the shorter reason list. It fails if a cancellation refund exists: refunds are
// never deleted or relabelled to make a rollback pass.

const LATE_REASONS = `'LATE_PAYMENT', 'DUPLICATE_PAYMENT', 'SHOW_NOT_SCHEDULED', 'BOOKING_FAILED'`;

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    ALTER TABLE refunds
      ADD COLUMN gateway_refund_id varchar(64),
      ADD CONSTRAINT refunds_gateway_refund_uq UNIQUE (gateway_refund_id),
      ADD CONSTRAINT refunds_gateway_refund_chk CHECK (
        (status <> 'PENDING' OR gateway_refund_id IS NULL)
        AND (status <> 'SUCCEEDED' OR gateway_refund_id IS NOT NULL)
      ),
      DROP CONSTRAINT refunds_reason_chk,
      ADD CONSTRAINT refunds_reason_chk
        CHECK (reason IN (${LATE_REASONS}, 'BOOKING_CANCELLED', 'SHOW_CANCELLED'))
  `);
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    ALTER TABLE refunds
      DROP CONSTRAINT refunds_reason_chk,
      ADD CONSTRAINT refunds_reason_chk CHECK (reason IN (${LATE_REASONS})),
      DROP COLUMN gateway_refund_id
  `);
}
