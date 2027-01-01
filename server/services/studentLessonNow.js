'use strict';
// O'quvchining hozirgi darsi — ilovadagi "Bugungi dars" bilan AYNAN bir xil qoida:
//   student-app/data/lessonContent.ts      (computeLessonLocks, lessonLockState)
//   student-app/components/v2/home/currentLesson.ts (currentLessonIndex)
// Ilovada qoida o'zgarsa, shu fayl ham yangilanadi (scripts/student-app-telegram.test.cjs tekshiradi).
const { courseLessonsFor } = require('./liveLessonPick');
const { lessonPercent } = require('./academicHub');
const RULES = require('../../js/academicRules');

// student-app/services/lessonContentPolicy.ts supportedHomeworkParts.
const supportedParts = parts => (Array.isArray(parts) ? parts : []).filter(p => p && p.kind !== 'pronunciation'
    && !/talaffuz\s*mashq|pronunciation\s*check/i.test(p.title || ''));

function unlocked(index, lesson, attended, prevPercent) {
    if (index < 1) return true;
    const required = lesson?.lock?.enabled ? (lesson.lock.requiredPercent ?? RULES.UNLOCK_PERCENT) : RULES.UNLOCK_PERCENT;
    if (index % 2 === 0) return prevPercent >= required;
    return (attended && prevPercent >= required) || prevPercent >= Math.max(RULES.LIVE_AUTO_UNLOCK, required);
}

async function load(db, studentIds) {
    const mc = (await db.query('SELECT data FROM mobile_content WHERE singleton=1')).rows[0]?.data || {};
    const progress = Object.fromEntries((await db.query('SELECT student_id,data FROM student_lesson_progress WHERE student_id=ANY($1::text[])', [studentIds])).rows
        .map(r => [r.student_id, r.data || {}]));
    const attended = Object.fromEntries((await db.query(`SELECT k AS student_id, data->k AS grades FROM json_data, UNNEST($1::text[]) AS k WHERE key='liveGrades'`, [studentIds])).rows
        .map(r => [r.student_id, new Set((Array.isArray(r.grades) ? r.grades : []).map(g => g?.lessonId))]));
    return { mc, progress, attended };
}

// row — students jadvali qatori. Natija: {id, number, isVideo, percent, words, homework, hasVideo} yoki null.
function current({ mc, progress, attended }, row) {
    const extra = row.extra_data || {};
    const { lessons } = courseLessonsFor(mc, { subject: row.subject, platformCourseId: extra.platformCourseId });
    const list = lessons.slice(0, RULES.TOTAL_LESSONS);
    if (!list.length) return null;
    const done = progress[row.id] || {}, seen = attended[row.id] || new Set();
    const info = list.map((l, i) => {
        const content = mc.lessonContents?.[l.id] || {}, parts = supportedParts(content.homeworkParts);
        return { id: String(l.id), number: i + 1, isVideo: i % 2 === 0, hasVideo: !!content.videoUrl, homework: parts.length,
            words: (content.vocabulary || []).length, percent: lessonPercent(done[l.id], i % 2 === 0, parts.length, !!content.videoUrl) };
    });
    let prev = 100, reached = -1;
    const open = info.map((x, i) => {
        const ok = unlocked(i, list[i], seen.has(list[i].id), prev);
        if (x.percent >= RULES.UNLOCK_PERCENT) reached = i;
        prev = x.percent;
        return ok;
    });
    const count = open.filter((ok, i) => ok || i <= reached).length;
    return info[Math.max(0, count - 1)];
}
module.exports = { load, current, supportedParts };
