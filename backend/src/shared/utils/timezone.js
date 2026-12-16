import { IANAZone } from 'luxon';

// Area/Location form with standard capitalization, e.g. Asia/Kolkata, America/Argentina/Salta.
// Luxon alone also accepts "asia/kolkata" and bare "UTC"; a theatre needs a real location
// spelled the canonical way, so stored values stay consistent.
const AREA_LOCATION = /^[A-Z][A-Za-z]+(?:\/[A-Z][A-Za-z0-9_+-]*)+$/;

/** True for a real IANA location zone such as "Asia/Kolkata". */
export function isLocationTimeZone(zone) {
  return AREA_LOCATION.test(zone) && IANAZone.isValidZone(zone);
}
