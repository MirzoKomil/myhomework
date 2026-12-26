// Kechiktirilgan: testlar state.js'ni cheklangan require bilan yuklaydi.
const requireRoles = (...r) => (req, res, next) => require('../middleware/roles').requireRoles(...r)(req, res, next);
const express = require('express');
const { getFullState, getLeads, getSalesManagerIdForUser, patchState, recordTeacherAttendance, getMobileContentData, getDemoStudentGrades, submitDemoStudentTeacherRating, getDemoStudentSchedule, getDemoStudentProfile, setDemoStudentAvatarUrl, getDemoStudentPayments, resolveStudentSubjectLang,
getDemoStudentAssistantRatings, submitDemoStudentAssistantRating, getDemoStudentMessages, sendDemoStudentMessage, getDemoStudentPeerMessages, sendDemoStudentPeerMessage, getDemoStudentPersonaMessages, sendDemoStudentPersonaMessage, getNotificationRules, saveNotificationRules, getManualNotifications, addManualNotification, deleteManualNotification, submitAbsenceReason, getComputedDemoNotifications, addSystemNotification, markNotificationsRead, getPushSubscriptions, addPushSubscription, removePushSubscription, VAPID_PUBLIC_KEY, getHomeworkRadioSchedule, saveHomeworkRadioDay, getContentComments, addContentComment, addAdminContentReply, deleteContentComment, getDemoStudentBookDelivery, getNextContractNumber, getOrCreateStudentContract, getStudentContractPdf, getDemoStudentActivity, addDemoStudentActivity, syncStudentProgress, getStudentProgress, getRealLeaderboard, getStudentLessonProgress, mergeStudentLessonProgress, joinBattleQueue, leaveBattleQueue, getBattleStatus, submitBattleAnswer, abandonBattleMatch, getDemoCreativeSubmissions, submitDemoCreativeSubmission, gradeDemoCreativeSubmission, getCommunityPosts, addCommunityPost, toggleCommunityPostLike, addCommunityComment, toggleCommunityCommentLike, deleteCommunityPost, deleteCommunityComment, addDemoShopOrder, getDemoShopOrders, getCallRecordings, getCallRecordingCounts, addCallRecording, deleteCallRecording } = require('../db');
const { authRequired, studentAuthOptional } = require('../middleware/auth');

const router = express.Router();
const { getTeacherScopedState, findUserById, pool } = require('../db');
const { scopeState } = require('../services/stateScope');
const ropScope = require('../services/ropScope');
const bonusImages = require('../services/bonusImages');
const teacherDuties = require('../services/teacherDuties');
const { loadLearningByStudent, ratingResponse } = require('../services/teacherRating');

// Public endpoint — student app uchun, auth talab qilmaydi
router.get('/mobile-content', studentAuthOptional, async (req, res) => {
    try {
        const mc = await getMobileContentData(req.studentId, { previewLang: req.query.course });
        res.set('Cache-Control', 'private, no-store');
        res.json(mc);
    } catch (err) {
        console.error('GET /api/state/mobile-content', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// CRM admin paneli uchun mobile_content'ning til bo'yicha kesilmagan,
// serverdagi asl nusxasi. Student endpointi login qilgan o'quvchining
// tiligagina mos kurslarni qaytaradi; admin esa ilgari yuklangan Ingliz va
// Rus kurslarini bir vaqtda qayta ko'ra olishi kerak.
router.get('/mobile-content/admin', authRequired, async (req, res) => {
    if (!['admin', 'rop', 'boshliq'].includes(req.user?.role)) {
        return res.status(403).json({ error: 'Mobil ilova kontentiga ruxsat yo\'q' });
    }
    try {
        res.set('Cache-Control', 'private, no-store');
        res.json(await getMobileContentData(undefined, { crmMode: true }));
    } catch (err) {
        console.error('GET /api/state/mobile-content/admin', err);
        res.status(500).json({ error: 'Mobil ilova kontentini yuklashda xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining CRM'da admin kiritgan haqiqiy parolini qaytaradi (profil
// ekranidagi "Parol" bosilganda ko'rsatish uchun).
router.get('/demo-profile', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentProfile(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-profile', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// 12-vazifa: o'quvchi ilovadan o'z profil rasmini qo'yadi — bu saqlanib,
// Leaderboard'da boshqa o'quvchilarga ham ko'rinadi.
router.post('/demo-profile/avatar', studentAuthOptional, async (req, res) => {
    try {
        await setDemoStudentAvatarUrl(req.studentId, req.body?.avatarUrl);
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/demo-profile/avatar', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining jonli dars baholarini (va ustozning agregat reytingini)
// qaytaradi. Boshqa o'quvchilarning ma'lumotlari hech qachon shu orqali
// oshkor qilinmaydi.
router.get('/demo-grades', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentGrades(req.studentId);
        res.json(require('../services/oldAppCompat').gradesForClient(data, req.get('user-agent')));
    } catch (err) {
        console.error('GET /api/state/demo-grades', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — namuna o'quvchi ilovadan ustozni baholaganda shu yerga
// yuboradi. StudentId har doim serverda demoStudentId'dan olinadi — mijozdan
// kelgan hech qanday qiymatga ishonilmaydi, shuning uchun bu boshqa hech bir
// o'quvchi ma'lumotini yoza olmaydi.
router.post('/demo-grades/rate-teacher', studentAuthOptional, async (req, res) => {
    try {
        const { date, ratings } = req.body || {};
        if (!date || !ratings || typeof ratings !== 'object') {
            return res.status(400).json({ error: "Sana va baholar yuborilishi shart" });
        }
        await submitDemoStudentTeacherRating(date, ratings, req.studentId);
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/demo-grades/rate-teacher', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 40-vazifa: o'quvchining yordamchi ustozni haftalik baholashi — haqiqiy,
// serverda saqlanadigan tarix. StudentId har doim demoStudentId'dan olinadi.
router.get('/demo-assistant-ratings', studentAuthOptional, async (req, res) => {
    try {
        const ratings = await getDemoStudentAssistantRatings(req.studentId);
        res.json({ ratings });
    } catch (err) {
        console.error('GET /api/state/demo-assistant-ratings', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/demo-assistant-ratings', studentAuthOptional, async (req, res) => {
    try {
        const { weekKey, ratings } = req.body || {};
        if (!weekKey || !ratings || typeof ratings !== 'object') {
            return res.status(400).json({ error: "Hafta va baholar yuborilishi shart" });
        }
        const saved = await submitDemoStudentAssistantRating(weekKey, ratings, req.studentId);
        res.json({ ok: true, ratings: saved });
    } catch (err) {
        console.error('POST /api/state/demo-assistant-ratings', err);
        res.status(err.status || 400).json({ error: err.message || 'Xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining Telegram guruh havolasi va navbatdagi speaking dars vaqtini
// qaytaradi. StudentId har doim serverda demoStudentId'dan olinadi.
router.get('/demo-schedule', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentSchedule(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-schedule', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// 39-vazifa: mobil ilovaning "To'lovlar" ekrani uchun — Sotuv bo'limi
// bilan integratsiya qilingan haqiqiy qarzdorlik/to'lov sanasi va Moliya
// bo'limida kiritilgan haqiqiy to'lov tarixi.
router.get('/demo-payments', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentPayments(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-payments', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining uchta suhbat (Qo'llab-quvvatlash/Asosiy ustoz/Yordamchi
// ustoz) xabarlarini qaytaradi. StudentId har doim serverda demoStudentId'dan
// olinadi.
router.get('/demo-messages', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentMessages(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-messages', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — namuna o'quvchi ilovadan xabar yozganda shu yerga
// yuboradi. StudentId har doim serverda demoStudentId'dan olinadi — mijozdan
// kelgan hech qanday qiymatga ishonilmaydi.
router.post('/demo-messages', studentAuthOptional, async (req, res) => {
    try {
        const { threadId, text } = req.body || {};
        if (!threadId || typeof text !== 'string') {
            return res.status(400).json({ error: "Suhbat va xabar matni yuborilishi shart" });
        }
        const message = await sendDemoStudentMessage(threadId, text, req.studentId);
        res.json({ ok: true, message });
    } catch (err) {
        console.error('POST /api/state/demo-messages', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining barcha "hamkurs" (Maqsaddoshlar) suhbatlarini qaytaradi.
router.get('/demo-peer-messages', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentPeerMessages(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-peer-messages', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — namuna o'quvchi ilovadan hamkursiga xabar yozganda shu
// yerga yuboradi. StudentId har doim serverda demoStudentId'dan olinadi.
router.post('/demo-peer-messages', studentAuthOptional, async (req, res) => {
    try {
        const { peerId, peerName, text } = req.body || {};
        if (!peerId || typeof text !== 'string') {
            return res.status(400).json({ error: "Hamkurs va xabar matni yuborilishi shart" });
        }
        const message = await sendDemoStudentPeerMessage(peerId, peerName, text, req.studentId);
        res.json({ ok: true, message });
    } catch (err) {
        console.error('POST /api/state/demo-peer-messages', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 140-ish: "Afsonalar" (Legends) — namuna o'quvchining AI-personajlar bilan
// suhbatlari. Faqat monitoring uchun (CRM javob yozmaydi) - shu sabab public
// GET/POST yetarli, alohida authRequired endpoint kerak emas.
router.get('/demo-persona-messages', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentPersonaMessages(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-persona-messages', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/demo-persona-messages', studentAuthOptional, async (req, res) => {
    try {
        const { personaId, personaName, text, sender } = req.body || {};
        if (!personaId || typeof text !== 'string') {
            return res.status(400).json({ error: "Personaj va xabar matni yuborilishi shart" });
        }
        const message = await sendDemoStudentPersonaMessage(personaId, personaName, text, sender, req.studentId);
        res.json({ ok: true, message });
    } catch (err) {
        console.error('POST /api/state/demo-persona-messages', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 141-ish: "Bildirishnomalar" — avtomatik eslatma qoidalari (CRM sozlaydi).
// O'qish public (CRM ham, ilova ham o'qishi mumkin), yozish faqat CRM admin.
router.get('/notification-rules', async (req, res) => {
    try {
        const data = await getNotificationRules();
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/notification-rules', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// 11-noyabr (audit): bildirishnoma qoidalari va qo'lda push — faqat "Mobil ilova" bo'limi ochiq rollar (ustoz, HR, targetolog emas).
const MOBILE_EDITOR_ROLES = ['admin', 'boshliq', 'rop', 'sales_manager', 'employee'];
router.post('/notification-rules', authRequired, requireRoles(MOBILE_EDITOR_ROLES), async (req, res) => {
    try {
        const data = await saveNotificationRules(req.body || {});
        res.json(data);
    } catch (err) {
        console.error('POST /api/state/notification-rules', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Namuna o'quvchi (va CRM'ning oldindan ko'rish oynasi) uchun haqiqiy,
// birlashtirilgan (avtomatik + qo'lda yuborilgan) bildirishnomalar ro'yxati.
router.get('/demo-notifications', studentAuthOptional, async (req, res) => {
    try {
        const data = await getComputedDemoNotifications(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-notifications', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// 142-ish qayta ish 8: chaqmoq darajasi va reyting o'rni butunlay ilova
// qurilmasida (AsyncStorage) hisoblanadi — server bu o'zgarishni bilmaydi,
// shu sabab ilovaning o'zi darajaga/reytingga chiqqanini aniqlab, shu 2 ta
// maxsus (qattiq belgilangan ruleId'li, o'zboshimcha ruleId qabul qilmaydigan)
// endpoint orqali xabar beradi.
// O'quvchi bildirishnomalarni o'qidi — serverda saqlanadi.
router.post('/notifications/read', studentAuthOptional, async (req, res) => {
    if (!req.studentId) return res.status(401).json({ error: "O'quvchi avtorizatsiyasi talab qilinadi" });
    try {
        await markNotificationsRead(req.studentId, req.body?.ids);
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/notifications/read', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/notifications/level-up', studentAuthOptional, async (req, res) => {
    try {
        const { level } = req.body || {};
        const notification = await addSystemNotification('levelUp', { level: level || '' }, req.studentId);
        res.json({ ok: true, notification });
    } catch (err) {
        console.error('POST /api/state/notifications/level-up', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/notifications/leaderboard-climb', studentAuthOptional, async (req, res) => {
    try {
        const notification = await addSystemNotification('leaderboardClimb', {}, req.studentId);
        res.json({ ok: true, notification });
    } catch (err) {
        console.error('POST /api/state/notifications/leaderboard-climb', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 142-ish qayta ish 8: haqiqiy Web Push (ilova yopiq bo'lsa ham keladigan
// bildirishnoma) — public, chunki ilova tarafida login shart emas.
router.get('/push/vapid-public-key', (req, res) => {
    res.json({ publicKey: VAPID_PUBLIC_KEY });
});

router.post('/push/subscribe', studentAuthOptional, async (req, res) => {
    try {
        await addPushSubscription(req.body);
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/push/subscribe', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/push/unsubscribe', studentAuthOptional, async (req, res) => {
    try {
        await removePushSubscription(req.body?.endpoint);
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/push/unsubscribe', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// CRM'dan qancha qurilma obuna bo'lganini ko'rish uchun (admin panel
// "Bildirishnomalar" bo'limida ko'rsatilishi mumkin).
router.get('/push/subscriptions-count', authRequired, async (req, res) => {
    try {
        const subs = await getPushSubscriptions();
        res.json({ count: subs.length });
    } catch (err) {
        console.error('GET /api/state/push/subscriptions-count', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Faqat CRM admin — namuna o'quvchiga darhol xabar yuboradi/o'chiradi.
router.post('/notifications/manual', authRequired, requireRoles(MOBILE_EDITOR_ROLES), async (req, res) => {
    try {
        const { title, message } = req.body || {};
        const notification = await addManualNotification(title, message, req.user?.email || 'Admin');
        res.json({ ok: true, notification });
    } catch (err) {
        console.error('POST /api/state/notifications/manual', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.delete('/notifications/manual/:id', authRequired, requireRoles(MOBILE_EDITOR_ROLES), async (req, res) => {
    try {
        await deleteManualNotification(req.params.id);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /api/state/notifications/manual/:id', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Namuna o'quvchi appdagi "Darsni nega qoldirdingiz?" so'rovnomasiga javob
// berganda shu yerga yozadi — public, chunki bu o'quvchi tomonidan yuboriladi.
router.post('/notifications/absence-reason', studentAuthOptional, async (req, res) => {
    try {
        const { lessonDate, reason } = req.body || {};
        await submitAbsenceReason(lessonDate, reason, req.studentId);
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/notifications/absence-reason', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 144-ish: "Homework Radio" haqiqiy dastur jadvali — o'qish public (app va
// CRM ikkalasi ham), yozish faqat CRM admin.
router.get('/homework-radio-schedule', async (req, res) => {
    try {
        const data = await getHomeworkRadioSchedule();
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/homework-radio-schedule', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/homework-radio-schedule/:date', authRequired, async (req, res) => {
    try {
        const blocks = await saveHomeworkRadioDay(req.params.date, req.body?.blocks);
        res.json({ ok: true, blocks });
    } catch (err) {
        console.error('POST /api/state/homework-radio-schedule/:date', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 145-ish: "Izohlar" — hozircha radio stansiyalari uchun, keyinroq boshqa
// kontent turlariga ham kengaytiriladi. O'qish va o'quvchi izoh/javob yozishi
// public (mijozdan hech qanday shaxsiy ma'lumot talab qilinmaydi), admin
// javob yozishi va o'chirish esa faqat CRM'dan (authRequired).
router.get('/content-comments', async (req, res) => {
    try {
        const data = await getContentComments();
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/content-comments', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/content-comments', async (req, res) => {
    try {
        const { category, itemId, itemLabel, authorName, text, parentId } = req.body || {};
        const comment = await addContentComment(category, itemId, itemLabel, authorName, text, parentId);
        res.json({ ok: true, comment });
    } catch (err) {
        console.error('POST /api/state/content-comments', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/content-comments/:id/reply', authRequired, async (req, res) => {
    try {
        const reply = await addAdminContentReply(req.params.id, req.body?.text, req.body?.adminName);
        res.json({ ok: true, comment: reply });
    } catch (err) {
        console.error('POST /api/state/content-comments/:id/reply', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.delete('/content-comments/:id', authRequired, async (req, res) => {
    try {
        await deleteContentComment(req.params.id);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /api/state/content-comments/:id', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 45-vazifa: bitta lidga tegishli qo'ng'iroq yozuvlari ("Zapis"). Faqat CRM
// admin ko'radi va qo'lda yuklaydi (Beeline hali ulanmagan).
router.get('/call-recordings/counts', authRequired, async (req, res) => {
    try {
        const counts = await getCallRecordingCounts();
        // Targetolog faqat ruxsat berilgan til yo'nalish(lar)i bo'yicha ko'radi
        const langs = await require('../services/targetAds').targetologLangs(require('../db').pool, req.user);
        if (!langs) return res.json(counts);
        res.json(Object.fromEntries(Object.entries(counts).filter(([key]) => langs.includes(key.split(':')[0]))));
    } catch (err) {
        console.error('GET /api/state/call-recordings/counts', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.get('/call-recordings', authRequired, async (req, res) => {
    try {
        const { lang, leadId } = req.query;
        // Targetolog qo'ng'iroq yozuvlarini (suhbat ovozi) eshitmaydi — faqat statistika.
        if (req.user?.role === 'targetolog') return res.status(403).json({ error: 'Qoʻngʻiroq yozuvlari targetologga ochiq emas' });
        const data = await getCallRecordings(lang, leadId);
        // Har yozuvga AI tahlili (bo'lsa) qo'shib beriladi — transkriptsiz (alohida so'raladi).
        // Faqat ruxsati borlarga: ROP/admin/boshliq yoki shu lidning/qo'ng'iroqning menejeri.
        let byRec = {};
        try {
            const cai = require('./callAi');
            const u = await findUserById(req.user.id).catch(() => null);
            const role = u?.role;
            const allow = await cai.analysisFilter({ ...req.user, role, name: u?.name || '' });
            const lead = data.length ? await require('../db').getLeadById(String(leadId)).catch(() => null) : null;
            const map = await cai.getCallAi().byRecordingIds(data.map(r => r.id));
            Object.entries(map).forEach(([k, a]) => { if (allow(a, lead)) byRec[k] = a; });
        } catch (e) { console.error('[callAi] join', e.message); }
        const { publicView } = require('../services/callAi');
        res.json(data.map(r => (byRec[r.id] ? { ...r, analysis: publicView(byRec[r.id]) } : r)));
    } catch (err) {
        console.error('GET /api/state/call-recordings', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/call-recordings', authRequired, async (req, res) => {
    try {
        const { lang, leadId, url, fileName, duration, missingId } = req.body || {};
        const db = require('../db');
        const me = await findUserById(req.user.id).catch(() => null);
        const role = me?.role;
        // "Yozuv topilmadi" qatoriga fayl biriktirilsa — asl qo'ng'iroq vaqti saqlanadi va qator yopiladi.
        // Kim qaysi lidga yozuv qo'sha oladi: admin/boshliq — hammasi; ROP — o'z tili; menejer — o'z lidi; xodim (employee) — eskicha.
        const leadRow = await db.getLeadById(String(leadId || '')).catch(() => null);
        if (!leadRow) return res.status(404).json({ error: 'Lid topilmadi' });
        const leadLang = (await db.pool.query('SELECT language FROM leads WHERE id = $1', [leadRow.id])).rows[0]?.language || lang;
        if (role === 'rop') {
            const langs = await require('../services/ropScope').ropLangsFor(db.pool, { ...req.user, role, name: me?.name || '' });
            if (langs && !langs.includes(leadLang)) return res.status(403).json({ error: 'Bu lid sizning yoʻnalishingizda emas' });
        } else if (role === 'sales_manager') {
            const mid0 = await db.getSalesManagerIdForUser(req.user.id);
            if (!mid0 || leadRow.managerId !== mid0) return res.status(403).json({ error: 'Faqat oʻz lidingizga yozuv qoʻsha olasiz' });
        } else if (!['admin', 'boshliq', 'employee'].includes(role)) {
            return res.status(403).json({ error: 'Bu amalga ruxsat yoʻq' });
        }
        // Fayl faqat shu server yuklagan /uploads/ dan va boshqa yozuvda ishlatilmagan bo'lishi kerak.
        const cleanUrl = String(url || '');
        if (!/^\/uploads\/[\w.-]+$/.test(cleanUrl)) return res.status(400).json({ error: 'Fayl havolasi notoʻgʻri' });
        const usedBy = await db.getJsonData('callRecordings');
        if ((Array.isArray(usedBy) ? usedBy : []).some(r => r.url === cleanUrl)) return res.status(409).json({ error: 'Bu fayl allaqachon biriktirilgan' });
        let callAt = '', missing = null;
        if (missingId) {
            const fullRights = ['admin', 'boshliq', 'rop'].includes(role);
            const mid = role === 'sales_manager' ? await db.getSalesManagerIdForUser(req.user.id) : '';
            const lead = await db.getLeadById(String(leadId || '')).catch(() => null);
            const all = await db.getJsonData('callRecordingsMissing');
            const m = (Array.isArray(all) ? all : []).find(x => x.id === String(missingId) && !x.resolvedAt);
            if (m && (fullRights || m.userId === req.user.id || (mid && lead?.managerId === mid))) { missing = m; callAt = m.callAt || ''; }
        }
        const recording = await addCallRecording({
            lang: leadLang, leadId, url, fileName, duration,
            uploadedBy: me?.name || req.user?.email || '',
            source: 'manual', callAt,
        });
        // Qator yozuv saqlangandan keyingina yopiladi (xato bo'lsa yo'qolib ketmasin).
        if (missing) await db.mutateJsonData('callRecordingsMissing', list => { const m = list.find(x => x.id === missing.id); if (m) m.resolvedAt = new Date().toISOString(); });
        // Qo'lda yuklangan yozuv ham AI tahliliga navbatga qo'yiladi (iPhone va boshqa holatlar).
        try {
            if (['admin', 'boshliq', 'rop', 'sales_manager'].includes(role)) {
                const lead = await db.getLeadById(recording.leadId).catch(() => null);
                // Menejer yuklasa — o'zi; ROP/admin qo'lda yuklasa — bu odatda menejerning qo'ng'irog'i (iPhone va h.k.),
                // shuning uchun lidning menejeriga yoziladi. Ilovadan ROP/admin o'zi qilgan qo'ng'iroq esa hech kimga yozilmaydi.
                let managerId = role === 'sales_manager' ? await db.getSalesManagerIdForUser(req.user.id) : '';
                managerId = managerId || lead?.managerId || '';
                let managerName = role === 'sales_manager' ? (me?.name || '') : '';
                if (!managerName && managerId) {
                    const r = await db.pool.query('SELECT name FROM sales_managers WHERE id = $1', [managerId]).catch(() => ({ rows: [] }));
                    managerName = r.rows[0]?.name || '';
                }
                await require('./callAi').getCallAi().enqueue(recording, { managerId, managerName: managerName || me?.name || recording.uploadedBy, callAt: callAt || undefined });
            }
        } catch (e) { console.error('[callAi] enqueue', e.message); }
        res.json({ ok: true, recording });
    } catch (err) {
        console.error('POST /api/state/call-recordings', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Noto'g'ri yuklangan zapisni o'chirish.
// Admin/ROP/boshliq istalganini, qolganlar faqat o'zi yuklaganini o'chiradi.
router.delete('/call-recordings/:id', authRequired, async (req, res) => {
    try {
        const u = await findUserById(req.user.id).catch(() => null);
        const kim = u?.name || req.user?.email || '';
        const toliqHuquq = ['admin', 'rop', 'boshliq'].includes(u?.role || req.user?.role);

        const db = require('../db');
        const allRecs = await db.getJsonData('callRecordings');
        const rec0 = (Array.isArray(allRecs) ? allRecs : []).find(r => r.id === req.params.id);
        if (!rec0) return res.status(404).json({ error: 'Zapis topilmadi' });
        if ((u?.role || req.user?.role) === 'rop') {
            const langs = await require('../services/ropScope').ropLangsFor(db.pool, { ...req.user, role: 'rop', name: u?.name || '' });
            if (langs && !langs.includes(rec0.lang)) return res.status(403).json({ error: 'Bu yozuv sizning yoʻnalishingizda emas' });
        }
        if (!toliqHuquq) {
            // Yozuv id bo'yicha butun ro'yxatdan topiladi (so'rovdagi lang/leadId'ga ishonilmaydi).
            const zapis = rec0;
            // AI baholagan yozuvni menejer o'chira olmaydi (yomon baho yashirilmasin) — faqat ROP/admin.
            const an = (await require('./callAi').getCallAi().byRecordingIds([zapis.id]))[zapis.id];
            // Ilova o'zi yuklagan yoki AI tahliliga tushgan yozuvni menejer o'chira olmaydi (yomon baho yashirilmasin).
            if (an || zapis.source === 'app') return res.status(403).json({ error: 'Tahlil qilingan yozuvni faqat ROP oʻchira oladi' });
            if (!['sales_manager', 'employee'].includes(u?.role)) return res.status(403).json({ error: 'Bu amalga ruxsat yoʻq' });
            // Yuklagan odam ismi yoki emaili bilan saqlangan bo'lishi mumkin (eski va yangi yozuvlar).
            // Yuklovchisi noma'lum eski yozuvni faqat lidning menejeri o'chira oladi.
            let ok = !!zapis.uploadedBy && [u?.name, u?.email, req.user?.email].filter(Boolean).includes(zapis.uploadedBy);
            if (!zapis.uploadedBy) {
                const mid = await db.getSalesManagerIdForUser(req.user.id);
                const lead = await db.getLeadById(zapis.leadId).catch(() => null);
                ok = !!mid && lead?.managerId === mid;
            }
            if (!ok) {
                return res.status(403).json({ error: 'Bu zapisni boshqa xodim yuklagan' });
            }
        }

        const ochirilgan = await deleteCallRecording(req.params.id);
        // Yozuv bilan birga uning AI tahlili va matni ham o'chiriladi (statistikada "yetim" qolmasin).
        try { await require('./callAi').getCallAi().removeByRecording(ochirilgan.id); } catch (e) { console.error('[callAi] remove', e.message); }
        console.log(`[zapis] O'CHIRILDI id=${ochirilgan.id} lid=${ochirilgan.leadId} kim=${kim}`);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /api/state/call-recordings', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining haqiqiy kitob yetkazib berish holatini (Sotuv bo'limidagi
// "Kitob yetkazish" kanban-yozuvidan) qaytaradi. Topilmasa — null.
router.get('/demo-book-delivery', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentBookDelivery(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-book-delivery', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// 6-vazifa: CRM'da lid to'lov jarayonida o'quvchiga aylantirilayotganda
// shartnoma raqamini endi sotuv bo'limi qo'lda kiritmaydi — shu yerdan
// avtomatik, atomik ravishda olib, yangi o'quvchi yozuviga biriktiradi.
router.post('/contracts/next-number', authRequired, async (req, res) => {
    try {
        const number = await getNextContractNumber();
        res.json({ number, date: new Date().toISOString().slice(0, 10) });
    } catch (err) {
        console.error('POST /api/state/contracts/next-number', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — mobil ilovaning "To'lovlar" ekranida shartnoma
// raqami/sanasini ko'rsatish uchun (haqiqiy PDF bilan mos kelishi uchun).
router.get('/demo-contract', studentAuthOptional, async (req, res) => {
    try {
        const contract = await getOrCreateStudentContract(req.studentId);
        if (!contract) return res.json({ number: null, date: null });
        res.json({ number: contract.number, date: contract.date });
    } catch (err) {
        console.error('GET /api/state/demo-contract', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — mobil ilovaning "Shartnoma faylini ko'rish (PDF)"
// tugmasi shu yerga chiqadi. Token Authorization sarlavhasi yoki ?token=
// query orqali (Linking.openURL uchun) qabul qilinadi.
router.get('/demo-contract-pdf', studentAuthOptional, async (req, res) => {
    try {
        const result = await getStudentContractPdf(req.studentId);
        if (!result) return res.status(404).json({ error: 'Shartnoma topilmadi' });
        // Chrome'ning o'rnatilgan PDF ko'ruvchisi javobni ichki <object>/<embed>
        // sifatida render qiladi — global helmet CSP'dagi object-src 'none'
        // direktivasi (server/index.js) shu tufayli PDF'ni blokladi va sahifa
        // bo'sh, o'rtasida "buzilgan plagin" belgisi bilan ochilardi. Bu bitta
        // binary PDF javobi, HTML sahifa emas — CSP bu yerda foydasiz, shuning
        // uchun faqat shu javob uchun olib tashlanadi.
        res.removeHeader('Content-Security-Policy');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${result.filename}"`);
        res.send(result.buffer);
    } catch (err) {
        console.error('GET /api/state/demo-contract-pdf', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — faqat CRM'da "Namuna o'quvchi" deb belgilangan bitta
// o'quvchining oxirgi imtihon/uyga vazifa/video/lug'at mashqi natijalarini
// qaytaradi (ustoz kabineti va admin profili shu yerdan kuzatadi).
router.get('/demo-activity', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoStudentActivity(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/demo-activity', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Public endpoint — namuna o'quvchi ilovada mashq/imtihonni yakunlaganda
// haqiqiy natijasini shu yerga yozadi. StudentId har doim serverda
// demoStudentId'dan olinadi.
router.post('/demo-activity', studentAuthOptional, async (req, res) => {
    try {
        const { type, label, scorePercent, passed, wrongAttempts, mistakes } = req.body || {};
        if (!type || typeof label !== 'string') {
            return res.status(400).json({ error: "Faoliyat turi va nomi yuborilishi shart" });
        }
        const record = await addDemoStudentActivity({ type, label, scorePercent, passed, wrongAttempts, mistakes }, req.studentId);
        res.json({ ok: true, record });
    } catch (err) {
        console.error('POST /api/state/demo-activity', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 36-vazifa: mobil ilova tanga/chaqmoq to'plaganda o'z (haqiqiy) jamlanma
// summasini shu yerga yuboradi — StudentId har doim serverda o'zining
// haqiqiy login sessiyasidan (yoki demoStudentId fallback) olinadi.
router.post('/sync-progress', studentAuthOptional, async (req, res) => {
    try {
        const { coins, lightning, coinsDelta, lightningDelta } = req.body || {};
        await syncStudentProgress(req.studentId, { coins, lightning, coinsDelta, lightningDelta });
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /api/state/sync-progress', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// O'quvchining o'z tanga/chaqmoq summasi va streak'i — ilova ochilganda
// telefon xotirasini shu bilan tiklaydi. Faqat login qilgan o'quvchi uchun
// (aks holda namuna o'quvchining ma'lumoti ketib qoladi).
router.get('/my-progress', studentAuthOptional, async (req, res) => {
    if (!req.studentId) return res.status(401).json({ error: "O'quvchi avtorizatsiyasi talab qilinadi" });
    try {
        res.set('Cache-Control', 'private, no-store');
        res.json(await getStudentProgress(req.studentId));
    } catch (err) {
        console.error('GET /api/state/my-progress', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Darslarning bajarilgan bosqichlari akkaunt bo'yicha serverda saqlanadi.
// Token majburiy: login qilmagan CRM preview progressi global demo akkauntga
// yozilib, haqiqiy o'quvchilar bilan aralashib ketmasligi kerak.
router.get('/lesson-progress', studentAuthOptional, async (req, res) => {
    if (!req.studentId) return res.status(401).json({ error: "O'quvchi avtorizatsiyasi talab qilinadi" });
    try {
        const progress = await getStudentLessonProgress(req.studentId);
        res.json({ progress });
    } catch (err) {
        console.error('GET /api/state/lesson-progress', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/lesson-progress', studentAuthOptional, async (req, res) => {
    if (!req.studentId) return res.status(401).json({ error: "O'quvchi avtorizatsiyasi talab qilinadi" });
    try {
        const progress = await mergeStudentLessonProgress(req.studentId, req.body?.progress);
        res.json({ ok: true, progress });
    } catch (err) {
        console.error('POST /api/state/lesson-progress', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 36/37-vazifa: Leaderboard endi haqiqiy o'quvchilarning haqiqiy tanga/
// chaqmoq yig'indisidan tuziladi (avval to'liq o'ylab topilgan/fake
// ro'yxat edi). "period" - daily/weekly/monthly/alltime.
router.get('/leaderboard', studentAuthOptional, async (req, res) => {
    try {
        const scope = req.query.scope === 'region' ? 'region' : 'country';
        const period = String(req.query.period || 'alltime');
        const entries = await getRealLeaderboard(req.studentId, scope, period);
        res.json({ entries });
    } catch (err) {
        console.error('GET /api/state/leaderboard', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// 2-vazifa: Speaking Battle'dagi "Tasodifiy o'yinchi" rejimi — ikkita
// haqiqiy tizimga kirgan o'quvchini bir-biriga bog'laydi (avval to'liq
// soxta/mahalliy edi). Demo/login qilinmagan holatda (req.studentId=null)
// ishlamaydi — klient buni 400 xatolik orqali bilib, darhol "mavjud emas"
// xabarini ko'rsatadi (navbatda kutmasdan).
router.post('/battle/join', studentAuthOptional, async (req, res) => {
    try {
        const data = await joinBattleQueue(req.studentId, req.body?.words);
        res.json(data);
    } catch (err) {
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/battle/leave', studentAuthOptional, async (req, res) => {
    try {
        await leaveBattleQueue(req.studentId);
        res.json({ ok: true });
    } catch (err) {
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.get('/battle/status', studentAuthOptional, async (req, res) => {
    try {
        const data = await getBattleStatus(req.studentId, req.query?.matchId ? String(req.query.matchId) : null);
        res.json(data);
    } catch (err) {
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/battle/answer', studentAuthOptional, async (req, res) => {
    try {
        const { matchId, round, correct, elapsedMs } = req.body || {};
        if (!matchId || typeof round !== 'number') return res.status(400).json({ error: "Noto'g'ri so'rov" });
        const data = await submitBattleAnswer(req.studentId, matchId, round, !!correct, elapsedMs);
        res.json(data);
    } catch (err) {
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/battle/abandon', studentAuthOptional, async (req, res) => {
    try {
        await abandonBattleMatch(req.studentId, req.body?.matchId);
        res.json({ ok: true });
    } catch (err) {
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 148-ish: video/speaking darslardagi "Ijodiy vazifa". O'quvchi matn/audio/
// rasm yuborishi public (ilovada login yo'q); ustoz kabinetida qabul qilib
// ballash esa faqat CRM'dan (authRequired).
router.get('/creative-submissions', studentAuthOptional, async (req, res) => {
    try {
        const data = await getDemoCreativeSubmissions(req.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/creative-submissions', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/creative-submissions', studentAuthOptional, async (req, res) => {
    try {
        const { lessonId, lessonTitle, category, mediaType, text, imageUrl, audioUrl } = req.body || {};
        const record = await submitDemoCreativeSubmission({ lessonId, lessonTitle, category, mediaType, text, imageUrl, audioUrl }, req.studentId);
        res.json({ ok: true, record });
    } catch (err) {
        console.error('POST /api/state/creative-submissions', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/creative-submissions/:lessonId/grade', authRequired, async (req, res) => {
    try {
        const { scorePercent, feedback, studentId } = req.body || {};
        const record = await gradeDemoCreativeSubmission(req.params.lessonId, { scorePercent, feedback }, studentId);
        res.json({ ok: true, record });
    } catch (err) {
        console.error('POST /api/state/creative-submissions/:lessonId/grade', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 4-vazifa: CRM (ustoz kabineti)dan HAR QANDAY haqiqiy o'quvchining
// ijodiy vazifalarini ko'rish uchun — studentAuthOptional'dagi
// req.studentId faqat o'quvchining O'ZI kirganda ishlaydi, bu yerda esa
// admin/xodim tomonidan ixtiyoriy o'quvchi ID'si aniq beriladi.
router.get('/creative-submissions/student/:studentId', authRequired, async (req, res) => {
    try {
        const data = await getDemoCreativeSubmissions(req.params.studentId);
        res.json(data);
    } catch (err) {
        console.error('GET /api/state/creative-submissions/student/:studentId', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

// Hamjamiyat (Community) — bitta umumiy lenta, namuna o'quvchi ilovadan va
// CRM administratoridan bir xil ko'rinadi. O'qish hammaga ochiq (public);
// post/izoh qo'shish va like bosish ham public (ilovada login yo'q — yagona
// haqiqiy foydalanuvchi namuna o'quvchi); FAQAT o'chirish operatsiyalari
// admin autentifikatsiyasini talab qiladi.
// 20-vazifa: kurs tiliga (ingliz/rus) qarab filtrlash uchun so'rovchi
// o'quvchining tili studentAuthOptional orqali aniqlanadi (login bo'lmasa
// req.studentId bo'sh qoladi — bu holda getCommunityPosts hammasini qaytaradi).
router.get('/community', studentAuthOptional, async (req, res) => {
    try {
        const lang = await resolveStudentSubjectLang(req.studentId);
        res.json({ posts: await getCommunityPosts(lang) });
    } catch (err) {
        console.error('GET /api/state/community', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/community/posts', studentAuthOptional, async (req, res) => {
    try {
        const { text, authorName, authorEmoji, imageUri } = req.body || {};
        const lang = await resolveStudentSubjectLang(req.studentId);
        const post = await addCommunityPost(text, authorName, authorEmoji, imageUri, lang);
        res.json({ ok: true, post });
    } catch (err) {
        console.error('POST /api/state/community/posts', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/community/posts/:postId/like', async (req, res) => {
    try {
        const post = await toggleCommunityPostLike(req.params.postId);
        res.json({ ok: true, post });
    } catch (err) {
        console.error('POST /api/state/community/posts/:postId/like', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/community/posts/:postId/comments', async (req, res) => {
    try {
        const { text, parentId, authorName, authorEmoji } = req.body || {};
        const comment = await addCommunityComment(req.params.postId, text, parentId, authorName, authorEmoji);
        res.json({ ok: true, comment });
    } catch (err) {
        console.error('POST /api/state/community/posts/:postId/comments', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.post('/community/posts/:postId/comments/:commentId/like', async (req, res) => {
    try {
        const comment = await toggleCommunityCommentLike(req.params.postId, req.params.commentId);
        res.json({ ok: true, comment });
    } catch (err) {
        console.error('POST /api/state/community/posts/:postId/comments/:commentId/like', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// Faqat CRM admin — istalgan postni yoki izohni butunlay o'chiradi.
router.delete('/community/posts/:postId', authRequired, async (req, res) => {
    try {
        await deleteCommunityPost(req.params.postId);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /api/state/community/posts/:postId', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

router.delete('/community/posts/:postId/comments/:commentId', authRequired, async (req, res) => {
    try {
        await deleteCommunityComment(req.params.postId, req.params.commentId);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /api/state/community/posts/:postId/comments/:commentId', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

// 139-ish: Homework Shop buyurtmalarining yetkazib berish holati — namuna
// o'quvchi ilova orqali buyurtma qo'shadi (public), o'zining buyurtmalarini
// o'qiydi (public). Bosqichni o'zgartirish (Kanban'da surish) esa CRM'ning
// umumiy PATCH /api/state -> shopOrders kaliti orqali (authRequired) amalga
// oshadi — bookRoadmap bilan bir xil naqsh.
router.get('/demo-shop-orders', studentAuthOptional, async (req, res) => {
    try {
        res.json({ orders: await getDemoShopOrders(req.studentId) });
    } catch (err) {
        console.error('GET /api/state/demo-shop-orders', err);
        res.status(500).json({ error: 'Xatolik' });
    }
});

router.post('/demo-shop-orders', studentAuthOptional, async (req, res) => {
    try {
        const { productId, productName, category, price } = req.body || {};
        const order = await addDemoShopOrder(productId, productName, category, price, req.studentId);
        res.json({ ok: true, order });
    } catch (err) {
        console.error('POST /api/state/demo-shop-orders', err);
        res.status(400).json({ error: err.message || 'Xatolik' });
    }
});

function crmStateRequired(req, res, next) {
    if (!['admin', 'rop', 'boshliq', 'sales_manager', 'teacher', 'employee', 'targetolog', 'hr', 'akademik'].includes(req.user?.role)) {
        return res.status(403).json({ error: 'CRM ma\'lumotlariga ruxsat yo\'q' });
    }
    next();
}

async function crmStateIdentity(req, res, next) {
    try {
        const current = await findUserById(req.user.id);
        if (!current) return res.status(401).json({ error: 'Akkaunt topilmadi' });
        if (current.disabled_at) return res.status(401).json({ error: 'Akkaunt bloklangan' });
        req.user = { ...req.user, role: current.role, name: current.name, email: current.email };
        next();
    } catch (err) { res.status(503).json({ error: 'Akkaunt ruxsatini tekshirib bo‘lmadi' }); }
}

function crmStateMutationRequired(req, res, next) {
    // 23-vazifa: Targetolog Marketing bo'limidagi kunlik reklama
    // ma'lumotlarini (targetDailyAdSpend) va rejani (targetMonitoringPlan)
    // saqlashi kerak - shu ikkisi uchun kirish beriladi, boshqa hech qanday
    // CRM maydonini o'zgartira olmaydi (pastda, handlerning o'zida
    // cheklanadi).
    // 32-vazifa: ustoz o'z kabinetida davomat belgilashi va o'quvchini
    // baholashi SHART - ilgari bu ro'yxatda 'teacher' umuman yo'q edi, shu
    // sabab har qanday davomat/baho saqlash urinishi 403 bilan qaytardi
    // ("Umumiy CRM snapshotini faqat admin yoki ROP..."). Endi ustozga
    // FAQAT o'ziga tegishli uch kalit (davomat, baholar) uchun kirish
    // beriladi - pastda, handlerning o'zida yana ham torroq cheklanadi.
    if (!['admin', 'rop', 'boshliq', 'teacher'].includes(req.user?.role)) {
        return res.status(403).json({
            error: 'Umumiy CRM snapshotini faqat admin yoki ROP yangilashi mumkin'
        });
    }
    next();
}

async function getStateForUser(user) {
    if (user.role === 'teacher') return getTeacherScopedState(user);
    let managerId = null;
    const state = await getFullState();
    if (user.role === 'sales_manager') {
        // Menejerlar reytingi uchun PII'siz umumiy ko'rsatkichlar qoladi;
        // kartochkalarning o'zi esa faqat shu menejerga tegishli bo'ladi.
        state.salesLeadStats = [...(state.leads?.english || []), ...(state.leads?.russian || [])].map(lead => ({
            managerId: lead.managerId || '',
            saleManagerId: lead.saleManagerId || null,
            status: lead.status || '',
            source: lead.source || 'Organik',
            date: lead.date || '',
            createdAt: lead.createdAt || null,
            closedDate: lead.closedDate || null,
            paymentClosedSurvey: lead.paymentClosedSurvey ? {
                actualAmount: lead.paymentClosedSurvey.actualAmount,
                totalAmount: lead.paymentClosedSurvey.totalAmount,
                closedDate: lead.paymentClosedSurvey.closedDate
            } : null,
            paymentSurvey: lead.paymentSurvey ? {
                paidAmount: lead.paymentSurvey.paidAmount,
                totalAmount: lead.paymentSurvey.totalAmount,
                paymentType: lead.paymentSurvey.paymentType,
                lastPaymentDate: lead.paymentSurvey.lastPaymentDate
            } : null
        }));
        managerId = await getSalesManagerIdForUser(user.id);
        state.leads = managerId ? await getLeads({ managerId }) : { english: [], russian: [] };
        state.archive = [];
    } else if (user.role === 'targetolog') {
        // Targetolog Sotuv bo'limini faqat KO'RADI (barcha menejerlar, barcha
        // ustunlar) — lekin faqat HR'da ruxsat berilgan til yo'nalish(lar)ida.
        // Har qanday lid mutatsiyasi serverda 403 bilan rad etiladi.
        const langs = await require('../services/targetAds').targetologLangs(require('../db').pool, user);
        state.leads = require('../services/targetAds').redactLeadsForTargetolog(Object.fromEntries(['english', 'russian'].map(l => [l, langs.includes(l) ? (state.leads?.[l] || []) : []])));
        state.archive = [];
    } else if (!['admin', 'rop', 'boshliq'].includes(user.role)) {
        // Ustoz/xodim kabinetiga Sotuv lidlarining PII ma'lumoti kerak emas. Akademik rahbar — faqat sinov bosqichidagi lidlar (Sinov darslari nazorati).
        const trialOnly = l => l && !l.deletedAt && (l.status === 'sinov-darsida' || l.trialRequest?.id);
        // Faqat sinov nazoratiga kerakli maydonlar (izohlar, to'lov va sotuv ma'lumotlari yuborilmaydi).
        const trialView = l => ({ id: l.id, name: l.name, phone: l.phone, status: l.status, language: l.language, managerId: l.managerId, managerName: l.managerName,
            trialRequest: l.trialRequest, trialHistory: l.trialHistory, trialLessonAt: l.trialLessonAt, trialCancelled: l.trialCancelled, trialScheduleRevision: l.trialScheduleRevision,
            durationMin: l.durationMin, paymentOnboarding: l.paymentOnboarding?.lessonDuration ? { lessonDuration: l.paymentOnboarding.lessonDuration } : undefined,
            paymentSurvey: l.paymentSurvey?.tariff ? { tariff: l.paymentSurvey.tariff } : undefined });
        state.leads = user.role === 'akademik'
            ? { english: (state.leads?.english || []).filter(trialOnly).map(trialView), russian: (state.leads?.russian || []).filter(trialOnly).map(trialView) }
            : { english: [], russian: [] };
        state.archive = [];
    }
    // Maxfiy maydonlarni (xodimlar HR ma'lumoti, boshqalarning o'quvchi
    // telefonlari, to'lovlar, pul oqimi) rolga qarab serverning o'zida kesish.
    let financeEmployee = false;
    if (user.role === 'employee' && user.email) {
        // Moliya bo'limi xodimi (department = moliya/finance) To'lovlar va Pul
        // oqimi bilan ishlaydi — unga moliyaviy ma'lumot kesilmaydi.
        const dept = (await require('../db').pool.query(
            'SELECT department FROM hr_employees WHERE LOWER(TRIM(login)) = LOWER(TRIM($1)) LIMIT 1', [user.email]
        )).rows[0]?.department;
        financeEmployee = ['moliya', 'finance'].includes(String(dept || '').toLowerCase());
    }
    const scoped = scopeState(state, user, { managerId, financeEmployee });
    // ROP: Cash Flow yo'q, faqat o'z til yo'nalishi (HR'dagi til) — services/ropScope.js.
    if (user.role === 'rop') {
        const own = user.email ? (await pool.query('SELECT id FROM hr_employees WHERE LOWER(TRIM(login)) = LOWER(TRIM($1)) LIMIT 1', [user.email])).rows[0]?.id : null;
        return ropScope.scopeStateForRop(scoped, await ropScope.ropLangsFor(pool, user), { ownEmployeeId: own || null });
    }
    // Akademik rahbar: faqat o'z til yo'nalishi (o'quvchilar, ustozlar, davomat) — ROP filtri bilan bir xil; lidlar yo'q (yuqorida).
    if (user.role === 'akademik') {
        const langs = await require('../services/academicHead').langsFor(pool, user);
        return ropScope.scopeStateForRop(scoped, langs, { ownEmployeeId: null });
    }
    return scoped;
}

// Bonus rasmlari (MacBook, iPhone…) — holat ichida base64 (~2,3 MB) emas, alohida keshlanadigan rasm sifatida.
router.get('/bonus-image/:id', async (req, res) => {
    try {
        const img = await bonusImages.read(pool, req.params.id);
        if (!img) return res.status(404).end();
        res.set({ 'Content-Type': img.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).send(img.buf);
    } catch { res.status(500).end(); }
});

router.get('/', authRequired, crmStateIdentity, crmStateRequired, async (req, res) => {
    try {
        const state = await getStateForUser(req.user);
        if (state.bonusData) state.bonusData = bonusImages.toUrls(state.bonusData);
        // 11-noyabr (tezlik): ?only=students,teachers — polling butun holatni (~20 MB) emas, faqat shu kalitlarni oladi.
        // Rol bo'yicha kesish yuqorida to'liq bajarilgan, bu yerda faqat tanlanadi.
        const only = String(req.query?.only || '').split(',').map(k => k.trim()).filter(k => /^[A-Za-z]+$/.test(k));
        res.json(only.length ? Object.fromEntries(only.filter(k => Object.prototype.hasOwnProperty.call(state, k)).map(k => [k, state[k]])) : state);
    } catch (err) {
        console.error('GET /api/state', err);
        res.status(err.status || 500).json({ error: err.status ? err.message : 'Ma\'lumotlarni yuklashda xatolik' });
    }
});

router.patch('/', authRequired, crmStateIdentity, crmStateMutationRequired, async (req, res) => {
    if (req.user.role === 'teacher') return res.status(403).json({ error: 'Davomatni faqat maxsus davomat oynasidan o‘zgartirish mumkin' });
    try {
        const body = req.body || {};
        const isFullAccess = ['admin', 'rop', 'boshliq'].includes(req.user.role);
        // Ustoz bu yo'lga umuman kirmaydi (yuqorida 403): davomat faqat POST /teacher-attendance orqali.
        // Targetolog va boshqa rollar umumiy state'ga hech narsa yozmaydi (target ma'lumotlari — /api/target-ads).
        const allowed = isFullAccess ? [
            'teachers', 'students', 'removedStudentIds', 'salesManagers', 'timetable',
            'mainAttendance', 'assistantAttendance', 'payments', 'hrEmployees',
            'bookRoadmap', 'mobileContent',
            'scripts', 'bonusHistory', 'bonusData', 'salesPlan', 'cashFlow', 'orgChart', 'manualMetrics',
            'liveGrades', 'demoStudentId', 'studentMessages', 'peerMessages', 'shopOrders',
            // individualSalesPlans avvaldan shu yerda yo'q edi - shu sabab
            // saqlanmay, faqat brauzer keshida qolib ketardi. targetMonitoringPlan
            // (10-vazifa) - Target Monitoringi rejasi.
            'individualSalesPlans', 'targetMonitoringPlan', 'targetDailyAdSpend'
        ] : [];
        if (isFullAccess) allowed.push('archive');
        const partial = {};
        allowed.forEach(key => { if (body[key] !== undefined) partial[key] = body[key]; });
        if (partial.removedStudentIds !== undefined && (!Array.isArray(partial.students)
            || !Array.isArray(partial.removedStudentIds)
            || partial.removedStudentIds.some(id => typeof id !== 'string'))) {
            return res.status(400).json({ error: 'O‘quvchini o‘chirish uchun ro‘yxat va IDlar yuborilishi shart' });
        }
        if (!Object.keys(partial).length)
            return res.status(400).json({ error: 'Yangilash uchun ma\'lumot yuborilmadi' });
        let toSave = partial;
        if (req.user.role === 'rop') {
            // ROP: moliya kalitlari (kassa, to'lov, reja, bonus) — 403; o'quvchi/ustoz/davomat — faqat o'z tili.
            const langs = await ropScope.ropLangsFor(pool, req.user);
            const needsExisting = langs && ['students', 'teachers', 'mainAttendance', 'assistantAttendance', 'removedStudentIds'].some(k => partial[k] !== undefined);
            toSave = ropScope.guardRopPatch(partial, langs, needsExisting ? await getFullState() : {});
            // Faqat boshqa til ustozlari kelgan bo'lsa — saqlanadigan narsa qolmaydi (xato emas).
            if (!Object.keys(toSave).length) return res.json({ ok: true });
        }
        // Admin/boshliq: kitob kartasini jo'natish bosqichiga o'tkazish ham to'lov shartiga bo'ysunadi.
        if (toSave.bookRoadmap !== undefined) await bookRoadmapLead.assertSnapshotTransitions(pool, toSave.bookRoadmap);
        if (toSave.bonusData !== undefined) toSave = { ...toSave, bonusData: await bonusImages.restore(pool, toSave.bonusData) };
        await patchState(toSave, req.user);
        // Davomat: tasdiqlovchilar keshi (lavozim/til/login o'zgargan bo'lishi mumkin)
        if (toSave.hrEmployees !== undefined) require('../services/staffAttendance').clearApproverCache();
        // 11-noyabr (tezlik): har saqlashda butun holat (~20 MB) qaytarilardi — klient uni ishlatmaydi.
        res.json({ ok: true });
    } catch (err) {
        console.error('PATCH /api/state', err);
        res.status(err.status || 500).json({ error: err.status ? err.message : 'Saqlashda xatolik' });
    }
});

// 32-vazifa: ustoz davomatni umumiy CRM snapshotini yozmasdan, faqat o'z
// o'quvchisi uchun saqlaydi. Shu orqali boshqa ustoz davomatini tasodifan
// almashtirish ham, "faqat admin yoki ROP" xatosi ham bartaraf bo'ladi.
// Kitob yetkazish — sotuv menejeri uchun alohida yo'l. Sotuv umumiy snapshotni (PATCH /) yoza
// olmaydi: ilgari konversiyadagi kartochka va kanbandagi o'zgarishlar 403 bilan yo'qolardi.
// Sotuv faqat o'z lidi / o'z kartochkasi; ROP — o'z tili; admin/boshliq — hammasi.
const bookRoadmapLead = { // kechiktirilgan require (testlar state.js'ni cheklangan require bilan yuklaydi)
    upsertFromLead: (...a) => require('../services/bookRoadmapLead').upsertFromLead(...a),
    updateOwnEntry: (...a) => require('../services/bookRoadmapLead').updateOwnEntry(...a),
    assertSnapshotTransitions: (...a) => require('../services/bookRoadmapLead').assertSnapshotTransitions(...a),
    toClient: r => require('../services/bookRoadmapLead').toClient(r)
};
async function bookRoadmapActor(req) {
    const role = req.user.role;
    if (!['admin', 'boshliq', 'rop', 'sales_manager'].includes(role)) throw Object.assign(new Error('Kitob yetkazish yozuviga ruxsat yo\'q'), { status: 403 });
    return {
        actor: req.user,
        managerId: role === 'sales_manager' ? await getSalesManagerIdForUser(req.user.id) : null,
        langs: role === 'rop' ? await ropScope.ropLangsFor(pool, req.user) : null
    };
}
const bookRoadmapRoute = fn => async (req, res) => {
    try {
        const ctx = await bookRoadmapActor(req);
        const out = await require('../db').tx(client => fn(client, ctx, req), req.user);
        res.json({ ok: true, ...(out.created !== undefined ? { created: out.created } : {}), entry: bookRoadmapLead.toClient(out.entry) });
    } catch (err) {
        if (!err.status) console.error('[state] kitob yetkazish', req.method, req.path, err);
        res.status(err.status || 500).json({ error: err.status ? err.message : 'Kitob yetkazish yozuvini saqlab bo\'lmadi' });
    }
};
// Liddan yaratish/yangilash (konversiya: lid "To'lov jarayonida"ga o'tganda).
router.post('/book-roadmap/from-lead', authRequired, crmStateIdentity, bookRoadmapRoute((client, ctx, req) =>
    bookRoadmapLead.upsertFromLead(client, { ...ctx, leadId: req.body?.leadId, entryId: req.body?.entryId })));
// Kanban: bosqich, izohlar, manzil.
router.patch('/book-roadmap/:id', authRequired, crmStateIdentity, bookRoadmapRoute((client, ctx, req) =>
    bookRoadmapLead.updateOwnEntry(client, { ...ctx, entryId: req.params.id, patch: { status: req.body?.status, comments: req.body?.comments, address: req.body?.address } })));

router.post('/teacher-attendance', authRequired, crmStateIdentity, async (req, res) => {
    try {
        if (!['admin', 'rop', 'boshliq', 'teacher', 'akademik'].includes(req.user?.role)) {
            return res.status(403).json({ error: 'Davomat belgilashga ruxsat yo\'q' });
        }
        const result = await recordTeacherAttendance({ ...(req.body || {}), actor: req.user });
        res.json({ ok: true, ...result });
    } catch (err) {
        if (!err.status) console.error('POST /api/state/teacher-attendance', err);
        res.status(err.status || 400).json({ error: err.message || 'Davomatni saqlab bo\'lmadi' });
    }
});

// Ustoz Bosh sahifasidagi "Ustozlar reytingi" kartochkasi uchun. Ustozning
// o'z kabinet state'i (getTeacherScopedState) boshqa ustozlarning xom
// davomat/baho ma'lumotini umuman o'z ichiga olmaydi (maxfiylik), shu
// sabab reyting alohida, faqat serverda getFullState() orqali hisoblanadi
// va mijozga FAQAT yakuniy (ism, ball, o'rin) ro'yxati qaytariladi.
router.get('/teacher-rating', authRequired, async (req, res) => {
    try {
        // Yagona reyting: ustoz o'z turidagi ro'yxatni ko'radi, admin/ROP/boshliq
        // ikkala turni (?type=asosiy|yordamchi) ko'ra oladi.
        const role = req.user?.role;
        // Akademik rahbar ham (faqat o'z til yo'nalishidagi ustozlar — pastda filtrlanadi).
        const isLead = ['admin', 'rop', 'boshliq'].includes(role) || role === 'akademik';
        if (role !== 'teacher' && !isLead) {
            return res.status(403).json({ error: 'Reyting faqat ustoz va rahbarlar uchun' });
        }
        let ownType, selfId = null;
        if (role === 'teacher') {
            const own = await teacherDuties.teacherForActor(pool, req.user);
            ownType = own.role === 'yordamchi' ? 'yordamchi' : 'asosiy';
            selfId = own.id;
        } else {
            ownType = req.query.type === 'yordamchi' ? 'yordamchi' : 'asosiy';
        }
        const state = await getFullState();
        // ?month=YYYY-MM — o'tgan oy reytingi (admin Reyting sahifasidagi oy almashtirgich). Joriy oydan keyingi oy bo'lmaydi.
        // O'tgan oy (▲/▼) solishtiruvi: o'sha oyda "Keldi" belgisi bo'lmagan ustozda "—" (ma'lumot yo'q).
        // Tasdiqlangan qoplashlar ham davomatga kiradi (UstozDavomat bilan bir xil — js/attendanceRules.js monthTotals).
        const makeups = ownType === 'asosiy' && (await pool.query("SELECT to_regclass('public.school_makeups')::text AS t")).rows[0]?.t
            ? (await pool.query(`SELECT m.student_id, m.teacher_id, m.kind, m.status, TO_CHAR(m.held_date,'YYYY-MM-DD') AS held_date, TO_CHAR(m.missed_date,'YYYY-MM-DD') AS missed_date,
                EXISTS (SELECT 1 FROM main_attendance a WHERE LEFT(a.att_key, 7) = TO_CHAR(m.missed_date, 'YYYY-MM') AND a.student_id = m.student_id
                    AND a.day = EXTRACT(DAY FROM m.missed_date)::int AND a.present = 1) AS missed_came
                FROM school_makeups m WHERE m.status='approved' AND m.held_date IS NOT NULL`)).rows : [];
        // Ustozlar tarixi — state.students[].teacherHistory (getFullState): o'quvchi oy o'rtasida boshqa ustozga o'tsa, darslar
        // o'tgan ustozning davomati va reytingida (maosh bilan bir xil).
        const data = await ratingResponse({ state, ownType, month: String(req.query.month || ''), makeups,
            loadLearning: (now, opts) => loadLearningByStudent(pool, now, opts) });
        // Ustozga boshqa ustozlarning davomat sonlari (completed/expected/students) berilmaydi — faqat ism, ball, o'rin.
        if (role === 'teacher') data.rows = (data.rows || []).map(r => r.id === selfId ? r
            : { id: r.id, name: r.name, score: r.score, rank: r.rank, total: r.total, prevRank: r.prevRank, prevScore: r.prevScore });
        if (role === 'akademik') {
            const langs = await require('../services/academicHead').langsFor(pool, req.user) || [];
            const emps = new Map((await pool.query('SELECT id, role, lang FROM hr_employees')).rows.map(e => [e.id, e]));
            data.rows = (data.rows || []).filter(r => require('../services/academicHead').teacherFits(emps.get(r.id), langs));
        }
        res.json({ ...data, selfId });
    } catch (err) {
        console.error('GET /api/state/teacher-rating', err);
        res.status(err.status || 500).json({ error: err.status ? err.message : 'Reytingni yuklashda xatolik' });
    }
});

module.exports = router;
