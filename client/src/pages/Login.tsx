import { User } from '../types';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { apiRequest, getServerOrigin, isNativeAndroid } from '../utils/api';
import { ServerUrlModal } from '../components/ServerUrlModal';
import {
  QrCode,
  Lock,
  User as UserIcon,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ArrowRight,
  Server,
  Smartphone,
  Eye,
  EyeOff,
} from 'lucide-react';

const DODGE_HINTS = [
  'Isi Username / NIK dan Password dulu ya!',
  'Eits, hampir kena! Lengkapi dulu baru bisa diklik.',
  'Terlalu lambat — kolom login masih kosong tuh!',
  'Wkwk gak bakal ketangkap sebelum diisi lengkap!',
  'Capek ngejar? Tinggal isi NIK & Password, langsung diam kok.',
  'Mode ninja aktif — isi Username & Password biar tombol balik!',
];

const RADAR_PADDING_PX = 48;
const MIN_ESCAPE_DIST_PX = 210;
const DODGE_COOLDOWN_MS = 85;

function distToRect(px: number, py: number, rect: DOMRect): number {
  const dx = Math.max(rect.left - px, 0, px - rect.right);
  const dy = Math.max(rect.top - py, 0, py - rect.bottom);
  return Math.hypot(dx, dy);
}

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
  pad = 14
): boolean {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

export const Login: React.FC = () => {
  const { login } = useAuth();
  const { detectStationByIp, fetchStations } = useStation();
  const navigate = useNavigate();

  const nativeAndroid = isNativeAndroid();
  const [serverOrigin, setServerOriginState] = useState(() => getServerOrigin());
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Catch-button 2D evasive radar state when credentials are not yet filled
  const [escapePos, setEscapePos] = useState<{ x: number; y: number; rot: number } | null>(null);
  const [dodgeCount, setDodgeCount] = useState(0);
  const [highlightMissing, setHighlightMissing] = useState(false);

  const pendingRequest = useRef(false);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const inputsZoneRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const lastDodgeAtRef = useRef(0);

  const isCredentialsReady = username.trim().length > 0 && password.trim().length > 0;
  const isEscaping = !isCredentialsReady && escapePos !== null;

  // Snap button back smoothly to its normal slot as soon as both fields are filled
  useEffect(() => {
    if (isCredentialsReady) {
      setEscapePos(null);
      setDodgeCount(0);
      setHighlightMissing(false);
    }
  }, [isCredentialsReady]);

  // Reset escape position if viewport resizes
  useEffect(() => {
    const onResize = () => setEscapePos(null);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const triggerCatchDodge = (
    pointerX?: number,
    pointerY?: number,
    focusEmptyField = false
  ) => {
    if (isCredentialsReady || isLoading) return;
    const now = performance.now();
    if (!focusEmptyField && now - lastDodgeAtRef.current < DODGE_COOLDOWN_MS) return;
    lastDodgeAtRef.current = now;

    const btnW = 148;
    const btnH = 44;
    const margin = 16;
    const topSafe = 74; // stays below sticky navbar
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minX = margin;
    const maxX = Math.max(minX + 10, vw - btnW - margin);
    const minY = topSafe;
    const maxY = Math.max(minY + 10, vh - btnH - margin);

    const px = pointerX ?? vw / 2;
    const py = pointerY ?? vh / 2;
    const forbidden = inputsZoneRef.current?.getBoundingClientRect();

    // Sample 28 candidate positions across viewport and pick the farthest safe spot from the pointer
    let best: { x: number; y: number; score: number } | null = null;
    for (let i = 0; i < 28; i++) {
      const cx = minX + Math.random() * (maxX - minX);
      const cy = minY + Math.random() * (maxY - minY);
      const candRect = { left: cx, top: cy, right: cx + btnW, bottom: cy + btnH };
      if (forbidden && rectsOverlap(candRect, forbidden, 18)) continue;

      const distFromPointer = Math.hypot(cx + btnW / 2 - px, cy + btnH / 2 - py);
      const distFromCurrent = escapePos
        ? Math.hypot(cx - escapePos.x, cy - escapePos.y)
        : 220;
      const meetsMinDist = distFromPointer >= Math.min(MIN_ESCAPE_DIST_PX, vw * 0.45);
      const score =
        distFromPointer +
        Math.min(distFromCurrent, 280) * 0.4 +
        (meetsMinDist ? 500 : 0);
      if (!best || score > best.score) {
        best = { x: cx, y: cy, score };
      }
    }

    // Fallback: jump to opposite horizontal edge near bottom if inputs occupy center
    const fallbackX = px < vw / 2 ? maxX : minX;
    const fallbackY = py < vh / 2 ? maxY : minY;
    const nextX = best ? best.x : fallbackX;
    const nextY = best ? best.y : fallbackY;
    const nextRot = (Math.random() > 0.5 ? 1 : -1) * (4 + Math.floor(Math.random() * 7));

    setHighlightMissing(true);
    setDodgeCount((c) => c + 1);
    setEscapePos({ x: Math.round(nextX), y: Math.round(nextY), rot: nextRot });

    if (focusEmptyField) {
      if (!username.trim()) usernameInputRef.current?.focus();
      else if (!password.trim()) passwordInputRef.current?.focus();
    }
  };

  // Proximity radar: flee BEFORE the mouse cursor can even reach the button!
  useEffect(() => {
    if (isCredentialsReady || isLoading || step !== 'credentials') return;
    const onMouseMove = (e: MouseEvent) => {
      const btn = buttonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      // Escalate radar sensitivity slightly once button is already fleeing
      const radar = escapePos ? RADAR_PADDING_PX + 14 : RADAR_PADDING_PX;
      if (distToRect(e.clientX, e.clientY, rect) <= radar) {
        triggerCatchDodge(e.clientX, e.clientY, false);
      }
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [isCredentialsReady, isLoading, step, escapePos]);

  // Step 1: Submit Username & Password
  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCredentialsReady) {
      triggerCatchDodge(undefined, undefined, true);
      return;
    }
    if (pendingRequest.current) return;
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
      setErrorMsg(
        (err instanceof Error ? err.message : String(err)) || 'Username atau password tidak valid.'
      );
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
      setErrorMsg(
        (err instanceof Error ? err.message : String(err)) || 'Kode verifikasi MFA tidak valid.'
      );
    } finally {
      pendingRequest.current = false;
      setIsLoading(false);
    }
  };

  const dodgeHint =
    dodgeCount > 0 ? DODGE_HINTS[(dodgeCount - 1) % DODGE_HINTS.length] : null;

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 sm:p-6 bg-slate-50 dark:bg-[#0b1120]">
      <div className="w-full max-w-[420px] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm dark:shadow-2xl space-y-6">
        {/* Clean Brand Header */}
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-600 dark:bg-teal-500 flex items-center justify-center text-white dark:text-slate-950 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight leading-tight">
                Masuk ke System-QGate
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {step === 'credentials'
                  ? 'Portal Inspeksi Kualitas KIIC & GIIC'
                  : 'Verifikasi Keamanan 2 Langkah (MFA)'}
              </p>
            </div>
          </div>
        </div>

        {/* Server selector for Native Android APK */}
        {nativeAndroid && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500 dark:text-slate-400 block">
                Server Tujuan
              </span>
              <span
                className={`text-xs font-mono truncate block ${
                  serverOrigin ? 'text-teal-700 dark:text-teal-300' : 'text-amber-600 dark:text-amber-300'
                }`}
              >
                {serverOrigin || 'Belum diatur (Wi-Fi / Cloudflare)'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsServerModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 text-teal-700 dark:text-teal-300 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition"
            >
              <Server className="w-3.5 h-3.5" />
              <span>Atur Server</span>
            </button>
          </div>
        )}

        {/* Error alert */}
        {errorMsg && (
          <div
            role="alert"
            className="p-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 'credentials' ? (
          <form onSubmit={handleCredentialsSubmit} noValidate className="space-y-4">
            <div ref={inputsZoneRef} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                NIK / Username
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <UserIcon className="w-4 h-4" />
                </div>
                <input
                  id="login-username"
                  ref={usernameInputRef}
                  type="text"
                  autoFocus
                  autoComplete="username"
                  placeholder="Contoh: 1530.09.26 atau admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={`w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border rounded-xl text-slate-900 dark:text-white text-sm font-mono transition focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 ${
                    highlightMissing && !username.trim()
                      ? 'border-amber-500 dark:border-amber-400 animate-catch-shake'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Operator gunakan Employee ID (NIK); Admin / Supervisor gunakan Username.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="login-password"
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`w-full pl-10 pr-10 py-2.5 bg-white dark:bg-slate-900 border rounded-xl text-slate-900 dark:text-white text-sm transition focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 ${
                    highlightMissing && !password.trim()
                      ? 'border-amber-500 dark:border-amber-400 animate-catch-shake'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            </div>

            {/* Interactive 2D Radar Catch-Button */}
            <div className="pt-1 space-y-2">
              <div className="relative h-11 flex items-center justify-center">
                {isEscaping && (
                  <div className="w-full h-11 rounded-xl border border-dashed border-amber-400/60 dark:border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/20 flex items-center justify-center text-[11px] font-medium text-amber-700 dark:text-amber-300 select-none">
                    Tombol kabur ({dodgeCount}×) — lengkapi form dulu!
                  </div>
                )}

                <button
                  ref={buttonRef}
                  type="submit"
                  disabled={isLoading}
                  tabIndex={isCredentialsReady ? 0 : -1}
                  onMouseEnter={(e) => {
                    if (!isCredentialsReady) triggerCatchDodge(e.clientX, e.clientY, false);
                  }}
                  onFocus={() => {
                    if (!isCredentialsReady) triggerCatchDodge(undefined, undefined, true);
                  }}
                  onPointerDown={(e) => {
                    if (!isCredentialsReady) {
                      e.preventDefault();
                      triggerCatchDodge(e.clientX, e.clientY, e.pointerType === 'touch');
                    }
                  }}
                  style={
                    isEscaping && escapePos
                      ? {
                          position: 'fixed',
                          left: `${escapePos.x}px`,
                          top: `${escapePos.y}px`,
                          width: '148px',
                          zIndex: 60,
                          transform: `rotate(${escapePos.rot}deg) scale(${dodgeCount >= 4 ? 0.92 : 0.97})`,
                          transition:
                            dodgeCount >= 4
                              ? 'left 95ms cubic-bezier(0.22, 1, 0.36, 1), top 95ms cubic-bezier(0.22, 1, 0.36, 1), transform 110ms ease'
                              : 'left 125ms cubic-bezier(0.22, 1, 0.36, 1), top 125ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms ease',
                        }
                      : {
                          transition: 'transform 220ms ease, background-color 180ms ease',
                        }
                  }
                  className={`py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 select-none ${
                    isCredentialsReady
                      ? 'w-full bg-teal-600 hover:bg-teal-500 active:scale-[0.99] text-white shadow-sm cursor-pointer'
                      : isEscaping
                        ? 'bg-amber-600 text-white shadow-xl cursor-pointer'
                        : 'w-full bg-teal-600 hover:bg-teal-500 text-white shadow-sm cursor-pointer'
                  } disabled:opacity-60`}
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>
                        {isEscaping
                          ? dodgeCount >= 5
                            ? 'Gak Kena!'
                            : 'Tangkap!'
                          : 'Masuk'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>

              <div className="min-h-[18px] text-center">
                {dodgeHint && !isCredentialsReady && (
                  <p
                    role="status"
                    className="text-[11px] font-medium text-amber-700 dark:text-amber-400 transition-opacity"
                  >
                    {dodgeHint}
                  </p>
                )}
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} className="space-y-4">
            <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 text-center space-y-2">
              <ShieldCheck className="w-7 h-7 text-teal-600 dark:text-teal-400 mx-auto" />
              <p className="text-xs text-slate-700 dark:text-slate-300">
                Buka <strong>Google Authenticator</strong> di ponsel Anda dan masukkan kode 6 digit:
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2 text-center">
                Kode Authenticator 6 Digit
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                autoFocus
                placeholder="000000"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full py-3.5 px-4 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-center text-2xl font-mono tracking-[0.35em] font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
              />

              <div className="flex justify-center gap-2 mt-3">
                {[0, 1, 2, 3, 4, 5].map((idx) => {
                  const digit = otpCode[idx];
                  const isCurrent = idx === otpCode.length;
                  return (
                    <div
                      key={idx}
                      className={`w-7 h-1 rounded-full transition-all duration-200 ${
                        digit
                          ? 'bg-teal-500'
                          : isCurrent
                            ? 'bg-teal-400/50 animate-pulse'
                            : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    />
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center mt-2">
                {otpCode.length === 0
                  ? 'Ketik 6 digit kode dari Google Authenticator'
                  : `${otpCode.length} dari 6 digit terisi`}
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading || otpCode.length !== 6}
              className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Verifikasi &amp; Masuk</span>
                  <ArrowRight className="w-4 h-4" />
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
              className="w-full py-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition"
            >
              Kembali ke Username &amp; Password
            </button>
          </form>
        )}

        {/* Footer links */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <Link to="/scan" className="hover:text-teal-600 dark:hover:text-teal-400 font-medium transition">
            ← Mode Scanner Publik
          </Link>
          {!nativeAndroid && (
            <Link
              to="/download-app"
              className="inline-flex items-center gap-1 hover:text-teal-600 dark:hover:text-teal-400 font-medium transition"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Unduh App
            </Link>
          )}
        </div>
      </div>

      <ServerUrlModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        requireConfig={false}
        onSaved={(origin) => {
          setServerOriginState(origin);
          void detectStationByIp();
          void fetchStations();
        }}
      />
    </div>
  );
};
