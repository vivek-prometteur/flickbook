import { scanTicket } from './ticketScan.js';

export async function scan(req, res) {
  const admission = await scanTicket({
    staffUserId: req.auth.userId,
    token: req.valid.body.token,
  });
  res.json({ data: { admission } });
}
