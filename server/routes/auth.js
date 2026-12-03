const express = require('express');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const {
    findUserByEmail, findUserById, listUsersByRoles, createUser, createHrUserAccount, updateUser, resetHrUserAccount, publicUser,
    createSession, getSessionsByUserId, getSessionById,
    deleteSession, deleteSessionByJti, deleteOtherSessions, DATA_DIR,
    findStudentByLogin, findDemoStudentByEmployeeId, getStudentPublicId, setSalesManagerUserLink,
    getHrEmployeeById, getHrEmployeeByLogin, setHrEmployeeLogin
} = require('../db');
const { signToken, authRequired, JWT_SECRET } = require('../middleware/auth');
const security = require('../services/authSecurity');
const dbPool = () => require('../db').pool;
const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';

const router = express.Router();

// Ochiq ro'yxatdan o'tish o'chirilgan — faqat /create-user orqali (admin tomonidan)
router.post('/register', (req, res) => {
    res.status(403).json({ error: 'Ro\'yxatdan o\'tish yopilgan. Admin bilan bog\'laning.' });
});

// Login rolini yaratish/o'zgartirish — davomat tasdiqlovchilar keshi tozalanadi (ROP/akademik rahbar o'zgargan bo'lishi mumkin).
function clearAttendanceApprovers(_req, res, next) {
    res.on('finish', () => { if (res.statusCode < 400) { try { require('../services/staffAttendance').clearApproverCache(); } catch (e) { /* modul yo'q */ } } });
    next();
}
router.post('/create-user', authRequired, clearAttendanceApprovers, async (req, res) => {
    try {
        if (req.user.role !== 'admin')
            return res.status(403).json({ error: 'Faqat admin foydalanuvchi yarata oladi' });
        const { name, login, password, role, salesManagerId, previousLogin, employeeId, employee, operation } = req.body || {};
        if (!name?.trim() || !login?.trim() || !password)
            return res.status(400).json({ error: 'Ism, login va parol talab qilinadi' });
        if (String(password).length < 4)
            return res.status(400).json({ error: 'Parol kamida 4 ta belgidan iborat bo\'lishi kerak' });
        const validRoles = ['admin', 'teacher', 'sales_manager', 'rop', 'employee', 'targetolog', 'hr', 'akademik'];
        const userRole = validRoles.includes(role) ? role : 'employee';
        const targetLogin = login.trim();
        const existingEmployee = employeeId ? await getHrEmployeeById(employeeId) : null;
        const oldLogin = String(existingEmployee?.login || previousLogin || '').trim();
        const targetUser = await findUserByEmail(targetLogin);
        const oldUser = oldLogin && oldLogin.toLowerCase() !== targetLogin.toLowerCase()
            ? await findUserByEmail(oldLogin)
            : null;
        if (targetUser && oldUser && targetUser.id !== oldUser.id) {
            return res.status(409).json({ error: 'Telefon-login boshqa akkauntga biriktirilgan' });
        }
        const existing = targetUser || oldUser;
        if (operation === 'create' && existing) {
            return res.status(409).json({ error: 'Bu telefon raqamiga kirish hisobi allaqachon yaratilgan' });
        }
        if (existing) {
            if (existing.email === 'admin' && existing.role === 'admin')
                return res.status(403).json({ error: 'Asosiy admin akkauntini bu yo\'l bilan o\'zgartirib bo\'lmaydi' });
        }
        const passwordHash = bcrypt.hashSync(String(password), 10);
        if (operation === 'create') {
            if (!employee?.id || !employee?.name?.trim()) {
                return res.status(400).json({ error: 'Xodim ma\'lumotlari talab qilinadi' });
            }
            if (String(employee.login || '').trim() !== targetLogin) {
                return res.status(400).json({ error: 'Xodim logini telefon-login bilan mos emas' });
            }
            const user = await createHrUserAccount({
                employee: { ...employee, name: employee.name.trim(), login: targetLogin },
                login: targetLogin,
                passwordHash,
                userRole,
                salesManagerId,
                actor: req.user
            });
            require('../services/staffAvatars').assignMissing(require('../db').pool).catch(() => {});
            return res.status(201).json({ ok: true, user: publicUser(user) });
        }
        if (operation === 'reset') {
            if (!employeeId) return res.status(400).json({ error: 'Xodim ID talab qilinadi' });
            const user = await resetHrUserAccount({
                userId: existing?.id,
                employeeId,
                name: name.trim(),
                login: targetLogin,
                passwordHash,
                role: userRole,
                salesManagerId
            });
            return res.json({ ok: true, user: publicUser(user) });
        }
        if (existing) {
            await updateUser(existing.id, {
                name: name.trim(), email: targetLogin,
                passwordHash, role: userRole
            });
            if (userRole !== 'sales_manager') await setSalesManagerUserLink(existing.id, '');
            else if (salesManagerId !== undefined) await setSalesManagerUserLink(existing.id, salesManagerId);
            if (employeeId) await setHrEmployeeLogin(employeeId, targetLogin);
            return res.json({ ok: true, user: publicUser(await findUserById(existing.id)) });
        }
        const user = await createUser({ name: name.trim(), email: targetLogin, passwordHash, role: userRole });
        await setSalesManagerUserLink(user.id, userRole === 'sales_manager' ? salesManagerId : '');
        if (employeeId) await setHrEmployeeLogin(employeeId, targetLogin);
        res.status(201).json({ ok: true, user: publicUser(await findUserById(user.id)) });
    } catch (err) {
        console.error('POST /create-user', err);
        if (err.code === 'AMBIGUOUS_LOGIN') return res.status(409).json({ error: err.message });
        if (err.code === 'HR_EMPLOYEE_NOT_FOUND') return res.status(404).json({ error: err.message });
        if (err.status === 400) return res.status(400).json({ error: err.message });
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

// 4-vazifa: eski (buggy) rol-mapping orqali yaratilgan xodim login
// hisoblari (masalan, ustoz "employee" bo'lib qolgan holatlar) parolni
// qayta kiritmasdan to'g'irlanishi uchun — CRM bu yerga faqat rolni
// yuboradi, parolga tegilmaydi.
// 30-vazifa: shu bilan bir qatorda, agar HR'da xodim ismi tahrirlansa
// (parol o'zgartirilmasa ham) login hisobidagi ism ham shu yo'l orqali
// yangilanadi — aks holda ustoz/menejer/ROP kabinetini HR yozuvi bilan
// ism bo'yicha bog'lash (bootApp) eski ismga qarab ishlab, hech qachon
// topa olmay qolardi.
router.post('/sync-roles', authRequired, clearAttendanceApprovers, async (req, res) => {
    try {
        if (req.user.role !== 'admin')
            return res.status(403).json({ error: 'Faqat admin' });
        const { entries } = req.body || {};
        if (!Array.isArray(entries))
            return res.status(400).json({ error: 'entries massiv bo\'lishi kerak' });
        const validRoles = ['admin', 'teacher', 'sales_manager', 'rop', 'employee', 'targetolog', 'hr', 'akademik'];
        let updated = 0;
        for (const entry of entries) {
            const login = entry?.login?.trim();
            const role = entry?.role;
            const name = entry?.name?.trim();
            const salesManagerId = entry?.salesManagerId;
            if (!login || !validRoles.includes(role)) continue;
            const user = await findUserByEmail(login);
            if (user && !(user.email === 'admin' && user.role === 'admin')) {
                const fields = {};
                if (user.role !== role) fields.role = role;
                if (name && user.name !== name) fields.name = name;
                if (Object.keys(fields).length) {
                    await updateUser(user.id, fields);
                    updated++;
                }
                if (role !== 'sales_manager') await setSalesManagerUserLink(user.id, '');
                else if (salesManagerId !== undefined) await setSalesManagerUserLink(user.id, salesManagerId);
            }
        }
        res.json({ ok: true, updated });
    } catch (err) {
        console.error('POST /sync-roles', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (!email?.trim() || !password)
            return res.status(400).json({ error: 'Login va parol kiriting' });
        const login = email.trim(), userAgent = req.headers['user-agent'] || '', ip = clientIp(req);
        // 5 marta noto'g'ri parol (shu login + shu IP, 15 daqiqa) → 15 daqiqa kutish. Xavfsizlik jurnali ishlamasa kirish to'xtamaydi.
        if (await security.isLocked(dbPool(), login, ip).catch(() => false)) {
            const st = await security.failState(dbPool(), login, ip).catch(() => null);
            return res.status(429).json({ error: `Ko'p marta noto'g'ri parol kiritildi. ${security.LOCK_MINUTES} daqiqadan keyin qayta urinib ko'ring.`,
                locked: true, retryAfterSec: st?.retryAfterSec || security.LOCK_MINUTES * 60 });
        }
        const user = await findUserByEmail(login);
        if (user && await security.accountLocked(dbPool(), user.id).catch(() => false))
            return res.status(429).json({ error: `Ko'p marta noto'g'ri parol kiritildi. ${security.LOCK_MINUTES} daqiqadan keyin qayta urinib ko'ring.`, locked: true, retryAfterSec: security.LOCK_MINUTES * 60 });
        if (!user || !bcrypt.compareSync(password, user.password_hash)) {
            await security.record(dbPool(), { userId: user?.id || null, login, ok: false, reason: 'wrong_password', ip, userAgent }).catch(() => {});
            // Qolgan urinishlar (ilova "Yana N ta urinish qoldi" ko'rsatadi); 0 bo'lsa — endi qulf.
            const st = await security.failState(dbPool(), login, ip).catch(() => null);
            if (st && st.attemptsLeft === 0) return res.status(429).json({ error: `Ko'p marta noto'g'ri parol kiritildi. ${security.LOCK_MINUTES} daqiqadan keyin qayta urinib ko'ring.`, locked: true, retryAfterSec: st.retryAfterSec });
            return res.status(401).json({ error: 'Login yoki parol noto\'g\'ri', ...(st ? { attemptsLeft: st.attemptsLeft, failLimit: security.FAIL_LIMIT } : {}) });
        }
        if (user.disabled_at)
            return res.status(403).json({ error: 'Bu akkaunt bloklangan (xodim ishdan bo‘shatilgan). Rahbariyatga murojaat qiling.' });
        const { token, jti } = signToken(user);
        await createSession({ userId: user.id, jti, userAgent, ip });
        await security.record(dbPool(), { userId: user.id, login, ok: true, ip, userAgent }).catch(() => {});
        res.json({ token, user: publicUser(user) });
    } catch (err) {
        console.error('POST /login', err);
        if (err.code === 'AMBIGUOUS_LOGIN') return res.status(409).json({ error: err.message });
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

// 150-ish: o'quvchining o'zi (CRM'da admin biriktirgan login/parol bilan)
// ilovaga real kirishi uchun — admin/xodim login'idan alohida, chunki
// o'quvchi hisob ma'lumotlari `users` jadvalida emas, `students.extra_data`
// ichida saqlanadi. Muvaffaqiyatli kirishda xuddi admin login'idagi kabi
// signToken + createSession ishlatiladi (sessions jadvali umumiy, faqat
// role='student' orqali farqlanadi).
router.post('/student-login', async (req, res) => {
    try {
        const { login, password } = req.body || {};
        if (!login?.trim() || !password)
            return res.status(400).json({ error: 'Login va parol kiriting' });
        const student = await findStudentByLogin(login.trim());
        if (!student || !student.passwordHash || !bcrypt.compareSync(password, student.passwordHash))
            return res.status(401).json({ error: 'Login yoki parol noto\'g\'ri' });
        // 3-dek: kurs tugagan/chiqib ketgan o'quvchi — 30 kundan keyin kirish yopiladi.
        const gate = require('../services/studentAccessGate');
        if (await gate.isClosed(dbPool(), student.id)) return res.status(403).json({ error: gate.MSG, code: 'COURSE_CLOSED' });
        const { token, jti } = signToken({ id: student.id, email: student.login, role: 'student' });
        const userAgent = req.headers['user-agent'] || '';
        const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
        await createSession({ userId: student.id, jti, userAgent, ip });
        res.json({ token, student: {
            id: student.id,
            // CRM/Sotuvdagi ID bilan bir xil ko'rinadigan identifikator.
            studentId: await getStudentPublicId(student),
            name: student.name,
            login: student.login,
            lang: student.subject === 'russian' ? 'russian' : 'english'
        } });
    } catch (err) {
        console.error('POST /student-login', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

// 7-vazifa: har bir xodim CRM ichidagi "Mobil ilova" bo'limini o'zining
// (avtomatik yaratilgan) demo o'quvchi hisobi bilan, login talab qilinmasdan
// ko'rishi uchun — bu token frontendda `mh_student_token`ga yoziladi va
// /student/ iframe'i uni haqiqiy o'quvchi tokeni sifatida o'qiydi (bir xil
// origin, `student-app/services/studentAuthStore.ts`). ID emas, faqat
// authRequired orqali tasdiqlangan foydalanuvchining O'ZINING hrEmployees
// yozuvi orqali topilgan demo hisob qaytariladi — boshqa xodimning demo
// profilini so'rab bo'lmaydi.
router.get('/my-demo-token', authRequired, async (req, res) => {
    try {
        if (req.user.role === 'admin' || req.user.role === 'boshliq')
            return res.status(403).json({ error: 'Admin uchun mavjud emas' });
        const employee = await getHrEmployeeByLogin(req.user.email);
        if (!employee) return res.status(404).json({ error: 'Xodim topilmadi' });
        const student = await findDemoStudentByEmployeeId(employee.id);
        if (!student) return res.status(404).json({ error: 'Demo hisob hali yaratilmagan' });
        const { token, jti } = signToken({ id: student.id, email: student.login, role: 'student' });
        const userAgent = req.headers['user-agent'] || '';
        const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
        await createSession({ userId: student.id, jti, userAgent, ip });
        res.json({ token, student: {
            id: student.id,
            studentId: await getStudentPublicId(student),
            name: student.name,
            login: student.login,
            lang: student.subject === 'russian' ? 'russian' : 'english'
        } });
    } catch (err) {
        console.error('GET /my-demo-token', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

router.get('/me', authRequired, async (req, res) => {
    try {
        const user = await findUserById(req.user.id);
        if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
        res.json({ user: publicUser(user) });
    } catch (err) { res.status(500).json({ error: 'Server xatoligi' }); }
});

// 74-vazifa: sotuv menejeri, ROP va asosiy admin o'zaro muloqotida
// kontaktning namuna emas, haqiqiy akkauntdagi ism va avatari ko'rinadi.
router.get('/staff-directory', authRequired, async (req, res) => {
    try {
        if (!['admin', 'rop', 'sales_manager', 'boshliq'].includes(req.user.role)) {
            return res.status(403).json({ error: 'Xodimlar katalogiga ruxsat yo\'q' });
        }
        const users = await listUsersByRoles(['admin', 'rop', 'sales_manager']);
        res.json({ users: users.map(publicUser) });
    } catch (err) {
        console.error('GET /staff-directory', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

router.patch('/me', authRequired, (req, res, next) => notImpersonated(req, res, next), async (req, res) => {
    try {
        const { name, email, phone, bio, location, avatar } = req.body || {};
        const user = await findUserById(req.user.id);
        if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
        const fields = {};
        // Ism va login (email) ni xodim o'zi o'zgartirmaydi — admin o'zgartiradi (login = HR bog'lanishi).
        const selfManaged = ['admin', 'boshliq'].includes(user.role);
        if (!selfManaged && ((name !== undefined && String(name).trim() !== user.name)
            || (email !== undefined && String(email).trim().toLowerCase() !== String(user.email).trim().toLowerCase()))) {
            return res.status(403).json({ error: 'Ism va loginni admin o\'zgartiradi' });
        }
        if (name !== undefined) {
            if (!String(name).trim()) return res.status(400).json({ error: 'Ism bo\'sh bo\'lmasligi kerak' });
            fields.name = String(name).trim();
        }
        if (email !== undefined) {
            const trimmed = String(email).trim();
            if (!trimmed) return res.status(400).json({ error: 'Email bo\'sh bo\'lmasligi kerak' });
            const existing = await findUserByEmail(trimmed);
            if (existing && existing.id !== user.id)
                return res.status(409).json({ error: 'Bu email allaqachon band' });
            fields.email = trimmed;
        }
        if (phone !== undefined) fields.phone = String(phone).trim();
        if (bio !== undefined) fields.bio = String(bio).trim();
        if (location !== undefined) fields.location = String(location).trim();
        if (avatar !== undefined) fields.avatar = String(avatar);
        const updated = await updateUser(user.id, fields);
        res.json({ user: publicUser(updated) });
    } catch (err) {
        console.error('PATCH /me', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

router.post('/change-password', authRequired, (req, res, next) => notImpersonated(req, res, next), async (req, res) => {
    try {
        const { currentPassword, newPassword, logoutOthers } = req.body || {};
        if (!currentPassword || !newPassword)
            return res.status(400).json({ error: 'Joriy va yangi parol kiriting' });
        const user = await findUserById(req.user.id);
        if (!user || !bcrypt.compareSync(currentPassword, user.password_hash))
            return res.status(401).json({ error: 'Joriy parol noto\'g\'ri' });
        const problem = security.checkNewPassword(user, String(currentPassword), String(newPassword));
        if (problem) return res.status(400).json({ error: problem });
        await updateUser(user.id, { passwordHash: bcrypt.hashSync(newPassword, 10) });
        await security.markPasswordChanged(dbPool(), user.id).catch(() => {});
        if (logoutOthers && req.user.jti) await deleteOtherSessions(user.id, req.user.jti);
        res.json({ ok: true });
    } catch (err) { res.status(500).json({ error: 'Server xatoligi' }); }
});

// ── Sessiyalar ────────────────────────────────────────────────────────────────

// Kirishlar tarixi (30 kun) va parol oxirgi o'zgartirilgan vaqt — Sozlamalar → Sessiyalar / Parol.
router.get('/login-history', authRequired, async (req, res) => {
    try {
        const user = await findUserById(req.user.id);
        if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
        const [events, changedAt] = await Promise.all([security.history(dbPool(), user), security.passwordChangedAt(dbPool(), user.id)]);
        res.json({ events, passwordChangedAt: changedAt, failLimit: security.FAIL_LIMIT, lockMinutes: security.LOCK_MINUTES, minLength: user.role === 'student' ? 6 : security.STAFF_MIN });
    } catch (err) { console.error('GET /login-history', err); res.status(500).json({ error: 'Server xatoligi' }); }
});

router.get('/sessions', authRequired, async (req, res) => {
    try {
        const rows = await getSessionsByUserId(req.user.id);
        const sessions = rows.map(s => ({
            id: s.id, userAgent: s.user_agent, ip: s.ip,
            createdAt: s.created_at, lastSeen: s.last_seen,
            isCurrent: s.jti === req.user.jti
        }));
        res.json({ sessions });
    } catch (err) { res.status(500).json({ error: 'Server xatoligi' }); }
});

router.delete('/sessions/others', authRequired, (req, res, next) => notImpersonated(req, res, next), async (req, res) => {
    try {
        if (!req.user.jti) return res.status(400).json({ error: 'Joriy token eski formatda' });
        await deleteOtherSessions(req.user.id, req.user.jti);
        res.json({ ok: true });
    } catch (err) { res.status(500).json({ error: 'Server xatoligi' }); }
});

router.delete('/sessions/:id', authRequired, (req, res, next) => notImpersonated(req, res, next), async (req, res) => {
    try {
        const session = await getSessionById(req.params.id);
        if (!session || session.user_id !== req.user.id)
            return res.status(404).json({ error: 'Sessiya topilmadi' });
        if (session.jti === req.user.jti)
            return res.status(400).json({ error: 'Joriy sessiyani bu yo\'l bilan o\'chirib bo\'lmaydi.' });
        await deleteSession(req.params.id);
        res.json({ ok: true });
    } catch (err) { res.status(500).json({ error: 'Server xatoligi' }); }
});

router.post('/logout', authRequired, async (req, res) => {
    try {
        if (req.user.jti) await deleteSessionByJti(req.user.jti);
        res.json({ ok: true });
    } catch (err) { res.status(500).json({ error: 'Server xatoligi' }); }
});

// ── Kabinetga kirish (admin/boshliq xodim kabinetini parolsiz ochadi) ──────────
// 11-noyabr (direktor): tekshirish uchun har safar parol so'ramaslik. Token ichida `imp` — kim kirgani;
// sessiya 4 soat; har kirish login_events jurnaliga yoziladi. Bu rejimda parol, profil va sessiyalar o'zgarmaydi.
const IMPERSONATORS = new Set(['admin', 'boshliq']);
const IMP_FORBIDDEN_TARGETS = new Set(['admin', 'boshliq', 'student']);
const IMP_HOURS = 4;
router.post('/impersonate', authRequired, async (req, res) => {
    try {
        if (req.user.imp) return res.status(400).json({ error: 'Avval admin akkauntiga qayting' });
        if (!IMPERSONATORS.has(req.user.role)) return res.status(403).json({ error: 'Kabinetga faqat admin yoki boshliq kira oladi' });
        const login = String(req.body?.login || '').trim();
        if (!login) return res.status(400).json({ error: 'Xodim loginini yuboring' });
        const target = await findUserByEmail(login);
        if (!target) return res.status(404).json({ error: 'Bu xodimning CRM akkaunti yoʻq' });
        if (target.id === req.user.id) return res.status(400).json({ error: 'Bu sizning akkauntingiz' });
        if (IMP_FORBIDDEN_TARGETS.has(target.role)) return res.status(403).json({ error: 'Admin va boshliq kabinetiga bu yoʻl bilan kirilmaydi' });
        if (target.disabled_at) return res.status(403).json({ error: 'Bu akkaunt bloklangan (xodim ishdan boʻshatilgan)' });
        const actor = await findUserById(req.user.id);
        const jwt = require('jsonwebtoken');
        const { randomUUID } = require('crypto');
        const jti = randomUUID();
        const imp = { id: req.user.id, name: actor?.name || '' };
        const token = jwt.sign({ id: target.id, email: target.email, role: target.role, jti, imp }, JWT_SECRET, { expiresIn: `${IMP_HOURS}h` });
        const ip = clientIp(req), userAgent = `[kabinetga kirish: ${imp.name || imp.id}] ` + (req.headers['user-agent'] || '');
        await createSession({ userId: target.id, jti, userAgent, ip });
        await security.record(dbPool(), { userId: target.id, login: target.email, ok: true, reason: `impersonate:${req.user.id}`, ip, userAgent }).catch(() => {});
        res.json({ token, user: publicUser(target), imp: { by: imp, hours: IMP_HOURS } });
    } catch (err) {
        console.error('POST /impersonate', err);
        if (err.code === 'AMBIGUOUS_LOGIN') return res.status(409).json({ error: err.message });
        res.status(500).json({ error: 'Server xatoligi' });
    }
});
// Kabinetga kirish rejimida o'zgartirib bo'lmaydigan joylar (faqat ko'rish va tekshirish).
function notImpersonated(req, res, next) {
    if (req.user?.imp) return res.status(403).json({ error: 'Kabinetga kirish rejimida bu amal yopiq' });
    next();
}

// ── Avatar ────────────────────────────────────────────────────────────────────

const AVATAR_DIR = path.join(DATA_DIR, 'avatars');

router.post('/avatar-for/:userLogin', authRequired, async (req, res) => {
    try {
        if (req.user.role !== 'admin')
            return res.status(403).json({ error: 'Faqat admin boshqa foydalanuvchiga rasm o\'rnatishi mumkin' });
        const { dataUrl, preset } = req.body || {};
        const login = decodeURIComponent(req.params.userLogin);
        const target = await findUserByEmail(login);
        if (!target) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
        // Admin xodimga 3D personaj qo'yishi (masalan jinsi noto'g'ri kiritilgan bo'lsa): bitta personaj — bitta xodim.
        if (preset !== undefined) {
            if (!/^\/images\/staff-avatars\/[fm](0[1-9]|[12]\d|3[0-6])\.webp$/.test(String(preset)))
                return res.status(400).json({ error: 'Personaj noto\'g\'ri' });
            const taken = await dbPool().query('SELECT 1 FROM users WHERE avatar=$1 AND id<>$2', [preset, target.id]);
            if (taken.rows.length) return res.status(409).json({ error: 'Bu personaj boshqa xodimda' });
            await updateUser(target.id, { avatar: String(preset) });
            return res.json({ ok: true, url: preset });
        }
        if (!dataUrl || !dataUrl.startsWith('data:image/'))
            return res.status(400).json({ error: 'Yaroqsiz rasm formati' });
        if (dataUrl.length > 2 * 1024 * 1024)
            return res.status(413).json({ error: 'Rasm hajmi katta. Kichikroq rasm tanlang.' });
        await updateUser(target.id, { avatar: dataUrl });
        res.json({ ok: true, url: dataUrl });
    } catch (err) {
        console.error('POST /avatar-for', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

router.post('/avatar', authRequired, async (req, res) => {
    try {
        const { dataUrl } = req.body || {};
        if (!dataUrl || !dataUrl.startsWith('data:image/'))
            return res.status(400).json({ error: 'Yaroqsiz rasm formati' });
        // Uzunlik tekshiruvi: ~2MB base64 → ~1.5MB rasm
        if (dataUrl.length > 2 * 1024 * 1024)
            return res.status(413).json({ error: 'Rasm hajmi katta. Kichikroq rasm tanlang.' });
        // Railway da fayl tizimi yo'qoladi — data URL ni DB ga saqlaymiz
        await updateUser(req.user.id, { avatar: dataUrl });
        const updated = await findUserById(req.user.id);
        res.json({ url: dataUrl, user: publicUser(updated) });
    } catch (err) {
        console.error('POST /avatar', err);
        res.status(500).json({ error: 'Server xatoligi' });
    }
});

router.get('/avatar/:userId', async (req, res) => {
    // Faqat UUID formatiga ruxsat (path traversal himoyasi)
    const safeId = req.params.userId.replace(/[^a-zA-Z0-9\-]/g, '');
    if (!safeId || safeId.length > 64) return res.status(400).send('Invalid');

    // Avval DB dan avatarni olamiz (Railway da fayl tizimi yo'qoladi)
    try {
        const user = await findUserById(safeId);
        if (user?.avatar?.startsWith('data:image/')) {
            const matches = user.avatar.match(/^data:image\/(\w+);base64,(.+)$/);
            if (matches) {
                const mimeType = `image/${matches[1]}`;
                const buffer = Buffer.from(matches[2], 'base64');
                res.setHeader('Content-Type', mimeType);
                res.setHeader('Cache-Control', 'public, max-age=3600');
                return res.send(buffer);
            }
        }
    } catch { /* file fallback ga o'tamiz */ }

    // Fallback: eski fayl tizimidan (lokal dev uchun)
    const filePath = path.join(AVATAR_DIR, `${safeId}.jpg`);
    if (!filePath.startsWith(AVATAR_DIR)) return res.status(403).send('Ruxsat yo\'q');
    if (!fs.existsSync(filePath)) return res.status(404).send('Not found');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(filePath);
});

module.exports = router;
