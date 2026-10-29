import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  name: string;
  role: 'admin' | 'operator';
  employee_id?: string;
  plant?: string;
  assigned_computer_code?: string;
  must_change_password?: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}


export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required. Please sign in first.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
    req.user = decoded;

    if (decoded.must_change_password) {
      const fullPath = (req.originalUrl || (req.baseUrl || '') + (req.path || '')).split('?')[0];
      const isAllowed =
        fullPath.endsWith('/change-password') ||
        fullPath.endsWith('/logout') ||
        fullPath.endsWith('/me');

      if (!isAllowed) {
        return res.status(403).json({
          success: false,
          code: 'must_change_password',
          message: 'Password change required before accessing other resources. Please update your password.',
        });
      }
    }

    next();
  } catch {
    return res.status(401).json({ success: false, message: 'Session expired or invalid token. Please sign in again.' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Access denied. This feature is restricted to Administrators only.' });
    }
    next();
  });
}
