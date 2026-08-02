import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { authenticateToken, AuthRequest } from '../auth/middleware.js';

const router = Router();

// POST /api/auth/verify-password — check if password is correct
router.post('/verify-password', authenticateToken, (req: AuthRequest, res) => {
  const { password } = req.body as { password?: string };
  if (!password) {
    return res.status(400).json({ error: 'Password required' });
  }

  // Verify strictly against the stored bcrypt hash — no plaintext fallback.
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!hash) return res.json({ valid: false });
  return res.json({ valid: bcrypt.compareSync(password, hash) });
});

export default router;
