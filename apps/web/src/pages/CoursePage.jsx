import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import CreateAssignmentModal from '../components/CreateAssignmentModal'; 
import CommentSection from '../components/CommentSection';             
import CreateQuizModal from '../components/CreateQuizModal';
import QuizResultsModal from '../components/QuizResultsModal';
import ConfirmModal from '../components/ConfirmModal';
import CourseFormModal from '../components/CourseFormModal';
import { getApiAssetUrl } from '../apiConfig';
import { formatDate, formatDateOnly, formatDateTime, getDeadlineInfo } from '../utils/date';
import { sanitizeHtml } from '../utils/sanitizeHtml';

function CoursePage() {
    const { id } = useParams(); 
    const navigate = useNavigate();

    const [user, setUser] = useState(null);
    const [course, setCourse] = useState(null);
    const [assignments, setAssignments] = useState([]);
    const [submissions, setSubmissions] = useState([]);
    const [comments, setComments] = useState([]);
    const [quizzes, setQuizzes] = useState([]); 
    const [myQuizResults, setMyQuizResults] = useState([]); 
    const [courseStudents, setCourseStudents] = useState([]); 
    const [analytics, setAnalytics] = useState(null); 
    const [courseProgress, setCourseProgress] = useState(null);
    const [isEnrolled, setIsEnrolled] = useState(false);
    const [error, setError] = useState('');
    const [myCertificates, setMyCertificates] = useState([]);
    const [courseCertificates, setCourseCertificates] = useState([]);

    const [activeTab, setActiveTab] = useState('content');
    const [isAssignmentModalOpen, setIsAssignmentModalOpen] = useState(false);
    const [isQuizModalOpen, setIsQuizModalOpen] = useState(false);
    const [selectedQuizForResults, setSelectedQuizForResults] = useState(null);
    const [openComments, setOpenComments] = useState([]);
    const [editingAssignment, setEditingAssignment] = useState(null);
    const [editingQuiz, setEditingQuiz] = useState(null);
    const [courseModalOpen, setCourseModalOpen] = useState(false);
    const [confirmDialog, setConfirmDialog] = useState(null);
    const [editingGrade, setEditingGrade] = useState(null);
    const [historyOpenKey, setHistoryOpenKey] = useState(null);
    const [historyRows, setHistoryRows] = useState([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [isDownloadingCertificate, setIsDownloadingCertificate] = useState(false);
    const [submittingAssignmentId, setSubmittingAssignmentId] = useState(null);
    const [gradingKey, setGradingKey] = useState(null);
    
    const [selectedFiles, setSelectedFiles] = useState({});

    useEffect(() => {
        const fetchCourseData = async () => {
            try {
                const profileRes = await axios.get('/api/users/profile');
                const currentUser = profileRes.data;
                setUser(currentUser);

                const [courseRes, assignmentsRes, quizzesRes] = await Promise.all([
                    axios.get(`/api/courses/${id}`),
                    axios.get(`/api/courses/${id}/assignments`),
                    axios.get(`/api/quizzes/course/${id}`)
                ]);

                const currentCourse = courseRes.data;
                setCourse(currentCourse);
                setAssignments(Array.isArray(assignmentsRes.data) ? assignmentsRes.data : []);
                setQuizzes(Array.isArray(quizzesRes.data) ? quizzesRes.data : []);

                const canManageCourse = currentUser.role === 'admin' ||
                    (currentUser.role === 'teacher' && currentCourse.teacher_id === currentUser.id);

                if (currentUser.role === 'student') {
                    const [myResultsRes, mySubmissionsRes, enrollmentsRes, progressRes, myCertificatesRes] = await Promise.all([
                        axios.get(`/api/quizzes/my-results/${id}`),
                        axios.get('/api/users/my-submissions', { params: { courseId: id } }),
                        axios.get('/api/users/my-enrollments'),
                        axios.get('/api/users/my-progress'),
                        axios.get('/api/users/my-certificates')
                    ]);
                    const numericCourseId = Number(id);
                    const enrolledIds = Array.isArray(enrollmentsRes.data) ? enrollmentsRes.data : [];
                    const enrolled = enrolledIds.some(courseId => Number(courseId) === numericCourseId);
                    const progressRows = Array.isArray(progressRes.data) ? progressRes.data : [];
                    const progressRow = progressRows.find(row => Number(row.course_id) === numericCourseId) || null;

                    setIsEnrolled(enrolled);
                    setCourseProgress(progressRow);
                    setMyQuizResults(Array.isArray(myResultsRes.data) ? myResultsRes.data : []);
                    setSubmissions(Array.isArray(mySubmissionsRes.data) ? mySubmissionsRes.data : []);
                    setMyCertificates(Array.isArray(myCertificatesRes.data) ? myCertificatesRes.data : []);
                    setComments([]);
                    setCourseStudents([]);
                    setCourseCertificates([]);
                    setAnalytics(null);
                } else if (canManageCourse) {
                    const [subRes, commentsRes, studentsRes, analyticsRes, certificatesRes] = await Promise.all([
                        axios.get(`/api/courses/${id}/submissions`),
                        axios.get(`/api/courses/${id}/comments`),
                        axios.get(`/api/courses/${id}/students`),
                        axios.get(`/api/courses/${id}/analytics`),
                        axios.get(`/api/courses/${id}/certificates`)
                    ]);
                    setSubmissions(Array.isArray(subRes.data) ? subRes.data : []);
                    setComments(Array.isArray(commentsRes.data) ? commentsRes.data : []);
                    setCourseStudents(Array.isArray(studentsRes.data) ? studentsRes.data : []);
                    setAnalytics(analyticsRes.data);
                    setCourseCertificates(Array.isArray(certificatesRes.data) ? certificatesRes.data : []);
                    setIsEnrolled(false);
                    setCourseProgress(null);
                } else {
                    setSubmissions([]);
                    setComments([]);
                    setCourseStudents([]);
                    setCourseCertificates([]);
                    setAnalytics(null);
                    setIsEnrolled(false);
                    setCourseProgress(null);
                }

            } catch (fetchError) {
                console.error('Помилка завантаження курсу:', fetchError);
                setError(fetchError.response?.status === 403
                    ? 'У вас немає доступу до цього курсу.'
                    : 'Не вдалося завантажити дані курсу. Можливо, ви не авторизовані.');
            }
        };
        fetchCourseData();
    }, [id, navigate]);

    const submissionsMap = useMemo(() => {
        const map = {};
        submissions.forEach(s => {
            if (!map[s.assignment_id]) map[s.assignment_id] = [];
            map[s.assignment_id].push(s);
        });
        return map;
    }, [submissions]);

    const commentsMap = useMemo(() => {
        const map = {};
        comments.forEach(c => {
            if (!map[c.assignment_id]) map[c.assignment_id] = [];
            map[c.assignment_id].push(c);
        });
        return map;
    }, [comments]);

    const myQuizResultsMap = useMemo(() => {
        const map = {};
        myQuizResults.forEach(r => { map[r.quiz_id] = r; });
        return map;
    }, [myQuizResults]);

    const toggleComments = (assignmentId) => {
        setOpenComments(prev => prev.includes(assignmentId) ? prev.filter(aId => aId !== assignmentId) : [...prev, assignmentId]);
    };

    const refreshAnalytics = async () => {
        try {
            const analyticsRes = await axios.get(`/api/courses/${id}/analytics`);
            setAnalytics(analyticsRes.data);
        } catch (analyticsErr) {
            console.error('Не вдалося оновити аналітику курсу:', analyticsErr);
        }
    };

    const refreshAssignments = async () => {
        const assignmentsRes = await axios.get(`/api/courses/${id}/assignments`);
        setAssignments(Array.isArray(assignmentsRes.data) ? assignmentsRes.data : []);
    };

    const refreshQuizzes = async () => {
        const quizzesRes = await axios.get(`/api/quizzes/course/${id}`);
        setQuizzes(Array.isArray(quizzesRes.data) ? quizzesRes.data : []);
    };

    const refreshCertificates = async () => {
        const certificatesRes = await axios.get(`/api/courses/${id}/certificates`);
        setCourseCertificates(Array.isArray(certificatesRes.data) ? certificatesRes.data : []);
    };

    const refreshManageData = async () => {
        const [subRes, commentsRes, studentsRes, analyticsRes, certificatesRes] = await Promise.all([
            axios.get(`/api/courses/${id}/submissions`),
            axios.get(`/api/courses/${id}/comments`),
            axios.get(`/api/courses/${id}/students`),
            axios.get(`/api/courses/${id}/analytics`),
            axios.get(`/api/courses/${id}/certificates`)
        ]);
        setSubmissions(Array.isArray(subRes.data) ? subRes.data : []);
        setComments(Array.isArray(commentsRes.data) ? commentsRes.data : []);
        setCourseStudents(Array.isArray(studentsRes.data) ? studentsRes.data : []);
        setAnalytics(analyticsRes.data);
        setCourseCertificates(Array.isArray(certificatesRes.data) ? certificatesRes.data : []);
    };

    const handleCreateAssignment = async (formData) => {
        await axios.post(`/api/courses/${id}/assignments`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        await refreshAssignments();
        await refreshAnalytics();
        setIsAssignmentModalOpen(false);
        toast.success('Завдання додано!');
    };

    const handleUpdateAssignment = async (formData) => {
        if (!editingAssignment) return;
        await axios.put(`/api/assignments/${editingAssignment.id}`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        await refreshAssignments();
        await refreshAnalytics();
        setEditingAssignment(null);
        toast.success('Завдання успішно оновлено!');
    };

    const confirmDeleteAssignment = (assignment) => {
        setConfirmDialog({
            title: 'Видалити завдання?',
            message: `Завдання «${assignment.title}» буде видалено разом із роботами студентів, оцінками та коментарями. Цю дію неможливо скасувати.`,
            action: async () => {
                await axios.delete(`/api/assignments/${assignment.id}`);
                await refreshManageData();
                toast.success('Завдання видалено');
            }
        });
    };

    const handleCreateQuiz = async (quizData) => {
        await axios.post(`/api/quizzes/course/${id}`, quizData);
        await refreshQuizzes();
        await refreshAnalytics();
        setIsQuizModalOpen(false);
        toast.success('Тест створено!');
    };

    const openEditQuiz = async (quiz) => {
        try {
            const quizRes = await axios.get(`/api/quizzes/${quiz.id}`);
            setEditingQuiz(quizRes.data);
        } catch (quizErr) {
            console.error(quizErr);
            toast.error(quizErr.response?.data?.error || 'Не вдалося завантажити тест для редагування');
        }
    };

    const handleUpdateQuiz = async (quizData) => {
        if (!editingQuiz) return;
        await axios.put(`/api/quizzes/${editingQuiz.id}`, quizData);
        await refreshQuizzes();
        await refreshAnalytics();
        setEditingQuiz(null);
        toast.success('Тест успішно оновлено!');
    };

    const confirmDeleteQuiz = (quiz) => {
        setConfirmDialog({
            title: 'Видалити тест?',
            message: `Тест «${quiz.title}» буде видалено разом із питаннями та результатами студентів. Цю дію неможливо скасувати.`,
            action: async () => {
                await axios.delete(`/api/quizzes/${quiz.id}`);
                await refreshManageData();
                toast.success('Тест видалено');
            }
        });
    };

    const handleUpdateCourse = async ({ title, description }) => {
        const res = await axios.put(`/api/courses/${course.id}`, { title, description });
        setCourse(prev => ({ ...prev, ...res.data.course }));
        setCourseModalOpen(false);
        toast.success('Курс успішно оновлено!');
    };

    const confirmDeleteCourse = () => {
        setConfirmDialog({
            title: 'Видалити курс?',
            message: `Курс «${course.title}» буде видалено разом із завданнями, тестами, роботами студентів і сертифікатами. Цю дію неможливо скасувати.`,
            action: async () => {
                await axios.delete(`/api/courses/${course.id}`);
                toast.success('Курс успішно видалено');
                navigate('/dashboard');
            }
        });
    };

    const handleDownloadCertificate = async () => {
        if (isDownloadingCertificate) return;
        setIsDownloadingCertificate(true);
        const loadingToast = toast.loading('Генеруємо сертифікат...');
        try {
            const response = await axios.get(`/api/courses/${course.id}/certificate`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            const safeTitle = String(course.title || 'курс')
                .replace(/[\\/:*?"<>|]+/g, '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80) || 'курс';
            link.href = url;
            link.setAttribute('download', `Сертифікат_${safeTitle}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
            const certificatesRes = await axios.get('/api/users/my-certificates');
            setMyCertificates(Array.isArray(certificatesRes.data) ? certificatesRes.data : []);
            toast.success('Сертифікат завантажено!', { id: loadingToast });
        } catch (downloadError) {
            console.error(downloadError);
            toast.error(downloadError.response?.data?.error || 'Помилка генерації сертифіката', { id: loadingToast });
        } finally {
            setIsDownloadingCertificate(false);
        }
    };

    const handleStudentSubmit = async (e, assignmentId) => {
        e.preventDefault();
        if (submittingAssignmentId === assignmentId) return;
        const file = selectedFiles[assignmentId];
        if (!file) return toast.error('Оберіть файл!');
        const form = e.currentTarget;

        setSubmittingAssignmentId(assignmentId);
        try {
            const formData = new FormData();
            formData.append('file', file);

            const promise = axios.post(`/api/assignments/${assignmentId}/submit`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            toast.promise(promise, {
                loading: 'Завантаження у хмару...',
                success: 'Роботу успішно здано! Очікуйте перевірки.',
                error: (err) => err.response?.data?.error || 'Помилка завантаження'
            });

            await promise;

            setSelectedFiles(prev => {
                const newState = { ...prev };
                delete newState[assignmentId];
                return newState;
            });
            form.reset();

            const subRes = await axios.get('/api/users/my-submissions', { params: { courseId: id } });
            setSubmissions(Array.isArray(subRes.data) ? subRes.data : []);
        } catch (submitErr) {
            console.error(submitErr);
        } finally {
            setSubmittingAssignmentId(null);
        }
    };

    const handleGradeSubmit = async (e, assignmentId, studentId) => {
        e.preventDefault();
        const key = `${assignmentId}-${studentId}`;
        if (gradingKey) return;
        const scoreVal = e.target.elements.scoreInput.value;
        const feedbackVal = e.target.elements.feedbackInput.value;

        setGradingKey(key);
        try {
            await axios.post(`/api/assignments/${assignmentId}/grade`, {
                student_id: studentId, score: Number(scoreVal), feedback: feedbackVal
            });
            toast.success('Оцінку виставлено!');
            const subRes = await axios.get(`/api/courses/${id}/submissions`);
            setSubmissions(subRes.data);
            await refreshAnalytics();
            e.target.reset(); 
        } catch (gradeErr) {
            console.error(gradeErr);
            toast.error(gradeErr.response?.data?.error || 'Помилка при виставленні оцінки');
        } finally {
            setGradingKey(null);
        }
    };

    const handleGradeUpdate = async (e, sub) => {
        e.preventDefault();
        if (!editingGrade || gradingKey) return;
        const key = `${sub.assignment_id}-${sub.student_id}`;
        setGradingKey(key);
        try {
            await axios.put(`/api/assignments/${sub.assignment_id}/grade`, {
                student_id: sub.student_id,
                score: Number(editingGrade.score),
                feedback: editingGrade.feedback
            });
            toast.success('Оцінку успішно оновлено!');
            setEditingGrade(null);
            const subRes = await axios.get(`/api/courses/${id}/submissions`);
            setSubmissions(Array.isArray(subRes.data) ? subRes.data : []);
            await refreshAnalytics();
        } catch (gradeErr) {
            console.error(gradeErr);
            toast.error(gradeErr.response?.data?.error || 'Помилка при оновленні оцінки');
        } finally {
            setGradingKey(null);
        }
    };

    const toggleGradeHistory = async (sub) => {
        const key = `${sub.assignment_id}-${sub.student_id}`;
        if (historyOpenKey === key) {
            setHistoryOpenKey(null);
            return;
        }
        setHistoryOpenKey(key);
        setHistoryLoading(true);
        try {
            const historyRes = await axios.get(`/api/assignments/${sub.assignment_id}/grade-history`);
            setHistoryRows(Array.isArray(historyRes.data) ? historyRes.data : []);
        } catch (historyErr) {
            console.error(historyErr);
            setHistoryRows([]);
            toast.error(historyErr.response?.data?.error || 'Не вдалося завантажити історію оцінок');
        } finally {
            setHistoryLoading(false);
        }
    };

    const confirmRevokeStudent = (student) => {
        setConfirmDialog({
            title: 'Відрахувати студента?',
            message: `Студента ${student.name} буде відраховано з курсу. Його роботи, оцінки й результати тестів буде видалено, а активний сертифікат (за наявності) — анульовано.`,
            action: async () => {
                const res = await axios.delete(`/api/courses/${id}/students/${student.id}`);
                const revoked = res.data?.revoked_certificates?.length > 0;
                toast.success(revoked
                    ? 'Студента відраховано, сертифікат анульовано.'
                    : 'Студента відраховано з курсу.');
                await refreshManageData();
            }
        });
    };

    const confirmRevokeCertificate = (certificate) => {
        setConfirmDialog({
            title: 'Анулювати сертифікат?',
            message: `Сертифікат ${certificate.certificate_code} студента ${certificate.student_name} стане недійсним під час публічної перевірки.`,
            action: async () => {
                await axios.post(`/api/courses/${id}/certificates/${certificate.id}/revoke`);
                toast.success('Сертифікат анульовано.');
                await refreshCertificates();
            }
        });
    };

    const confirmReissueCertificate = (certificate) => {
        setConfirmDialog({
            title: 'Перевипустити сертифікат?',
            message: `Буде створено новий сертифікат із новим кодом для ${certificate.student_name}, а попередній залишиться в реєстрі як анульований.`,
            action: async () => {
                await axios.post(`/api/courses/${id}/certificates/${certificate.id}/reissue`);
                toast.success('Сертифікат перевипущено.');
                await refreshCertificates();
            }
        });
    };

    const handleCommentSubmit = async (assignmentId, text) => {
        const commentRes = await axios.post(`/api/assignments/${assignmentId}/comments`, { text: text });
        const newComment = commentRes.data?.comment ?? commentRes.data;
        if (newComment) {
            setComments(prev => [...prev, newComment]);
        }
    };

    if (error) {
        return (
            <div role="alert" className="max-w-lg mx-auto mt-16 p-6 rounded-3xl border border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-950/20 text-center">
                <p className="p-2 text-red-600 dark:text-red-400 font-medium">{error}</p>
                <button type="button" onClick={() => window.location.reload()} className="ui-button-secondary mt-2">Спробувати ще раз</button>
            </div>
        );
    }
    if (!course || !user) return <div role="status" aria-label="Завантаження курсу" className="flex justify-center items-center h-96"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600"></div></div>;

    const canManage = user.role === 'admin' || (user.role === 'teacher' && course.teacher_id === user.id);
    const courseTabs = canManage ? ['content', 'submissions', 'students', 'certificates'] : ['content'];
    const handleTabKeyDown = (event) => {
        let nextIndex = null;
        const currentIndex = courseTabs.indexOf(activeTab);
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            nextIndex = (currentIndex + 1) % courseTabs.length;
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            nextIndex = (currentIndex - 1 + courseTabs.length) % courseTabs.length;
        } else if (event.key === 'Home') {
            nextIndex = 0;
        } else if (event.key === 'End') {
            nextIndex = courseTabs.length - 1;
        }
        if (nextIndex === null) return;
        event.preventDefault();
        const nextTab = courseTabs[nextIndex];
        setActiveTab(nextTab);
        window.requestAnimationFrame(() => document.getElementById(`course-tab-${nextTab}`)?.focus());
    };
    const canComment = canManage || (user.role === 'student' && isEnrolled);
    const progressPercentage = user.role === 'student' && isEnrolled && courseProgress
        ? Math.min(100, Math.max(0, Number(courseProgress.progress_percentage) || 0))
        : 0;
    const isCourseComplete = Boolean(courseProgress?.is_complete);
    const myCourseCertificate = myCertificates.find(c => Number(c.course_id) === Number(course.id)) || null;

    return (
        <div className="pb-12 mt-2">
            
            <div className="page-banner p-7 sm:p-10 mb-8">
                <div className="absolute top-0 right-0 w-150 h-150 bg-blue-500/5 dark:bg-blue-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/4 pointer-events-none"></div>
                
                <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-end gap-8">
                    <div className="max-w-2xl w-full">
                        <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400 mb-6 hover:gap-3 transition-all">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
                            НАЗАД ДО ПАНЕЛІ
                        </Link>
                        <h1 className="mb-4 break-words">{course.title}</h1>
                        <div className="prose prose-lg dark:prose-invert text-zinc-500 dark:text-zinc-400 max-w-none line-clamp-2 break-words overflow-hidden" dangerouslySetInnerHTML={{ __html: sanitizeHtml(course.description) }}></div>
                    </div>

                    {canManage && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => setCourseModalOpen(true)}
                                className="ui-button-secondary"
                            >
                                Редагувати курс
                            </button>
                            <button
                                type="button"
                                onClick={confirmDeleteCourse}
                                className="px-5 py-2.5 text-sm font-bold rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                            >
                                Видалити курс
                            </button>
                        </div>
                    )}

                    {user.role === 'student' && isEnrolled && (
                        <div className="w-full md:w-72 bg-zinc-50 dark:bg-zinc-800/40 p-6 rounded-3xl border border-zinc-100 dark:border-zinc-700/50 backdrop-blur-sm shrink-0 flex flex-col justify-center">
                            <div className="flex justify-between items-end mb-3">
                                <span className="text-xs font-black text-zinc-400 uppercase tracking-widest">Прогрес</span>
                                <span className="text-xl font-black text-blue-600 dark:text-blue-400">{progressPercentage}%</span>
                            </div>
                            <div className="w-full bg-zinc-200 dark:bg-zinc-700 h-2 rounded-full overflow-hidden mb-4" role="progressbar" aria-label="Прогрес проходження курсу" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercentage}>
                                <div className="bg-blue-600 h-2 rounded-full transition-all duration-1000" style={{ width: `${progressPercentage}%` }}></div>
                            </div>
                            
                            {isCourseComplete && (
                                <>
                                    {(!myCourseCertificate || myCourseCertificate.status === 'active') && (
                                        <button
                                            type="button"
                                            onClick={handleDownloadCertificate}
                                            disabled={isDownloadingCertificate}
                                            className="w-full py-3 bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-sm font-black rounded-xl shadow-lg shadow-blue-500/25 transition-all transform hover:-translate-y-0.5 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed disabled:transform-none"
                                        >
                                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"></path></svg>
                                            {isDownloadingCertificate ? 'ГЕНЕРУЄМО...' : 'ОТРИМАТИ СЕРТИФІКАТ'}
                                        </button>
                                    )}
                                    {myCourseCertificate && myCourseCertificate.status === 'active' && (
                                        <div className="mt-3 text-center">
                                            <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">Код сертифіката</p>
                                            <Link
                                                to={`/verify-certificate/${myCourseCertificate.certificate_code}`}
                                                className="text-xs font-black text-blue-600 dark:text-blue-400 hover:underline break-all"
                                            >
                                                {myCourseCertificate.certificate_code}
                                            </Link>
                                        </div>
                                    )}
                                    {myCourseCertificate && myCourseCertificate.status === 'revoked' && (
                                        <p className="mt-3 text-xs text-center font-semibold text-red-600 dark:text-red-400">
                                            Сертифікат анульовано. Зверніться до викладача щодо перевипуску.
                                        </p>
                                    )}
                                    {!myCourseCertificate && (
                                        <p className="mt-3 text-[11px] text-center text-zinc-500 font-medium">
                                            Код сертифіката з'явиться тут після першого завантаження.
                                        </p>
                                    )}
                                    <Link to="/certificates" className="mt-2 text-xs font-bold text-center text-zinc-500 hover:text-blue-600 transition-colors">
                                        Усі мої сертифікати
                                    </Link>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {canManage && analytics && (
                <section aria-label="Аналітика курсу" className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
                    <div className="page-surface p-5">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-1">Студентів на курсі</p>
                        <p className="text-2xl font-black text-zinc-900 dark:text-white">{Number(analytics.enrolledStudents) || 0}</p>
                    </div>
                    <div className="page-surface p-5">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-1">Робіт на перевірці</p>
                        <p className="text-2xl font-black text-amber-600 dark:text-amber-400">{Number(analytics.pendingReviews) || 0}</p>
                    </div>
                    <div className="page-surface p-5">
                        <div className="flex justify-between items-end mb-2">
                            <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Прогрес групи</p>
                            <span className="text-2xl font-black text-blue-600 dark:text-blue-400">{Number(analytics.cohortProgress) || 0}%</span>
                        </div>
                        <div className="w-full bg-zinc-200 dark:bg-zinc-700 h-2 rounded-full overflow-hidden" role="progressbar" aria-label="Середній прогрес групи" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, Number(analytics.cohortProgress) || 0))}>
                            <div
                                className="bg-blue-600 h-2 rounded-full transition-all duration-700"
                                style={{ width: `${Math.min(100, Math.max(0, Number(analytics.cohortProgress) || 0))}%` }}
                            ></div>
                        </div>
                    </div>
                </section>
            )}

            <div className="segmented-control mb-8" role="tablist" aria-label="Розділи курсу" onKeyDown={handleTabKeyDown}>
                <button
                    type="button"
                    id="course-tab-content"
                    onClick={() => setActiveTab('content')}
                    data-active={activeTab === 'content'}
                    role="tab"
                    aria-selected={activeTab === 'content'}
                    aria-controls="course-panel-content"
                    tabIndex={activeTab === 'content' ? 0 : -1}
                >
                    Навчання
                </button>
                {canManage && (
                    <button
                        type="button"
                        id="course-tab-submissions"
                        onClick={() => setActiveTab('submissions')}
                        data-active={activeTab === 'submissions'}
                        role="tab"
                        aria-selected={activeTab === 'submissions'}
                        aria-controls="course-panel-submissions"
                        tabIndex={activeTab === 'submissions' ? 0 : -1}
                    >
                        Перевірка робіт
                        {analytics?.pendingReviews > 0 && <span className="ml-2 bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full">{analytics.pendingReviews}</span>}
                    </button>
                )}
                {canManage && (
                    <button
                        type="button"
                        id="course-tab-students"
                        onClick={() => setActiveTab('students')}
                        data-active={activeTab === 'students'}
                        role="tab"
                        aria-selected={activeTab === 'students'}
                        aria-controls="course-panel-students"
                        tabIndex={activeTab === 'students' ? 0 : -1}
                    >
                        Учасники {courseStudents.length > 0 && <span className="ml-1">({courseStudents.length})</span>}
                    </button>
                )}
                {canManage && (
                    <button
                        type="button"
                        id="course-tab-certificates"
                        onClick={() => setActiveTab('certificates')}
                        data-active={activeTab === 'certificates'}
                        role="tab"
                        aria-selected={activeTab === 'certificates'}
                        aria-controls="course-panel-certificates"
                        tabIndex={activeTab === 'certificates' ? 0 : -1}
                    >
                        Сертифікати {courseCertificates.length > 0 && <span className="ml-1">({courseCertificates.length})</span>}
                    </button>
                )}
            </div>

            <div className="space-y-12">
                {activeTab === 'content' && (
                    <div id="course-panel-content" role="tabpanel" aria-labelledby="course-tab-content" tabIndex={0} className="grid grid-cols-1 gap-12">
                        {user.role === 'student' && !isEnrolled && (
                            <div className="page-surface p-6 border border-blue-100 dark:border-blue-500/20 bg-blue-50/50 dark:bg-blue-500/5 text-sm font-medium text-blue-700 dark:text-blue-300">
                                Ви ще не зараховані на цей курс. Щоб здавати роботи, проходити тести й отримати сертифікат, запишіться на курс на панелі навчання.
                            </div>
                        )}
                        <section>
                            <div className="flex justify-between items-center mb-6">
                                <h2 className="text-2xl font-black text-zinc-900 dark:text-white tracking-tight">Тести</h2>
                                {canManage && (
                                    <button type="button" onClick={() => setIsQuizModalOpen(true)} aria-label="Створити новий тест" className="p-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-500/20">
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"></path></svg>
                                    </button>
                                )}
                            </div>
                            {quizzes.length === 0 && (
                                <p className="text-zinc-500 dark:text-zinc-400 text-sm font-medium">Тестів ще немає.</p>
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {quizzes.map(quiz => {
                                    const myResult = myQuizResultsMap[quiz.id];
                                    return (
                                        <div key={quiz.id} className="page-surface p-6 flex justify-between items-center gap-4 group">
                                            <div className="min-w-0">
                                                <h3 className="font-bold text-zinc-900 dark:text-white mb-1 break-words">{quiz.title}</h3>
                                                <p className="text-xs text-zinc-500 font-medium uppercase tracking-wider">Тест • {formatDate(quiz.created_at, {}, '—')}</p>
                                            </div>
                                            {user.role === 'student' ? (
                                                myResult ? (
                                                    <div className="text-right shrink-0">
                                                        <span className="text-lg font-black text-green-600 dark:text-green-400">{myResult.score}%</span>
                                                        <p className="text-[10px] font-bold text-zinc-400">ПРОЙДЕНО</p>
                                                    </div>
                                                ) : isEnrolled ? (
                                                    <Link to={`/quiz/${quiz.id}`} className="shrink-0 px-5 py-2 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-black rounded-xl hover:scale-105 transition-all shadow-md">ПРОЙТИ</Link>
                                                ) : (
                                                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 text-right shrink-0">Після зарахування</span>
                                                )
                                            ) : canManage ? (
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button type="button" onClick={() => setSelectedQuizForResults(quiz)} title="Результати тесту" aria-label={`Результати тесту ${quiz.title}`} className="p-2 text-zinc-400 hover:text-blue-500 transition-colors"><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"></path></svg></button>
                                                    <button type="button" onClick={() => openEditQuiz(quiz)} title="Редагувати тест" aria-label={`Редагувати тест ${quiz.title}`} className="p-2 text-zinc-400 hover:text-blue-500 transition-colors"><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg></button>
                                                    <button type="button" onClick={() => confirmDeleteQuiz(quiz)} title="Видалити тест" aria-label={`Видалити тест ${quiz.title}`} className="p-2 text-zinc-400 hover:text-red-500 transition-colors"><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button>
                                                </div>
                                            ) : null}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        <section>
                            <div className="flex justify-between items-center mb-6">
                                <h2 className="text-2xl font-black text-zinc-900 dark:text-white tracking-tight">Завдання та лекції</h2>
                                {canManage && (
                                    <button type="button" onClick={() => setIsAssignmentModalOpen(true)} aria-label="Створити нове завдання" className="p-2 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 rounded-xl hover:opacity-80 transition-all shadow-lg">
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"></path></svg>
                                    </button>
                                )}
                            </div>
                            {assignments.length === 0 && (
                                <p className="text-zinc-500 dark:text-zinc-400 text-sm font-medium">Завдань ще немає.</p>
                            )}
                            <div className="space-y-6">
                                {assignments.map(assignment => {
                                    const mySub = submissionsMap[assignment.id]?.find(s => s.student_id === user.id);
                                    const deadlineInfo = getDeadlineInfo(assignment.due_date);
                                    const isOverdue = deadlineInfo.isOverdue;
                                    const deadlineLabel = deadlineInfo.hasDeadline
                                        ? `Дедлайн: ${formatDateOnly(assignment.due_date)}`
                                        : 'Без дедлайну';
                                    const deadlineClass = !deadlineInfo.hasDeadline
                                        ? 'bg-zinc-50 dark:bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-500/20'
                                        : isOverdue
                                            ? 'bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border-red-100 dark:border-red-500/20'
                                            : deadlineInfo.daysLeft <= 3
                                                ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-100 dark:border-amber-500/20'
                                                : 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-100 dark:border-blue-500/20';
                                    const selectedFile = selectedFiles[assignment.id];

                                    return (
                                        <div key={assignment.id} className="page-surface overflow-hidden w-full">
                                            <div className="p-6 sm:p-8">
                                                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-4">
                                                    <h3 className="text-xl font-bold text-zinc-900 dark:text-white break-words min-w-0">{assignment.title}</h3>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        {canManage && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingAssignment(assignment)}
                                                                    title="Редагувати завдання"
                                                                    aria-label={`Редагувати завдання ${assignment.title}`}
                                                                    className="p-2 text-zinc-400 hover:text-blue-500 transition-colors rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                                                >
                                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => confirmDeleteAssignment(assignment)}
                                                                    title="Видалити завдання"
                                                                    aria-label={`Видалити завдання ${assignment.title}`}
                                                                    className="p-2 text-zinc-400 hover:text-red-500 transition-colors rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                                                >
                                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                                                                </button>
                                                            </>
                                                        )}
                                                        <span className={`px-3 py-1 text-[10px] font-black rounded-lg border uppercase tracking-widest ${deadlineClass}`}>
                                                            {deadlineLabel}
                                                        </span>
                                                    </div>
                                                </div>
                                                
                                                <div className="prose dark:prose-invert max-w-none text-zinc-500 dark:text-zinc-400 mb-8 break-words overflow-hidden w-full" dangerouslySetInnerHTML={{ __html: sanitizeHtml(assignment.description) }}></div>
                                                
                                                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                                                    {assignment.file_url && <a href={getApiAssetUrl(assignment.file_url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 hover:text-blue-700 bg-blue-50 dark:bg-blue-500/10 px-4 py-2 rounded-xl transition-colors"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg> Завантажити матеріали</a>}
                                                </div>

                                                {user.role === 'student' && isEnrolled && (
                                                    <div className="mt-6 p-6 bg-zinc-50 dark:bg-zinc-800/40 rounded-3xl border border-zinc-100 dark:border-zinc-700/50">
                                                        <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
                                                            <div className="flex items-center gap-3">
                                                                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${mySub ? 'bg-green-100 text-green-600 dark:bg-green-500/20 dark:text-green-400' : 'bg-zinc-200 text-zinc-400 dark:bg-zinc-700 dark:text-zinc-500'}`}>
                                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"></path></svg>
                                                                </div>
                                                                <div>
                                                                    <p className="text-sm font-bold text-zinc-900 dark:text-white">{mySub ? 'Роботу здано' : 'Роботу не здано'}</p>
                                                                    {mySub?.score !== null && mySub?.score !== undefined ? (
                                                                        <p className="text-xs font-bold text-green-600 dark:text-green-400">Оцінка: {mySub.score}/100</p>
                                                                    ) : mySub ? (
                                                                        <p className="text-xs font-bold text-amber-600 dark:text-amber-400">Очікує перевірки викладачем</p>
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                            
                                                            <form onSubmit={(e) => handleStudentSubmit(e, assignment.id)} className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto mt-4 sm:mt-0">
                                                                <input 
                                                                    type="file" 
                                                                    id={`studentFile-${assignment.id}`} 
                                                                    className="peer sr-only"
                                                                    disabled={submittingAssignmentId === assignment.id}
                                                                    onChange={(e) => {
                                                                        if(e.target.files[0]) {
                                                                            setSelectedFiles(prev => ({...prev, [assignment.id]: e.target.files[0]}));
                                                                        }
                                                                    }} 
                                                                />
                                                                
                                                                <label 
                                                                    htmlFor={`studentFile-${assignment.id}`} 
                                                                    className={`cursor-pointer px-4 py-2 border text-xs font-bold rounded-xl transition-all truncate max-w-50 text-center peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 peer-focus-visible:ring-offset-2 dark:peer-focus-visible:ring-offset-zinc-900 ${
                                                                        selectedFile 
                                                                        ? 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-500/10 dark:border-blue-500/30 dark:text-blue-400' 
                                                                        : 'bg-white dark:bg-zinc-700 border-zinc-200 dark:border-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-600 text-zinc-700 dark:text-zinc-300'
                                                                    }`}
                                                                    title={selectedFile ? selectedFile.name : 'Обрати файл'}
                                                                >
                                                                    {selectedFile ? selectedFile.name : 'ОБРАТИ ФАЙЛ'}
                                                                </label>
                                                                
                                                                <button 
                                                                    type="submit" 
                                                                    disabled={!selectedFile || submittingAssignmentId === assignment.id}
                                                                    className="px-4 py-2 bg-blue-600 text-white text-xs font-black rounded-xl hover:bg-blue-500 shadow-md shadow-blue-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                                                >
                                                                    {submittingAssignmentId === assignment.id ? 'НАДСИЛАЄМО...' : 'ВІДПРАВИТИ'}
                                                                </button>
                                                            </form>

                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                            {canComment && (
                                                <CommentSection assignmentId={assignment.id} comments={commentsMap[assignment.id] || []} currentUser={user} isOpen={openComments.includes(assignment.id)} onToggle={toggleComments} onCommentSubmit={handleCommentSubmit} />
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    </div>
                )}

                {activeTab === 'submissions' && canManage && (
                    <div id="course-panel-submissions" role="tabpanel" aria-labelledby="course-tab-submissions" tabIndex={0} className="space-y-6">
                        <h2 className="text-2xl font-black text-zinc-900 dark:text-white tracking-tight">Роботи студентів</h2>
                        {submissions.length === 0 ? (
                            <div className="text-center py-20 bg-white dark:bg-zinc-900 rounded-[2.5rem] border border-zinc-100 dark:border-zinc-800 text-zinc-400 font-medium shadow-xl shadow-zinc-200/50 dark:shadow-none">Зданих робіт поки немає.</div>
                        ) : (
                            <div className="grid grid-cols-1 gap-4">
                                {submissions.map(sub => {
                                    const gradeKey = `${sub.assignment_id}-${sub.student_id}`;
                                    const isEditingThisGrade = editingGrade
                                        && editingGrade.assignmentId === sub.assignment_id
                                        && editingGrade.studentId === sub.student_id;
                                    const studentHistory = historyRows.filter(row => Number(row.student_id) === Number(sub.student_id));
                                    const isHistoryOpen = historyOpenKey === gradeKey;
                                    return (
                                    <div key={gradeKey} className="page-surface p-6 space-y-4">
                                        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
                                            <div className="flex items-center gap-4 min-w-0">
                                                <div className="w-12 h-12 rounded-full bg-blue-600 flex items-center justify-center text-white font-black text-lg shadow-md shadow-blue-500/20 shrink-0" aria-hidden="true">{(sub.student_name || 'С').charAt(0).toUpperCase()}</div>
                                                <div className="min-w-0">
                                                    <h3 className="font-bold text-zinc-900 dark:text-white break-words">{sub.student_name || 'Студент'}</h3>
                                                    {sub.assignment_title && (
                                                        <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 break-words">{sub.assignment_title}</p>
                                                    )}
                                                    <div className="flex flex-wrap items-center gap-3 mt-1">
                                                        <a href={getApiAssetUrl(sub.file_url)} target="_blank" rel="noreferrer" className="text-xs font-bold text-blue-500 hover:text-blue-400 transition-colors">ЗАВАНТАЖИТИ ФАЙЛ</a>
                                                        {sub.submitted_at && (
                                                            <span className="text-xs font-medium text-zinc-400">{formatDateTime(sub.submitted_at, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }, '—')}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                            {sub.score !== null ? (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <div className="px-6 py-2 bg-green-50 dark:bg-green-500/10 border border-green-100 dark:border-green-500/20 rounded-2xl text-green-600 dark:text-green-400 font-black text-sm">ОЦІНЕНО: {sub.score}/100</div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditingGrade(isEditingThisGrade ? null : {
                                                            assignmentId: sub.assignment_id,
                                                            studentId: sub.student_id,
                                                            score: sub.score,
                                                            feedback: sub.feedback || ''
                                                        })}
                                                        className="px-4 py-2 text-xs font-bold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                                                    >
                                                        {isEditingThisGrade ? 'Скасувати' : 'Змінити оцінку'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleGradeHistory(sub)}
                                                        className="px-4 py-2 text-xs font-bold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                                                    >
                                                        {isHistoryOpen ? 'Приховати історію' : 'Історія'}
                                                    </button>
                                                </div>
                                            ) : (
                                                <form onSubmit={(e) => handleGradeSubmit(e, sub.assignment_id, sub.student_id)} className="flex flex-col sm:flex-row items-center gap-2 w-full lg:w-auto">
                                                    <input type="number" name="scoreInput" aria-label={`Бал для ${sub.student_name || 'студента'}`} placeholder="Бал" min="0" max="100" disabled={gradingKey === `${sub.assignment_id}-${sub.student_id}`} className="w-full sm:w-20 px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-bold text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60" required />
                                                    <input type="text" name="feedbackInput" aria-label={`Відгук для ${sub.student_name || 'студента'}`} placeholder="Відгук..." disabled={gradingKey === `${sub.assignment_id}-${sub.student_id}`} className="w-full flex-1 lg:w-64 px-4 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60" />
                                                    <button type="submit" disabled={Boolean(gradingKey)} className="w-full sm:w-auto px-6 py-2 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-black rounded-xl hover:opacity-80 transition-all shadow-sm disabled:opacity-60 disabled:cursor-not-allowed">{gradingKey === `${sub.assignment_id}-${sub.student_id}` ? 'ЗБЕРІГАЄМО...' : 'ОЦІНИТИ'}</button>
                                                </form>
                                            )}
                                        </div>

                                        {sub.score !== null && sub.feedback && !isEditingThisGrade && (
                                            <p className="text-sm text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl px-4 py-3 border border-zinc-100 dark:border-zinc-700/50">
                                                <span className="font-bold text-zinc-500 dark:text-zinc-400">Відгук: </span>
                                                {sub.feedback}
                                            </p>
                                        )}

                                        {isEditingThisGrade && (
                                            <form onSubmit={(e) => handleGradeUpdate(e, sub)} className="flex flex-col sm:flex-row items-end gap-3 p-4 rounded-2xl bg-blue-50/50 dark:bg-blue-500/5 border border-blue-100 dark:border-blue-500/20">
                                                <div>
                                                    <label htmlFor={`edit-grade-score-${gradeKey}`} className="block text-xs font-bold text-zinc-600 dark:text-zinc-300 mb-1">Новий бал (0–100)</label>
                                                    <input
                                                        id={`edit-grade-score-${gradeKey}`}
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        value={editingGrade.score}
                                                        onChange={(e) => setEditingGrade(prev => ({ ...prev, score: e.target.value }))}
                                                        required
                                                        className="w-full sm:w-24 px-3 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-bold text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                    />
                                                </div>
                                                <div className="flex-1 w-full">
                                                    <label htmlFor={`edit-grade-feedback-${gradeKey}`} className="block text-xs font-bold text-zinc-600 dark:text-zinc-300 mb-1">Відгук</label>
                                                    <input
                                                        id={`edit-grade-feedback-${gradeKey}`}
                                                        type="text"
                                                        value={editingGrade.feedback}
                                                        onChange={(e) => setEditingGrade(prev => ({ ...prev, feedback: e.target.value }))}
                                                        placeholder="Коментар до оцінки"
                                                        className="w-full px-4 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                    />
                                                </div>
                                                <button type="submit" disabled={Boolean(gradingKey)} className="w-full sm:w-auto px-6 py-2 bg-blue-600 text-white text-xs font-black rounded-xl hover:bg-blue-700 transition-all shadow-sm disabled:opacity-60 disabled:cursor-not-allowed">
                                                    {gradingKey === gradeKey ? 'ЗБЕРІГАЄМО...' : 'ЗБЕРЕГТИ'}
                                                </button>
                                            </form>
                                        )}

                                        {isHistoryOpen && (
                                            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 overflow-hidden">
                                                {historyLoading ? (
                                                    <p role="status" className="px-4 py-3 text-sm text-zinc-500">Завантаження історії...</p>
                                                ) : studentHistory.length === 0 ? (
                                                    <p className="px-4 py-3 text-sm text-zinc-500">Оцінка ще не змінювалася.</p>
                                                ) : (
                                                    <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                                                        {studentHistory.map(row => (
                                                            <li key={row.id} className="px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                                                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                                                                    {row.old_score}/100 → {row.new_score}/100
                                                                </span>
                                                                <span className="text-xs text-zinc-500">
                                                                    {row.changed_by_name || 'Система'} · {formatDateTime(row.changed_at, {}, '—')}
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'students' && canManage && (
                    <div id="course-panel-students" role="tabpanel" aria-labelledby="course-tab-students" tabIndex={0} className="page-surface p-8">
                        <h2 className="text-2xl font-black text-zinc-900 dark:text-white tracking-tight mb-8">Студенти курсу</h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {courseStudents.length > 0 ? (
                                courseStudents.map(s => (
                                    <div key={s.id} className="flex items-center justify-between gap-4 p-4 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors border border-transparent hover:border-zinc-100 dark:hover:border-zinc-700/50">
                                        <div className="flex items-center gap-4 overflow-hidden">
                                            <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-500/15 flex items-center justify-center font-bold text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true">
                                                {(s.name || '?').charAt(0).toUpperCase()}
                                            </div>
                                            <div className="overflow-hidden">
                                                <span className="block font-bold text-zinc-900 dark:text-zinc-200 truncate" title={s.name || 'Студент'}>{s.name || 'Студент'}</span>
                                                {(user.role === 'teacher' || user.role === 'admin') && <span className="text-xs text-zinc-500 truncate block">{s.email}</span>}
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => confirmRevokeStudent(s)}
                                            title="Відрахувати студента"
                                            aria-label={`Відрахувати студента ${s.name || ''}`}
                                            className="shrink-0 p-2 text-zinc-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10"
                                        >
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6"></path></svg>
                                        </button>
                                    </div>
                                ))
                            ) : (
                                <p className="text-zinc-500 text-sm font-medium">Ще ніхто не записався на цей курс.</p>
                            )}
                        </div>
                    </div>
                )}

                {activeTab === 'certificates' && canManage && (
                    <div id="course-panel-certificates" role="tabpanel" aria-labelledby="course-tab-certificates" tabIndex={0} className="page-surface p-8">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                            <div>
                                <h2 className="text-2xl font-black text-zinc-900 dark:text-white tracking-tight">Реєстр сертифікатів</h2>
                                <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Сертифікати створюються, коли студент завершує курс і завантажує сертифікат. Тут можна анулювати або перевипустити їх.</p>
                            </div>
                        </div>
                        {courseCertificates.length === 0 ? (
                            <p className="text-zinc-500 text-sm font-medium">Сертифікатів за цим курсом ще немає.</p>
                        ) : (
                            <div className="grid grid-cols-1 gap-4">
                                {courseCertificates.map(cert => (
                                    <div key={cert.id} className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-5 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2 mb-1">
                                                <span className={`px-2 py-0.5 text-[10px] font-black uppercase tracking-widest rounded-md ${cert.status === 'active' ? 'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-400'}`}>
                                                    {cert.status === 'active' ? 'Активний' : 'Анульовано'}
                                                </span>
                                                {cert.reissued_from_id && (
                                                    <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-widest rounded-md bg-blue-100 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400">
                                                        Перевипуск
                                                    </span>
                                                )}
                                            </div>
                                            <p className="font-bold text-zinc-900 dark:text-white truncate">{cert.student_name || 'Студент'}</p>
                                            <p className="text-xs text-zinc-500 truncate">{cert.student_email}</p>
                                            <Link to={`/verify-certificate/${cert.certificate_code}`} className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline break-all">
                                                {cert.certificate_code}
                                            </Link>
                                            <p className="text-xs text-zinc-400 mt-1">
                                                Видано: {formatDate(cert.issued_at, {}, '—')}
                                                {cert.status === 'revoked' && cert.revoked_at && ` · Анульовано: ${formatDate(cert.revoked_at, {}, '—')}`}
                                            </p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                            {cert.status === 'active' && (
                                                <button
                                                    type="button"
                                                    onClick={() => confirmRevokeCertificate(cert)}
                                                    className="px-4 py-2 text-xs font-bold rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                                                >
                                                    Анулювати
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => confirmReissueCertificate(cert)}
                                                className="px-4 py-2 text-xs font-bold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                                            >
                                                Перевипустити
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {isAssignmentModalOpen && <CreateAssignmentModal isOpen={isAssignmentModalOpen} onClose={() => setIsAssignmentModalOpen(false)} onCreate={handleCreateAssignment} />}
            {editingAssignment && (
                <CreateAssignmentModal
                    key={`edit-assignment-${editingAssignment.id}`}
                    isOpen={Boolean(editingAssignment)}
                    assignment={editingAssignment}
                    onUpdate={handleUpdateAssignment}
                    onClose={() => setEditingAssignment(null)}
                />
            )}
            {isQuizModalOpen && <CreateQuizModal isOpen={isQuizModalOpen} onClose={() => setIsQuizModalOpen(false)} onCreate={handleCreateQuiz} />}
            {editingQuiz && (
                <CreateQuizModal
                    key={`edit-quiz-${editingQuiz.id}`}
                    isOpen={Boolean(editingQuiz)}
                    quiz={editingQuiz}
                    onUpdate={handleUpdateQuiz}
                    onClose={() => setEditingQuiz(null)}
                />
            )}
            <CourseFormModal
                isOpen={courseModalOpen}
                course={course}
                onClose={() => setCourseModalOpen(false)}
                onSubmit={handleUpdateCourse}
            />
            <ConfirmModal
                isOpen={Boolean(confirmDialog)}
                title={confirmDialog?.title || ''}
                message={confirmDialog?.message || ''}
                onClose={() => setConfirmDialog(null)}
                onConfirm={async () => {
                    if (confirmDialog?.action) {
                        await confirmDialog.action();
                    }
                }}
            />
            {selectedQuizForResults && <QuizResultsModal isOpen={!!selectedQuizForResults} onClose={() => setSelectedQuizForResults(null)} quiz={selectedQuizForResults} />}
        </div>
    );
}

export default CoursePage;