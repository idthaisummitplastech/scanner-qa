import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StationProvider } from './context/StationContext';
import { ThemeProvider } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { ChangePasswordModal } from './components/ChangePasswordModal';

import { PublicScanner } from './pages/PublicScanner';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { VideoManagement } from './pages/VideoManagement';
import { LogsPage } from './pages/LogsPage';
import { UserManagement } from './pages/UserManagement';
import { ComputerManagement } from './pages/ComputerManagement';

// Protected Route wrapper
const ProtectedLayout: React.FC<{ children: React.ReactNode; requireAdmin?: boolean }> = ({ 
  children, 
  requireAdmin = false 
}) => {
  const { user, isAuthenticated, isAdmin, isLoading, refreshUser, logout } = useAuth();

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

  if (requireAdmin && !isAdmin) {
    return <Navigate to="/logs" replace />;
  }

  return (
    <div className="flex min-h-[calc(100vh-4rem)]">
      <Sidebar />
      <main className="flex-1 overflow-y-auto bg-slate-100 dark:bg-[#090d16] transition-colors duration-200">
        {children}
      </main>
    </div>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <StationProvider>
            <div className="min-h-screen bg-slate-100 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-200">
              <Navbar />
              <div className="flex-1">
              <Routes>
                {/* 1. Public Scanner Routes (No Login Required) */}
                <Route path="/" element={<PublicScanner />} />
                <Route path="/scan" element={<PublicScanner />} />

                {/* 2. Authentication Route */}
                <Route path="/login" element={<Login />} />

                {/* 3. Protected Dashboard & Management Routes */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedLayout requireAdmin={true}>
                      <Dashboard />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/videos"
                  element={
                    <ProtectedLayout requireAdmin={true}>
                      <VideoManagement />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/logs"
                  element={
                    <ProtectedLayout>
                      <LogsPage />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/computers"
                  element={
                    <ProtectedLayout requireAdmin={true}>
                      <ComputerManagement />
                    </ProtectedLayout>
                  }
                />
                <Route
                  path="/users"
                  element={
                    <ProtectedLayout requireAdmin={true}>
                      <UserManagement />
                    </ProtectedLayout>
                  }
                />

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
