import { User } from '../types';
import React, { useState, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { apiRequest, getServerOrigin, isNativeAndroid } from '../utils/api';
import { ServerUrlModal } from '../components/ServerUrlModal';
import { QrCode, Lock, User as UserIcon, KeyRound, ShieldCheck, AlertCircle, Loader2, ArrowRight, Server, Smartphone } from 'lucide-react';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const { detectStationByIp, fetchStations } = useStation();
  const navigate = useNavigate();

  const nativeAndroid = isNativeAndroid();
  const [serverOrigin, setServerOriginState] = useState(() => getServerOrigin());
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const pendingRequest = useRef(false);

  // Step 1: Submit Username & Password
  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingRequest.current || !username.trim() || !password) return;
    pendingRequest.current = true;

    setIsLoading(true);
    setErrorMsg('');

    try {
      const res = await apiRequest<{
        success: boolean;
        mfa_required?: boolean;
        temp_token?: string;
        token?: string;
        user?: User;
        message?: string;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });

      if (res.mfa_required && res.temp_token) {
        setTempToken(res.temp_token);
        setStep('mfa');
      } else if (res.token && res.user) {
        login(res.token, res.user);
        navigate(res.user.landing_route || '/profile', { replace: true });
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Invalid username or password.');
    } finally {
      pendingRequest.current = false;
      setIsLoading(false);
    }
  };

  // Step 2: Submit 6-digit MFA OTP
  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingRequest.current || !otpCode || otpCode.length < 6 || !tempToken) return;
    pendingRequest.current = true;

    setIsLoading(true);
    setErrorMsg('');

    try {
      const res = await apiRequest<{
        success: boolean;
        token: string;
        user: User;
      }>('/auth/verify-mfa', {
        method: 'POST',
        body: JSON.stringify({
          temp_token: tempToken,
          code: otpCode,
        }),
      });

      if (res.token && res.user) {
        login(res.token, res.user);
        navigate(res.user.landing_route || '/profile', { replace: true });
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Invalid MFA verification code.');
    } finally {
      pendingRequest.current = false;
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#0f172a] border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6 relative overflow-hidden">
        {/* Glow accent */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-teal-500/20 rounded-full blur-3xl pointer-events-none"></div>

        {/* Logo & Title */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center text-slate-950 shadow-xl shadow-teal-500/20 mx-auto">
            <QrCode className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">System-QGate</h1>
          <p className="text-xs text-slate-400">
            {step === 'credentials'
              ? 'Staff & Quality Inspector Authentication'
              : 'Multi-Factor Security Verification (MFA)'}
          </p>
        </div>

        {/* Server selector for Native Android APK */}
        {nativeAndroid && (
          <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-700/80 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                Server Tujuan
              </span>
              <span className={`text-xs font-mono truncate block ${serverOrigin ? 'text-teal-300' : 'text-amber-300'}`}>
                {serverOrigin || 'Belum diatur (Wi-Fi / Cloudflare)'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsServerModalOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/40 text-teal-300 text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
            >
              <Server className="w-3.5 h-3.5" />
              <span>Atur Server</span>
            </button>
          </div>
        )}

        {/* Error alert */}
        {errorMsg && (
          <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 'credentials' ? (
          <form onSubmit={handleCredentialsSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Employee ID or Username / Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                  <UserIcon className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Employee ID or Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-mono"
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Operators: Enter your Employee ID. Admins: Enter your Username.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Password</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-teal-900/40 mt-2"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} className="space-y-4">
            <div className="p-4 rounded-2xl bg-teal-950/40 border border-teal-800/60 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-teal-400 mx-auto" />
              <p className="text-xs text-slate-300">
                Open <strong>Google Authenticator</strong> on your mobile device and enter the 6-digit code:
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2 text-center">
                6-Digit Authenticator Code
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  autoFocus
                  placeholder=""
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full py-3.5 px-4 bg-slate-900 border border-slate-700 rounded-xl text-center text-3xl font-mono tracking-[0.35em] font-black text-white focus:outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                />
              </div>

              {/* Visual 6-box slot helper & digit counter to prevent any confusion */}
              <div className="flex justify-center gap-2 mt-3">
                {[0, 1, 2, 3, 4, 5].map((idx) => {
                  const digit = otpCode[idx];
                  const isCurrent = idx === otpCode.length;
                  return (
                    <div
                      key={idx}
                      className={`w-7 h-1 rounded-full transition-all duration-200 ${digit
                          ? 'bg-teal-400'
                          : isCurrent
                            ? 'bg-teal-500/50 animate-pulse'
                            : 'bg-slate-700'
                        }`}
                    />
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400 text-center mt-2">
                {otpCode.length === 0
                  ? 'Type the 6-digit code from Google Authenticator'
                  : `${otpCode.length} of 6 digits entered`}
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading || otpCode.length !== 6}
              className="w-full py-3 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-teal-900/40"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>Verify & Sign In</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep('credentials');
                setOtpCode('');
                setErrorMsg('');
              }}
              className="w-full py-2 text-xs text-slate-400 hover:text-white transition"
            >
              Back to Password Sign In
            </button>
          </form>
        )}

        {!nativeAndroid && (
          <div className="pt-2 border-t border-slate-800 text-center">
            <Link
              to="/download-app"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-400 hover:text-teal-300 transition"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Pasang di HP Android (APK Gratis / Install PWA)</span>
            </Link>
          </div>
        )}
      </div>

      <ServerUrlModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        onSaved={(origin) => {
          setServerOriginState(origin);
          void detectStationByIp();
          void fetchStations();
        }}
      />
    </div>
  );
};
