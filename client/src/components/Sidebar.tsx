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
  KeyRound,
  Database,
  ClipboardEdit,
  History,
  BarChart3,
  ScrollText
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const canSelectStation = Boolean(user && !user.workstation_bound);
  const { computerCode, computerName, setIsModalOpen } = useStation();
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const iconByRoute: Record<string, typeof LayoutDashboard> = {
    '/dashboard': LayoutDashboard,
    '/scan': QrCode,
    '/videos': FileVideo,
    '/logs': FileSpreadsheet,
    '/computers': Monitor,
    '/users': Users,
    '/roles': KeyRound,
    '/master': Database,
    '/inspections/new': ClipboardEdit,
    '/inspections': History,
    '/inspection-dashboard': BarChart3,
    '/imports': FileSpreadsheet,
    '/audit': ScrollText,
  };
  const navItems = user?.menus || [];
  const renderNav = (item: (typeof navItems)[number]): React.ReactNode => {
    const children = navItems.filter(menu => menu.parent_key === item.key);
    if (children.length) return (
      <div key={item.key} role="group" aria-label={item.label} className="shrink-0">
        <p className="px-3 py-2 text-xs font-semibold text-slate-500">{item.label}</p>
        <div className="pl-3 space-y-1">{children.map(renderNav)}</div>
      </div>
    );
    const Icon = iconByRoute[item.route] || LayoutDashboard;
    return <NavLink key={item.key} to={item.route} end className={({ isActive }) =>
      `flex shrink-0 items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${isActive
        ? 'bg-teal-600 text-white shadow-lg shadow-teal-900/30'
        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'}`}>
      <Icon className="w-4 h-4 shrink-0" /><span>{item.label}</span>
    </NavLink>;
  };

  const assignedStationCode = user?.assigned_computer_code || computerCode;

  return (
    <aside className="w-full md:w-64 bg-[#0c1427] border-r border-slate-800 flex flex-col shrink-0 md:min-h-[calc(100vh-4rem)]">
      {/* Station info card */}
      <div className="hidden md:block p-4 border-b border-slate-800/80">
        <button
          onClick={() => {
            if (canSelectStation) {
              setIsModalOpen(true);
            }
          }}
          disabled={!canSelectStation}
          className={`w-full text-left p-3 rounded-xl bg-slate-900/80 border border-slate-800 transition group ${
            canSelectStation ? 'hover:border-teal-500/50 cursor-pointer' : 'cursor-default opacity-90'
          }`}
          title={canSelectStation ? 'Click to change active workstation' : `Assigned Line: ${assignedStationCode}`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse"></span>
              {canSelectStation ? 'Active Station' : 'Assigned Line'}
            </span>
            {canSelectStation ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-teal-400 group-hover:translate-x-0.5 transition" />
            ) : (
              <span className="text-[10px] font-mono text-teal-400 bg-teal-950/60 px-1.5 py-0.5 rounded border border-teal-800">
                Locked
              </span>
            )}
          </div>
          <p className="font-mono text-xs font-bold text-teal-400 truncate">
            {canSelectStation ? computerCode : assignedStationCode}
          </p>
          <p className="text-[11px] text-slate-300 truncate mt-0.5">{computerName}</p>
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex md:block md:flex-1 p-3 gap-2 md:space-y-1.5 overflow-x-auto">
        {navItems.filter(item => !item.parent_key).map(renderNav)}
      </nav>

      {/* User profile footer */}
      <div className="hidden md:block p-4 border-t border-slate-800/80 bg-[#090d16]/50">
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
                {user?.role_name}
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
