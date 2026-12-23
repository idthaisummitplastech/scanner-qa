import { RefObject, useEffect, useRef } from 'react';

export function useDialogFocus<T extends HTMLElement>(ref: RefObject<T | null>, onClose: () => void, busy = false, enabled = true) {
    const latest = useRef({ onClose, busy });
    latest.current = { onClose, busy };
    useEffect(() => {
        if (!enabled || !ref.current) return;
        const previous = document.activeElement as HTMLElement | null;
        const dialog = ref.current;
        const controls = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')].filter(element => element.getClientRects().length);
        (controls()[0] || dialog).focus();
        const keydown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (!latest.current.busy) latest.current.onClose();
            }
            if (event.key !== 'Tab') return;
            const items = controls(), first = items[0], last = items[items.length - 1];
            if (!first) { event.preventDefault(); dialog.focus(); }
            else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last!.focus(); }
            else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
        };
        document.addEventListener('keydown', keydown);
        return () => { document.removeEventListener('keydown', keydown); if (previous?.isConnected) previous.focus(); };
    }, [enabled, ref]);
}
