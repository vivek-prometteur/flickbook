import * as usersService from './users.service.js';

export async function changeRole(req, res) {
  const { user } = await usersService.changeRole({
    actorUserId: req.auth.userId,
    userId: req.valid.params.userId,
    role: req.valid.body.role,
    reason: req.valid.body.reason,
    requestId: req.id,
  });
  res.json({ data: { user } });
}
