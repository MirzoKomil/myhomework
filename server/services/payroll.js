const { randomUUID, createHash } = require('crypto');
const engine = require('../../js/payrollEngine');
const assist = require('./school/assist');
// Yordamchi maoshi shu oydan boshlab aloqalar (Abdulloh, 28-okt: oktyabrdan boshlab) (13 × tarif/13) bo'yicha; oldingi oylar eski yordamchi davomati bo'yicha.
const ASSIST_CONTACTS_FROM = assist.CONTACTS_FROM;
// Qoplash darsi (Abdulloh, 28-okt): shu oydan asosiy ustozga faqat dars kunidagi "Keldi" + admin tasdiqlagan qoplash hisoblanadi.
const MAKEUP_POLICY_FROM = process.env.MAKEUP_POLICY_FROM || '2026-10';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS salary_kpi_settings (
    language TEXT PRIMARY KEY CHECK (language IN ('english','russian')),
    data JSONB NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS salary_plan_confirmations (
    language TEXT NOT NULL, period_start DATE NOT NULL, period_end DATE NOT NULL,
    amount BIGINT NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
    confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(language,period_start,period_end)
);
CREATE TABLE IF NOT EXISTS salary_transactions (
    id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, language TEXT NOT NULL,
    period_start DATE NOT NULL, period_end DATE NOT NULL,
    amount BIGINT NOT NULL, calculation JSONB NOT NULL, source_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','paid')),
    paid_at TIMESTAMPTZ, paid_by TEXT, cash_expense_id TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK(period_start <= period_end), UNIQUE(employee_id,period_start,period_end)
);
CREATE TABLE IF NOT EXISTS salary_audit (
    id BIGSERIAL PRIMARY KEY, action TEXT NOT NULL, entity_id TEXT NOT NULL,
    actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, before_data JSONB, after_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_salary_transactions_period ON salary_transactions(language,period_start,period_end);
ALTER TABLE salary_transactions ADD COLUMN IF NOT EXISTS basis JSONB;
CREATE TABLE IF NOT EXISTS salary_adjustments (
    id TEXT PRIMARY KEY, source_transaction_id TEXT NOT NULL REFERENCES salary_transactions(id),
    employee_id TEXT NOT NULL, language TEXT NOT NULL,
    amount BIGINT NOT NULL CHECK(amount <> 0), corrected_total BIGINT NOT NULL,
    evaluation_hash TEXT NOT NULL, evidence JSONB NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('approved','dismissed','superseded','settled')),
    reviewed_by TEXT NOT NULL, reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_adjustments_active
    ON salary_adjustments(source_transaction_id) WHERE status='approved';
ALTER TABLE salary_adjustments ADD COLUMN IF NOT EXISTS manual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE salary_adjustments ADD COLUMN IF NOT EXISTS request_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_salary_adjustments_request ON salary_adjustments(request_key) WHERE request_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS salary_adjustment_applications (
    adjustment_id TEXT NOT NULL REFERENCES salary_adjustments(id),
    salary_transaction_id TEXT NOT NULL REFERENCES salary_transactions(id),
    amount BIGINT NOT NULL CHECK(amount <> 0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY(adjustment_id,salary_transaction_id)
);
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS kpi_template_id TEXT NOT NULL DEFAULT '';
-- 11-noyabr (direktor qarori): jarima maoshdan ayiriladi. "Berildi" belgilanganda qo'lga summa muzlatiladi;
-- kassa chiqimi va foyda-zarar shu yozuvdan oladi. Yozuvi yo'q eski to'langan hisoblar — to'liq summa (eski qoida).
CREATE TABLE IF NOT EXISTS salary_fine_settlements (
    salary_id TEXT PRIMARY KEY REFERENCES salary_transactions(id), employee_id TEXT NOT NULL, month TEXT NOT NULL,
    salary BIGINT NOT NULL, fine_deducted BIGINT NOT NULL DEFAULT 0 CHECK(fine_deducted >= 0), bonus BIGINT NOT NULL DEFAULT 0 CHECK(bonus >= 0),
    take_home BIGINT NOT NULL CHECK(take_home >= 0), detail JSONB NOT NULL DEFAULT '{}',
    actor_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;
function error(status, message) { return Object.assign(new Error(message), { status }); }
function stableJson(value) {
    const normalize = v => Array.isArray(v) ? v.map(normalize) : v && typeof v === 'object' && !(v instanceof Date)
        ? Object.fromEntries(Object.keys(v).sort().map(k => [k, normalize(v[k])])) : v;
    return JSON.stringify(normalize(value));
}
function language(value) { if (!['english', 'russian'].includes(value)) throw error(400, 'Til noto‘g‘ri'); return value; }
async function initSchema(db) {
    await db.query(SCHEMA);
    await db.query(CYCLES_SCHEMA);
    for (const lang of ['english', 'russian']) await db.query(`INSERT INTO salary_kpi_settings(language,data)
        VALUES($1,$2) ON CONFLICT(language) DO NOTHING`, [lang, JSON.stringify(engine.defaults())]);
    await migrateAssistantRate40(db).catch(err => console.error('[maosh] yordamchi tarifi 40 000 ga o\'tkazilmadi:', err.message));
}
// 29-okt qarori: yordamchi ustoz — o'quvchi tarifidan qat'i nazar oyiga 40 000 so'm (13 aloqa), 2026-oktyabrdan.
// Bir marta: hali eski standart 50 000 turgan til sozlamasi 40 000 ga o'tkaziladi. Admin qo'lda qo'ygan boshqa qiymat (masalan 45 000)
// — admin qarori, ataylab tegilmaydi (BAHO-5 yordamchi #9b qarori).
// Oktyabr hali hisoblanmagan (1-noyabrda yopiladi); to'langan oylar o'z basis'idagi sozlama bilan qoladi.
const ASSIST40_KEY = 'migrate-assistant-rate-40000';
async function migrateAssistantRate40(db) {
    if ((await db.query('SELECT 1 FROM salary_audit WHERE action=$1 LIMIT 1', [ASSIST40_KEY])).rows.length) return;
    {
        // Qayta ishga tushsa: 40 000 bo'lib qolgan sozlamaga qayta tegilmaydi (faqat aynan 50 000 o'zgaradi).
        const changed = [];
        for (const row of (await db.query('SELECT language, data FROM salary_kpi_settings')).rows) {
            if (Number(row.data?.assistant?.rate) !== 50000) continue;
            const data = { ...row.data, assistant: { ...row.data.assistant, rate: 40000 } };
            await db.query('UPDATE salary_kpi_settings SET data=$2,revision=revision+1,updated_at=NOW() WHERE language=$1', [row.language, JSON.stringify(data)]);
            await audit(db, { id: 'system', name: 'Tizim (29-okt qarori)' }, 'settings', row.language, row.data, data);
            changed.push(row.language);
        }
        await audit(db, { id: 'system', name: 'Tizim (29-okt qarori)' }, ASSIST40_KEY, 'assistant.rate', null, { from: 50000, to: 40000, languages: changed });
        if (changed.length) console.log(`[maosh] yordamchi tarifi 50 000 → 40 000: ${changed.join(', ')}`);
    }
}
async function audit(db, actor, action, entity, before, after) {
    const actorName = actor.name || (actor.id && (await db.query('SELECT name FROM users WHERE id=$1', [actor.id])).rows[0]?.name);
    await db.query(`INSERT INTO salary_audit(action,entity_id,actor_id,actor_name,before_data,after_data)
        VALUES($1,$2,$3,$4,$5,$6)`, [action, entity, actor.id || 'system', actorName || actor.email || 'System',
        before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after)]);
}
async function transaction(pool, fn) {
    for (let attempt = 0; attempt < 3; attempt++) {
        const db = await pool.connect();
        const untrack = require('./finCtx').track(db);
        try {
            await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
            // One lock for accrual/confirmation/payment/settings prevents overlapping pay runs and races.
            await db.query("SELECT pg_advisory_xact_lock(hashtext('myhomework-payroll-v1'))");
            await db.query("SELECT set_config('fin.ctx', $1, true), set_config('search_path', 'public, pg_temp', true)", [require('./finCtx').token('payroll')]);
            const result = await fn(db);
            await require('./finCtx').signTx(db);
            await db.query('COMMIT'); require('./finCtx').commitHead(db); return result;
        } catch (e) {
            await db.query('ROLLBACK');
            // REPEATABLE READ surati qulf kutishidan OLDIN (pg_advisory_xact_lock so'rovining o'zida) olinadi: parallel ikkinchi
            // tranzaksiya birinchisining yozuvini ko'rmay qolib noyob indeksga urilishi mumkin (23505) — yangi surat bilan qaytariladi
            // (masalan bir vaqtda ikki "tasdiqlash" → ikkinchisi "allaqachon tasdiqlangan").
            if (!['40001', '40P01', '23505'].includes(e.code) || attempt === 2) throw e;
        } finally { untrack(); db.release(); }
    }
}
async function access(db, actor, mode = 'finance') {
    const { rows } = await db.query(`SELECT u.id,u.name,u.email,u.role,he.department,he.lang AS employee_lang FROM users u
        LEFT JOIN hr_employees he ON LOWER(TRIM(he.login))=LOWER(TRIM(u.email)) WHERE u.id=$1`, [actor.id]);
    const user = rows[0];
    if (!user) throw error(403, 'Akkaunt topilmadi');
    const finance = ['admin', 'boshliq', 'finance', 'accountant'].includes(user.role)
        || (user.role === 'employee' && ['moliya', 'finance'].includes(String(user.department).toLowerCase()));
    if (!finance && !(mode === 'leaderboard' && ['rop', 'sales_manager'].includes(user.role))) throw error(403, 'Moliya bo‘limiga ruxsat yo‘q');
    return { ...actor, ...user, finance, director: ['admin', 'boshliq'].includes(user.role) };
}
async function sources(db, p) {
    const ledgerReady = (await db.query("SELECT to_regclass('public.payment_records') AS ledger")).rows[0]?.ledger;
    // Moliya bekor qilgan (test, dublikat yoki xato) tushumlar KPI/bonusga kirmaydi.
    const voidsReady = ledgerReady && (await db.query("SELECT to_regclass('public.payment_record_voids') AS t")).rows[0]?.t;
    const paymentRecords = ledgerReady ? (await db.query(`SELECT id,lead_id,manager_id,language,amount,TO_CHAR(paid_date,'YYYY-MM-DD') AS paid_date FROM payment_records r
        ${voidsReady ? 'WHERE NOT EXISTS (SELECT 1 FROM payment_record_voids v WHERE v.record_id=r.id)' : ''} ORDER BY id`)).rows
        .map(r => ({ id: r.id, leadId: r.lead_id, managerId: r.manager_id, language: r.language, amount: Number(r.amount), paidDate: r.paid_date })) : undefined;
    const employees = (await db.query(`SELECT he.*, COALESCE(u.avatar,'') AS avatar FROM hr_employees he
        LEFT JOIN users u ON LOWER(TRIM(u.email))=LOWER(TRIM(he.login)) ORDER BY he.name`)).rows;
    const teachers = (await db.query('SELECT * FROM teachers ORDER BY id')).rows;
    const students = (await db.query('SELECT * FROM students ORDER BY id')).rows;
    const leads = (await db.query('SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY id')).rows;
    const monthKeys = engine.months(p).map(b => b.key);
    const attendance = async table => {
        const rows = (await db.query(`SELECT att_key,student_id,day FROM ${table} WHERE present=1 AND LEFT(att_key,7)=ANY($1::text[])`, [monthKeys])).rows;
        const out = {};
        for (const r of rows) { out[r.att_key] ||= {}; out[r.att_key][r.student_id] ||= {}; out[r.att_key][r.student_id][r.day] = 1; }
        return out;
    };
    // Yordamchi aloqalari (school_assist_contacts): oy bo'yicha hisoblangan aloqa kunlari, davomat bilan bir xil shaklda.
    const assistantContacts = {};
    if ((await db.query("SELECT to_regclass('public.school_assist_contacts')::text AS t")).rows[0]?.t) {
        const rows = (await db.query(`SELECT id,student_id,assistant_id,TO_CHAR(day,'YYYY-MM-DD') AS day,channel,minutes,outcome,created_at,removed_at
            FROM school_assist_contacts WHERE removed_at IS NULL AND TO_CHAR(day,'YYYY-MM')=ANY($1::text[])`, [monthKeys])).rows;
        const groups = new Map();
        for (const r of rows) { const k = r.day.slice(0, 7) + '_' + r.assistant_id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
        // O'quvchi kurs boshlagan kundan oldingi aloqa sanalmaydi (assist.monthReport bilan bir xil — before_start).
        const starts = new Map(students.map(r => [r.id, assist.studentStartOf(r.extra_data)]).filter(([, d]) => d));
        for (const [k, list] of groups) for (const st of assist.countMonth(list, { starts }).students) for (const i of st.items) {
            if (i.status !== 'counted') continue;
            assistantContacts[k] ||= {}; assistantContacts[k][st.studentId] ||= {}; assistantContacts[k][st.studentId][Number(i.day.slice(8))] = 1;
        }
    }
    const makeups = (await db.query("SELECT to_regclass('public.school_makeups')::text AS t")).rows[0]?.t
        ? (await db.query(`SELECT id, student_id, teacher_id, kind, status, TO_CHAR(held_date,'YYYY-MM-DD') AS held_date, TO_CHAR(missed_date,'YYYY-MM-DD') AS missed_date FROM school_makeups
            WHERE status='approved' AND held_date IS NOT NULL AND TO_CHAR(held_date,'YYYY-MM')=ANY($1::text[])`, [monthKeys])).rows
            .map(r => ({ id: r.id, studentId: r.student_id, teacherId: r.teacher_id, kind: r.kind, status: r.status, heldDate: r.held_date, missedDate: r.missed_date || null })) : [];
    // Asosiy ustoz almashish tarixi — bir kun ikki ustoz blokida bo'lsa, o'sha kungi ustozga (payrollEngine teacherOnDay).
    const teacherHistory = (await db.query("SELECT to_regclass('public.school_teacher_history')::text AS t")).rows[0]?.t
        ? (await db.query(`SELECT student_id, teacher_id, TO_CHAR(from_date,'YYYY-MM-DD') AS from_date FROM school_teacher_history ORDER BY from_date`)).rows
            .map(r => ({ studentId: r.student_id, teacherId: r.teacher_id, fromDate: r.from_date })) : [];
    // O'quvchi holati (muzlatilgan / chiqib ketgan) sana bo'yicha — o'sha kundagi "Keldi"/qoplash asosiy ustozga sanalmaydi (payrollEngine).
    const studentStatus = {};
    if ((await db.query("SELECT to_regclass('public.school_student_status')::text AS t")).rows[0]?.t) {
        for (const r of (await db.query(`SELECT student_id, status, TO_CHAR(from_date,'YYYY-MM-DD') AS from_date, TO_CHAR(to_date,'YYYY-MM-DD') AS to_date, created_at
            FROM school_student_status WHERE cancelled_at IS NULL ORDER BY from_date, created_at`)).rows)
            (studentStatus[r.student_id] ||= []).push({ status: r.status, from_date: r.from_date, to_date: r.to_date, created_at: r.created_at });
    }
    const json = (await db.query("SELECT key,data FROM json_data WHERE key=ANY($1::text[])", [['salesPlan', 'bonusHistory', 'bonusData', 'cashFlow']])).rows;
    const blob = Object.fromEntries(json.map(r => [r.key, r.data]));
    return { academicPolicy: 'dual-role-v1', teacherAttendancePolicy: 'all-days-v1', paymentRecords,
        assistantPolicy: 'contacts-v1', assistantContactsFrom: ASSIST_CONTACTS_FROM, assistantContacts,
        makeupPolicy: 'approved-v1', makeupPolicyFrom: MAKEUP_POLICY_FROM, makeups, teacherHistory, studentStatus, hrEmployees: employees.map(r => ({ id: r.id, name: r.name, role: r.role, lang: r.lang, avatar: r.avatar, dualRole: r.dual_role === true,
        status: r.status, startDate: r.start_date, joinDate: r.join_date, endDate: r.end_date || '', kpiTemplateId: r.kpi_template_id })),
        teachers: teachers.map(r => ({ id: r.id, schedulePattern: r.schedule_pattern, lessonDuration: r.lesson_duration })),
        students: students.map(r => ({ ...(r.extra_data || {}), id: r.id, name: r.name, subject: r.subject,
            teacherId: r.teacher_id, assistantTeacherId: r.assistant_teacher_id, lessonDuration: r.lesson_duration,
            lessonDayOfWeek: r.lesson_day_of_week ?? null })),
        leads: { english: leads.filter(r => r.language !== 'russian').map(mapLead), russian: leads.filter(r => r.language === 'russian').map(mapLead) },
        mainAttendance: await attendance('main_attendance'), assistantAttendance: await attendance('assistant_attendance'),
        salesPlan: blob.salesPlan || {}, bonusHistory: Array.isArray(blob.bonusHistory) ? blob.bonusHistory : [],
        bonusData: blob.bonusData || {}, cashFlow: Array.isArray(blob.cashFlow) ? blob.cashFlow : [] };
}
function mapLead(r) { return { ...(r.extra_data || {}), id: r.id, managerId: r.manager_id, status: r.status, deletedAt: r.deleted_at }; }
async function settings(db, lang) {
    const row = (await db.query('SELECT * FROM salary_kpi_settings WHERE language=$1', [lang])).rows[0];
    if (!row) throw error(503, 'KPI sozlamalari hali tayyor emas');
    return { data: row.data, revision: row.revision };
}
function hash(value) { return createHash('sha256').update(stableJson(value)).digest('hex'); }
function createBasis(source, config, confirmation, row, rows) {
    const ids = row.role === 'rop' ? source.hrEmployees.filter(e => engine.role(e) === 'sales' && engine.language(e) === engine.language(source.hrEmployees.find(e => e.id === row.employeeId) || {})).map(e => e.id) : [];
    ids.push(row.employeeId);
    const contacted = new Set(Object.entries(source.assistantContacts || {}).filter(([k]) => k.endsWith('_' + row.employeeId)).flatMap(([, v]) => Object.keys(v)));
    // Oy o'rtasida boshqa ustozga o'tgan o'quvchi — shu ustoz o'tgan darslari hisobda (breakdown) bo'lsa, asosga ham kiradi.
    const taught = new Set((row.breakdown || []).filter(b => b.dutyRole !== 'assistant' && b.unit !== 'contact').map(b => b.studentId));
    const students = source.students.filter(s => row.role === 'teacher' ? s.teacherId === row.employeeId || taught.has(s.id)
        || (source.academicPolicy === 'dual-role-v1' && (s.assistantTeacherId === row.employeeId || contacted.has(s.id)))
        : row.role === 'assistant' ? s.assistantTeacherId === row.employeeId || contacted.has(s.id) : false)
        .map(s => ({ id: s.id, name: s.name, subject: s.subject, teacherId: s.teacherId, assistantTeacherId: s.assistantTeacherId,
            lessonDuration: s.lessonDuration, lessonDayOfWeek: s.lessonDayOfWeek ?? null, startDate: s.startDate, joinDate: s.joinDate,
            ...(Array.isArray(s.scheduleHistory) && s.scheduleHistory.length ? { scheduleHistory: s.scheduleHistory } : {}) }));
    return { version: 2, academicPolicy: source.academicPolicy, teacherAttendancePolicy: source.teacherAttendancePolicy,
        assistantPolicy: source.assistantPolicy, assistantContactsFrom: source.assistantContactsFrom,
        makeupPolicy: source.makeupPolicy, makeupPolicyFrom: source.makeupPolicyFrom,
        paymentPolicy: Array.isArray(source.paymentRecords) ? 'receipts-v1' : 'closed-deals-v1', settings: config.data, revision: config.revision, confirmation,
        hrEmployees: source.hrEmployees.filter(e => ids.includes(e.id)).map(({ avatar, ...e }) => e),
        teachers: source.teachers.filter(t => t.id === row.employeeId), students,
        salesPlan: source.salesPlan, bonusData: source.bonusData,
        incoming: Object.fromEntries(rows.filter(r => ids.includes(r.employeeId)).map(r => [r.employeeId, r.adjustments || []])) };
}
async function correctionProposals(db, p, lang) {
    const paid = (await db.query(`SELECT *,TO_CHAR(period_start,'YYYY-MM-DD') AS start_key,
        TO_CHAR(period_end,'YYYY-MM-DD') AS end_key FROM salary_transactions
        WHERE language=$1 AND status='paid' AND period_end < $2 ORDER BY period_end,id`, [lang, p.start])).rows;
    if (!paid.length) return [];
    const ledger = (await db.query(`SELECT a.*,COALESCE(SUM(ap.amount),0) AS consumed FROM salary_adjustments a
        LEFT JOIN salary_adjustment_applications ap ON ap.adjustment_id=a.id
        WHERE a.source_transaction_id=ANY($1::text[]) GROUP BY a.id ORDER BY a.created_at,a.id`, [paid.map(r => r.id)])).rows;
    const cache = new Map(), proposals = [];
    for (const original of paid) {
        const old = original.calculation, basis = original.basis;
        const records = ledger.filter(a => a.source_transaction_id === original.id);
        const applied = records.reduce((sum, a) => sum + Number(a.consumed), 0);
        const originalBase = Number(original.amount) - Number(old.adjustmentTotal || 0);
        if (!basis?.settings || !basis.hrEmployees?.length) {
            const manual = records.find(a => a.status === 'approved' && a.manual);
            if (manual) {
                const amount = Number(manual.amount) - Number(manual.consumed);
                proposals.push({ sourceTransactionId: original.id, employeeId: original.employee_id, name: old.name,
                    role: old.role, roleLabel: old.roleLabel, avatar: old.avatar || '', sourceStart: original.start_key, sourceEnd: original.end_key,
                    originalBase, correctedTotal: Number(manual.corrected_total), applied, amount,
                    status: 'approved', manual: true, adjustmentId: manual.id, evaluationHash: manual.evaluation_hash,
                    reviewHash: hash({ evaluationHash: manual.evaluation_hash, amount, applied }),
                    warnings: ['Moliya xodimi qo‘lda tasdiqlagan: ' + manual.evidence.reason], evidence: manual.evidence });
                continue;
            }
            proposals.push({ sourceTransactionId: original.id, employeeId: original.employee_id, name: old.name,
                sourceStart: original.start_key, sourceEnd: original.end_key, legacy: true,
                warning: 'Eski to‘langan hisobda tarif/jadval nusxasi yo‘q. Avtomatik qayta baholanmaydi.' });
            continue;
        }
        const sourcePeriod = engine.period(original.start_key, original.end_key), key = sourcePeriod.start + ':' + sourcePeriod.end;
        if (!cache.has(key)) cache.set(key, await sources(db, sourcePeriod));
        const current = cache.get(key);
        // Employment contracts, tariffs and assignments are historical, not today's replacements.
        const history = { ...current, academicPolicy: basis.academicPolicy, teacherAttendancePolicy: basis.teacherAttendancePolicy,
            assistantPolicy: basis.assistantPolicy, assistantContactsFrom: basis.assistantContactsFrom,
            makeupPolicy: basis.makeupPolicy, makeupPolicyFrom: basis.makeupPolicyFrom,
            hrEmployees: basis.hrEmployees, teachers: basis.teachers || [],
            students: basis.students || [], salesPlan: basis.salesPlan || {}, bonusData: basis.bonusData || {} };
        if (basis.paymentPolicy !== 'receipts-v1') delete history.paymentRecords;
        const recalculated = engine.calculate(history, basis.settings, sourcePeriod, lang, basis.confirmation, [], basis.incoming || {});
        const corrected = recalculated.rows.find(r => r.employeeId === original.employee_id);
        if (!corrected || corrected.blocked) {
            proposals.push({ sourceTransactionId: original.id, name: old.name, sourceStart: original.start_key,
                sourceEnd: original.end_key, legacy: true, warning: 'Eski hisobning tasdiqlangan asosini tekshirish kerak.' });
            continue;
        }
        const correctedTotal = corrected.baseTotal ?? corrected.total;
        const delta = correctedTotal - originalBase - applied;
        const evaluationHash = hash({ corrected, warnings: recalculated.warnings });
        const approved = records.find(a => a.status === 'approved');
        const remaining = approved ? Number(approved.amount) - Number(approved.consumed) : 0;
        const valid = !!approved && approved.evaluation_hash === evaluationHash && remaining === delta;
        const dismissed = records.some(a => a.status === 'dismissed' && a.evaluation_hash === evaluationHash && Number(a.amount) === delta);
        if (!delta && !approved) continue;
        proposals.push({ sourceTransactionId: original.id, employeeId: original.employee_id, name: old.name,
            role: old.role, roleLabel: old.roleLabel, avatar: old.avatar || '', sourceStart: original.start_key, sourceEnd: original.end_key,
            originalBase, correctedTotal, applied, amount: delta, evaluationHash,
            reviewHash: hash({ evaluationHash, delta, applied }),
            status: valid ? 'approved' : dismissed ? 'dismissed' : 'pending', adjustmentId: valid ? approved.id : null,
            warnings: recalculated.warnings, evidence: { originalBase, corrected, applied, warnings: recalculated.warnings } });
    }
    return proposals;
}
async function reviewManualAdjustment(pool, actor, sourceId, input) {
    const p = engine.period(input.start, input.end), lang = language(input.language);
    const amount = input.amount, reason = String(input.reason || '').trim(), requestKey = String(input.requestKey || '');
    if (!Number.isSafeInteger(amount) || !amount || Math.abs(amount) > 1000000000000) throw error(400, 'Tuzatish summasi 0 dan farqli butun son bo‘lsin');
    if (reason.length < 10 || reason.length > 1000) throw error(400, 'Sabab 10–1000 belgi bo‘lsin');
    if (!/^[a-zA-Z0-9-]{20,80}$/.test(requestKey)) throw error(400, 'So‘rov identifikatori noto‘g‘ri');
    return transaction(pool, async db => {
        const user = await access(db, actor);
        const retry = (await db.query('SELECT * FROM salary_adjustments WHERE request_key=$1', [requestKey])).rows[0];
        if (retry) {
            if (retry.source_transaction_id !== sourceId || retry.language !== lang || Number(retry.amount) !== amount || retry.evidence.reason !== reason) throw error(409, 'Bu so‘rov identifikatori avval ishlatilgan');
            return { ok: true, alreadyApproved: true };
        }
        const original = (await db.query("SELECT *,TO_CHAR(period_start,'YYYY-MM-DD') AS start_key,TO_CHAR(period_end,'YYYY-MM-DD') AS end_key FROM salary_transactions WHERE id=$1 FOR UPDATE", [sourceId])).rows[0];
        if (!original || original.status !== 'paid' || original.language !== lang || original.end_key >= p.start) throw error(400, 'Faqat oldingi to‘langan davrni tuzatish mumkin');
        if (original.basis) throw error(400, 'Bu hisobning farqi avtomatik hisoblanadi; avtomatik tuzatishni tekshiring');
        if ((await db.query("SELECT id FROM salary_adjustments WHERE source_transaction_id=$1 AND status='approved'", [sourceId])).rows.length) throw error(409, 'Avval mavjud tasdiqlangan tuzatishni yakunlang yoki bekor qiling');
        const applied = Number((await db.query(`SELECT COALESCE(SUM(ap.amount),0) AS total FROM salary_adjustment_applications ap
            JOIN salary_adjustments a ON a.id=ap.adjustment_id WHERE a.source_transaction_id=$1`, [sourceId])).rows[0].total);
        const originalBase = Number(original.amount) - Number(original.calculation.adjustmentTotal || 0);
        const id = randomUUID(), evidence = { manual: true, reason, originalBase, applied };
        await db.query(`INSERT INTO salary_adjustments(id,source_transaction_id,employee_id,language,amount,corrected_total,
            evaluation_hash,evidence,status,reviewed_by,manual,request_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'approved',$9,TRUE,$10)`,
        [id, sourceId, original.employee_id, lang, amount, originalBase + applied + amount, hash({ sourceId, requestKey, amount, reason }), JSON.stringify(evidence), user.id, requestKey]);
        await audit(db, user, 'manual-adjustment-approve', id, null, { sourceTransactionId: sourceId, amount, reason, applied });
        return { ok: true };
    });
}
async function reviewAdjustment(pool, actor, sourceId, input) {
    const p = engine.period(input.start, input.end), lang = language(input.language);
    if (!['approve', 'dismiss'].includes(input.decision)) throw error(400, 'Tuzatish qarorini tanlang');
    return transaction(pool, async db => {
        const user = await access(db, actor), proposals = await correctionProposals(db, p, lang);
        const proposal = proposals.find(r => r.sourceTransactionId === sourceId);
        if (!proposal || proposal.legacy || proposal.reviewHash !== input.reviewHash) throw error(409, 'Tuzatish ma’lumotlari o‘zgargan. Yangilang');
        if (proposal.status === 'approved' && input.decision === 'approve') return { ok: true, alreadyApproved: true };
        if (proposal.status === 'dismissed' && input.decision === 'dismiss') return { ok: true, alreadyDismissed: true };
        const previous = (await db.query("SELECT * FROM salary_adjustments WHERE source_transaction_id=$1 AND status='approved' FOR UPDATE", [sourceId])).rows;
        await db.query("UPDATE salary_adjustments SET status='superseded' WHERE source_transaction_id=$1 AND status='approved'", [sourceId]);
        let id = null;
        if (proposal.amount) {
            id = randomUUID();
            await db.query(`INSERT INTO salary_adjustments(id,source_transaction_id,employee_id,language,amount,corrected_total,
                evaluation_hash,evidence,status,reviewed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [id, sourceId, proposal.employeeId, lang, proposal.amount, proposal.correctedTotal, proposal.evaluationHash,
                JSON.stringify(proposal.evidence), input.decision === 'approve' ? 'approved' : 'dismissed', user.id]);
        }
        await audit(db, user, 'adjustment-' + input.decision, id || sourceId, previous, proposal);
        return { ok: true };
    });
}
// ── Xodimning maosh davri (6-dekabr, direktor qarori) ─────────────────────────
// cycle_day = 26 → "dekabr" maoshi 26-noyabr … 25-dekabr (oyning shu kunidan keyingi oyning (kun−1) sanasigacha).
// settled_through = shu sanagacha (shu kun ham) maosh CRM'dan tashqarida to'langan — o'sha kunlar hech qachon qayta sanalmaydi
// va Moliyaga xarajat yozilmaydi. Faqat ustoz/yordamchi darslariga ta'sir qiladi; jarimalar oy bo'yicha qoladi.
const CYCLES_SCHEMA = `CREATE TABLE IF NOT EXISTS payroll_pay_cycles (
    employee_id TEXT PRIMARY KEY, cycle_day INTEGER NOT NULL DEFAULT 1 CHECK (cycle_day BETWEEN 1 AND 28),
    settled_through DATE, note TEXT DEFAULT '', updated_by TEXT DEFAULT '', updated_at TIMESTAMPTZ DEFAULT NOW())`;
function addDays(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function shiftDay(month, d, day) { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + d, day)).toISOString().slice(0, 10); }
async function payCycles(db) {
    if (!(await db.query("SELECT to_regclass('public.payroll_pay_cycles')::text AS t")).rows[0]?.t) return new Map();
    return new Map((await db.query(`SELECT employee_id, cycle_day, TO_CHAR(settled_through,'YYYY-MM-DD') AS settled_through, note
        FROM payroll_pay_cycles`)).rows.map(r => [r.employee_id, { cycleDay: Number(r.cycle_day) || 1, settledThrough: r.settled_through || null, note: r.note || '' }]));
}
// Davr p uchun xodimning maosh oynasi. p to'liq kalendar oy bo'lsa va sikl kuni > 1 — oldingi oyning shu kunidan boshlanadi.
function payWindow(p, c) {
    const fullMonth = p.start.slice(8) === '01' && p.end === monthPeriod(p.start.slice(0, 7)).end;
    let start = p.start, end = p.end, from = p.start;
    if (c.cycleDay > 1 && fullMonth) {
        const month = p.start.slice(0, 7);
        start = shiftDay(month, -1, c.cycleDay); end = shiftDay(month, 0, c.cycleDay - 1); from = shiftDay(month, -1, 1);
    }
    if (c.settledThrough && c.settledThrough >= start) start = addDays(c.settledThrough, 1);
    return { start, end, from, cycleDay: c.cycleDay, settledThrough: c.settledThrough };
}
async function calculate(db, p, lang, withCorrections = true) {
    const cycles = await payCycles(db);
    const windows = new Map([...cycles].map(([id, c]) => [id, payWindow(p, c)]));
    const loadFrom = [...windows.values()].reduce((a, w) => w.from < a ? w.from : a, p.start);
    const source = await sources(db, loadFrom < p.start ? engine.period(loadFrom, p.end) : p), config = await settings(db, lang);
    for (const e of source.hrEmployees) {
        const w = windows.get(e.id);
        if (!w) continue;
        e.payWindow = { start: w.start, end: w.end, cycleDay: w.cycleDay, settledThrough: w.settledThrough };
        if (w.from < p.start) e.payPeriod = { start: w.from, end: p.end };
    }
    const c = (await db.query(`SELECT * FROM salary_plan_confirmations WHERE language=$1 AND period_start=$2 AND period_end=$3`, [lang, p.start, p.end])).rows[0];
    const confirmation = c ? { amount: Number(c.amount), actorName: c.actor_name, confirmedAt: c.confirmed_at } : null;
    const saved = (await db.query(`SELECT * FROM salary_transactions WHERE language=$1 AND period_start=$2 AND period_end=$3`, [lang, p.start, p.end])).rows;
    const proposals = withCorrections ? await correctionProposals(db, p, lang) : [];
    const incoming = {};
    for (const proposal of proposals.filter(r => r.status === 'approved')) {
        incoming[proposal.employeeId] ||= [];
        incoming[proposal.employeeId].push({ id: proposal.adjustmentId, sourceTransactionId: proposal.sourceTransactionId,
            sourceStart: proposal.sourceStart, sourceEnd: proposal.sourceEnd, amount: proposal.amount });
        if (!source.hrEmployees.some(e => e.id === proposal.employeeId && engine.language(e) === lang)) {
            source.hrEmployees.push({ id: proposal.employeeId, name: proposal.name, role: proposal.role === 'sales' ? 'sotuv-menejeri'
                : proposal.role === 'teacher' ? (lang === 'russian' ? 'rus-oqituvchi' : 'ingliz-oqituvchi') : proposal.role === 'assistant' ? 'yordamchi' : 'rop',
                lang, startDate: p.start, _correctionOnly: true });
        }
    }
    const result = engine.calculate(source, config.data, p, lang, confirmation, saved.filter(t => t.status === 'paid').map(t => t.calculation), incoming);
    const rows = result.rows.map(row => {
        const transaction = saved.find(t => t.employee_id === row.employeeId);
        if (transaction?.status === 'paid') return { ...transaction.calculation, transactionId: transaction.id, status: 'paid', paidAt: transaction.paid_at, frozen: true };
        return { ...row, transactionId: transaction?.id || null, status: 'unpaid', saved: !!transaction,
            stale: !!transaction && stableJson(transaction.calculation) !== stableJson(row) };
    });
    // Paid employees remain visible even after HR deletion/reassignment.
    for (const t of saved) if (t.status === 'paid' && !rows.some(r => r.employeeId === t.employee_id)) rows.push({ ...t.calculation, transactionId: t.id, status: 'paid', paidAt: t.paid_at, frozen: true });
    const bases = Object.fromEntries(result.rows.filter(r => !saved.some(t => t.employee_id === r.employeeId && t.status === 'paid'))
        .map(row => [row.employeeId, createBasis(source, config, confirmation, row, result.rows)]));
    return { ...result, rows, corrections: proposals.map(({ evidence, evaluationHash, ...r }) => r),
        total: rows.reduce((sum, r) => sum + r.total, 0), revision: config.revision,
        sourceHash: hash({ result, revision: config.revision }), _bases: bases };
}
// ── Qo'lga summa: YAGONA hisob (direktor qarori, 11-noyabr) ─────────────────
// qo'lga = maosh (server hisobi, tasdiqlangan tuzatishlar bilan) + "Toza oy" − jarimalar (chegara bilan), 0 dan kam emas.
// Admin Maoshlar (preview), xodim "Mening maoshim" (mySalary), jarima kabineti (fines.mine) va kassa chiqimi
// (markPaid muzlatadi → finance.recordSalaryPayment) shu yerdan oladi. Brauzer yuborgan summa ishlatilmaydi.
function monthPeriod(month) {
    const [y, m] = month.split('-').map(Number);
    return engine.period(month + '-01', new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10));
}
// Xodimning shu oydagi maosh qismlari: jonli hisob (o'z tili) + boshqa til bo'yicha shakllantirilgan hisoblar (bo'lsa).
// live: { lang, row } — chaqiruvchi allaqachon calculate() qilgan bo'lsa (bir xil raqam kafolati).
async function salaryParts(db, employeeId, month, live = null, cache = new Map()) {
    let lang = live?.lang, row = live?.row;
    if (!live) {
        const emp = (await db.query('SELECT id,role,lang FROM hr_employees WHERE id=$1', [employeeId])).rows[0];
        const saved = (await db.query("SELECT language FROM salary_transactions WHERE employee_id=$1 AND TO_CHAR(period_start,'YYYY-MM')=$2 ORDER BY language LIMIT 1", [employeeId, month])).rows[0];
        lang = emp ? engine.language(emp) : saved?.language || 'english';
        if (!cache.has(lang)) cache.set(lang, calculate(db, monthPeriod(month), lang));
        row = (await cache.get(lang)).rows.find(r => r.employeeId === employeeId) || null;
    }
    const parts = row ? [{ id: row.transactionId || 'live:' + lang, lang, amount: Math.max(0, Number(row.total) || 0), status: row.status || 'unpaid', live: !row.transactionId }] : [];
    const other = (await db.query(`SELECT id,language,amount,status FROM salary_transactions WHERE employee_id=$1 AND language<>$2
        AND TO_CHAR(period_start,'YYYY-MM')=$3 ORDER BY language,id`, [employeeId, lang, month])).rows;
    for (const t of other) parts.push({ id: t.id, lang: t.language, amount: Math.max(0, Number(t.amount) || 0), status: t.status });
    return parts.sort((a, b) => (a.lang === b.lang ? 0 : a.lang === 'english' ? -1 : 1));
}
async function monthSalary(db, employeeId, month, cache) {
    return (await salaryParts(db, employeeId, month, null, cache)).reduce((n, p) => n + p.amount, 0);
}
async function frozenSettlements(db, ids) {
    if (!ids.length || !(await db.query("SELECT to_regclass('salary_fine_settlements') AS t")).rows[0].t) return new Map();
    return new Map((await db.query('SELECT * FROM salary_fine_settlements WHERE salary_id=ANY($1::text[])', [ids])).rows.map(r => [r.salary_id, r]));
}
async function takeHome(db, employeeId, month, live = null, cache) {
    const fines = require('./fines'), rules = require('./fines/rules');
    const parts = await salaryParts(db, employeeId, month, live, cache);
    const salary = parts.reduce((n, p) => n + p.amount, 0);
    const s = await fines.settlement(db, employeeId, month, salary);
    const frozen = await frozenSettlements(db, parts.map(p => p.id));
    // 11-noyabr (sharh): avval yopilgan qismlar (muzlatilgan yoki yangi qoidadan oldin "Berildi") o'z ulushini saqlaydi;
    // oylik jarima/bonusning QOLGANI faqat ochiq qismlarga taqsimlanadi (ikki marta ham, kam ham ayirilmaydi).
    const shares = {}, open = [];
    let usedDed = 0, usedBonus = 0;
    for (const p of parts) {
        const f = frozen.get(p.id);
        if (f) { shares[p.id] = { amount: Number(f.salary), bonus: Number(f.bonus), deducted: Number(f.fine_deducted), takeHome: Number(f.take_home), frozen: true }; usedDed += Number(f.fine_deducted); usedBonus += Number(f.bonus); }
        else if (p.status === 'paid') shares[p.id] = { amount: p.amount, bonus: 0, deducted: 0, takeHome: p.amount, legacy: true };
        else open.push(p);
    }
    Object.assign(shares, rules.splitTakeHome(open, { deducted: Math.max(0, (Number(s.deducted) || 0) - usedDed), bonus: Math.max(0, (Number(s.bonus) || 0) - usedBonus) }));
    const list = parts.map(p => ({ ...shares[p.id], id: p.id, lang: p.lang }));
    return { month, salary, takeHome: list.reduce((n, x) => n + x.takeHome, 0), fineDeducted: list.reduce((n, x) => n + x.deducted, 0),
        cleanBonus: list.reduce((n, x) => n + x.bonus, 0), fineGross: s.gross, fineWashed: s.washed, fineNet: s.net, fineCap: s.cap,
        fineCount: s.count || 0, eligible: s.eligible !== false, parts: list };
}
// Qatorga qo'lga maydonlarini qo'shish (calculate() natijasi o'zgarmaydi — stale tekshiruviga ta'sir qilmaydi).
async function withTakeHome(db, p, lang, rows) {
    const month = String(p.start).slice(0, 7), out = [];
    for (const row of rows) {
        if (!row.employeeId) { out.push(row); continue; }
        try {
            const th = await takeHome(db, row.employeeId, month, { lang, row });
            const own = th.parts.find(x => x.lang === lang) || {};
            out.push({ ...row, takeHome: th.takeHome, fineDeducted: th.fineDeducted, cleanBonus: th.cleanBonus, fineGross: th.fineGross,
                fineWashed: th.fineWashed, fineCap: th.fineCap, fineCount: th.fineCount, fineEligible: th.eligible,
                salaryMonthTotal: th.salary, multiLang: th.parts.length > 1, langTakeHome: own.takeHome ?? row.total, settlementFrozen: !!own.frozen, settlementLegacy: !!own.legacy });
        } catch (e) { console.error('[payroll/takeHome]', e.message); out.push(row); }
    }
    return out;
}
async function preview(pool, actor, input) {
    const p = engine.period(input.start, input.end), lang = language(input.language);
    return transaction(pool, async db => {
        await access(db, actor);
        const { _bases, ...result } = await calculate(db, p, lang);
        result.rows = await withTakeHome(db, p, lang, result.rows);
        // Plitka — faqat shu til ulushi (ikki tilli xodimning boshqa tildagi maoshi bu yerga qo'shilmaydi).
        result.takeHomeTotal = result.rows.reduce((n, r) => n + (r.langTakeHome ?? r.takeHome ?? r.total), 0);
        // Moliya yopgan oy: "Berildi"da qo'lga summa muzlatilmaydi — kassaga to'liq summa yoziladi (ogohlantirish uchun).
        try {
            const lk = (await db.query("SELECT to_regclass('fin_period_locks') AS t")).rows[0].t ? (await db.query('SELECT MAX(month) AS m FROM fin_period_locks')).rows[0].m : null;
            result.monthLocked = !!lk && String(p.end).slice(0, 7) <= (lk instanceof Date ? lk.toISOString() : String(lk)).slice(0, 7);
        } catch { result.monthLocked = false; }
        return result;
    });
}
// Moliya "Umumiy" va Investor uchun: davr maosh qatorlari (qo'lga summa bilan). Kirish huquqini chaqiruvchi tekshiradi.
async function periodRows(pool, start, end, lang) {
    return transaction(pool, db => periodRowsIn(db, start, end, lang));
}
// Chaqiruvchining tranzaksiyasi (bir xil ma'lumot nusxasi) ichida — faqat o'qiydi.
async function periodRowsIn(db, start, end, lang) {
    const p = engine.period(start, end);
    language(lang);
    return withTakeHome(db, p, lang, (await calculate(db, p, lang)).rows);
}
async function saveSettings(pool, actor, lang, value, revision) {
    language(lang); const data = engine.validateSettings(value);
    return transaction(pool, async db => {
        const user = await access(db, actor), before = await settings(db, lang);
        // Vazifalar ajratilishi: KPI/bonus formulasi maoshni belgilaydi — faqat rahbar o'zgartiradi.
        if (!user.director) throw error(403, 'Maosh sozlamalarini faqat rahbar (admin/boshliq) o‘zgartiradi');
        if (before.revision !== revision) throw error(409, 'Sozlamalar boshqa xodim tomonidan yangilangan. Sahifani yangilang');
        await db.query('UPDATE salary_kpi_settings SET data=$2,revision=revision+1,updated_at=NOW() WHERE language=$1', [lang, JSON.stringify(data)]);
        await audit(db, user, 'settings', lang, before.data, data);
        return { data, revision: revision + 1 };
    });
}
async function confirmPlan(pool, actor, input) {
    const p = engine.period(input.start, input.end), lang = language(input.language);
    return transaction(pool, async db => {
        const user = await access(db, actor), source = await sources(db, p);
        const amount = engine.salesPlan(source, lang, p);
        if (amount === null || amount <= 0) throw error(400, 'Avval Sotuv rejasi sahifasida o‘rtacha reja kiriting');
        if (amount !== input.amount) throw error(409, 'Sotuv rejasi o‘zgargan. Yangilab qayta tasdiqlang');
        const before = (await db.query('SELECT * FROM salary_plan_confirmations WHERE language=$1 AND period_start=$2 AND period_end=$3', [lang, p.start, p.end])).rows[0];
        await db.query(`INSERT INTO salary_plan_confirmations(language,period_start,period_end,amount,actor_id,actor_name)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(language,period_start,period_end) DO UPDATE
            SET amount=EXCLUDED.amount,actor_id=EXCLUDED.actor_id,actor_name=EXCLUDED.actor_name,confirmed_at=NOW()`, [lang, p.start, p.end, amount, user.id, user.name]);
        await audit(db, user, 'confirm-plan', `${lang}:${p.start}:${p.end}`, before, { amount });
        return { ok: true };
    });
}
async function accrue(pool, actor, input) {
    const p = engine.period(input.start, input.end), lang = language(input.language);
    return transaction(pool, async db => {
        const user = await access(db, actor), result = await calculate(db, p, lang);
        if (result.sourceHash !== input.sourceHash) throw error(409, 'Manba ma’lumotlari o‘zgardi. Qayta hisoblang');
        if (result.rows.some(r => r.blocked && r.status !== 'paid')) throw error(400, 'ROP uchun rejani tasdiqlang');
        for (const display of result.rows) {
            if (display.status === 'paid') continue;
            const overlap = (await db.query(`SELECT id FROM salary_transactions WHERE employee_id=$1 AND status='paid'
                AND period_start <= $3 AND period_end >= $2`, [display.employeeId, p.start, p.end])).rows;
            if (overlap.length) throw error(409, display.name + ': ushbu davr oldin to‘langan davr bilan kesishadi');
            const { transactionId, status, saved, stale, ...row } = display;
            const before = (await db.query('SELECT calculation FROM salary_transactions WHERE employee_id=$1 AND period_start=$2 AND period_end=$3', [row.employeeId, p.start, p.end])).rows[0];
            const id = transactionId || randomUUID();
            await db.query(`INSERT INTO salary_transactions(id,employee_id,language,period_start,period_end,amount,calculation,source_hash,basis)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(employee_id,period_start,period_end) DO UPDATE
                SET amount=EXCLUDED.amount,calculation=EXCLUDED.calculation,source_hash=EXCLUDED.source_hash,basis=EXCLUDED.basis,updated_at=NOW()
                WHERE salary_transactions.status='unpaid'`, [id, row.employeeId, lang, p.start, p.end, row.total,
                    JSON.stringify(row), result.sourceHash, JSON.stringify(result._bases[row.employeeId])]);
            await audit(db, user, 'accrue', id, before?.calculation, row);
        }
        return { ok: true };
    });
}
async function markPaid(pool, actor, id) {
    return transaction(pool, async db => {
        const user = await access(db, actor);
        const row = (await db.query("SELECT *,TO_CHAR(period_start,'YYYY-MM-DD') AS start_key,TO_CHAR(period_end,'YYYY-MM-DD') AS end_key FROM salary_transactions WHERE id=$1 FOR UPDATE", [id])).rows[0];
        if (!row) throw error(404, 'Maosh hisobi topilmadi');
        if (row.status === 'paid') return { ok: true, alreadyPaid: true };
        // Hisoblagan xodim o'zi "to'landi" deb tasdiqlay olmaydi (ikki kishi nazorati), rahbar bundan mustasno.
        // Bu hisobni qachondir hisoblagan har qanday xodim (faqat oxirgisi emas) uni tasdiqlay olmaydi.
        const accruedBy = (await db.query("SELECT 1 FROM salary_audit WHERE action='accrue' AND entity_id=$1 AND actor_id=$2 LIMIT 1", [id, user.id])).rows.length ? user.id : null;
        if (!user.director && accruedBy && accruedBy === user.id) throw error(403, 'Maoshni hisoblagan xodim uni o‘zi tasdiqlay olmaydi — boshqa moliya xodimi yoki rahbar tasdiqlaydi');
        if (Number(row.amount) < 0) throw error(400, 'Manfiy hisobni to‘langan deb belgilab bo‘lmaydi');
        const p = engine.period(row.start_key, row.end_key);
        const current = await calculate(db, p, row.language);
        const fresh = current.rows.find(r => r.employeeId === row.employee_id);
        if (!fresh || fresh.stale || fresh.blocked) throw error(409, 'Hisob eskirgan. Maoshlarni qayta shakllantiring');
        const overlap = (await db.query(`SELECT id FROM salary_transactions WHERE employee_id=$1 AND status='paid'
            AND period_start <= $3 AND period_end >= $2`, [row.employee_id, p.start, p.end])).rows;
        if (overlap.length) throw error(409, 'Ushbu davrning maoshi oldin to‘langan');
        for (const adjustment of row.calculation.adjustments || []) {
            const ledger = (await db.query(`SELECT a.*,COALESCE(SUM(ap.amount),0) AS consumed FROM salary_adjustments a
                LEFT JOIN salary_adjustment_applications ap ON ap.adjustment_id=a.id WHERE a.id=$1 GROUP BY a.id`, [adjustment.id])).rows[0];
            const remaining = ledger ? Number(ledger.amount) - Number(ledger.consumed) : 0;
            if (!ledger || ledger.status !== 'approved' || ledger.employee_id !== row.employee_id || ledger.language !== row.language
                || Math.sign(remaining) !== Math.sign(adjustment.amount) || Math.abs(adjustment.amount) > Math.abs(remaining)) {
                throw error(409, 'Tuzatish boshqa hisobda ishlatilgan yoki o‘zgargan. Qayta shakllantiring');
            }
            await db.query(`INSERT INTO salary_adjustment_applications(adjustment_id,salary_transaction_id,amount)
                VALUES($1,$2,$3)`, [adjustment.id, id, adjustment.amount]);
            if (remaining === adjustment.amount) await db.query("UPDATE salary_adjustments SET status='settled' WHERE id=$1", [adjustment.id]);
            await audit(db, user, 'adjustment-apply', adjustment.id, { remaining }, { salaryTransactionId: id, amount: adjustment.amount, remaining: remaining - adjustment.amount });
        }
        // Qo'lga summani muzlatish (jarima ayirildi, "Toza oy" qo'shildi) — kassa chiqimi va foyda-zarar shundan oladi.
        // Moliya yopgan oyga tushsa — muzlatilmaydi (yopilgan hisobot o'zgarmasin), eski qoida: to'liq summa.
        const month = p.start.slice(0, 7);
        const locked = (await db.query("SELECT to_regclass('fin_period_locks') AS t")).rows[0].t
            ? (await db.query('SELECT MAX(month) AS m FROM fin_period_locks')).rows[0].m : null;
        let settlement = null;
        if (!locked || p.end.slice(0, 7) > locked) {
            const th = await takeHome(db, row.employee_id, month, { lang: row.language, row: { transactionId: id, total: Number(row.amount), status: 'unpaid' } });
            const own = th.parts.find(x => x.id === id);
            if (own && !own.frozen) {
                settlement = { salary: own.amount, fineDeducted: own.deducted, bonus: own.bonus, takeHome: own.takeHome };
                await db.query(`INSERT INTO salary_fine_settlements(salary_id,employee_id,month,salary,fine_deducted,bonus,take_home,detail,actor_id)
                    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(salary_id) DO NOTHING`, [id, row.employee_id, month, own.amount, own.deducted, own.bonus, own.takeHome,
                    JSON.stringify({ monthSalary: th.salary, fineGross: th.fineGross, fineWashed: th.fineWashed, fineCap: th.fineCap, fineCount: th.fineCount }), user.id]);
            }
        }
        await db.query("UPDATE salary_transactions SET status='paid',paid_at=NOW(),paid_by=$2,updated_at=NOW() WHERE id=$1", [id, user.id]);
        await audit(db, user, 'mark-paid', id, { status: 'unpaid' }, { status: 'paid', amount: row.amount, settlement });
        // No cash withdrawal here. A future expense transaction links its ID to cash_expense_id.
        return { ok: true };
    });
}
// "Mening maoshim": xodim faqat O'ZINING hisobini ko'radi. Xodim users.email
// ↔ hr_employees.login orqali aniqlanadi; boshqa xodimlar ma'lumoti qaytmaydi.
// Faqat o'qish — maosh qulfi (advisory lock) olinmaydi, hech narsa yozilmaydi.
const OWN_FIELDS = ['roleLabel', 'role', 'fixed', 'turnover', 'commission', 'bonus', 'total', 'lessons', 'studentCount',
    'mainTotal', 'mainLessons', 'assistantTotal', 'assistantLessons', 'completion', 'rate', 'adjustmentTotal', 'blocked', 'status', 'paidAt',
    'takeHome', 'fineDeducted', 'cleanBonus', 'fineGross', 'fineCap', 'fineCount', 'salaryMonthTotal', 'multiLang'];
function ownView(row) {
    if (!row) return null;
    return Object.fromEntries(OWN_FIELDS.filter(k => row[k] !== undefined).map(k => [k, row[k]]));
}
function tashkentToday(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function currentMonthPeriod(now = new Date()) {
    const today = tashkentToday(now), [y, m] = today.split('-').map(Number);
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return engine.period(`${today.slice(0, 7)}-01`, end);
}
function shiftMonth(month, d) {
    const [y, m] = month.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + d, 1));
    return t.toISOString().slice(0, 7);
}
// Ustozga ko'rinadigan bitta oy: summa, bonus, jarima, qo'lga, holat va o'quvchilar bo'yicha qatorlar (faqat o'ziniki).
function monthView(month, current, v, hist) {
    const paid = v.status === 'paid' || hist?.status === 'paid';
    return { month, current, status: current ? 'live' : paid ? 'paid' : 'unpaid', saved: !!(v.transactionId || hist), paidAt: v.paidAt || hist?.paidAt || null,
        total: Number(v.total) || 0, takeHome: Number(v.takeHome ?? v.total) || 0, cleanBonus: Number(v.cleanBonus) || 0, fineDeducted: Number(v.fineDeducted) || 0,
        adjustmentTotal: Number(v.adjustmentTotal) || 0, lessons: Number(v.lessons) || 0, studentCount: Number(v.studentCount) || 0,
        breakdown: (v.breakdown || []).map(b => ({ name: b.name, lessons: b.lessons, plan: b.plan ?? b.expected, expected: b.expected, tariff: b.tariff, earned: b.earned,
            role: b.dutyRole || 'main', makeups: b.makeups || 0, unit: b.unit || null })).sort((a, b) => b.earned - a.earned) };
}
async function mySalary(pool, actor, now = new Date()) {
    const db = await pool.connect();
    try {
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const emp = (await db.query(`SELECT he.id, he.name, he.role, he.lang FROM users u
            JOIN hr_employees he ON LOWER(TRIM(he.login))=LOWER(TRIM(u.email)) WHERE u.id=$1 LIMIT 1`, [actor.id])).rows[0];
        if (!emp) { await db.query('COMMIT'); return { linked: false, current: null, history: [] }; }
        let history = (await db.query(`SELECT id, TO_CHAR(period_start,'YYYY-MM-DD') AS start, TO_CHAR(period_end,'YYYY-MM-DD') AS "end",
            amount, status, paid_at FROM salary_transactions WHERE employee_id=$1 ORDER BY period_start DESC LIMIT 12`, [emp.id])).rows;
        let frozen = new Map();
        try { frozen = await frozenSettlements(db, history.map(r => r.id).filter(Boolean)); } catch (e) { console.error('[payroll/me] qo‘lga tarixi:', e.message); }
        history = history.map(r => { const f = frozen.get(r.id); return { start: r.start, end: r.end, amount: Number(r.amount), status: r.status, paidAt: r.paid_at,
                ...(f ? { takeHome: Number(f.take_home), fineDeducted: Number(f.fine_deducted), cleanBonus: Number(f.bonus) } : {}) }; });
        const p = currentMonthPeriod(now), lang = engine.language(emp);
        let current = null;
        try {
            // Admin Maoshlar bilan AYNAN bir xil: tasdiqlangan tuzatishlar bilan, qo'lga — yagona takeHome() dan.
            const result = await calculate(db, p, lang);
            const row = result.rows.find(r => r.employeeId === emp.id);
            current = ownView(row ? (await withTakeHome(db, p, lang, [row]))[0] : null);
        } catch (e) { console.error('[payroll/me]', e.message); }
        // Har oy alohida (12-noy, direktor: "oylar qo'shilib ketmasin"): joriy + 2 ta o'tgan oy jonli hisobdan
        // (admin Maoshlar bilan aynan bir xil formula va holat), undan eskilari — yozilgan tarixdan.
        const months = [];
        for (let i = 0; i < 3; i++) {
            const month = shiftMonth(p.start.slice(0, 7), -i);
            try {
                const mp = i === 0 ? p : monthPeriod(month);
                const result = await calculate(db, mp, lang);
                const row = result.rows.find(r => r.employeeId === emp.id);
                if (!row) continue;
                const v = (await withTakeHome(db, mp, lang, [row]))[0];
                months.push(monthView(month, i === 0, v, history.find(h => String(h.start).slice(0, 7) === month)));
            } catch (e) { console.error('[payroll/me] oy', month, e.message); }
        }
        for (const h of history) {
            const month = String(h.start).slice(0, 7);
            if (months.some(m => m.month === month)) continue;
            months.push({ month, current: false, status: h.status === 'paid' ? 'paid' : 'unpaid', saved: true, paidAt: h.paidAt || null,
                total: h.amount, takeHome: h.takeHome ?? h.amount, cleanBonus: h.cleanBonus || 0, fineDeducted: h.fineDeducted || 0, breakdown: [] });
        }
        months.sort((a, b) => b.month.localeCompare(a.month));
        await db.query('COMMIT');
        return { linked: true, name: emp.name, period: p, current, history, months };
    } catch (e) {
        await db.query('ROLLBACK').catch(() => {});
        throw e;
    } finally { db.release(); }
}

async function listCycles(pool, actor) {
    return transaction(pool, async db => {
        await access(db, actor);
        return { cycles: Object.fromEntries(await payCycles(db)) };
    });
}
async function saveCycle(pool, actor, employeeId, input = {}) {
    return transaction(pool, async db => {
        const user = await access(db, actor);
        if (!user.director) throw error(403, 'Maosh davrini faqat admin oʻzgartiradi');
        const emp = (await db.query('SELECT id,name FROM hr_employees WHERE id=$1', [String(employeeId || '')])).rows[0];
        if (!emp) throw error(404, 'Xodim topilmadi');
        const cycleDay = Number(input.cycleDay ?? 1);
        if (!Number.isInteger(cycleDay) || cycleDay < 1 || cycleDay > 28) throw error(400, 'Hisob boshlanadigan kun 1 dan 28 gacha boʻlishi kerak');
        const settled = input.settledThrough ? engine.date(String(input.settledThrough)) : null;
        if (input.settledThrough && !settled) throw error(400, 'Sana notoʻgʻri');
        const note = String(input.note || '').slice(0, 500);
        const before = (await payCycles(db)).get(emp.id) || null;
        if (cycleDay === 1 && !settled) await db.query('DELETE FROM payroll_pay_cycles WHERE employee_id=$1', [emp.id]);
        else await db.query(`INSERT INTO payroll_pay_cycles(employee_id,cycle_day,settled_through,note,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,NOW())
            ON CONFLICT(employee_id) DO UPDATE SET cycle_day=EXCLUDED.cycle_day, settled_through=EXCLUDED.settled_through, note=EXCLUDED.note,
            updated_by=EXCLUDED.updated_by, updated_at=NOW()`, [emp.id, cycleDay, settled, note, user.name || user.email || '']);
        const after = { cycleDay, settledThrough: settled, note };
        await audit(db, user, 'pay-cycle', emp.id, before, after);
        return { employeeId: emp.id, name: emp.name, ...after };
    });
}

module.exports = { listCycles, saveCycle, payWindow, mySalary, ownView, takeHome, withTakeHome, monthSalary, salaryParts, monthPeriod, currentMonthPeriod, SCHEMA, initSchema, audit, access, language, transaction, sources, settings, calculate, preview, periodRows, periodRowsIn,
    createBasis, correctionProposals, reviewAdjustment, reviewManualAdjustment, saveSettings, confirmPlan, accrue, markPaid };
