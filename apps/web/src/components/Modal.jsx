import React, { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'iframe',
    '[contenteditable="true"]',
    '[tabindex]:not([tabindex="-1"])'
].join(',');

function getFocusableElements(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => (
        element.getAttribute('aria-hidden') !== 'true'
        && (element.offsetParent !== null || element === document.activeElement)
    ));
}

function Modal({
    isOpen,
    onClose,
    labelledBy,
    ariaLabel,
    children,
    panelClassName = '',
    overlayClassName = '',
    closeDisabled = false,
    initialFocusSelector = ''
}) {
    const panelRef = useRef(null);
    const previouslyFocusedRef = useRef(null);
    const onCloseRef = useRef(onClose);
    const closeDisabledRef = useRef(closeDisabled);

    useEffect(() => {
        onCloseRef.current = onClose;
        closeDisabledRef.current = closeDisabled;
    });

    useEffect(() => {
        if (!isOpen) return undefined;

        previouslyFocusedRef.current = document.activeElement;
        const panel = panelRef.current;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const focusTimer = window.requestAnimationFrame(() => {
            const preferred = initialFocusSelector
                ? panel?.querySelector(initialFocusSelector)
                : null;
            const target = preferred || getFocusableElements(panel)[0] || panel;
            if (target && typeof target.focus === 'function') {
                target.focus();
            }
        });

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                if (!closeDisabledRef.current) {
                    event.preventDefault();
                    event.stopPropagation();
                    onCloseRef.current?.();
                }
                return;
            }

            if (event.key !== 'Tab' || !panelRef.current) return;
            const focusable = getFocusableElements(panelRef.current);
            if (focusable.length === 0) {
                event.preventDefault();
                panelRef.current.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;

            if (event.shiftKey) {
                if (active === first || !panelRef.current.contains(active)) {
                    event.preventDefault();
                    last.focus();
                }
            } else if (active === last || !panelRef.current.contains(active)) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', handleKeyDown, true);

        return () => {
            window.cancelAnimationFrame(focusTimer);
            document.removeEventListener('keydown', handleKeyDown, true);
            document.body.style.overflow = previousOverflow;
            const previous = previouslyFocusedRef.current;
            if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
                previous.focus();
            }
        };
    }, [isOpen, initialFocusSelector]);

    if (!isOpen) return null;

    const handleOverlayMouseDown = (event) => {
        if (event.target === event.currentTarget && !closeDisabled) {
            onClose?.();
        }
    };

    return (
        <div
            className={`modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto ${overlayClassName}`}
            onMouseDown={handleOverlayMouseDown}
        >
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={labelledBy || undefined}
                aria-label={!labelledBy ? ariaLabel : undefined}
                tabIndex={-1}
                className={`modal-panel ${panelClassName}`}
            >
                {children}
            </div>
        </div>
    );
}

export default Modal;
