import { User } from '../types';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { apiRequest, getServerOrigin, isNativeAndroid } from '../utils/api';
import { hapticDodge, hapticSuccess, hapticTap } from '../utils/haptics';
import { ServerUrlModal } from '../components/ServerUrlModal';
import { OtpDominoInput } from '../components/OtpDominoInput';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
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
  CheckCircle2,
  Circle,
} from 'lucide-react';

const DODGE_HINTS = [
  'Isi Username / NIK dan Password dulu ya!',
  'Eits, hampir kena! Lengkapi dulu baru bisa diklik.',
  'Terlalu lambat — kolom login masih kosong tuh!',
  'Wkwk gak bakal ketangkap sebelum diisi lengkap!',
  'Capek ngejar? Tinggal isi NIK & Password, langsung diam kok.',
  'Mode ninja aktif — isi Username & Password biar tombol balik!',
];

const RADAR_PADDING_DESKTOP_PX = 52;
const RADAR_PADDING_TOUCH_PX = 34;
const MIN_ESCAPE_DIST_PX = 210;
const RADAR_COOLDOWN_MS = 60;
const DIRECT_EVENT_DEDUP_MS = 35;

interface EscapePos {
  x: number;
  y: number;
  rot: number;
  w: number;
}

const REMEMBER_USERNAME_KEY = 'qgate_remembered_username';

async function offerBrowserPasswordSave(username: string, password: string, displayName?: string): Promise<void> {
  try {
    if (typeof window === 'undefined' || !('PasswordCredential' in window) || !navigator.credentials?.store) {
      return;
    }
    const PasswordCredCtor = (
      window as unknown as {
        PasswordCredential?: new (init: { id: string; password: string; name?: string }) => Credential;
      }
    ).PasswordCredential;
    if (!PasswordCredCtor) return;
    const cred = new PasswordCredCtor({
      id: username,
      password,
      name: displayName || username,
    });
    await navigator.credentials.store(cred);
  } catch {
    /* ignore unsupported browser / HTTP context */
  }
}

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
  const prefersReduced = useReducedMotion();

  const nativeAndroid = isNativeAndroid();
  const [serverOrigin, setServerOriginState] = useState(() => getServerOrigin());
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);

  const [rememberUsername, setRememberUsername] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REMEMBER_USERNAME_KEY) !== null || true;
    } catch {
      return true;
    }
  });
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_USERNAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Catch-button 2D evasive radar state when credentials are not yet filled
  const [escapePos, setEscapePos] = useState<EscapePos | null>(null);
  const [dodgeCount, setDodgeCount] = useState(0);
  const [highlightMissing, setHighlightMissing] = useState(false);
  const [justLanded, setJustLanded] = useState(false);

  const pendingRequest = useRef(false);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const inputsZoneRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const lastRadarAtRef = useRef(0);
  const lastDirectAtRef = useRef(0);
  const lastViewportWidthRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  const hasUsername = username.trim().length > 0;
  const hasPassword = password.trim().length > 0;
  const isCredentialsReady = hasUsername && hasPassword;
  const isEscaping = !isCredentialsReady && escapePos !== null;

  // Keep fresh refs so persistent cross-browser document listeners never detach mid-dodge
  const stateRef = useRef({
    isCredentialsReady,
    isLoading,
    step,
    escapePos,
    dodgeCount,
    username,
    password,
  });
  stateRef.current = {
    isCredentialsReady,
    isLoading,
    step,
    escapePos,
    dodgeCount,
    username,
    password,
  };

  // Snap button back smoothly to its normal slot as soon as both fields are filled
  useEffect(() => {
    if (isCredentialsReady) {
      if (stateRef.current.dodgeCount > 0 || stateRef.current.escapePos !== null) {
        hapticSuccess();
        setJustLanded(true);
        const t = window.setTimeout(() => setJustLanded(false), 450);
        setEscapePos(null);
        setDodgeCount(0);
        setHighlightMissing(false);
        return () => window.clearTimeout(t);
      }
      setEscapePos(null);
      setDodgeCount(0);
      setHighlightMissing(false);
    }
  }, [isCredentialsReady]);

  // Reset escape position ONLY on real horizontal viewport resize / orientation change.
  // Ignores height-only resize triggered when Android/iOS soft keyboard opens or closes.
  useEffect(() => {
    const onResize = () => {
      const nextW = window.innerWidth;
      if (Math.abs(nextW - lastViewportWidthRef.current) > 40) {
        lastViewportWidthRef.current = nextW;
        setEscapePos(null);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const focusFirstEmptyField = useCallback(() => {
    const uVal = (usernameInputRef.current?.value ?? stateRef.current.username).trim();
    const pVal = (passwordInputRef.current?.value ?? stateRef.current.password).trim();
    hapticTap();
    if (!uVal) usernameInputRef.current?.focus();
    else if (!pVal) passwordInputRef.current?.focus();
  }, []);

  const triggerCatchDodge = useCallback(
    (
      pointerX?: number,
      pointerY?: number,
      opts?: { focusEmptyField?: boolean; direct?: boolean }
    ) => {
      const cur = stateRef.current;
      if (cur.isCredentialsReady || cur.isLoading || cur.step !== 'credentials') return;

      const now = Date.now();
      if (opts?.direct) {
        // Deduplicate paired touchstart -> pointerdown -> mousedown on the same tap
        if (now - lastDirectAtRef.current < DIRECT_EVENT_DEDUP_MS) return;
        lastDirectAtRef.current = now;
        lastRadarAtRef.current = now;
      } else {
        if (now - lastRadarAtRef.current < RADAR_COOLDOWN_MS) return;
        lastRadarAtRef.current = now;
      }

      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      const vw = vv ? vv.width : window.innerWidth;
      const vh = vv ? vv.height : window.innerHeight;
      const offsetX = vv ? vv.offsetLeft : 0;
      const offsetY = vv ? vv.offsetTop : 0;

      const btnW = vw < 420 ? 132 : 148;
      const btnH = 44;
      const margin = 14;
      const topSafe = 68; // stays cleanly below sticky navbar
      const bottomSafe = nativeAndroid ? 24 : 16;

      const minX = offsetX + margin;
      const maxX = Math.max(minX + 10, offsetX + vw - btnW - margin);
      const minY = offsetY + topSafe;
      const maxY = Math.max(minY + 10, offsetY + vh - btnH - bottomSafe);

      const px = pointerX ?? offsetX + vw / 2;
      const py = pointerY ?? offsetY + vh / 2;
      const forbidden = inputsZoneRef.current?.getBoundingClientRect();
      const prevEscape = cur.escapePos;

      // Sample 32 candidate positions across safe viewport and pick farthest safe spot from pointer
      let best: { x: number; y: number; score: number } | null = null;
      const minEscapeTarget = Math.min(MIN_ESCAPE_DIST_PX, vw * 0.42);
      for (let i = 0; i < 32; i++) {
        const cx = minX + Math.random() * (maxX - minX);
        const cy = minY + Math.random() * (maxY - minY);
        const candRect = { left: cx, top: cy, right: cx + btnW, bottom: cy + btnH };
        if (forbidden && rectsOverlap(candRect, forbidden, 14)) continue;

        const distFromPointer = Math.hypot(cx + btnW / 2 - px, cy + btnH / 2 - py);
        const distFromCurrent = prevEscape
          ? Math.hypot(cx - prevEscape.x, cy - prevEscape.y)
          : 220;
        const meetsMinDist = distFromPointer >= minEscapeTarget;
        const score =
          distFromPointer +
          Math.min(distFromCurrent, 280) * 0.45 +
          (meetsMinDist ? 500 : 0);
        if (!best || score > best.score) {
          best = { x: cx, y: cy, score };
        }
      }

      // Fallback: jump to opposite horizontal/vertical corner if viewport is tight
      const fallbackX = px < offsetX + vw / 2 ? maxX : minX;
      const fallbackY = py < offsetY + vh / 2 ? maxY : minY;
      const nextX = Math.round(best ? best.x : fallbackX);
      const nextY = Math.round(best ? best.y : fallbackY);
      const nextRot = (Math.random() > 0.5 ? 1 : -1) * (4 + Math.floor(Math.random() * 7));

      hapticDodge();
      setHighlightMissing(true);
      setDodgeCount((c) => c + 1);
      setEscapePos({ x: nextX, y: nextY, rot: nextRot, w: btnW });

      if (opts?.focusEmptyField) {
        if (!cur.username.trim()) usernameInputRef.current?.focus();
        else if (!cur.password.trim()) passwordInputRef.current?.focus();
      }
    },
    [nativeAndroid]
  );

  // Sync browser/Google Password Manager autofill values into React state so Catch-button stops dodging
  const syncAutofilledDomValues = useCallback(() => {
    const domU = usernameInputRef.current?.value;
    const domP = passwordInputRef.current?.value;
    if (typeof domU === 'string' && domU !== stateRef.current.username) {
      setUsername(domU);
    }
    if (typeof domP === 'string' && domP !== stateRef.current.password) {
      setPassword(domP);
    }
  }, []);

  useEffect(() => {
    const t1 = window.setTimeout(syncAutofilledDomValues, 150);
    const t2 = window.setTimeout(syncAutofilledDomValues, 650);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [syncAutofilledDomValues]);

  // Persistent cross-browser 2D proximity radar (Chrome, Edge, Firefox, Safari, & Android APK touch-chase)
  useEffect(() => {
    const checkProximity = (clientX: number, clientY: number, isTouch: boolean) => {
      syncAutofilledDomValues();
      const cur = stateRef.current;
      if (cur.isCredentialsReady || cur.isLoading || cur.step !== 'credentials') return;
      const btn = buttonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const basePad = isTouch ? RADAR_PADDING_TOUCH_PX : RADAR_PADDING_DESKTOP_PX;
      const radar = cur.escapePos ? basePad + 14 : basePad;
      if (distToRect(clientX, clientY, rect) <= radar) {
        triggerCatchDodge(clientX, clientY, { direct: false });
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      checkProximity(e.clientX, e.clientY, false);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        checkProximity(e.clientX, e.clientY, false);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      checkProximity(touch.clientX, touch.clientY, true);
    };

    document.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('touchmove', onTouchMove);
    };
  }, [triggerCatchDodge]);

  // Step 1: Submit Username & Password
  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedUsername = (username || usernameInputRef.current?.value || '').trim();
    const resolvedPassword = password || passwordInputRef.current?.value || '';
    if (!resolvedUsername || !resolvedPassword) {
      triggerCatchDodge(undefined, undefined, { focusEmptyField: true, direct: true });
      return;
    }
    if (resolvedUsername !== username) setUsername(resolvedUsername);
    if (resolvedPassword !== password) setPassword(resolvedPassword);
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
        body: JSON.stringify({ username: resolvedUsername, password: resolvedPassword }),
      });

      try {
        if (rememberUsername) {
          localStorage.setItem(REMEMBER_USERNAME_KEY, resolvedUsername);
        } else {
          localStorage.removeItem(REMEMBER_USERNAME_KEY);
        }
      } catch {
        /* ignore storage quota */
      }
      void offerBrowserPasswordSave(resolvedUsername, resolvedPassword, res.user?.name);

      if (res.mfa_required && res.temp_token) {
        hapticSuccess();
        setTempToken(res.temp_token);
        setStep('mfa');
      } else if (res.token && res.user) {
        hapticSuccess();
        login(res.token, res.user);
        const menuKeys = new Set((res.user.menus || []).map((m) => m.key));
        const nextRoute = res.user.must_change_password
          ? '/profile'
          : menuKeys.has('inspection.form') && !menuKeys.has('dashboard')
            ? '/inspections/new'
            : res.user.landing_route || '/profile';
        navigate(nextRoute, { replace: true });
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
        const menuKeys = new Set((res.user.menus || []).map((m) => m.key));
        const nextRoute = res.user.must_change_password
          ? '/profile'
          : menuKeys.has('inspection.form') && !menuKeys.has('dashboard')
            ? '/inspections/new'
            : res.user.landing_route || '/profile';
        navigate(nextRoute, { replace: true });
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

  const submitButtonEl = (
    <button
      ref={buttonRef}
      type={isEscaping ? 'button' : 'submit'}
      disabled={isLoading}
      tabIndex={isCredentialsReady ? 0 : -1}
      onMouseEnter={(e) => {
        if (!isCredentialsReady) triggerCatchDodge(e.clientX, e.clientY, { direct: false });
      }}
      onPointerEnter={(e) => {
        if (!isCredentialsReady && e.pointerType !== 'touch') {
          triggerCatchDodge(e.clientX, e.clientY, { direct: false });
        }
      }}
      onFocus={() => {
        if (!isCredentialsReady) {
          triggerCatchDodge(undefined, undefined, { focusEmptyField: true, direct: true });
        }
      }}
      onTouchStart={(e) => {
        if (!isCredentialsReady) {
          const t = e.touches[0];
          triggerCatchDodge(t?.clientX, t?.clientY, { direct: true });
        }
      }}
      onPointerDown={(e) => {
        if (!isCredentialsReady) {
          e.preventDefault();
          triggerCatchDodge(e.clientX, e.clientY, { direct: true });
        }
      }}
      onMouseDown={(e) => {
        if (!isCredentialsReady) {
          e.preventDefault();
          triggerCatchDodge(e.clientX, e.clientY, { direct: true });
        }
      }}
      onClick={(e) => {
        if (!isCredentialsReady) {
          e.preventDefault();
          triggerCatchDodge(e.clientX, e.clientY, { direct: true });
        } else {
          hapticTap();
        }
      }}
      style={
        isEscaping && escapePos
          ? {
              position: 'fixed',
              left: '0px',
              top: '0px',
              width: `${escapePos.w}px`,
              height: '44px',
              margin: 0,
              zIndex: 70,
              touchAction: 'none',
              willChange: 'transform',
              transform: `translate3d(${escapePos.x}px, ${escapePos.y}px, 0) rotate(${escapePos.rot}deg) scale(${dodgeCount >= 4 ? 0.92 : 0.97})`,
              transition:
                dodgeCount >= 4
                  ? 'transform 95ms cubic-bezier(0.22, 1, 0.36, 1)'
                  : 'transform 130ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : {
              touchAction: 'manipulation',
              transition: 'transform 220ms ease, background-color 180ms ease',
            }
      }
      className={`py-2.5 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 select-none ${
        isCredentialsReady
          ? `w-full neu-btn-primary text-white cursor-pointer ${
              justLanded ? 'animate-catch-pop ring-2 ring-teal-400/60' : ''
            }`
          : isEscaping
            ? 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-2xl ring-2 ring-amber-300/60 cursor-pointer'
            : 'w-full neu-btn-primary text-white cursor-pointer'
      } disabled:opacity-60`}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        <>
          <span>
            {isEscaping ? (dodgeCount >= 5 ? 'Gak Kena!' : 'Tangkap!') : 'Masuk'}
          </span>
          <ArrowRight className="w-4 h-4" />
        </>
      )}
    </button>
  );

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[420px] glass-modal rounded-3xl p-6 sm:p-8 space-y-6 animate-panel-enter">
        {/* Clean Brand Header */}
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl neu-btn-primary flex items-center justify-center text-white shrink-0">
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
              onClick={() => {
                hapticTap();
                setIsServerModalOpen(true);
              }}
              className="neu-pill px-3 py-1.5 rounded-xl text-teal-700 dark:text-teal-300 text-xs font-semibold flex items-center gap-1.5 shrink-0"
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
          <form action="/api/auth/login" method="post" onSubmit={handleCredentialsSubmit} noValidate className="space-y-4">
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
                  name="username"
                  ref={usernameInputRef}
                  type="text"
                  autoFocus={!username}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="username"
                  placeholder="Contoh: 1530.09.26 atau admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onInput={(e) => setUsername((e.target as HTMLInputElement).value)}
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
                  name="password"
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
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

            {/* Compact live field-readiness indicator */}
            <div className="flex items-center justify-between gap-2 text-[11px] pt-0.5">
              <div className="flex items-center gap-3">
                <span
                  className={`inline-flex items-center gap-1 font-medium transition-colors ${
                    hasUsername
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {hasUsername ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Circle className="w-3.5 h-3.5" />
                  )}
                  NIK / User
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-medium transition-colors ${
                    hasPassword
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {hasPassword ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Circle className="w-3.5 h-3.5" />
                  )}
                  Password
                </span>
              </div>
              {isCredentialsReady && (
                <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                  Siap masuk
                </span>
              )}
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberUsername}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberUsername(checked);
                    if (!checked) {
                      try {
                        localStorage.removeItem(REMEMBER_USERNAME_KEY);
                      } catch {
                        /* ignore */
                      }
                    }
                  }}
                  className="rounded border-slate-300 dark:border-slate-700 text-teal-600 focus:ring-teal-500"
                />
                <span>Ingat NIK / Username di perangkat ini</span>
              </label>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-relaxed pl-6">
                {nativeAndroid
                  ? 'Password tidak disimpan mentah di APK demi keamanan. Gunakan Autofill / Pengelola Sandi Google di Setelan Android bila aktif.'
                  : 'Penyimpanan password dikelola aman & terenkripsi oleh Google Password Manager / browser Anda.'}
              </p>
            </div>

            {/* Interactive 2D Radar Catch-Button (Desktop + Firefox + Android APK Touch) */}
            <div className="pt-1 space-y-2">
              <div className="relative h-11 flex items-center justify-center">
                {isEscaping ? (
                  <>
                    <button
                      type="button"
                      onClick={focusFirstEmptyField}
                      className="w-full h-11 rounded-xl border border-dashed border-amber-400/70 dark:border-amber-500/50 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 active:scale-[0.99] flex items-center justify-center px-3 text-[11px] font-medium text-amber-800 dark:text-amber-200 select-none transition cursor-pointer"
                    >
                      Tombol kabur ({dodgeCount}×) — ketuk sini untuk isi form
                    </button>
                    {typeof document !== 'undefined'
                      ? createPortal(submitButtonEl, document.body)
                      : submitButtonEl}
                  </>
                ) : (
                  submitButtonEl
                )}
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
          <AnimatePresence mode="wait">
            <motion.form
              key="mfa-domino-step"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98 }}
              transition={prefersReduced ? { duration: 0.01 } : { type: 'spring', stiffness: 360, damping: 28 }}
              onSubmit={handleMfaSubmit}
              className="space-y-4"
            >
              <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 text-center space-y-2">
                <ShieldCheck className="w-7 h-7 text-teal-600 dark:text-teal-400 mx-auto" />
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  Buka <strong>Google Authenticator</strong> di ponsel Anda dan masukkan kode 6 digit:
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3 text-center">
                  Kode Authenticator 6 Digit
                </label>
                <OtpDominoInput value={otpCode} onChange={setOtpCode} disabled={isLoading} />
              </div>

              <button
                type="submit"
                disabled={isLoading || otpCode.length !== 6}
                className="neu-btn-primary w-full py-2.5 px-4 disabled:opacity-50 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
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
                className="w-full py-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer"
              >
                Kembali ke Username &amp; Password
              </button>
            </motion.form>
          </AnimatePresence>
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
