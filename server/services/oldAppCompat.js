'use strict';
// Telefonga o'rnatilgan ESKI o'quvchi ilovasi (APK, oktyabr) uchun moslik.
// O'sha versiya har bir jonli dars yozuvida `scores` (5 mezonli baho) bor deb hisoblaydi. Endi ustoz
// "Keldi" bosganda baho qo'yilmaydi va yozuvda `scores` bo'lmaydi — eski ilova Darslar/Profil ochilganda
// "Something went wrong: Cannot convert undefined value to object" deb yiqilardi (26-dek).
// Saytdagi ilova bunday yozuvni o'zi to'g'ri ko'rsatadi, shuning uchun brauzerga ro'yxat to'liq ketadi.
const isBrowser = ua => /mozilla/i.test(String(ua || ''));

function gradesForClient(data, userAgent) {
    if (!data || !Array.isArray(data.grades) || isBrowser(userAgent)) return data;
    return { ...data, grades: data.grades.filter(g => g && g.scores && typeof g.scores === 'object') };
}

module.exports = { gradesForClient, isBrowser };
