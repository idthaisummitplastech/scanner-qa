import React, { useState, useEffect } from 'react';
import { ShieldCheck, ShieldAlert, X, Copy, Check, Loader2 } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { copyToClipboard } from '../utils/browser';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from './ConfirmModal';

interface MfaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MfaModal: React.FC<MfaModalProps> = ({ isOpen, onClose }) => {
  const { user, refreshUser } = useAuth();
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [secretKey, setSecretKey] = useState<string>('');
  const [otpCode, setOtpCode] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [isDisableConfirmOpen, setIsDisableConfirmOpen] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && user && !user.mfa_enabled) {
      loadMfaSetup();
    }
    if (isOpen) {
      setErrorMsg('');
      setSuccessMsg('');
      setOtpCode('');
    }
  }, [isOpen, user]);

  const loadMfaSetup = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ success: boolean; qr_code: string; secret: string }>('/auth/mfa-setup');
      if (res.success) {
        setQrCodeUrl(res.qr_code);
        setSecretKey(res.secret);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to load MFA QR Code configuration.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen || !user) return null;

  const handleCopySecret = async () => {
    const ok = await copyToClipboard(secretKey);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode || otpCode.length < 6) {
      setErrorMsg('Enter the 6-digit code from Google Authenticator.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/auth/mfa-enable', {
        method: 'POST',
        body: JSON.stringify({ secret: secretKey, code: otpCode }),
      });
      if (res.success) {
        setSuccessMsg(res.message);
        await refreshUser();
        setTimeout(() => onClose(), 1500);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleExecuteDisableMfa = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/auth/mfa-disable', {
        method: 'POST',
      });
      if (res.success) {
        setSuccessMsg(res.message);
        await refreshUser();
        setIsDisableConfirmOpen(false);
        setTimeout(() => onClose(), 1500);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to disable MFA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-[#0f172a] border border-slate-700 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl border ${user.mfa_enabled ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-teal-500/10 text-teal-400 border-teal-500/20'}`}>
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base">Two-Factor Authentication (MFA)</h3>
              <p className="text-xs text-slate-400">Google Authenticator / TOTP</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {user.mfa_enabled ? (
            <div className="space-y-4 text-center py-2">
              <div className="w-16 h-16 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <div>
                <h4 className="font-bold text-white text-base">MFA is Currently Active</h4>
                <p className="text-xs text-slate-300 mt-1 max-w-xs mx-auto">
                  Your account is protected with a 6-digit Google Authenticator verification upon signing in.
                </p>
              </div>
              <button
                onClick={() => setIsDisableConfirmOpen(true)}
                disabled={loading}
                className="w-full py-2.5 px-4 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 rounded-xl text-xs font-bold border border-rose-500/30 transition flex items-center justify-center gap-2"
              >
                {loading ? 'Processing...' : 'Disable MFA for This Account'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Scan this QR code using the <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> app on your mobile device:
              </p>

              {/* QR Code display */}
              <div className="bg-white p-3 rounded-2xl w-48 h-48 mx-auto flex items-center justify-center shadow-inner">
                {loading ? (
                  <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
                ) : qrCodeUrl ? (
                  <img src={qrCodeUrl} alt="MFA QR Code" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-600">Failed to load QR</span>
                )}
              </div>

              {/* Manual Secret Key */}
              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
                <div className="truncate mr-2">
                  <span className="text-[10px] text-slate-400 block uppercase tracking-wider font-semibold">Manual Key:</span>
                  <span className="font-mono text-xs text-teal-400 font-bold">{secretKey || '...'}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopySecret}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition shrink-0"
                  title="Copy manual key"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              {/* Verification Form */}
              <form onSubmit={handleEnableMfa} className="space-y-3 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Enter 6-Digit Verification Code:
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    required
                    placeholder="e.g. 123456"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full px-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-center text-xl tracking-[0.3em] font-mono font-bold text-white focus:outline-none focus:border-teal-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-teal-900/40"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Enable & Secure MFA Now
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Confirm Modal Disable MFA */}
      <ConfirmModal
        isOpen={isDisableConfirmOpen}
        title="Disable Two-Factor Authentication"
        itemName={`Account: @${user.username} (${user.name})`}
        description="Are you sure you want to disable Google Authenticator security for this account?"
        warningText="Once disabled, your account will only be protected by password."
        confirmText="Yes, Disable MFA"
        variant="warning"
        isLoading={loading}
        onClose={() => setIsDisableConfirmOpen(false)}
        onConfirm={handleExecuteDisableMfa}
      />
    </div>
  );
};
