import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StationProvider } from './context/StationContext';
import { ThemeProvider } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { isNativeAndroid } from './utils/api';

import { PublicScanner } from './pages/PublicScanner';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { VideoManagement } from './pages/VideoManagement';
import { LogsPage } from './pages/LogsPage';
import { UserManagement } from './pages/UserManagement';
import { ComputerManagement } from './pages/ComputerManagement';
import { Profile } from './pages/Profile';
import { RoleManagement } from './pages/RoleManagement';
import { MasterData } from './pages/MasterData';
import { InspectionForm } from './pages/InspectionForm';
import { InspectionHistory } from './pages/InspectionHistory';
import { ExcelImportPage } from './pages/ExcelImportPage';
import { InspectionDashboard } from './pages/InspectionDashboard';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { AccessDenied } from './pages/AccessDenied';
import { DownloadApp } from './pages/DownloadApp';

const AndroidBackButtonHandler: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let active = true;
    const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      if (!active) return;
      const openDialog = document.querySelector('[role="dialog"]');
      if (openDialog) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }
      const isRootRoute = ['/', '/scan', '/login'].includes(location.pathname);
      if (canGoBack && !isRootRoute) {
        navigate(-1);
      } else {
        void CapApp.exitApp();
      }
    });

    return () => {
      active = false;
      void listenerPromise.then((handle) => handle.remove());
    };
  }, [navigate, location.pathname]);

  return null;
};

const AppNavbar: React.FC = () => {
  const isProfile = ['/profile','/roles','/users','/master','/inspections/new','/inspections','/imports','/inspection-dashboard','/audit','/access-denied'].includes(useLocation().pathname);
  return <div className={isProfile ? 'w-full min-w-0 max-w-full overflow-x-auto md:overflow-visible [&>header>div]:min-w-[48rem]' : undefined} tabIndex={isProfile ? 0 : undefined} role={isProfile ? 'region' : undefined} aria-label={isProfile ? 'Navigasi akun' : undefined}><Navbar /></div>;
};

// Protected Route wrapper
const ProtectedLayout: React.FC<{ children: React.ReactNode; menuKey?: string }> = ({
  children, 
  menuKey
}) => {
  const { user, isAuthenticated, isLoading, refreshUser, logout } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 dark:bg-[#090d16]">
        <div className="w-8 h-8 rounded-full border-2 border-teal-400 border-t-transparent animate-spin"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.must_change_password) {
    return (
      <div className="flex items-center justify-center min-h-[calc(100vh-4rem)] p-4 bg-slate-100 dark:bg-[#090d16]">
        <ChangePasswordModal
          isOpen={true}
          isForced={true}
          onClose={() => {}}
          onSuccess={async () => {
            await refreshUser();
          }}
          onLogout={logout}
        />
      </div>
    );
  }

  if (menuKey && !user?.menus?.some(menu => menu.key === menuKey)) {
    return <Navigate to="/access-denied" replace />;
  }

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-4rem)]">
      <div className={menuKey ? 'contents' : 'hidden md:contents'}><Sidebar /></div>
      <main className="min-w-0 flex-1 overflow-y-auto bg-slate-100 dark:bg-[#090d16] transition-colors duration-200">
        {children}
      </main>
    </div>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <AndroidBackButtonHandler />
      <ThemeProvider>
        <AuthProvider>
          <StationProvider>
            <div className="min-h-screen bg-slate-100 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-200">
              <AppNavbar />
              <div className="flex-1">
              <Routes>
                {/* 1. Public Scanner Routes (No Login Required) */}
                <Route path="/" element={<PublicScanner />} />
                <Route path="/scan" element={<PublicScanner />} />

                {/* 2. Authentication & Download Routes */}
                <Route path="/login" element={<Login />} />
                <Route path="/download-app" element={<DownloadApp />} />

                {/* 3. Protected Dashboard & Management Routes */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedLayout menuKey="dashboard">
                      <Dashboard />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/videos"
                  element={
                    <ProtectedLayout menuKey="videos">
                      <VideoManagement />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/logs"
                  element={
                    <ProtectedLayout menuKey="scan_logs">
                      <LogsPage />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/computers"
                  element={
                    <ProtectedLayout menuKey="workstations">
                      <ComputerManagement />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/users"
                  element={
                    <ProtectedLayout menuKey="user.manage">
                      <UserManagement />
                    </ProtectedLayout>
                  }
                />

                <Route path="/roles" element={<ProtectedLayout menuKey="role.manage"><RoleManagement /></ProtectedLayout>} />
                <Route path="/master" element={<ProtectedLayout menuKey="master"><MasterData /></ProtectedLayout>} />
                <Route path="/inspections/new" element={<ProtectedLayout menuKey="inspection.form"><InspectionForm /></ProtectedLayout>} />
                <Route path="/inspections" element={<ProtectedLayout menuKey="inspection.history"><InspectionHistory /></ProtectedLayout>} />
                <Route path="/imports" element={<ProtectedLayout menuKey="import.excel"><ExcelImportPage /></ProtectedLayout>} />
                <Route path="/inspection-dashboard" element={<ProtectedLayout menuKey="inspection.dashboard"><InspectionDashboard /></ProtectedLayout>} />
                <Route path="/audit" element={<ProtectedLayout menuKey="audit.log"><AuditLogsPage /></ProtectedLayout>} />
                <Route path="/access-denied" element={<ProtectedLayout><AccessDenied /></ProtectedLayout>} />
                <Route path="/profile" element={<ProtectedLayout><Profile /></ProtectedLayout>} />

                {/* Catch all fallback */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
        </StationProvider>
      </AuthProvider>
    </ThemeProvider>
  </BrowserRouter>
  );
}

export default App;
