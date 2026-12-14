import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePlant } from '../context/PlantContext';
import { apiRequest, isNativeAndroid, syncRemoteServerEndpoint } from '../utils/api';
import { syncOfflineInspections } from '../utils/offlineInspectionQueue';

const SESSION_KEY_STORAGE = 'qgate_live_session_key_v1';

function getOrCreateSessionKey(): string {
    try {
        const existing = sessionStorage.getItem(SESSION_KEY_STORAGE);
        if (existing && existing.length >= 8) return existing;
        const next =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        sessionStorage.setItem(SESSION_KEY_STORAGE, next);
        return next;
    } catch {
        return `sess-${Date.now()}`;
    }
}

function detectPlatform(): 'android_apk' | 'pwa' | 'web' {
    if (isNativeAndroid()) return 'android_apk';
    if (
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(display-mode: standalone)')?.matches ||
            (window.navigator as unknown as { standalone?: boolean }).standalone)
    ) {
        return 'pwa';
    }
    return 'web';
}

export const PresenceHeartbeat: React.FC = () => {
    const { user, isAuthenticated } = useAuth();
    const { activePlant } = usePlant();
    const location = useLocation();
    const sessionKeyRef = useRef<string>(getOrCreateSessionKey());

    // Sync remote server URL published by Super Admin even before login (for Android APK auto-migration)
    useEffect(() => {
        if (!isNativeAndroid()) return;
        void syncRemoteServerEndpoint();
        const onOnline = () => {
            void syncRemoteServerEndpoint();
        };
        window.addEventListener('online', onOnline);
        return () => window.removeEventListener('online', onOnline);
    }, []);

    useEffect(() => {
        if (!isAuthenticated || !user) return;
        let active = true;

        const sendBeat = async () => {
            if (!active) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            if (typeof navigator !== 'undefined' && !navigator.onLine) return;
            try {
                await apiRequest('/presence/heartbeat', {
                    method: 'POST',
                    body: JSON.stringify({
                        session_key: sessionKeyRef.current,
                        platform: detectPlatform(),
                        current_route: location.pathname,
                        plant: user.plant === 'CUSTOMER' ? 'CUSTOMER' : activePlant || user.plant || 'KIIC',
                    }),
                });
                // Server is confirmed up: silently flush any offline-queued inspections!
                void syncOfflineInspections(user.id);
            } catch {
                /* ignore transient heartbeat failure */
            }
        };

        void sendBeat();
        const timer = window.setInterval(() => void sendBeat(), 35000);
        const onOnline = () => {
            void sendBeat();
            void syncOfflineInspections(user.id);
        };
        const onVis = () => {
            if (document.visibilityState === 'visible') void sendBeat();
        };
        window.addEventListener('online', onOnline);
        document.addEventListener('visibilitychange', onVis);

        return () => {
            active = false;
            window.clearInterval(timer);
            window.removeEventListener('online', onOnline);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [isAuthenticated, user?.id, user?.plant, activePlant, location.pathname]);

    return null;
};
