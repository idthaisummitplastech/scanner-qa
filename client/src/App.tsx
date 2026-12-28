import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { MotionConfig } from 'motion/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlantProvider, usePlant } from './context/PlantContext';
import { StationProvider } from './context/StationContext';
import { ThemeProvider } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PresenceHeartbeat } from './components/PresenceHeartbeat';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { AppShellSkeleton } from './components/Skeleton';
import { CommandPalette } from './components/CommandPalette';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import { AnimatedRouteStage, SmoothScrollProvider } from './components/MotionPrimitives';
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
import { BarcodeGeneratorPage } from './pages/BarcodeGeneratorPage';
import { InspectionForm } from './pages/InspectionForm';
import { InspectionHistory } from './pages/InspectionHistory';
import { ExcelImportPage } from './pages/ExcelImportPage';
import { InspectionDashboard } from './pages/InspectionDashboard';
import { ReoccurrencePage } from './pages/ReoccurrencePage';
import { TroubleRegistrationPage } from './pages/TroubleRegistrationPage';
import { CarsPage } from './pages/CarsPage';
import { ScrapPage } from './pages/ScrapPage';
import { QGateChainPage } from './pages/QGateChainPage';
import { ActiveUsersPage } from './pages/ActiveUsersPage';
import { ApiStudioPage } from './pages/ApiStudioPage';
import { ServerConfigPage } from './pages/ServerConfigPage';
import { SopPortalPage } from './pages/SopPortalPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { AccessDenied } from './pages/AccessDenied';
import { DownloadApp } from './pages/DownloadApp';

const AndroidBackButtonHandler: React.FC<{
  mobileMenuOpen: boolean;
  closeMobileMenu: () => void;
}> = ({ mobileMenuOpen, closeMobileMenu }) => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let active = true;
    const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      if (!active) return;
      if (mobileMenuOpen) {
        closeMobileMenu();
        return;
      }
      const openDialog = document.querySelector('[role="dialog"]');
      if (openDialog) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }
      const isRootRoute = ['/', '/scan', '/login', '/dashboard', '/inspections/new'].includes(
        location.pathname
      );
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
  }, [navigate, location.pathname, mobileMenuOpen, closeMobileMenu]);

  return null;
};

// Protected Route wrapper with Desktop Sidebar, Mobile Drawer & Native Bottom Nav
const ProtectedLayout: React.FC<{
  children: React.ReactNode;
  menuKey?: string;
  mobileMenuOpen: boolean;
  onOpenMobileMenu: () => void;
  onCloseMobileMenu: () => void;
}> = ({ children, menuKey, mobileMenuOpen, onOpenMobileMenu, onCloseMobileMenu }) => {
  const { user, isAuthenticated, isLoading, refreshUser, logout } = useAuth();
  const routeLocation = useLocation();

  if (isLoading) {
    return <AppShellSkeleton />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.must_change_password) {
    return (
      <div className="flex items-center justify-center min-h-[calc(100dvh-3.5rem)] p-4 bg-slate-100 dark:bg-[#090d16]">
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

  if (menuKey && !user?.menus?.some((menu) => menu.key === menuKey)) {
    return <Navigate to="/access-denied" replace />;
  }

  return (
    <div className="flex flex-1 min-h-[calc(100dvh-3.5rem)]">
      <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={onCloseMobileMenu} />
      <main className="min-w-0 flex-1 bg-slate-100 dark:bg-[#090d16] pb-28 md:pb-8 transition-colors duration-200">
        <AnimatedRouteStage routeKey={routeLocation.pathname}>
          {children}
        </AnimatedRouteStage>
      </main>
      <MobileBottomNav onOpenMenu={onOpenMobileMenu} />
    </div>
  );
};

// Allows KIIC & GIIC for Super Admin / Admin / Supervisor via workspace switcher;
// locks Operators strictly to their assigned plant.
const PlantScopedRoute: React.FC<{
  basePath: string;
  routePlant?: 'KIIC' | 'GIIC';
  render: (plant: 'KIIC' | 'GIIC') => React.ReactNode;
}> = ({ basePath, routePlant, render }) => {
  const { user } = useAuth();
  const { activePlant, canSwitchPlants } = usePlant();
  const accountPlant: 'KIIC' | 'GIIC' = user?.plant === 'GIIC' ? 'GIIC' : 'KIIC';

  if (canSwitchPlants) {
    if (!routePlant) {
      return <Navigate to={`${basePath}/${activePlant.toLowerCase()}`} replace />;
    }
    return <>{render(routePlant)}</>;
  }

  if (!routePlant || routePlant !== accountPlant) {
    return <Navigate to={`${basePath}/${accountPlant.toLowerCase()}`} replace />;
  }
  return <>{render(accountPlant)}</>;
};

const AppShell: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [serverSwitchedNotice, setServerSwitchedNotice] = useState<string | null>(null);
  const location = useLocation();
  const { user, isAuthenticated } = useAuth();

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Show sleek frosted notice whenever APK auto-switches server endpoint
  useEffect(() => {
    const onSwitched = (ev: Event) => {
      const origin = (ev as CustomEvent<{ origin?: string }>).detail?.origin;
      if (origin) {
        setServerSwitchedNotice(`Server APK terhubung otomatis ke ${origin}`);
        window.setTimeout(() => setServerSwitchedNotice(null), 5000);
      }
    };
    window.addEventListener('qgate:server-switched', onSwitched);
    return () => window.removeEventListener('qgate:server-switched', onSwitched);
  }, []);

  const isAuthPage = location.pathname === '/login';
  const showMobileMenuButton = isAuthenticated && !isAuthPage;

  const wrapProtected = (node: React.ReactNode, menuKey?: string) => (
    <ProtectedLayout
      menuKey={menuKey}
      mobileMenuOpen={mobileMenuOpen}
      onOpenMobileMenu={() => setMobileMenuOpen(true)}
      onCloseMobileMenu={() => setMobileMenuOpen(false)}
    >
      {node}
    </ProtectedLayout>
  );

  // Logged-in users visiting / or /scan still see the full Sidebar & MobileBottomNav
  // so Operators/Leaders are never trapped on Scanner Mode without access to Input Inspeksi.
  const renderScannerRoute = () => {
    if (isAuthenticated && user && !user.must_change_password) {
      return (
        <div className="flex flex-1 min-h-[calc(100dvh-3.5rem)]">
          <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />
          <main className="min-w-0 flex-1 bg-slate-100 dark:bg-[#090d16] pb-24 md:pb-6 transition-colors duration-200">
            <PublicScanner />
          </main>
          <MobileBottomNav onOpenMenu={() => setMobileMenuOpen(true)} />
        </div>
      );
    }
    return <PublicScanner />;
  };

  return (
    <>
      <PresenceHeartbeat />
      <CommandPalette />
      <AndroidBackButtonHandler
        mobileMenuOpen={mobileMenuOpen}
        closeMobileMenu={() => setMobileMenuOpen(false)}
      />
      <div className="min-h-[100dvh] bg-slate-100 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-200">
        <Navbar
          showMenuButton={showMobileMenuButton}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
        {serverSwitchedNotice && (
          <div className="fixed top-16 right-4 z-[60] max-w-sm rounded-2xl glass-modal px-4 py-2.5 text-xs font-semibold text-teal-700 dark:text-teal-200 shadow-xl animate-panel-enter">
            {serverSwitchedNotice}
          </div>
        )}
        <div className="flex-1 flex flex-col min-w-0">
          <Routes>
            {/* 1. Public Scanner Routes (shows full navigation shell when logged in) */}
            <Route path="/" element={renderScannerRoute()} />
            <Route path="/scan" element={renderScannerRoute()} />

            {/* 2. Authentication & Download Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/download-app" element={<DownloadApp />} />

            {/* 3. Protected Dashboard & Management Routes */}
            <Route path="/dashboard" element={wrapProtected(<Dashboard />, 'dashboard')} />
            <Route
              path="/videos"
              element={wrapProtected(
                <PlantScopedRoute basePath="/videos" render={(p) => <VideoManagement forcedPlant={p} />} />,
                'videos'
              )}
            />
            <Route
              path="/videos/kiic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/videos" routePlant="KIIC" render={(p) => <VideoManagement forcedPlant={p} />} />,
                'videos'
              )}
            />
            <Route
              path="/videos/giic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/videos" routePlant="GIIC" render={(p) => <VideoManagement forcedPlant={p} />} />,
                'videos'
              )}
            />
            <Route
              path="/logs"
              element={wrapProtected(
                <PlantScopedRoute basePath="/logs" render={(p) => <LogsPage forcedPlant={p} />} />,
                'scan_logs'
              )}
            />
            <Route
              path="/logs/kiic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/logs" routePlant="KIIC" render={(p) => <LogsPage forcedPlant={p} />} />,
                'scan_logs'
              )}
            />
            <Route
              path="/logs/giic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/logs" routePlant="GIIC" render={(p) => <LogsPage forcedPlant={p} />} />,
                'scan_logs'
              )}
            />
            <Route
              path="/computers"
              element={wrapProtected(
                <PlantScopedRoute basePath="/computers" render={(p) => <ComputerManagement forcedPlant={p} />} />,
                'workstations'
              )}
            />
            <Route
              path="/computers/kiic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/computers" routePlant="KIIC" render={(p) => <ComputerManagement forcedPlant={p} />} />,
                'workstations'
              )}
            />
            <Route
              path="/computers/giic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/computers" routePlant="GIIC" render={(p) => <ComputerManagement forcedPlant={p} />} />,
                'workstations'
              )}
            />
            <Route path="/users" element={wrapProtected(<UserManagement />, 'user.manage')} />
            <Route path="/roles" element={wrapProtected(<RoleManagement />, 'role.manage')} />
            <Route
              path="/master"
              element={wrapProtected(
                <PlantScopedRoute basePath="/master" render={(p) => <MasterData forcedPlant={p} />} />,
                'master'
              )}
            />
            <Route
              path="/master/kiic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/master" routePlant="KIIC" render={(p) => <MasterData forcedPlant={p} />} />,
                'master'
              )}
            />
            <Route
              path="/master/giic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/master" routePlant="GIIC" render={(p) => <MasterData forcedPlant={p} />} />,
                'master'
              )}
            />
            <Route
              path="/barcodes"
              element={wrapProtected(
                <PlantScopedRoute basePath="/barcodes" render={(p) => <BarcodeGeneratorPage forcedPlant={p} />} />,
                'barcodes'
              )}
            />
            <Route
              path="/barcodes/kiic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/barcodes" routePlant="KIIC" render={(p) => <BarcodeGeneratorPage forcedPlant={p} />} />,
                'barcodes'
              )}
            />
            <Route
              path="/barcodes/giic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/barcodes" routePlant="GIIC" render={(p) => <BarcodeGeneratorPage forcedPlant={p} />} />,
                'barcodes'
              )}
            />
            <Route path="/inspections/new" element={wrapProtected(<InspectionForm />, 'inspection.form')} />
            <Route path="/inspections" element={wrapProtected(<InspectionHistory />, 'inspection.history')} />
            <Route
              path="/reoccurrence"
              element={wrapProtected(<ReoccurrencePage />, 'reoccurrence.monitor')}
            />
            <Route
              path="/trouble-registration"
              element={wrapProtected(<TroubleRegistrationPage />, 'trouble.registration')}
            />
            <Route path="/cars" element={wrapProtected(<CarsPage />, 'cars.module')} />
            <Route path="/qgate-chain" element={wrapProtected(<QGateChainPage />, 'qgate_chain.module')} />
            <Route path="/scrap" element={wrapProtected(<ScrapPage />, 'scrap.module')} />
            <Route
              path="/imports"
              element={wrapProtected(
                <PlantScopedRoute basePath="/imports" render={(p) => <ExcelImportPage forcedPlant={p} />} />,
                'import.excel'
              )}
            />
            <Route
              path="/imports/kiic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/imports" routePlant="KIIC" render={(p) => <ExcelImportPage forcedPlant={p} />} />,
                'import.excel'
              )}
            />
            <Route
              path="/imports/giic"
              element={wrapProtected(
                <PlantScopedRoute basePath="/imports" routePlant="GIIC" render={(p) => <ExcelImportPage forcedPlant={p} />} />,
                'import.excel'
              )}
            />
            <Route
              path="/inspection-dashboard"
              element={wrapProtected(<InspectionDashboard />, 'inspection.dashboard')}
            />
            <Route
              path="/active-users"
              element={wrapProtected(<ActiveUsersPage />, 'active.users')}
            />
            <Route
              path="/api-studio"
              element={wrapProtected(<ApiStudioPage />, 'api.studio')}
            />
            <Route
              path="/server-config"
              element={wrapProtected(<ServerConfigPage />, 'app.server_config')}
            />
            <Route path="/sop" element={wrapProtected(<SopPortalPage />, 'sop.guide')} />
            <Route path="/audit" element={wrapProtected(<AuditLogsPage />, 'audit.log')} />
            <Route path="/access-denied" element={wrapProtected(<AccessDenied />)} />
            <Route path="/profile" element={wrapProtected(<Profile />)} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
};

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <PwaUpdateBanner />
        <SmoothScrollProvider>
          <ThemeProvider>
            <AuthProvider>
              <PlantProvider>
                <StationProvider>
                  <AppShell />
                </StationProvider>
              </PlantProvider>
            </AuthProvider>
          </ThemeProvider>
        </SmoothScrollProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
