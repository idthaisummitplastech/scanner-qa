import React, { createContext, useContext, useState, useEffect } from 'react';
import { Computer } from '../types';
import { apiRequest } from '../utils/api';
import { detectAutoPlantFromGps } from '../utils/plantLocation';

interface StationContextType {
  computerCode: string;
  computerName: string;
  clientIp: string;
  isLockedByIp: boolean;
  availableStations: Computer[];
  isLoadingStations: boolean;
  setStation: (code: string, name: string) => void;
  fetchStations: () => Promise<void>;
  detectStationByIp: () => Promise<void>;
  isModalOpen: boolean;
  setIsModalOpen: (open: boolean) => void;
}

const StationContext = createContext<StationContextType | undefined>(undefined);

export const StationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [computerCode, setComputerCodeState] = useState<string>(() => {
    return localStorage.getItem('qgate_station_code') || 'PC-LINE-01';
  });
  const [computerName, setComputerNameState] = useState<string>(() => {
    return localStorage.getItem('qgate_station_name') || 'QGate Station - Line 1 Finishing';
  });
  const [clientIp, setClientIp] = useState<string>('');
  const [isLockedByIp, setIsLockedByIp] = useState<boolean>(false);
  const [availableStations, setAvailableStations] = useState<Computer[]>([]);
  const [isLoadingStations, setIsLoadingStations] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // Detect station by IP automatically
  const detectStationByIp = async () => {
    try {
      const res = await apiRequest<{
        success: boolean;
        is_locked: boolean;
        client_ip: string;
        computer: Computer | null;
        message: string;
      }>('/scan/detect-station');

      if (res.success) {
        setClientIp(res.client_ip || '');
        if (res.is_locked && res.computer) {
          setIsLockedByIp(true);
          setComputerCodeState(res.computer.computer_code);
          setComputerNameState(res.computer.name);
          localStorage.setItem('qgate_station_code', res.computer.computer_code);
          localStorage.setItem('qgate_station_name', res.computer.name);
        } else {
          setIsLockedByIp(false);
        }
      }
    } catch (err) {
      console.warn('Detect station by IP failed:', err);
    }
  };

  const fetchStations = async () => {
    setIsLoadingStations(true);
    try {
      const res = await apiRequest<{ success: boolean; computers: Computer[] }>('/scan/computers');
      if (res.success && res.computers) {
        setAvailableStations(res.computers);
        const match = res.computers.find(c => c.computer_code === computerCode);
        if (match && match.name !== computerName) {
          setComputerNameState(match.name);
          localStorage.setItem('qgate_station_name', match.name);
        }
      }
    } catch (err) {
      console.warn('Could not load station list from server:', err);
    } finally {
      setIsLoadingStations(false);
    }
  };

  useEffect(() => {
    detectStationByIp();
    fetchStations();
  }, []);

  const setStation = (code: string, name: string) => {
    if (isLockedByIp) {
      alert(`This workstation is locked to IP '${clientIp}'. Only an Administrator can reassign workstation configuration.`);
      return;
    }

    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    setComputerCodeState(cleanCode);
    setComputerNameState(cleanName);
    localStorage.setItem('qgate_station_code', cleanCode);
    localStorage.setItem('qgate_station_name', cleanName);
    setIsModalOpen(false);

    // Register/sync with server in background (including GPS-detected plant)
    void detectAutoPlantFromGps().then((gps) => {
      return apiRequest('/scan/register-computer', {
        method: 'POST',
        body: JSON.stringify({ computer_code: cleanCode, name: cleanName, plant: gps.plant }),
      });
    }).catch(e => console.warn('Background sync station error:', e));
  };

  return (
    <StationContext.Provider
      value={{
        computerCode,
        computerName,
        clientIp,
        isLockedByIp,
        availableStations,
        isLoadingStations,
        setStation,
        fetchStations,
        detectStationByIp,
        isModalOpen,
        setIsModalOpen,
      }}
    >
      {children}
    </StationContext.Provider>
  );
};

export function useStation() {
  const context = useContext(StationContext);
  if (!context) {
    throw new Error('useStation must be used within a StationProvider');
  }
  return context;
}
