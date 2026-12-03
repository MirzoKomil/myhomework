// 3-dek (direktor): kursni tugatgan yoki chiqib ketgan o'quvchi ilovaga kursdan keyin yana 30 kun kira oladi, keyin kirish yopiladi.
// Holat — school_student_status (CRM bilan bir qoida, js/attendanceRules statusOn). Muzlatilgan — kira oladi; qayta tiklansa — avtomatik ochiladi.
const GRACE_DAYS = 30;
const TTL_MS = 5 * 60 * 1000;
const cache = new Map();
const MSG = 'Kursingiz yakunlangan. Davom ettirish uchun menejeringiz bilan bog‘laning.';

function today() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
const ymd = v => v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : String(v || '').slice(0, 10);
function addDays(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

async function isClosed(db, studentId) {
    if (!studentId) return false;
    const hit = cache.get(studentId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.closed;
    let closed = false;
    try {
        const has = (await db.query(`SELECT to_regclass('school_student_status') IS NOT NULL AS ok`)).rows[0]?.ok;
        if (has) {
            const rows = (await db.query('SELECT * FROM school_student_status WHERE student_id=$1 AND cancelled_at IS NULL ORDER BY from_date, created_at', [studentId])).rows;
            const t = today();
            if (rows.length && require('../../js/attendanceRules').statusOn(rows, t) === 'left') {
                const left = rows.filter(r => r.status === 'left').pop();
                // Kelajakda qayta tiklanishi rejalashtirilgan bo'lsa — yopilmaydi.
                const back = left && rows.some(r => r.status === 'restored' && ymd(r.from_date) >= ymd(left.from_date));
                closed = !!left && !back && t >= addDays(ymd(left.from_date), GRACE_DAYS);
            }
        }
    } catch (e) { closed = false; } // tekshirib bo'lmasa — kirishni to'smaymiz
    cache.set(studentId, { closed, at: Date.now() });
    return closed;
}
module.exports = { isClosed, GRACE_DAYS, MSG };
