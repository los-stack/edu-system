'use strict';

/**
 * Єдине визначення прогресу студента в курсі:
 *   completed = оцінені завдання (submission + grade) + пройдені тести;
 *   total = усі завдання + усі тести курсу.
 * 100% виставляється лише тоді, коли виконано всі завдання й тести.
 */
function calculateProgressPercentage(completedTasks, totalTasks) {
    const total = Number(totalTasks) || 0;
    const completed = Number(completedTasks) || 0;

    if (total <= 0 || completed <= 0) {
        return 0;
    }
    if (completed >= total) {
        return 100;
    }
    return Math.min(99, Math.round((completed / total) * 100));
}

function mapProgressRow(row) {
    const totalAssignments = Number(row.total_assignments) || 0;
    const totalQuizzes = Number(row.total_quizzes) || 0;
    const completedAssignments = Number(row.completed_assignments) || 0;
    const completedQuizzes = Number(row.completed_quizzes) || 0;

    const totalTasks = totalAssignments + totalQuizzes;
    const completedTasks = completedAssignments + completedQuizzes;

    return {
        course_id: row.course_id,
        total_tasks: totalTasks,
        completed_tasks: completedTasks,
        total_assignments: totalAssignments,
        completed_assignments: completedAssignments,
        total_quizzes: totalQuizzes,
        completed_quizzes: completedQuizzes,
        progress_percentage: calculateProgressPercentage(completedTasks, totalTasks),
        is_complete: totalTasks > 0 && completedTasks >= totalTasks
    };
}

/**
 * Повертає масив прогресу по всіх зарахованих курсах студента.
 * Якщо передано courseId — один об'єкт прогресу для цього курсу або null,
 * якщо студент не зарахований.
 */
async function getStudentProgress(executor, studentId, courseId = null) {
    const params = [studentId];
    let courseFilter = '';

    if (courseId !== null && courseId !== undefined) {
        params.push(courseId);
        courseFilter = 'AND c.id = $2';
    }

    const result = await executor.query(`
        SELECT
            c.id AS course_id,
            (SELECT COUNT(*)::int FROM assignments a WHERE a.course_id = c.id) AS total_assignments,
            (SELECT COUNT(*)::int FROM quizzes q WHERE q.course_id = c.id) AS total_quizzes,
            (SELECT COUNT(DISTINCT s.assignment_id)
               FROM submissions s
               JOIN grades g ON g.assignment_id = s.assignment_id AND g.student_id = s.student_id
               JOIN assignments a ON a.id = s.assignment_id
              WHERE s.student_id = $1 AND a.course_id = c.id) AS completed_assignments,
            (SELECT COUNT(DISTINCT qr.quiz_id)
               FROM quiz_results qr
               JOIN quizzes q ON q.id = qr.quiz_id
              WHERE qr.student_id = $1 AND q.course_id = c.id) AS completed_quizzes
        FROM courses c
        JOIN enrollments e ON e.course_id = c.id AND e.student_id = $1
        WHERE TRUE ${courseFilter}
        ORDER BY c.id ASC
    `, params);

    const rows = result.rows.map(mapProgressRow);
    if (courseId !== null && courseId !== undefined) {
        return rows[0] || null;
    }
    return rows;
}

module.exports = {
    calculateProgressPercentage,
    getStudentProgress
};
