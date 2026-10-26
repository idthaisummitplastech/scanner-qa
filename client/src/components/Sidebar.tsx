import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { ChangePasswordModal } from './ChangePasswordModal';
import { 
  LayoutDashboard, 
  QrCode, 
  FileVideo, 
  FileSpreadsheet, 
  Monitor, 
  Users, 
  LogOut,
  ShieldCheck,
  ChevronRight,
  KeyRound
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const { user, isAdmin, logout } = useAuth();
  const { computerCode, computerName, setIsModalOpen } = useStation();
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navItems = isAdmin
    ? [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/scan', label: 'Scanner Mode', icon: QrCode },
        { to: '/videos', label: 'Folders & Videos', icon: FileVideo },
        { to: '/logs', label: 'Export & Logs', icon: FileSpreadsheet },
        { to: '/computers', label: 'Workstations', icon: Monitor },
        { to: '/users', label: 'User Management', icon: Users },
      ]
    : [
        { to: '/scan', label: 'Scanner Mode', icon: QrCode },
        { to: '/logs', label: 'Export & Logs', icon: FileSpreadsheet },
      ];

  const assignedStationCode = user?.assigned_computer_code || computerCode;

  return (
    <aside className="w-64 bg-[#0c1427] border-r border-slate-800 flex flex-col shrink-0 min-h-[calc(100vh-4rem)]">
      {/* Station info card */}
      <div className="p-4 border-b border-slate-800/80">
        <button
          onClick={() => {
            if (isAdmin) {
              setIsModalOpen(true);
            }
          }}
          disabled={!isAdmin}
          className={`w-full text-left p-3 rounded-xl bg-slate-900/80 border border-slate-800 transition group ${
            isAdmin ? 'hover:border-teal-500/50 cursor-pointer' : 'cursor-default opacity-90'
          }`}
          title={isAdmin ? 'Click to change active workstation' : `Assigned Line: ${assignedStationCode}`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse"></span>
              {isAdmin ? 'Active Station' : 'Assigned Line'}
            </span>
            {isAdmin ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-teal-400 group-hover:translate-x-0.5 transition" />
            ) : (
              <span className="text-[10px] font-mono text-teal-400 bg-teal-950/60 px-1.5 py-0.5 rounded border border-teal-800">
                Locked
              </span>
            )}
          </div>
          <p className="font-mono text-xs font-bold text-teal-400 truncate">
            {isAdmin ? computerCode : assignedStationCode}
          </p>
          <p className="text-[11px] text-slate-300 truncate mt-0.5">{computerName}</p>
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                  isActive
                    ? 'bg-teal-600 text-white shadow-lg shadow-teal-900/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* User profile footer */}
      <div className="p-4 border-t border-slate-800/80 bg-[#090d16]/50">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-teal-300 font-bold text-xs shrink-0">
              {user?.name ? user.name[0].toUpperCase() : 'U'}
            </div>
            <div className="truncate">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white truncate block">{user?.name}</span>
                {user?.mfa_enabled && (
                  <span title="MFA Active">
                    <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                  </span>
                )}
              </div>
              <span className="text-[10px] text-teal-400 uppercase font-mono font-semibold block">
                {user?.role}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setIsPasswordModalOpen(true)}
              className="p-1.5 text-slate-400 hover:text-teal-300 rounded-lg hover:bg-slate-800 transition"
              title="Change Password"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <ChangePasswordModal 
        isOpen={isPasswordModalOpen} 
        onClose={() => setIsPasswordModalOpen(false)} 
      />
    </aside>
  );
};
