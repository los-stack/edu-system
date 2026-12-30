import React, { useState, useEffect, useCallback, memo } from 'react';
import toast from 'react-hot-toast';
import Modal from './Modal';

const EMPTY_QUESTION = () => ({ question_text: '', options: ['', ''], correct_option_index: 0 });

function mapQuizQuestions(quiz) {
    if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length === 0) {
        return [EMPTY_QUESTION()];
    }
    return quiz.questions.map((question) => {
        const options = Array.isArray(question.options) && question.options.length >= 2
            ? question.options.map((option) => (
                typeof option === 'string' ? option : (option.answer_text ?? option.text ?? '')
            ))
            : ['', ''];
        const rawIndex = Number.isInteger(question.correct_option_index)
            ? question.correct_option_index
            : Number.isInteger(question.options?.findIndex?.((o) => o?.is_correct))
                ? question.options.findIndex((o) => o?.is_correct)
                : 0;
        const correctIndex = rawIndex >= 0 && rawIndex < options.length ? rawIndex : 0;
        return {
            question_text: question.question_text || question.text || '',
            options,
            correct_option_index: correctIndex
        };
    });
}

const QuestionItem = memo(({
    q, qIndex, isExpanded, onToggle, handleQuestionChange, handleOptionChange,
    setCorrectOption, addOption, removeOption, removeQuestion, canRemoveQuestion
}) => {
    const panelId = `quiz-question-panel-${qIndex}`;
    const questionTextId = `quiz-question-text-${qIndex}`;

    return (
        <div className={`rounded-2xl border transition-colors ${isExpanded ? 'border-2 border-blue-500 shadow-md shadow-blue-500/10 dark:shadow-none bg-white dark:bg-zinc-900' : 'border-zinc-200 dark:border-zinc-700/50 bg-white dark:bg-zinc-800/50'}`}>
            <div className={`flex items-center justify-between gap-3 ${isExpanded ? 'p-4 sm:p-5 sm:pb-2' : 'p-4'}`}>
                <button
                    type="button"
                    onClick={() => onToggle(qIndex)}
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    className="flex min-w-0 flex-1 items-center gap-4 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                    <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${isExpanded ? 'bg-blue-600 text-white shadow-sm' : 'bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'}`}>
                        {qIndex + 1}
                    </span>
                    <span className={`truncate ${isExpanded ? 'text-md font-black text-blue-600 dark:text-blue-400' : 'font-bold text-zinc-800 dark:text-zinc-200'}`}>
                        {isExpanded
                            ? 'Редагування питання'
                            : (q.question_text || <span className="text-zinc-400 italic">Нове питання...</span>)}
                    </span>
                    <svg className={`w-5 h-5 shrink-0 transition-transform ${isExpanded ? 'text-blue-500 rotate-180' : 'text-zinc-400'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
                </button>
                {isExpanded && canRemoveQuestion && (
                    <button
                        type="button"
                        onClick={() => removeQuestion(qIndex)}
                        aria-label={`Видалити питання ${qIndex + 1}`}
                        className="shrink-0 text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 text-sm font-bold flex items-center gap-1 transition-colors p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                        <span className="hidden sm:inline">Видалити</span>
                    </button>
                )}
            </div>

            <div id={panelId} hidden={!isExpanded} className="px-5 sm:px-6 pb-5 sm:pb-6">
                <label htmlFor={questionTextId} className="sr-only">Текст питання {qIndex + 1}</label>
                <textarea
                    id={questionTextId}
                    value={q.question_text}
                    onChange={e => handleQuestionChange(qIndex, e.target.value)}
                    rows="2"
                    className="w-full px-4 py-3 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 mb-6 resize-none font-medium transition-all"
                    placeholder="Введіть текст питання..."
                />

                <div className="space-y-3 pl-2 sm:pl-4 border-l-2 border-zinc-100 dark:border-zinc-800">
                    <p className="text-xs font-black text-zinc-400 uppercase tracking-widest mb-3">Варіанти відповідей (позначте правильний)</p>
                    {q.options.map((opt, optIndex) => (
                        <div key={optIndex} className="flex items-center gap-3">
                            <input
                                type="radio"
                                name={`correct-${qIndex}`}
                                checked={q.correct_option_index === optIndex}
                                onChange={() => setCorrectOption(qIndex, optIndex)}
                                aria-label={`Правильна відповідь: варіант ${optIndex + 1}`}
                                className="w-5 h-5 text-green-600 bg-zinc-100 border-zinc-300 focus:ring-green-500 dark:bg-zinc-800 dark:border-zinc-600 dark:text-green-400 cursor-pointer shrink-0"
                            />
                            <div className="relative flex-1">
                                <input
                                    type="text"
                                    value={opt}
                                    onChange={e => handleOptionChange(qIndex, optIndex, e.target.value)}
                                    aria-label={`Варіант відповіді ${optIndex + 1}`}
                                    className={`w-full pl-4 pr-10 py-3 bg-white dark:bg-zinc-900 border text-sm rounded-xl focus:outline-none transition-all ${q.correct_option_index === optIndex ? 'border-green-400 dark:border-green-500 focus:ring-2 focus:ring-green-500 text-green-900 dark:text-green-100 font-bold bg-green-50 dark:bg-green-500/10' : 'border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-200 focus:ring-2 focus:ring-blue-500 font-medium'}`}
                                    placeholder={`Варіант ${optIndex + 1}`}
                                />
                                {q.options.length > 2 && (
                                    <button
                                        type="button"
                                        onClick={() => removeOption(qIndex, optIndex)}
                                        aria-label={`Видалити варіант ${optIndex + 1}`}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-red-500 transition-colors p-1 rounded-lg"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12"></path></svg>
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}

                    {q.options.length < 6 && (
                        <button type="button" onClick={() => addOption(qIndex)} className="text-sm font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 transition-colors flex items-center gap-1.5 mt-4 py-1">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"></path></svg> Додати варіант
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
});

function CreateQuizModal({ isOpen, onClose, onCreate, onUpdate = null, quiz = null }) {
    const isEdit = Boolean(quiz);
    const questionsLocked = isEdit && Number(quiz?.attempts_count || 0) > 0;
    const [title, setTitle] = useState(quiz?.title || '');
    const [description, setDescription] = useState(quiz?.description || '');
    const [expandedIndex, setExpandedIndex] = useState(0);
    const [questions, setQuestions] = useState(() => mapQuizQuestions(quiz));
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        setTitle(quiz?.title || '');
        setDescription(quiz?.description || '');
        setExpandedIndex(0);
        setQuestions(mapQuizQuestions(quiz));
        setError('');
        setIsSubmitting(false);
    }, [isOpen, quiz]);

    const toggleExpand = useCallback((index) => {
        setExpandedIndex(prev => prev === index ? -1 : index);
    }, []);

    const handleQuestionChange = useCallback((index, value) => {
        setQuestions(prev => {
            const newQs = [...prev];
            newQs[index] = { ...newQs[index], question_text: value };
            return newQs;
        });
    }, []);

    const handleOptionChange = useCallback((qIndex, optIndex, value) => {
        setQuestions(prev => {
            const newQs = [...prev];
            const newOptions = [...newQs[qIndex].options];
            newOptions[optIndex] = value;
            newQs[qIndex] = { ...newQs[qIndex], options: newOptions };
            return newQs;
        });
    }, []);

    const setCorrectOption = useCallback((qIndex, optIndex) => {
        setQuestions(prev => {
            const newQs = [...prev];
            newQs[qIndex] = { ...newQs[qIndex], correct_option_index: optIndex };
            return newQs;
        });
    }, []);

    const addOption = useCallback((qIndex) => {
        setQuestions(prev => {
            const newQs = [...prev];
            if (newQs[qIndex].options.length < 6) {
                newQs[qIndex] = { ...newQs[qIndex], options: [...newQs[qIndex].options, ''] };
            }
            return newQs;
        });
    }, []);

    const removeOption = useCallback((qIndex, optIndex) => {
        setQuestions(prev => {
            const newQs = [...prev];
            if (newQs[qIndex].options.length > 2) {
                const newOptions = [...newQs[qIndex].options];
                newOptions.splice(optIndex, 1);
                let newCorrectIndex = newQs[qIndex].correct_option_index;
                if (newCorrectIndex >= newOptions.length) newCorrectIndex = 0;
                newQs[qIndex] = { ...newQs[qIndex], options: newOptions, correct_option_index: newCorrectIndex };
            }
            return newQs;
        });
    }, []);

    const addQuestion = useCallback(() => {
        const newIndex = questions.length;
        setQuestions(prev => [...prev, EMPTY_QUESTION()]);
        setExpandedIndex(newIndex);
    }, [questions.length]);

    const removeQuestion = useCallback((index) => {
        setQuestions(prev => prev.filter((_, i) => i !== index));
        setExpandedIndex(prev => {
            if (prev === index) return -1;
            return prev > index ? prev - 1 : prev;
        });
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (questionsLocked) {
            if (isEdit && onUpdate) {
                setIsSubmitting(true);
                try {
                    await onUpdate({ title: title.trim(), description });
                } catch (err) {
                    setError(err?.response?.data?.error || 'Не вдалося зберегти тест. Спробуйте ще раз.');
                } finally {
                    setIsSubmitting(false);
                }
            }
            return;
        }

        if (!title.trim()) {
            const message = 'Вкажіть назву тесту.';
            setError(message);
            toast.error(message);
            return;
        }

        for (let i = 0; i < questions.length; i++) {
            if (!questions[i].question_text.trim()) {
                const message = `Питання ${i + 1} не має тексту.`;
                setExpandedIndex(i);
                setError(message);
                toast.error(message);
                return;
            }
            for (let j = 0; j < questions[i].options.length; j++) {
                if (!questions[i].options[j].trim()) {
                    const message = `У питанні ${i + 1} є порожній варіант відповіді.`;
                    setExpandedIndex(i);
                    setError(message);
                    toast.error(message);
                    return;
                }
            }
        }

        setIsSubmitting(true);
        try {
            if (isEdit && onUpdate) {
                await onUpdate({ title: title.trim(), description, questions });
            } else {
                await onCreate({ title: title.trim(), description, questions });
            }
        } catch (err) {
            setError(err?.response?.data?.error || 'Не вдалося зберегти тест. Спробуйте ще раз.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const attemptsCount = Number(quiz?.attempts_count || 0);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            labelledBy="quiz-modal-title"
            panelClassName="w-full max-w-3xl flex flex-col max-h-full animate-scale-in"
            closeDisabled={isSubmitting}
            initialFocusSelector="#quiz-title"
        >
            <div className="px-6 py-5 border-b border-zinc-100 dark:border-zinc-800 flex justify-between items-center gap-4 bg-zinc-50/50 dark:bg-transparent shrink-0">
                <h3 id="quiz-modal-title" className="text-xl font-bold text-zinc-900 dark:text-white tracking-tight">
                    {isEdit ? 'Редагувати тест' : 'Створити новий тест'}
                </h3>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                    aria-label="Закрити"
                >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>
            </div>

            <div className="p-4 sm:p-8 overflow-y-auto custom-scrollbar flex-1 bg-zinc-50/30 dark:bg-zinc-950/20">
                <form id="quizForm" onSubmit={handleSubmit} className="space-y-6 max-w-2xl mx-auto">
                    {error && (
                        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                            {error}
                        </div>
                    )}
                    <div className="space-y-5 bg-white dark:bg-zinc-900 p-6 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-sm dark:shadow-none">
                        <div>
                            <label htmlFor="quiz-title" className="block text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-2">Назва тесту</label>
                            <input
                                id="quiz-title"
                                type="text"
                                value={title}
                                onChange={e => setTitle(e.target.value)}
                                required
                                disabled={isSubmitting}
                                className="w-full px-4 py-3 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 font-medium transition-all disabled:opacity-60"
                                placeholder="Наприклад: Підсумковий тест за модулем 1"
                            />
                        </div>
                        <div>
                            <label htmlFor="quiz-description" className="block text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-2">Опис (опціонально)</label>
                            <textarea
                                id="quiz-description"
                                value={description}
                                onChange={e => setDescription(e.target.value)}
                                rows="2"
                                disabled={isSubmitting}
                                className="w-full px-4 py-3 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none text-sm font-medium transition-all disabled:opacity-60"
                                placeholder="Коротка інструкція для студентів..."
                            />
                        </div>
                    </div>

                    {questionsLocked ? (
                        <div className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-5 text-sm font-medium text-amber-800 dark:text-amber-200">
                            Тест уже має спроби студентів ({attemptsCount}). Питання та варіанти відповідей заблоковані для редагування, щоб не спотворити вже отримані результати. Ви можете змінити лише назву й опис.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-4">
                                {questions.map((q, qIndex) => (
                                    <QuestionItem
                                        key={qIndex}
                                        q={q}
                                        qIndex={qIndex}
                                        isExpanded={expandedIndex === qIndex}
                                        onToggle={toggleExpand}
                                        handleQuestionChange={handleQuestionChange}
                                        handleOptionChange={handleOptionChange}
                                        setCorrectOption={setCorrectOption}
                                        addOption={addOption}
                                        removeOption={removeOption}
                                        removeQuestion={removeQuestion}
                                        canRemoveQuestion={questions.length > 1}
                                    />
                                ))}
                            </div>

                            <button type="button" onClick={addQuestion} disabled={isSubmitting} className="w-full py-4 border-2 border-dashed border-blue-300 dark:border-blue-800 rounded-2xl text-blue-600 dark:text-blue-400 font-bold hover:bg-blue-50 dark:hover:bg-blue-900/10 transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"></path></svg>
                                Додати питання
                            </button>
                        </>
                    )}
                </form>
            </div>

            <div className="px-6 py-5 border-t border-zinc-100 dark:border-zinc-800 flex justify-end gap-3 bg-white dark:bg-zinc-900 shrink-0">
                <button type="button" onClick={onClose} disabled={isSubmitting} className="px-6 py-2.5 text-sm font-bold text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors disabled:opacity-50">Скасувати</button>
                <button type="submit" form="quizForm" disabled={isSubmitting} className="px-8 py-2.5 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors shadow-md shadow-blue-600/20 dark:shadow-none flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"></path></svg>
                    {isSubmitting ? 'Збереження...' : (isEdit ? 'Зберегти зміни' : 'Зберегти тест')}
                </button>
            </div>
        </Modal>
    );
}

export default memo(CreateQuizModal);
