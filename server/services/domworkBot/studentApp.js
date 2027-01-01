'use strict';
// O'quvchi ilovasi (student/v2) @Domworkuz_bot ichida — Telegram Mini App. Dizayn: CRM kanvasi, "Telegram ilova · Telefon".
// Qoidalar (Abdulloh, 2027-01-01):
//  • hali o'quvchi bo'lmagan odam — hozirgidek "1-dars" mini ilovasi (miniapp.js);
//  • o'quvchiga aylangan odam — asosiy ilova; Telegrami botga ulangan bo'lsa login va parol so'ralmaydi.
// Shaxs faqat Telegram imzosi (initData) va domwork_bot_links orqali aniqlanadi (store.identity qoidalari).
// Tasdiqlanmagan telefon raqami (landing formasi, qo'lda yozilgan) hech qachon hisobni ochmaydi.
const policy = require('./policy');
const store = require('./store');
const T = require('./tone');

const BASE = (process.env.DOMWORK_BOT_PUBLIC_URL || 'https://myhomework.uz').replace(/\/$/, '');
const APK_URL = 'https://github.com/MirzoKomil/myhomework/releases/download/domwork-latest/Domwork.apk';
// Yangi o'quvchi shuncha kun ichida botda topilmasa — tabrik boshqa yuborilmaydi.
const WELCOME_DAYS = 3;
// Bitta ochiq dars haqida ko'pi bilan shuncha marta eslatiladi.
const REMIND_MAX = 3;
const REMIND_HOUR = 10;

// ?tg=1 — server sahifaga Telegram qobig'ini (ochilish ekrani, skript) qo'shadi: services/telegramShell.js.
function appUrl({ lessonId = '', open = '' } = {}) {
    const path = lessonId ? 'dars/' + encodeURIComponent(lessonId) : '';
    return `${BASE}/student/v2/${path}?tg=1${open ? '&open=' + encodeURIComponent(open) : ''}`;
}
const appButton = (text, target) => ({ text, style: 'primary', web_app: { url: appUrl(target) } });
const openMarkup = (text, target) => ({ inline_keyboard: [[appButton(text, target)]] });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS domwork_student_app (
 student_id TEXT PRIMARY KEY,
 welcome TEXT NOT NULL DEFAULT 'pending' CHECK(welcome IN ('pending','sent','asked','skipped')),
 welcomed_at TIMESTAMPTZ,
 menu_telegram_id TEXT NOT NULL DEFAULT '',
 opens INTEGER NOT NULL DEFAULT 0, first_open_at TIMESTAMPTZ, last_open_at TIMESTAMPTZ,
 remind_lesson TEXT NOT NULL DEFAULT '', remind_count INTEGER NOT NULL DEFAULT 0, reminded_on TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS domwork_student_app_contact (
 telegram_id TEXT PRIMARY KEY, problem TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;
async function init(db) {
    await db.query(SCHEMA);
    // Ishga tushirish (bir marta, bitta so'rovda — yarim yo'lda qolmaydi): hozirgi o'quvchilarga "Tabriklaymiz, siz o'quvchisiz"
    // xabari KETMAYDI, u faqat shundan keyin o'quvchiga aylanganlar uchun. Dars eslatmasi yoqiladi (Bot boshqaruvida o'chiriladi).
    if (!(await db.query("SELECT to_regclass('students') AS t")).rows[0]?.t) return;
    await db.query(`WITH launch AS (UPDATE domwork_bot_settings SET data=data||'{"studentAppLaunched":true}'::jsonb
            ||(CASE WHEN data ? 'lessonReminderEnabled' THEN '{}'::jsonb ELSE '{"lessonReminderEnabled":true}'::jsonb END)
            WHERE singleton=1 AND NOT (data ? 'studentAppLaunched') RETURNING singleton)
        INSERT INTO domwork_student_app(student_id,welcome) SELECT s.id,'skipped' FROM students s, launch
            WHERE s.subject='russian' AND COALESCE(s.extra_data->>'paidAmount','') ~ '[1-9]' ON CONFLICT DO NOTHING`);
}

// ── Kim ochyapti ──────────────────────────────────────────────────────────
// {student} — asosiy ilova ochiladi; {staff} — xodim Telegrami; {lead} — hali o'quvchi emas.
async function find(db, telegramId) {
    const tid = policy.telegramId(telegramId);
    if (!tid) return {};
    let identity = await store.identity(db, tid);
    if (!identity || identity.kind === 'lead') identity = (await adopt(db, tid)) || identity;
    if (identity?.kind === 'student') return { student: await studentRow(db, identity.id), identity };
    if (identity?.kind === 'user') return { staff: true };
    // Ulangan, lekin botda "faol" emas (muzlatilgan yoki kursi tugagan): login-parol bilan kirishdagi kabi —
    // muzlatilgan kira oladi, yopilganini studentAccessGate hal qiladi.
    const row = (await db.query(`SELECT s.* FROM domwork_bot_links l JOIN students s ON s.id=l.account_id
        WHERE l.telegram_id=$1 AND l.account_kind='student' AND s.subject='russian'
          AND ((l.phone<>'' AND domwork_phone(s.phone)=l.phone)
            OR EXISTS(SELECT 1 FROM domwork_student_telegram_proofs p WHERE p.student_id=s.id AND p.telegram_id=l.telegram_id))`, [tid])).rows[0];
    if (row?.extra_data?.passwordHash && row.extra_data.isStaffDemo !== true) return { student: row };
    return { lead: identity?.kind === 'lead' || await knownLead(db, tid) };
}
async function studentRow(db, id) { return (await db.query("SELECT * FROM students WHERE id=$1 AND subject='russian'", [id])).rows[0] || null; }
async function knownLead(db, tid) {
    return (await db.query(`SELECT 1 FROM domwork_bot_links WHERE telegram_id=$1 AND account_kind='lead'
        UNION ALL SELECT 1 FROM domwork_bot_visitors WHERE telegram_id=$1 LIMIT 1`, [tid])).rows.length > 0;
}
// Voronkada o'z kontaktini Telegram tugmasi bilan yuborgan (tasdiqlangan raqam) lid o'quvchiga aylansa — o'zi ulanadi.
// Qo'lda yozilgan raqam (":typed") hisobga olinmaydi; raqam xodimga ham tegishli bo'lsa — avtomatik ulanmaydi.
async function adopt(db, tid) {
    const v = (await db.query('SELECT phone,phone_purpose FROM domwork_bot_visitors WHERE telegram_id=$1', [tid])).rows[0];
    if (!v?.phone || /:typed$/.test(v.phone_purpose)) return null;
    const candidates = await store.phoneCandidates(db, v.phone).catch(error => { if (error.status) return []; throw error; });
    const students = candidates.filter(c => c.kind === 'student');
    if (students.length !== 1 || candidates.some(c => c.kind === 'user')) return null;
    const target = students[0];
    await db.query("SELECT pg_advisory_xact_lock(hashtext('domwork-bot-links'))");
    if ((await db.query("SELECT 1 FROM domwork_bot_links WHERE account_kind='student' AND account_id=$1", [target.id])).rows.length) return null;
    const linked = await db.query(`INSERT INTO domwork_bot_links(telegram_id,account_kind,account_id,phone) VALUES($1,'student',$2,$3)
        ON CONFLICT(telegram_id) DO UPDATE SET account_kind='student',account_id=EXCLUDED.account_id,phone=EXCLUDED.phone,updated_at=NOW()
        WHERE domwork_bot_links.account_kind='lead' RETURNING telegram_id`, [tid, target.id, v.phone]);
    if (!linked.rows.length) return null;
    await store.audit(db, tid, 'trial-to-student', target.id, { method: 'verified-phone' });
    return store.identity(db, tid);
}

// ── Mini ilova holati ─────────────────────────────────────────────────────
async function opened(db, studentId) {
    await db.query(`INSERT INTO domwork_student_app(student_id,opens,first_open_at,last_open_at) VALUES($1,1,NOW(),NOW())
        ON CONFLICT(student_id) DO UPDATE SET opens=domwork_student_app.opens+1,last_open_at=NOW(),
        first_open_at=COALESCE(domwork_student_app.first_open_at,NOW())`, [studentId]);
}
// "Raqamimni yuborish" natijasi: kontakt botga xabar bo'lib keladi (handlers.js), mini ilova javobni shu yerdan biladi.
async function contactResult(db, telegramId, problem = '') {
    if (!problem) return db.query('DELETE FROM domwork_student_app_contact WHERE telegram_id=$1', [String(telegramId)]);
    await db.query(`INSERT INTO domwork_student_app_contact(telegram_id,problem) VALUES($1,$2)
        ON CONFLICT(telegram_id) DO UPDATE SET problem=EXCLUDED.problem,created_at=NOW()`, [String(telegramId), String(problem).slice(0, 300)]);
}
async function contactProblem(db, telegramId) {
    const row = (await db.query("SELECT problem,created_at FROM domwork_student_app_contact WHERE telegram_id=$1 AND created_at>NOW()-INTERVAL '2 minutes'",
        [String(telegramId)])).rows[0];
    // problemAt — ilova avvalgi urinishning javobini yangisidan ajratishi uchun.
    return row ? { problem: row.problem, problemAt: new Date(row.created_at).getTime() } : {};
}

// ── Botdagi tugmalar ──────────────────────────────────────────────────────
// Yozish maydoni yonidagi doimiy "Darslarim" tugmasi (setChatMenuButton) — har o'quvchining chatiga bir marta qo'yiladi.
async function ensureMenu(db, identity) {
    if (identity?.kind !== 'student' || identity.paused) return false;
    const set = await db.query(`INSERT INTO domwork_student_app(student_id,menu_telegram_id) VALUES($1,$2)
        ON CONFLICT(student_id) DO UPDATE SET menu_telegram_id=EXCLUDED.menu_telegram_id
        WHERE domwork_student_app.menu_telegram_id<>EXCLUDED.menu_telegram_id RETURNING student_id`, [identity.id, identity.telegramId]);
    if (!set.rows.length) return false;
    await store.enqueue(db, { key: `student-menu:1:${identity.telegramId}:${identity.id}`, targetId: identity.telegramId, role: identity.role, account: identity,
        method: 'setChatMenuButton', payload: { chat_id: Number(identity.telegramId), _automation: true,
            menu_button: { type: 'web_app', text: 'Darslarim', web_app: { url: appUrl() } } } });
    return true;
}
const openText = identity => identity?.kind === 'student'
    ? `📚 ${T.esc(T.first(identity.name))}, darslaringiz shu yerda.\n\nTugmani bosing — ilova parolsiz ochiladi 👇`
    : '📚 Domwork o‘quvchi ilovasi.\n\nTugmani bosing — ilova shu yerning o‘zida ochiladi 👇';

// Yangi o'quvchi: tabrik (ilova tugmasi bilan), keyin yangi menyu.
async function sendWelcome(db, identity) {
    const { keyboard } = require('./handlers');
    const common = { targetId: identity.telegramId, role: identity.role, account: identity };
    await store.enqueue(db, { ...common, key: `student-welcome:${identity.id}:app`,
        payload: { chat_id: identity.telegramId, _automation: true, ...T.HTML,
            text: `<b>Tabriklaymiz, ${T.esc(T.first(identity.name))}! Siz Domwork o‘quvchisisiz 🎉</b>\n\n72 ta dars, video, so‘zlar va vazifalar shu yerda. Login va parol kerak emas: tugmani bossangiz, ilova darhol ochiladi.`,
            reply_markup: { inline_keyboard: [[appButton('📚 Darslarimni ochish')], [{ text: '📲 Android ilovani yuklash', url: APK_URL }]] } } });
    await store.enqueue(db, { ...common, key: `student-welcome:${identity.id}:menu`, notBefore: new Date(Date.now() + 2000),
        payload: { chat_id: identity.telegramId, _automation: true, text: 'Pastda yangi menyu ochildi 👇\nDars jadvali, to‘lov, shartnoma va davomat ham shu yerda.', reply_markup: keyboard(identity) } });
}
// Lid o'quvchiga aylandi, lekin Telegrami hali tasdiqlanmagan: shaxsiy ma'lumotsiz taklif, ilova raqamni bir marta so'raydi.
async function sendAsk(db, studentId, tid, firstName) {
    await store.enqueue(db, { key: `student-welcome:${studentId}:ask`, targetId: tid,
        payload: { chat_id: tid, ...T.HTML,
            text: `<b>Tabriklaymiz${firstName ? ', ' + T.esc(T.first(firstName)) : ''}! Siz Domwork o‘quvchisisiz 🎉</b>\n\n72 ta dars, video, so‘zlar va vazifalar shu yerda. Tugmani bosing va telefon raqamingizni bir marta tasdiqlang — keyin ilova parolsiz ochiladi.`,
            reply_markup: openMarkup('📚 Darslarimni ochish') } });
}
const setWelcome = (db, id, state) => db.query(`INSERT INTO domwork_student_app(student_id,welcome,welcomed_at) VALUES($1,$2,NOW())
    ON CONFLICT(student_id) DO UPDATE SET welcome=EXCLUDED.welcome,welcomed_at=NOW()`, [id, state]);

async function welcomeNew(db) {
    const rows = (await db.query(`SELECT s.id,s.name,s.phone,s.subject,s.extra_data,a.created_at AS since FROM students s
        LEFT JOIN domwork_student_app a ON a.student_id=s.id WHERE s.subject='russian' AND (a.student_id IS NULL OR a.welcome='pending')
        ORDER BY a.created_at NULLS FIRST LIMIT 100`)).rows.filter(policy.activeStudent);
    let sent = 0;
    for (const s of rows) {
        if (!s.since) await db.query('INSERT INTO domwork_student_app(student_id) VALUES($1) ON CONFLICT DO NOTHING', [s.id]);
        else if (Date.now() - new Date(s.since).getTime() > WELCOME_DAYS * 86400000) { await setWelcome(db, s.id, 'skipped'); continue; }
        const phone = policy.phone(s.phone);
        const tids = (await db.query(`SELECT telegram_id FROM domwork_bot_links WHERE account_kind='student' AND account_id=$1
            UNION ALL SELECT telegram_id FROM domwork_bot_links WHERE account_kind='lead' AND phone<>'' AND phone=$2
            UNION ALL SELECT telegram_id FROM domwork_bot_visitors WHERE phone<>'' AND phone=$2 AND phone_purpose NOT LIKE '%:typed'`, [s.id, phone])).rows.map(r => r.telegram_id);
        let identity = null;
        for (const tid of [...new Set(tids)]) {
            const found = await find(db, tid);
            if (found.identity?.id === s.id) { identity = found.identity; break; }
        }
        if (identity) {
            if (identity.paused) { await setWelcome(db, s.id, 'skipped'); continue; }
            await setWelcome(db, s.id, 'sent'); await sendWelcome(db, identity); await ensureMenu(db, identity); sent++;
            continue;
        }
        const leadId = s.extra_data?.leadRef?.lang === 'english' ? '' : s.extra_data?.leadRef?.id;
        const lead = leadId && (await db.query(`SELECT v.telegram_id,v.first_name FROM domwork_bot_visitors v
            WHERE (v.lead_id=$1 OR EXISTS(SELECT 1 FROM domwork_bot_links l WHERE l.telegram_id=v.telegram_id AND l.account_kind='lead' AND l.account_id=$1))
              AND NOT v.paused AND v.blocked_at IS NULL
              AND NOT EXISTS(SELECT 1 FROM domwork_bot_links l WHERE l.telegram_id=v.telegram_id AND l.account_kind<>'lead')
            ORDER BY v.updated_at DESC LIMIT 1`, [String(leadId)])).rows[0];
        if (lead) { await setWelcome(db, s.id, 'asked'); await sendAsk(db, s.id, lead.telegram_id, lead.first_name); sent++; }
    }
    return sent;
}
// Avvaldan ulangan o'quvchilar: "Darslarim" tugmasi jimgina, oz-ozdan qo'yiladi (xabar yuborilmaydi).
async function backfillMenus(db, limit = 20) {
    const rows = (await db.query(`SELECT l.telegram_id FROM domwork_bot_links l LEFT JOIN domwork_student_app a ON a.student_id=l.account_id
        WHERE l.account_kind='student' AND NOT l.paused AND COALESCE(a.menu_telegram_id,'')<>l.telegram_id ORDER BY l.updated_at DESC LIMIT 200`)).rows;
    let n = 0;
    for (const { telegram_id: tid } of rows) {
        if (n >= limit) break;
        if (await ensureMenu(db, await store.identity(db, tid))) n++;
    }
    return n;
}

// ── Eslatma: "7-dars ochiq" ───────────────────────────────────────────────
// Video dars kunlari (jonli dars yo'q kunlar, yakshanbadan tashqari) soat 10:00 da, ochiq videodarsi tugallanmaganlarga.
function videoDay(student, day) {
    const d = Number(student.lesson_day_of_week);
    return ([1, 3, 5].includes(d) && [2, 4, 6].includes(day)) || ([2, 4, 6].includes(d) && [1, 3, 5].includes(day));
}
async function remindLessons(db, settings, clock, now) {
    if (settings.remindersEnabled !== true || settings.lessonReminderEnabled !== true || clock.hour !== REMIND_HOUR || clock.day === 7) return 0;
    const rows = (await db.query(`SELECT s.*,l.telegram_id,a.remind_lesson,a.remind_count FROM students s
        JOIN domwork_bot_links l ON l.account_kind='student' AND l.account_id=s.id AND NOT l.paused
        LEFT JOIN domwork_student_app a ON a.student_id=s.id
        WHERE s.subject='russian' AND COALESCE(a.reminded_on,'')<>$1 ORDER BY s.id`, [clock.date])).rows
        .filter(s => policy.activeStudent(s) && videoDay(s, clock.day) && !(s.extra_data?.startDate > clock.date));
    if (!rows.length) return 0;
    const lessons = require('../studentLessonNow');
    const ctx = await lessons.load(db, rows.map(r => r.id));
    let n = 0;
    for (const s of rows) {
        // Bugun ko'rib chiqildi — kerak bo'lmasa ham qayta hisoblanmaydi.
        const mark = (lesson = s.remind_lesson || '', count = s.remind_count || 0) => db.query(`INSERT INTO domwork_student_app(student_id,reminded_on,remind_lesson,remind_count)
            VALUES($1,$2,$3,$4) ON CONFLICT(student_id) DO UPDATE SET reminded_on=EXCLUDED.reminded_on,remind_lesson=EXCLUDED.remind_lesson,remind_count=EXCLUDED.remind_count`,
            [s.id, clock.date, lesson, count]);
        const lesson = lessons.current(ctx, s), identity = lesson && await store.identity(db, s.telegram_id);
        const count = lesson && s.remind_lesson === lesson.id ? Number(s.remind_count) || 0 : 0;
        if (!lesson || identity?.id !== s.id || !lesson.isVideo || lesson.percent >= 100 || count >= REMIND_MAX) { await mark(); continue; }
        await mark(lesson.id, count + 1);
        const parts = [lesson.hasVideo ? 'video' : '', lesson.words ? `${lesson.words} ta so‘z` : '', lesson.homework ? 'vazifa' : ''].filter(Boolean);
        const list = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' va ' + parts.at(-1) : parts[0] || 'yangi mavzu';
        await store.enqueue(db, { key: `lesson-open:${s.id}:${clock.date}`, targetId: s.telegram_id, role: identity.role, account: identity,
            payload: { chat_id: s.telegram_id, ...T.HTML, _automation: true, _setting: 'lessonReminderEnabled', _settings: ['remindersEnabled'],
                _expiresAt: new Date(now.getTime() + 2 * 3600000).toISOString(),
                text: `${T.esc(T.first(s.name))}, <b>${lesson.number}-dars</b> ${lesson.percent > 0 ? 'tugallanmagan' : 'ochiq'}: ${list}.`,
                reply_markup: openMarkup(`▶️ ${lesson.number}-darsni ochish`, { lessonId: lesson.id }) } });
        n++;
    }
    return n;
}

async function openedCount(db) {
    return Number((await db.query('SELECT COUNT(*)::int AS n FROM domwork_student_app WHERE last_open_at IS NOT NULL')).rows[0].n) || 0;
}

module.exports = { SCHEMA, APK_URL, init, appUrl, appButton, openMarkup, openText, find, adopt, opened, contactResult, contactProblem,
    ensureMenu, setWelcome, sendWelcome, welcomeNew, backfillMenus, videoDay, remindLessons, openedCount };
