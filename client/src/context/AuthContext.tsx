import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { User } from '../types';
import { getToken, setToken, removeToken, apiRequest } from '../utils/api';
import { isConnectivityFailure } from '../utils/friendlyError';
interface AuthContextType {
    user: User | null;
    token: string | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    can: (permission: string) => boolean;
    login: (token: string, user: User) => void;
    logout: () => void;
    refreshUser: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export const AuthProvider: React.FC<{
    children: React.ReactNode;
}> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null), [token, setTokenState] = useState<string | null>(getToken()), [isLoading, setIsLoading] = useState(true);
    const generation = useRef(0);
    const { pathname } = useLocation();
    const logout = useCallback(() => {
        try {
            const sessionKey = sessionStorage.getItem('qgate_live_session_key_v1');
            if (sessionKey && getToken()) {
                void apiRequest('/presence/offline', {
                    method: 'POST',
                    body: JSON.stringify({ session_key: sessionKey }),
                }).catch(() => undefined);
            }
        } catch {
            // ignore
        }
        generation.current++;
        removeToken();
        setTokenState(null);
        setUser(null);
        setIsLoading(false);
    }, []);
    const refreshUser = useCallback(async () => {
        const current = getToken(), request = ++generation.current;
        if(!current) {
            setUser(null);
            setIsLoading(false);
            return;
        }
        try {
            const result = await apiRequest<{
                success: boolean;
                user: User;
            }>('/auth/me');
            let next = result.user;
            if(next && !next.must_change_password) {
                const menus = await apiRequest<{
                    menus: User['menus'];
                    permissions: string[];
                    landing_route: string;
                    role_id: number;
                    role_name: string;
                    workstation_bound: boolean;
                    requires_employee_id: boolean;
                }>('/me/menus');
                next = { ...next, ...menus };
            }
            if(request === generation.current && getToken() === current) {
                if(!next)
                    logout();
                else
                    setUser(next);
            }
        }
        catch (err) {
            if(request === generation.current) {
                if(!getToken())
                    logout();
                else if (isConnectivityFailure(err)) {
                    // Keep active menus & permissions while offline so operator can continue working seamlessly
                } else {
                    setUser(previous => previous ? { ...previous, permissions: [], menus: [], landing_route: '/profile' } : null);
                }
            }
        }
        finally {
            if(request === generation.current)
                setIsLoading(false);
        }
    }, [logout]);
    useEffect(() => { void refreshUser(); const focus = () => { void refreshUser(); }; window.addEventListener('focus', focus); return () => window.removeEventListener('focus', focus); }, [pathname, refreshUser]);
    const login = (value: string, next: User) => { generation.current++; setToken(value); setTokenState(value); setUser(next); setIsLoading(false); };
    const can = (permission: string) => Boolean(user?.permissions?.includes(permission));
    return <AuthContext.Provider value={{ user, token, isAuthenticated: !!user, isLoading, can, login, logout, refreshUser }}>{children}</AuthContext.Provider>;
};
export function useAuth() {
    const value = useContext(AuthContext); if(!value)
        throw new Error('useAuth must be used within an AuthProvider'); return value;
}
