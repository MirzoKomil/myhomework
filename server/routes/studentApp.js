'use strict';
// /api/student-app — o'quvchi ilovasini @Domworkuz_bot ichidan ochish (Telegram Mini App).
// Kim ekanini faqat Telegram imzosi (X-Telegram-Init-Data) aytadi; mijozdan kelgan ID'ga ishonilmaydi.
const express = require('express');
const jwt = require('jsonwebtoken');
const queue = require('../services/domworkBot/queue');
const app = require('../services/domworkBot/studentApp');
const link = require('../services/domworkBot/studentLink');
const { verifyInitData } = require('../services/domworkBot/miniapp');

// Sozlamalar → Faol qurilmalar ro'yxatida "Telegram" deb ko'rinadi (student-app/components/v2/settings/sessions.ts).
const TG_AGENT = '[Telegram] ';
// Har ochilishda yangi sessiya yaratilmaydi: amaldagisi shu muddatdan ko'p yashasa — o'zi qoladi.
const KEEP_MS = 36 * 3600 * 1000;
// Bitta o'quvchining Telegram sessiyalari (telefon va kompyuter) — eng yangi 2 tasi.
const MAX_TG_SESSIONS = 2;

function botToken() {
    try { return require('../services/domworkBot/config').configuration().token; } catch { return ''; }
}

module.exports = function createRouter({ pool, crm, authRequired, signToken, jwtSecret, token = botToken(), gate = require('../services/studentAccessGate') }) {
    const router = express.Router();
    router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
    const handle = fn => async (req, res) => {
        try { res.json(await fn(req)); }
        catch (error) {
            if (!error.status) console.error('[student-app]', error.code || error.name);
            res.status(error.status || 500).json({ error: error.status ? error.message : 'Xatolik — birozdan keyin qayta urinib ko‘ring' });
        }
    };
    const telegram = req => verifyInitData(req.get('X-Telegram-Init-Data'), token);

    // Ilova xotirasidagi token hali yaroqlimi (imzo, muddat, tirik sessiya, kurs yopilmagan).
    async function current(req) {
        const header = req.get('Authorization') || '';
        if (!header.startsWith('Bearer ')) return null;
        let payload; try { payload = jwt.verify(header.slice(7), jwtSecret); } catch { return null; }
        if (payload.role !== 'student' || !payload.jti || !payload.id) return null;
        if (!(await crm.findSessionByJti(payload.jti)) || await gate.isClosed(pool, payload.id)) return null;
        return { id: String(payload.id), jti: payload.jti, expires: (payload.exp || 0) * 1000 };
    }
    async function dto(row) {
        const extra = row.extra_data || {};
        return { id: row.id, studentId: await crm.getStudentPublicId({ ...extra, id: row.id, name: row.name }), name: row.name,
            login: extra.login || '', lang: row.subject === 'russian' ? 'russian' : 'english' };
    }

    // Natija: ok (token yoki keep) · unlinked (Telegram o'quvchiga ulanmagan) · closed (kurs yopilgan).
    router.post('/telegram', handle(async req => {
        const auth = telegram(req), tid = String(auth.user.id);
        const found = await queue.transaction(pool, db => app.find(db, tid));
        const session = await current(req);
        // Shu Telegramda login-parol bilan boshqa hisobga ataylab kirilgan (masalan oilada ikki o'quvchi) — tanlov saqlanadi.
        if (session && session.id !== found.student?.id && (!found.student || req.body?.manual === true)) {
            const row = (await pool.query('SELECT * FROM students WHERE id=$1', [session.id])).rows[0];
            if (row) return { state: 'ok', keep: true, student: await dto(row) };
        }
        if (!found.student) return { state: 'unlinked', staff: !!found.staff, lead: !!found.lead, ...await app.contactProblem(pool, tid) };
        const student = found.student;
        if (await gate.isClosed(pool, student.id)) return { state: 'closed', message: gate.MSG };
        await app.opened(pool, student.id).catch(error => console.error('[student-app] open', error.code || error.name));
        if (session?.id === student.id && session.expires - Date.now() > KEEP_MS) return { state: 'ok', keep: true, student: await dto(student) };
        const issued = signToken({ id: student.id, email: student.extra_data?.login || '', role: 'student' });
        const ip = (req.get('x-forwarded-for') || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
        await crm.createSession({ userId: student.id, jti: issued.jti, userAgent: TG_AGENT + (req.get('user-agent') || ''), ip });
        if (session?.id === student.id) await crm.deleteSessionByJti(session.jti);
        await pool.query(`DELETE FROM sessions WHERE user_id=$1 AND LEFT(user_agent,$3)=$2 AND id NOT IN
            (SELECT id FROM sessions WHERE user_id=$1 AND LEFT(user_agent,$3)=$2 ORDER BY created_at DESC LIMIT $4)`, [student.id, TG_AGENT, TG_AGENT.length, MAX_TG_SESSIONS]);
        return { state: 'ok', token: issued.token, student: await dto(student) };
    }));

    // Telegram ichida login-parol bilan kirgandan keyin: shu Telegramni o'quvchiga ulash (keyingi safar parol so'ralmaydi).
    router.post('/telegram/link', authRequired, handle(req => { const auth = telegram(req); return link.linkVerified(pool, req.user, auth.user); }));
    return router;
};
