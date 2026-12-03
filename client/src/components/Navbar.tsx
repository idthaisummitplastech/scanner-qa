import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { QrCode, Monitor, Shield, LogOut, User as UserIcon, LayoutDashboard, Lock, KeyRound, ClipboardList, History, Server, Smartphone } from 'lucide-react';
import { StationModal } from './StationModal';
import { MfaModal } from './MfaModal';
import { ChangePasswordModal } from './ChangePasswordModal';
import { ServerUrlModal } from './ServerUrlModal';
import { ThemeToggle } from './ThemeToggle';
import { getServerOrigin, isNativeAndroid } from '../utils/api';

export const Navbar: React.FC = () => {
  const { user, isAuthenticated, logout } = useAuth();
  const { computerCode, clientIp, isLockedByIp, setIsModalOpen: openStationModal, detectStationByIp, fetchStations } = useStation();
  const [isMfaModalOpen, setIsMfaModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const nativeAndroid = isNativeAndroid();
  const [isServerModalOpen, setIsServerModalOpen] = useState(() => nativeAndroid && !getServerOrigin());
  const navigate = useNavigate();

  const canSelectStation = Boolean(user && !user.workstation_bound);
  const assignedStationCode = user?.assigned_computer_code || computerCode;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-[#090d16]/90 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Logo & Brand */}
          <Link to={isAuthenticated ? (user?.landing_route || '/profile') : '/scan'} className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center text-slate-950 shadow-lg shadow-teal-500/20 group-hover:scale-105 transition-transform">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-lg tracking-tight text-white group-hover:text-teal-400 transition-colors">
                  System-QGate
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30 tracking-wider uppercase">
                  v1.0
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">
                Quality Inspection & Video Gateway
              </p>
            </div>
          </Link>

          {/* Active Station Indicator (Clickable for Admin, Locked for Operators) */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (canSelectStation) {
                  openStationModal(true);
                }
              }}
              disabled={!canSelectStation}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border transition group ${
                canSelectStation ? 'cursor-pointer hover:border-teal-500/50' : 'cursor-default'
              } ${
                isLockedByIp
                  ? 'bg-slate-900/90 border-amber-500/40 hover:border-amber-400/60'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700/80'
              }`}
              title={
                !canSelectStation
                  ? `Assigned Workstation Line: ${assignedStationCode} (Locked)`
                  : isLockedByIp
                    ? `Workstation automatically locked to IP: ${clientIp}`
                    : 'Workstation can be selected / changed'
              }
            >
              <div
                className={`w-2 h-2 rounded-full ${
                  isLockedByIp ? 'bg-amber-400' : 'bg-teal-400 animate-pulse'
                }`}
              ></div>
              {!canSelectStation ? (
                <Lock className="w-3.5 h-3.5 text-teal-400" />
              ) : isLockedByIp ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Monitor className="w-4 h-4 text-slate-400 group-hover:text-teal-400 transition-colors" />
              )}
              <div className="text-left hidden sm:block">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block leading-none">
                  {!canSelectStation ? 'Assigned Line' : isLockedByIp ? 'Locked Station' : 'Workstation'}
                </span>
                <span className="text-xs font-mono font-bold text-white group-hover:text-teal-300 transition-colors leading-tight">
                  {canSelectStation ? computerCode : assignedStationCode}
                </span>
              </div>
            </button>

            {/* Quick Scanner Link */}
            <Link
              to="/scan"
              className="px-3.5 py-1.5 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 text-teal-400 border border-teal-500/30 text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <QrCode className="w-4 h-4" />
              <span className="hidden md:inline">Scan Mode</span>
            </Link>

            {nativeAndroid ? (
              <button
                type="button"
                onClick={() => setIsServerModalOpen(true)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
                title="Atur URL Server (Wi-Fi / Cloudflare)"
              >
                <Server className="w-4 h-4 text-teal-400" />
                <span className="hidden sm:inline">Server</span>
              </button>
            ) : (
              <Link
                to="/download-app"
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 hover:text-teal-300 text-xs font-semibold flex items-center gap-1.5 transition"
                title="Unduh Aplikasi Android / PWA"
              >
                <Smartphone className="w-4 h-4 text-teal-400" />
                <span className="hidden xl:inline">Unduh App</span>
              </Link>
            )}

            {/* Dark/Light Mode Switcher */}
            <ThemeToggle />

            {/* User or Login Section */}
            {isAuthenticated && user ? (
              <div className="flex items-center gap-2">
                {user.menus?.some(menu => menu.key === 'dashboard') && (
                  <Link
                    to="/dashboard"
                    className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition"
                    title="Dashboard"
                  >
                    <LayoutDashboard className="w-4 h-4" />
                  </Link>
                )}

                {user.menus?.some(menu => menu.key === 'inspection.form') && (
                  <Link
                    to="/inspections/new"
                    className="px-2.5 py-1.5 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 text-teal-300 border border-teal-500/30 text-xs font-semibold flex items-center gap-1.5 transition"
                    title="Input Inspeksi"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">Input Inspeksi</span>
                  </Link>
                )}

                {user.menus?.some(menu => menu.key === 'inspection.history') && (
                  <Link
                    to="/inspections"
                    className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition"
                    title="Riwayat Input Inspeksi"
                  >
                    <History className="w-4 h-4" />
                  </Link>
                )}

                {/* Change Password Button */}
                <button
                  onClick={() => setIsPasswordModalOpen(true)}
                  className="p-2 text-slate-400 hover:text-teal-300 rounded-xl hover:bg-slate-800 transition"
                  title="Change Password"
                >
                  <KeyRound className="w-4 h-4" />
                </button>

                <button
                  onClick={() => setIsMfaModalOpen(true)}
                  className={`p-2 rounded-xl border transition ${
                    user.mfa_enabled
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20'
                  }`}
                  title={user.mfa_enabled ? 'MFA Active' : 'MFA Inactive - Click to Enable'}
                >
                  <Shield className="w-4 h-4" />
                </button>

                <div className="hidden lg:flex flex-col text-right pl-1">
                  <span className="text-xs font-bold text-white truncate max-w-[120px]">{user.name}</span>
                  <span className="text-[10px] text-teal-400 uppercase font-mono">
                    {user.employee_id ? `ID: ${user.employee_id}` : user.role}
                  </span>
                </div>

                <button
                  onClick={handleLogout}
                  className="p-2 text-slate-400 hover:text-rose-400 rounded-xl hover:bg-rose-500/10 transition"
                  title="Sign Out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs font-bold flex items-center gap-1.5 transition"
              >
                <UserIcon className="w-4 h-4" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Global Modals */}
      <StationModal />
      <MfaModal isOpen={isMfaModalOpen} onClose={() => setIsMfaModalOpen(false)} />
      <ChangePasswordModal isOpen={isPasswordModalOpen} onClose={() => setIsPasswordModalOpen(false)} />
      <ServerUrlModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        requireConfig={nativeAndroid && !getServerOrigin()}
        onSaved={() => {
          void detectStationByIp();
          void fetchStations();
        }}
      />
    </>
  );
};
