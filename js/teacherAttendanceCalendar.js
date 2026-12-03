(function (root, factory) {
    const calendar = factory();
    if (typeof module === 'object' && module.exports) module.exports = calendar;
    else root.teacherAttendanceCalendar = calendar;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const patternOfDay = day => [1, 3, 5].includes(day) ? [1, 3, 5] : [2, 4, 6].includes(day) ? [2, 4, 6] : [7];
    const dow = date => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
    // 3-dek: jadval tarixi — students.extra_data.scheduleHistory [{ day, to }]: `to` sanasigacha (shu kun ham) eski dars kuni amal qilgan.
    // Jadval oy o'rtasida o'zgarsa, o'tgan kunlar eski jadval bo'yicha sanaladi (davomat, maosh, server tekshiruvi — bitta qoida).
    function dayOn(student, date) {
        const hist = Array.isArray(student?.scheduleHistory) ? student.scheduleHistory : [];
        const hit = hist.filter(h => h && h.to && Number(h.day) >= 1).sort((a, b) => String(a.to).localeCompare(String(b.to))).find(h => String(date) <= String(h.to));
        return hit ? Number(hit.day) : Number(student?.lessonDayOfWeek);
    }
    function weekdays(student, teacher, duty) {
        const day = Number(student?.lessonDayOfWeek);
        if (duty === 'main' && student?.lessonDayOfWeek != null && day >= 1 && day <= 7) {
            const list = patternOfDay(day).slice();
            // Tarixi bor o'quvchi: ro'yxat (hozirgi jadval) + byDate — aniq sana uchun o'sha paytdagi jadval.
            if (Array.isArray(student.scheduleHistory) && student.scheduleHistory.length) {
                Object.defineProperty(list, 'byDate', { value: date => { const d = dayOn(student, date); return d >= 1 && d <= 7 ? patternOfDay(d).includes(dow(date)) : list.includes(dow(date)); }, enumerable: false });
            }
            return list;
        }
        return teacher?.schedulePattern === 'tts' ? [2, 4, 6] : [1, 3, 5];
    }
    // Sana o'quvchining dars kunimi (jadval tarixi bilan).
    function isLessonDay(scheduledWeekdays, date) {
        return scheduledWeekdays && typeof scheduledWeekdays.byDate === 'function' ? scheduledWeekdays.byDate(date) : (scheduledWeekdays || []).includes(dow(date));
    }
    function cells(month, scheduledWeekdays) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
        const [year, number] = month.split('-').map(Number);
        const start = new Date(`${month}-01T00:00:00Z`);
        const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
        const result = Array((start.getUTCDay() + 6) % 7).fill(null);
        for (let day = 1; day <= count; day++) {
            const date = `${month}-${String(day).padStart(2, '0')}`;
            result.push({ day, date, scheduled: isLessonDay(scheduledWeekdays, date) });
        }
        return result;
    }
    function status(value) { return value === true || value === 1 ? 'present' : value === false || value === 0 ? 'absent' : 'empty'; }
    return { weekdays, cells, status, dayOn, isLessonDay };
}));
