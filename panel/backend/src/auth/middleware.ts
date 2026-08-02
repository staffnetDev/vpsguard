import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from './secret.js';

export interface AuthRequest extends Request {
  userId?: string;
}

export function authenticateToken(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.token || extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { userId: string };
    req.userId = decoded.userId;
    next();
  } catch {
    res.clearCookie('token');
    res.status(403).json({ error: 'Invalid or expired token' });
  }
}

function extractBearerToken(req: { headers: Record<string, string | string[] | undefined> }): string | null {
  const auth = req.headers['authorization'];
  if (!auth || Array.isArray(auth)) return null;
  const parts = auth.split(' ');
  return parts[0] === 'Bearer' && parts[1] ? parts[1] : null;
}

export function generateToken(userId: string): string {
  return jwt.sign({ userId }, getJwtSecret(), { expiresIn: '24h' });
}

export function generateTempToken(userId: string): string {
  return jwt.sign({ userId, temp: true }, getJwtSecret(), { expiresIn: '5m' });
}

export function verifyTempToken(token: string): { userId: string } | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { userId: string; temp: boolean };
    if (!decoded.temp) return null;
    return { userId: decoded.userId };
  } catch {
    return null;
  }
}
