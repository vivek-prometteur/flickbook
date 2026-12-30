const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a value from the URL can be an id; the API refuses anything else. */
export const isUuid = (value) => UUID.test(value);
