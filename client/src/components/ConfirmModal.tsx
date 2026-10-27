import React, { useEffect } from 'react';
import { AlertTriangle, Trash2, Loader2, X, ShieldAlert, AlertCircle } from 'lucide-react';

export interface ConfirmModalProps {
  isOpen: boolean;
  title?: string;
  itemName?: string;
  itemSubtitle?: string;
  description?: string;
  warningText?: string;
  errorText?: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'primary';
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title = 'Confirm Action',
  itemName,
  itemSubtitle,
  description = 'Are you sure you want to proceed with this action?',
  warningText = 'This action cannot be undone. Data will be permanently removed from the system.',
  errorText,
  confirmText,
  cancelText = 'Cancel',
  variant = 'danger',
  isLoading = false,
  onClose,
  onConfirm,
}) => {
  // Listen for Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isLoading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const isDanger = variant === 'danger';
  const defaultConfirmText = isDanger ? 'Yes, Delete Now' : 'Yes, Proceed';

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      {/* Modal Dialog Card */}
      <div 
        className={`w-full max-w-md rounded-2xl bg-[#0f172a] border shadow-2xl overflow-hidden transform transition-all ${
          isDanger ? 'border-rose-500/30' : 'border-amber-500/30'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div 
          className={`flex items-center justify-between px-6 py-4 border-b ${
            isDanger 
              ? 'bg-rose-500/10 border-rose-500/20' 
              : 'bg-amber-500/10 border-amber-500/20'
          }`}
        >
          <div className="flex items-center gap-3">
            <div 
              className={`p-2 rounded-xl border ${
                isDanger 
                  ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' 
                  : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
              }`}
            >
              {isDanger ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="font-bold text-white text-base leading-snug">
                {title}
              </h3>
              <p className="text-[11px] text-slate-400">
                System security verification
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition disabled:opacity-50"
            title="Close (ESC)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-4">
          {description && (
            <p className="text-xs text-slate-300 leading-relaxed">
              {description}
            </p>
          )}

          {itemName && (
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Target Data:
              </span>
              <p className="text-sm font-bold text-white font-mono break-all">
                {itemName}
              </p>
              {itemSubtitle && (
                <p className="text-xs text-teal-400 font-mono break-all pt-0.5">
                  {itemSubtitle}
                </p>
              )}
            </div>
          )}

          {warningText && (
            <div 
              className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                isDanger 
                  ? 'bg-rose-950/40 border-rose-500/20 text-rose-300' 
                  : 'bg-amber-950/40 border-amber-500/20 text-amber-300'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed">
                {warningText}
              </p>
            </div>
          )}

          {errorText && (
            <div className="p-3 rounded-xl border bg-rose-500/10 border-rose-500/30 text-rose-300 flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <p className="text-xs font-semibold">{errorText}</p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="flex-1 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition border border-slate-700 disabled:opacity-50"
            >
              {cancelText}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isLoading}
              className={`flex-1 px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 text-white ${
                isDanger
                  ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-950/60'
                  : 'bg-amber-600 hover:bg-amber-500 shadow-amber-950/60'
              }`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  {isDanger ? <Trash2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                  <span>{confirmText || defaultConfirmText}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
