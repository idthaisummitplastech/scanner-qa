import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config';
import { getAccessUser, AccessUser } from '../access/repository';
import { hasPermission } from '../access/catalog';
export type AuthUser = AccessUser;
declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer '))
        return res.status(401).json({ success: false, message: 'Authentication required. Please sign in first.' });
    let id: number;
    try {
        const decoded = jwt.verify(header.slice(7), JWT_SECRET);
        if (typeof decoded === 'string' || decoded.stage || !Number.isSafeInteger(decoded.id) || decoded.id <= 0)
            throw new Error('Invalid session');
        id = decoded.id;
    }
    catch {
        return res.status(401).json({ success: false, message: 'Session expired or invalid token. Please sign in again.' });
    }
    try {
        const user = await getAccessUser(id);
        if (!user)
            return res.status(401).json({ success: false, message: 'Akun atau role tidak aktif. Hubungi administrator.' });
        req.user = user;
        if (user.must_change_password) {
            const route = (req.originalUrl || req.path).split('?')[0];
            if (!['/change-password', '/logout', '/me'].some(suffix => route.endsWith(suffix)))
                return res.status(403).json({ success: false, code: 'must_change_password', message: 'Password change required before accessing other resources. Please update your password.' });
        }
        return next();
    }
    catch {
        return res.status(503).json({ success: false, message: 'Layanan akses sementara tidak tersedia. Silakan coba lagi.' });
    }
}
export function requirePermission(permission: string | readonly string[], menu?: string) {
    return (req: Request, res: Response, next: NextFunction) => {
        const required = typeof permission === 'string' ? [permission] : permission;
        if (!req.user || !required.some(key => hasPermission(req.user!.permissions, key)) || (menu && !req.user.menus.some(m => m.key === menu)))
            return res.status(403).json({ success: false, message: 'Anda tidak memiliki izin untuk mengakses fitur ini.' });
        return next();
    };
}
// Compatibility entry point for legacy protected routers, backed entirely by DB permissions and menus.
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
    return requireAuth(req, res, () => {
        const route = (req.originalUrl || req.baseUrl).split('?')[0];
        const contract = route.startsWith('/api/videos') ? ['videos.manage', 'videos'] : null;
        if (!contract)
            return res.status(403).json({ success: false, message: 'Access denied.' });
        return requirePermission(contract[0], contract[1])(req, res, next);
    });
}
