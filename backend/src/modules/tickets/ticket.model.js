import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

/** Stored ticket states (CHECK tickets_status_chk). VALID leads to one of the others, for good. */
export const TicketStatus = Object.freeze({
  VALID: 'VALID',
  USED: 'USED', // scanned at the door
  VOID: 'VOID', // its booking was cancelled
});

/**
 * Schema mapping for tickets (migration 20261230100000): one per booking, for all its seats.
 * Constraints live in the database.
 */
export class Ticket extends Model {}

Ticket.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    bookingId: { type: DataTypes.UUID, allowNull: false },
    tokenHash: { type: DataTypes.CHAR(64), allowNull: false }, // never the token itself
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: TicketStatus.VALID },
    scannedAt: { type: DataTypes.DATE, allowNull: true },
    scannedBy: { type: DataTypes.UUID, allowNull: true },
  },
  { sequelize, tableName: 'tickets', modelName: 'Ticket' },
);
