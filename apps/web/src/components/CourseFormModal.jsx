import React, { useEffect, useRef, useState } from 'react';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import Modal from './Modal';

function CourseFormModal({ isOpen, onClose, onSubmit, course = null }) {
    const isEdit = Boolean(course);
    const [title, setTitle] = useState(course?.title || '');
    const [description, setDescription] = useState(course?.description || '');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');
    const quillContainerRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;
        setTitle(course?.title || '');
        setDescription(course?.description || '');
        setError('');
        setIsSubmitting(false);
    }, [isOpen, course]);

    useEffect(() => {
        if (!isOpen) return;
        const timer = window.setTimeout(() => {
            const editor = quillContainerRef.current?.querySelector('.ql-editor');
            if (editor) {
                editor.setAttribute('role', 'textbox');
                editor.setAttribute('aria-multiline', 'true');
                editor.setAttribute('aria-label', 'Опис курсу');
            }
        }, 0);
        return () => window.clearTimeout(timer);
    }, [isOpen]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setIsSubmitting(true);
        setError('');
        try {
            await onSubmit({ title: title.trim(), description });
            if (!isEdit) {
                setTitle('');
                setDescription('');
            }
        } catch (err) {
            setError(err?.response?.data?.error || 'Не вдалося зберегти курс. Спробуйте ще раз.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            labelledBy="course-modal-title"
            panelClassName="w-full max-w-2xl overflow-hidden transform transition-all flex flex-col max-h-full my-auto"
            closeDisabled={isSubmitting}
            initialFocusSelector="#course-title"
        >
            <div className="px-8 py-6 border-b border-zinc-100 dark:border-zinc-800 flex justify-between items-center shrink-0">
                <h3 id="course-modal-title" className="text-xl font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
                    {isEdit ? 'Редагувати курс' : 'Створити новий курс'}
                </h3>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                    aria-label="Закрити"
                >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>
            </div>
            <form id="courseForm" onSubmit={handleSubmit} noValidate className="p-8 space-y-6 overflow-y-auto custom-scrollbar flex-1">
                {error && (
                    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        {error}
                    </div>
                )}
                <div className="space-y-6">
                    <div>
                        <label htmlFor="course-title" className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Назва курсу</label>
                        <input
                            id="course-title"
                            type="text"
                            placeholder="Наприклад: Основи програмування"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            required
                            disabled={isSubmitting}
                            className="w-full px-4 py-3 bg-zinc-50 dark:bg-zinc-800 border-none dark:border dark:border-zinc-700 text-zinc-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all sm:text-sm font-medium disabled:opacity-60"
                        />
                    </div>
                    <div>
                        <span className="block text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Опис курсу</span>
                        <div ref={quillContainerRef} className="rounded-xl overflow-hidden bg-zinc-50 dark:bg-zinc-800 dark:border dark:border-zinc-700">
                            <ReactQuill id="course-description" theme="snow" value={description} onChange={setDescription} readOnly={isSubmitting} placeholder="Про що цей курс..." />
                        </div>
                    </div>
                </div>
            </form>
            <div className="px-8 py-6 border-t border-zinc-100 dark:border-zinc-800 flex justify-end gap-3 shrink-0">
                <button type="button" onClick={onClose} disabled={isSubmitting} className="px-6 py-2.5 text-sm font-semibold text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50">
                    Скасувати
                </button>
                <button type="submit" form="courseForm" disabled={isSubmitting} className="px-6 py-2.5 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors shadow-md shadow-blue-600/20 dark:shadow-none disabled:opacity-60 disabled:cursor-not-allowed">
                    {isSubmitting ? 'Збереження...' : (isEdit ? 'Зберегти зміни' : 'Створити курс')}
                </button>
            </div>
        </Modal>
    );
}

export default CourseFormModal;
