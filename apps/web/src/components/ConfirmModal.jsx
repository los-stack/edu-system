import React, { useEffect, useState } from 'react';
import Modal from './Modal';

function ConfirmModal({ isOpen, onClose, onConfirm, title, message }) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');
    const titleId = 'confirm-modal-title';

    useEffect(() => {
        if (isOpen) {
            setError('');
            setIsSubmitting(false);
        }
    }, [isOpen]);

    const handleConfirm = async () => {
        setIsSubmitting(true);
        setError('');
        try {
            await onConfirm?.();
            onClose?.();
        } catch (err) {
            setError(err?.response?.data?.error || err?.message || 'Не вдалося виконати дію. Спробуйте ще раз.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            labelledBy={titleId}
            panelClassName="w-full max-w-sm overflow-hidden animate-scale-in"
            closeDisabled={isSubmitting}
        >
            <div className="p-6">
                <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-900/20 flex items-center justify-center mb-4 border border-red-100 dark:border-red-900/30">
                    <svg className="w-6 h-6 text-red-600 dark:text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
                </div>
                <h3 id={titleId} className="text-xl font-bold text-zinc-900 dark:text-white mb-2 tracking-tight">{title}</h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">{message}</p>
                {error && (
                    <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        {error}
                    </div>
                )}
            </div>
            <div className="px-6 py-4 bg-zinc-50/50 dark:bg-transparent border-t border-zinc-100 dark:border-zinc-800 flex justify-end gap-3">
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="px-4 py-2.5 text-sm font-bold text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors disabled:opacity-50"
                >
                    Скасувати
                </button>
                <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={isSubmitting}
                    className="px-4 py-2.5 text-sm font-bold text-white bg-red-600 rounded-xl hover:bg-red-800 transition-colors shadow-md shadow-red-600/20 dark:shadow-none disabled:opacity-60 disabled:cursor-not-allowed"
                >
                    {isSubmitting ? 'Виконання...' : 'Підтвердити'}
                </button>
            </div>
        </Modal>
    );
}

export default ConfirmModal;
