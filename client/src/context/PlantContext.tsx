import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import type { PlantCode } from '../utils/plantLocation';

interface PlantContextValue {
    activePlant: PlantCode;
    canSwitchPlants: boolean;
    isCustomerOperator: boolean;
    setActivePlant: (plant: PlantCode) => void;
    switchPlant: (plant: PlantCode) => void;
}

const STORAGE_KEY = 'qgate_workspace_plant_v1';
const PLANT_ROUTE_BASES = ['/videos', '/logs', '/computers', '/master', '/imports', '/barcodes'] as const;

const PlantContext = createContext<PlantContextValue>({
    activePlant: 'KIIC',
    canSwitchPlants: false,
    isCustomerOperator: false,
    setActivePlant: () => {},
    switchPlant: () => {},
});

export const PlantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();

    const canSwitchPlants = useMemo(() => {
        if (!user || user.workstation_bound) return false;
        const perms = user.permissions || [];
        return (
            perms.includes('role.manage') ||
            perms.includes('user.manage') ||
            perms.includes('master.manage') ||
            perms.includes('inspection.approve') ||
            perms.includes('inspection.view_all') ||
            perms.includes('dashboard.view')
        );
    }, [user]);

    const isCustomerOperator = Boolean(user && !canSwitchPlants && user.plant === 'CUSTOMER');

    const [activePlant, setActivePlantState] = useState<PlantCode>(() => {
        try {
            const saved = sessionStorage.getItem(STORAGE_KEY);
            if (saved === 'KIIC' || saved === 'GIIC') return saved;
        } catch {
            /* ignore */
        }
        return 'KIIC';
    });

    // Align default plant when user logs in or switches accounts
    useEffect(() => {
        if (!user) return;
        const accountPlant: PlantCode = user.plant === 'GIIC' ? 'GIIC' : 'KIIC';
        if (!canSwitchPlants) {
            setActivePlantState(accountPlant);
            return;
        }
        try {
            const saved = sessionStorage.getItem(STORAGE_KEY);
            if (saved === 'KIIC' || saved === 'GIIC') {
                setActivePlantState(saved);
            } else {
                setActivePlantState(accountPlant);
            }
        } catch {
            setActivePlantState(accountPlant);
        }
    }, [user?.id, user?.plant, canSwitchPlants]);

    // Keep workspace plant in sync when navigating directly to a /.../kiic or /.../giic route
    useEffect(() => {
        if (!canSwitchPlants) return;
        const path = location.pathname.toLowerCase();
        if (path.endsWith('/kiic') && activePlant !== 'KIIC') {
            setActivePlantState('KIIC');
            try {
                sessionStorage.setItem(STORAGE_KEY, 'KIIC');
            } catch {
                /* ignore */
            }
        } else if (path.endsWith('/giic') && activePlant !== 'GIIC') {
            setActivePlantState('GIIC');
            try {
                sessionStorage.setItem(STORAGE_KEY, 'GIIC');
            } catch {
                /* ignore */
            }
        }
    }, [location.pathname, canSwitchPlants, activePlant]);

    const setActivePlant = useCallback(
        (plant: PlantCode) => {
            if (!canSwitchPlants) return;
            setActivePlantState(plant);
            try {
                sessionStorage.setItem(STORAGE_KEY, plant);
            } catch {
                /* ignore */
            }
        },
        [canSwitchPlants]
    );

    const switchPlant = useCallback(
        (plant: PlantCode) => {
            if (!canSwitchPlants) return;
            setActivePlantState(plant);
            try {
                sessionStorage.setItem(STORAGE_KEY, plant);
            } catch {
                /* ignore */
            }
            const lower = location.pathname.toLowerCase();
            for (const base of PLANT_ROUTE_BASES) {
                if (lower === base || lower === `${base}/kiic` || lower === `${base}/giic`) {
                    navigate(`${base}/${plant.toLowerCase()}`, { replace: true });
                    return;
                }
            }
        },
        [canSwitchPlants, location.pathname, navigate]
    );

    const value = useMemo<PlantContextValue>(
        () => ({
            activePlant,
            canSwitchPlants,
            isCustomerOperator,
            setActivePlant,
            switchPlant,
        }),
        [activePlant, canSwitchPlants, isCustomerOperator, setActivePlant, switchPlant]
    );

    return <PlantContext.Provider value={value}>{children}</PlantContext.Provider>;
};

export const usePlant = () => useContext(PlantContext);
