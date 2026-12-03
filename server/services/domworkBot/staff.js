'use strict';
const policy = require('./policy');
const payroll = require('../payroll');
const groups = require('../domworkGroups');
const reports = require('./reports');
const money = value => new Intl.NumberFormat('uz-UZ').format(Number(value) || 0).replace(/[\u00a0\u202f]/g,' ') + ' UZS';
const safe = value => String(value ?? '').slice(0,200);
const none = 'Hozircha ma’lumot yo‘q.';
// CRM'dagi lid bosqichlari (js/app.js FUNNEL_STAGES) — botda xom kalit emas, tushunarli nom va voronka tartibi.
const STAGES = [['yangi-lidlar','Yangi lidlar'],['boglanishga-urinilmoqda','Bog‘lanishga urinilmoqda'],['boglanildi','Bog‘lanildi'],['sinov-darsida','Sinov darsida'],
    ['qaror-jarayonida','Qaror jarayonida'],['keyin-sotib-olmoqchi','Keyin sotib olmoqchi'],['tolov-jarayonida','To‘lov jarayonida'],['tolov-yopildi','To‘lov yopildi']];
function stageLines(rows) {
    const order = new Map(STAGES.map(([id],i)=>[id,i])), label = new Map(STAGES);
    return rows.slice().sort((a,b)=>(order.get(a.status) ?? 99)-(order.get(b.status) ?? 99))
        .map(r => `${safe(label.get(r.status) || r.status || 'Bosqichsiz')}: ${r.count}`).join('\n');
}
// Xodimlar uchun avtomatik yaratilgan demo o'quvchilar (isStaffDemo) hech qayerda ro'yxatga kirmaydi — CRM'dagidek.
const REAL = "COALESCE(s.extra_data->>'isStaffDemo','false')<>'true'";
// CRM'dagi getTeacherAssignmentIds bilan bir xil: eski "teachers" yozuvlari (boshqa ID) ham shu ustozniki.
async function teacherIds(db, identity, assistant) {
    const ids = new Set([identity.employeeId]);
    const he = (await db.query('SELECT name,phone FROM hr_employees WHERE id=$1', [identity.employeeId])).rows[0];
    if (he && (await db.query("SELECT to_regclass('teachers') AS t")).rows[0].t) {
        const digits = String(he.phone || '').replace(/\D/g,'');
        const rows = (await db.query(`SELECT id,name,phone FROM teachers WHERE subject='russian' AND type=$1`, [assistant ? 'yordamchi' : 'asosiy'])).rows;
        for (const r of rows) {
            const d = String(r.phone || '').replace(/\D/g,'');
            if ((digits.length >= 9 && d === digits) || (he.name && String(r.name || '').trim().toLowerCase() === String(he.name).trim().toLowerCase())) ids.add(r.id);
        }
    }
    return [...ids];
}
function salary(row, role) {
    if (!row) return 'Xodim uchun KPI hisob-kitobi topilmadi. HRdagi KPI biriktirishni tekshiring.';
    // Faqat shu rolga tegishli qatorlar: ustozga "Aylanma/Komissiya: 0" ko'rsatilmaydi.
    const teaching = ['teacher','assistant'].includes(role);
    const lines = teaching
        ? [['Fiksa', row.fixed], ['Asosiy ustozlik', row.mainTotal], ['Yordamchi ustozlik', row.assistantTotal], ['Bonus', row.bonus]]
        : [['Fiksa', row.fixed], ['Aylanma (sotuv)', row.turnover], ['Komissiya', row.commission], ['Bonus', row.bonus]];
    return lines.filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k}: ${money(v)}`).join('\n')
        + `${lines.some(([, v]) => Number(v) > 0) ? '\n' : ''}💰 Jami: ${money(row.total)}${row.blocked ? '\nReja hali tasdiqlanmagan — summa o‘zgarishi mumkin.' : ''}`;
}
async function json(db,key,fallback={}) { return (await db.query('SELECT data FROM json_data WHERE key=$1',[key])).rows[0]?.data || fallback; }
function personalPlan(raw,id,month) {
    const item=raw?.[id] || {};
    if(item[month]) return item[month];
    if(typeof item.totalAmount==='number' || typeof item.dealsCount==='number') return item;
    const prior=Object.keys(item).filter(k=>/^\d{4}-\d{2}$/.test(k) && k<=month).sort().pop();
    return prior?item[prior]:null;
}
// Akademik rahbar menyusi (12-noy): CRM'dagi akademik kabinet bilan bitta manba (services/academicHead), faqat o'z til yo'nalishi.
async function academic(db, identity, actionId, now) {
    const H = require('../academicHead');
    const user = { id: identity.id, role: 'akademik' };
    const langs = await H.langsFor(db, user);
    if (!langs || !langs.length) return 'HR profilingizda til yo‘nalishi belgilanmagan — HR bilan bog‘laning.';
    const first = n => safe(String(n || '').trim().split(/\s+/)[0] || '');
    const dm = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${Number(m[3])}.${m[2]}` : ''; };
    const crm = '\n\nBatafsil: myhomework.uz → Akademik kabinet';
    if (actionId === 'acad-problems') {
        const r = await H.listProblems(db, user, { status: 'open' }, now);
        const items = r.items.slice().sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.dueAt).localeCompare(String(b.dueAt)));
        if (!items.length) return 'Ochiq muammo yo‘q ✅';
        return `📋 Ochiq muammolar: ${r.counts.open} ta${r.counts.overdue ? ` · ⏰ muddati o‘tgan: ${r.counts.overdue}` : ''}\n\n`
            + items.slice(0, 15).map(p => `${p.overdue ? '⏰' : '▫️'} ${safe(p.title)}\n   ${[first(p.studentName), p.teacherName ? 'ustoz ' + first(p.teacherName) : '', p.ownerName ? 'mas’ul ' + first(p.ownerName) : 'mas’ul yo‘q', 'muddat ' + dm(p.dueAt)].filter(Boolean).join(' · ')}`).join('\n')
            + (items.length > 15 ? `\n… va yana ${items.length - 15} ta` : '') + crm;
    }
    if (actionId === 'acad-risk') {
        const sc = await H.scopeData(db, langs, now);
        const list = sc.active.filter(s => s.risk);
        if (!list.length) return 'Xavfdagi o‘quvchi yo‘q ✅';
        return `⚠️ Xavfdagi o‘quvchilar: ${list.length} ta\n\n` + list.slice(0, 20).map(s => `▫️ ${safe(s.name)} — ${safe(s.risk.reasonText)}${s.teacherName ? ' · ustoz ' + first(s.teacherName) : ''}`).join('\n')
            + (list.length > 20 ? `\n… va yana ${list.length - 20} ta` : '') + crm;
    }
    if (actionId === 'acad-makeups') {
        const r = await H.listMakeups(db, user, { status: 'pending' }, now);
        if (!r.items.length) return 'Tekshiriladigan qoplash darsi yo‘q ✅';
        return `🔁 Qoplash tekshiruvi: ${r.items.length} ta${r.counts.noAnswer ? ` · javob bermagan: ${r.counts.noAnswer}` : ''}\n\n`
            + r.items.slice(0, 20).map(m => `▫️ ${safe(m.studentName)} · ustoz ${first(m.teacherName)} · ${dm(m.heldDate)}${m.studentPhone ? ' · ' + safe(m.studentPhone) : ''}`).join('\n')
            + (r.items.length > 20 ? `\n… va yana ${r.items.length - 20} ta` : '') + '\n\nO‘quvchiga qo‘ng‘iroq qilib, natijani CRM’da belgilang.';
    }
    const sc = await H.scopeData(db, langs, now);
    const tName = new Map(sc.teachers.map(t => [t.id, t.name]));
    if (actionId === 'acad-trials') {
        const today = policy.today(now);
        const T = require('./tone');
        const rows = (await H.trialsOf(db, sc.teachers.map(t => t.id))).map(t => ({ t, r: t.lead.trialRequest || {} }))
            .filter(x => x.r.scheduledAt && policy.today(new Date(x.r.scheduledAt)) === today && x.r.state !== 'cancelled')
            .sort((a, b) => String(a.r.scheduledAt).localeCompare(String(b.r.scheduledAt)));
        if (!rows.length) return 'Bugun sinov darsi yo‘q.';
        const st = s => ({ pending: '⏳ qabul qilinmagan', accepted: '✅ qabul qilindi', rejected: '❌ rad etildi', completed: '✔️ o‘tdi' })[s] || safe(s);
        return `🧪 Bugungi sinov darslari: ${rows.length} ta\n\n` + rows.map(({ t, r }) => `▫️ ${safe(T.when(r.scheduledAt))} · ${safe(t.name)} · ustoz ${first(tName.get(r.teacherId))} · ${st(r.state)}`).join('\n') + crm;
    }
    if (actionId === 'acad-locked') {
        const locks = await H.teacherLocks(db, sc.teachers.map(t => t.id), now);
        if (!locks.size) return 'Appi qulfdagi ustoz yo‘q ✅';
        return `🔒 Appi qulfdagi ustozlar: ${locks.size} ta\n\n` + [...locks].map(([id, l]) => `▫️ ${first(tName.get(id))} — ${l.count} ta dars davomati belgilanmagan${l.date ? ' (' + dm(l.date) + ' dan)' : ''}`).join('\n') + crm;
    }
    return none;
}
async function action(db, identity, actionId, options={}) {
    policy.requireAction(identity, actionId);
    if (identity.role === 'akademik') return academic(db, identity, actionId, options.now || new Date());
    if (identity.role==='marketing' && actionId==='history') return reports.marketingHistory(db,options.now);
    if(actionId==='ranking' && ['teacher','assistant'].includes(identity.role)) {
        if(identity.role==='assistant') return require('./insights').assistantRanking(db,identity.employeeId);
        const main=await json(db,'liveGrades');
        const russianIds=new Set((await db.query("SELECT id FROM students WHERE subject='russian'")).rows.map(r=>r.id));
        const scores=Object.entries(main).filter(([id])=>russianIds.has(id)).flatMap(([,entries])=>Array.isArray(entries)?entries:[])
            .filter(g=>g.teacherId===identity.employeeId && typeof g.studentRatingOfTeacher?.overall==='number')
            .map(g=>g.studentRatingOfTeacher.overall).filter(n=>Number.isFinite(n) && n>=1 && n<=5);
        return scores.length?`O‘quvchilar bahosi: ${(scores.reduce((s,n)=>s+n,0)/scores.length).toFixed(1)}\nBaholar soni: ${scores.length}`:none;
    }
    if(actionId==='reports' && identity.role==='rop' && options.comparison) return comparison(db,options.now || new Date());
    if (['salary','ranking','plan','bonuses','managers'].includes(actionId) && ['sales','rop','teacher','assistant'].includes(identity.role)) {
        const period = policy.monthPeriod(options.now);
        const calculation = await payroll.calculate(db, period, 'russian');
        const own = calculation.rows.find(r => r.employeeId === identity.employeeId || (identity.role === 'sales' && r.employeeId === identity.managerId));
        if (actionId === 'salary') return `Davr: ${period.start} — ${period.end}\n` + salary(own, identity.role);
        if (actionId === 'ranking') {
            const ranked = calculation.rows.filter(r => r.role === 'sales').sort((a,b)=>b.turnover-a.turnover);
            const index = ranked.findIndex(r => r.employeeId === own?.employeeId);
            return index < 0 ? none : `O‘rningiz: ${index+1}/${ranked.length}\nAylanmangiz: ${money(own.turnover)}\nDaromadingiz: ${money(own.total)}`;
        }
        if (actionId === 'bonuses') {
            const history=await json(db,'bonusHistory',[]), config=await json(db,'bonusData');
            const settings=(await db.query("SELECT data FROM salary_kpi_settings WHERE language='russian'")).rows[0]?.data || {};
            const ids=identity.role==='rop'?new Set(calculation.rows.filter(r=>r.role==='sales').map(r=>r.employeeId)):new Set([identity.managerId]);
            const rows=history.filter(b=>ids.has(b.managerId) && !b.cancelled && b.date>=period.start && b.date<=period.end);
            return `Joriy oy hisoblangan bonus: ${money(own?.bonus)}\n`+rows.map(b=>`${safe(b.date)} · ${safe(b.bonusId)} · ${b.amount ?? config[b.bonusId]?.amount ?? settings.bonusAmounts?.[b.bonusId] ?? 'Summasi belgilanmagan'} · ${safe(b.note)}`).join('\n');
        }
        if (actionId === 'managers') return calculation.rows.filter(r => r.role === 'sales').map(r => `${safe(r.name)}: ${money(r.turnover)} · Maosh: ${money(r.total)}`).join('\n') || none;
        if (actionId === 'plan') {
            const plan=personalPlan(await json(db,'individualSalesPlans'),identity.managerId,period.start.slice(0,7));
            const amount=Number(plan?.totalAmount) || 0, actual=Number(own?.turnover) || 0;
            return `Shaxsiy reja: ${amount>0?money(amount):'Belgilanmagan'}\nShaxsiy aylanma: ${money(actual)}\n`
                +(amount>0?`Bajarildi: ${(actual/amount*100).toFixed(1)}%\nQoldi: ${money(Math.max(0,amount-actual))}`:'');
        }
    }
    if (['students','assistant-duty','debtors'].includes(actionId)) {
        const teaching = ['teacher','assistant'].includes(identity.role);
        if (teaching) {
            if (!identity.employeeId) return none;
            const assistant = actionId === 'assistant-duty' || identity.role === 'assistant';
            const rows = (await db.query(`SELECT s.id,s.name,s.phone,s.group_name,s.lesson_time,h.name AS main_teacher
                FROM students s LEFT JOIN hr_employees h ON h.id=s.teacher_id
                WHERE s.subject='russian' AND ${REAL} AND ${assistant ? 's.assistant_teacher_id' : 's.teacher_id'}=ANY($1::text[]) ORDER BY s.name LIMIT 150`,
                [await teacherIds(db, identity, assistant)])).rows;
            let output=rows.length ? `Jami: ${rows.length} ta o‘quvchi\n\n` + rows.map(r => `${safe(r.name)} · ${safe(r.phone)}\n${[safe(r.group_name), safe(r.lesson_time)].filter(Boolean).join(' · ') || 'Guruh/vaqt belgilanmagan'}${assistant ? '\nAsosiy ustoz: '+safe(r.main_teacher || '—') : ''}`).join('\n\n') : none;
            if(actionId==='assistant-duty') {
                const period=policy.monthPeriod(options.now), calculation=await payroll.calculate(db,period,'russian');
                const own=calculation.rows.find(r=>r.employeeId===identity.employeeId);
                const attendance=(await db.query(`SELECT student_id,day,present FROM assistant_attendance WHERE att_key=$1 AND student_id=ANY($2::text[]) ORDER BY day`,
                    [period.start.slice(0,7)+'_'+identity.employeeId,rows.map(r=>r.id)])).rows;
                output+=`\n\nYordamchi ustozlik daromadi: ${money(own?.assistantTotal)}\n`+attendance.map(r=>`${safe(rows.find(s=>s.id===r.student_id)?.name)} · ${r.day}-kun · ${r.present===1?'Qatnashdi':'Kelmadi'}`).join('\n');
                output+='\n\n'+await require('./insights').assistantRanking(db,identity.employeeId);
            }
            return output;
        }
        if (!['sales','rop'].includes(identity.role)) throw policy.error(403, 'Ruxsat yo‘q');
        // CRM'dagi filterStudentsForSalesManager bilan bir xil: o'quvchining menejeri YOKI menejer lididan kelgan o'quvchi.
        const rows = (await db.query(`SELECT s.id,s.name,s.phone,s.extra_data FROM students s WHERE s.subject='russian' AND ${REAL}
            AND ($1::boolean OR s.extra_data->>'managerId'=$2 OR EXISTS(SELECT 1 FROM leads l WHERE l.id=s.extra_data->'leadRef'->>'id' AND l.manager_id=$2 AND $2<>''))
            ORDER BY s.name LIMIT 500`, [identity.role === 'rop',identity.managerId || ''])).rows;
        if (actionId !== 'debtors') return rows.length ? `Jami: ${rows.length} ta o‘quvchi\n\n` + rows.slice(0,200).map(r => `${safe(r.name)} · ${safe(r.phone)}`).join('\n') : none;
        const debtors = rows.filter(r => Number(r.extra_data?.debtAmount) > 0 && require('../../../js/attendanceRules').isActiveStudent(r)) // 3-dek: kursni to'xtatgan/muzlatilgan — qarzdor emas.sort((a,b) => Number(b.extra_data.debtAmount) - Number(a.extra_data.debtAmount));
        if (!debtors.length) return 'Qarzdor o‘quvchi yo‘q 🎉';
        const total = debtors.reduce((sum,r) => sum + Number(r.extra_data.debtAmount), 0);
        return `Qarzdorlar: ${debtors.length} ta · Jami qarz: ${money(total)}\n\n` + debtors.slice(0,150).map(r => `${safe(r.name)} · ${safe(r.phone)}\nQarz: ${money(r.extra_data.debtAmount)}${r.extra_data.paymentDueDate ? ' · Muddat: ' + safe(r.extra_data.paymentDueDate) : ''}`).join('\n\n');
    }
    if (actionId === 'groups' && identity.role === 'teacher') {
        const rows=(await db.query(`SELECT name,type,invite_link FROM domwork_learning_groups
            WHERE teacher_id=$1 AND NOT archived ORDER BY type,name,id`,[identity.employeeId])).rows;
        const links=rows.map(g=>`${g.type==='trial'?'Sinov':'Asosiy'} — ${safe(g.name)}: ${g.invite_link || 'Guruh havolasini admin kiritadi'}`);
        return links.join('\n') || none;
    }
    if (actionId === 'schedule' && ['teacher','assistant'].includes(identity.role)) {
        return require('./schedule').ownSchedule(db,identity,options.now);
    }
    if (actionId === 'trial-lessons' && ['teacher','rop'].includes(identity.role)) {
        const rows = (await db.query("SELECT name,extra_data FROM leads WHERE language='russian' AND status='sinov-darsida' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200")).rows;
        return rows.filter(r => identity.role === 'rop' || r.extra_data?.trialRequest?.teacherId === identity.employeeId)
            .map(r => `${safe(r.name)} · ${safe(require('./tone').when(r.extra_data?.trialRequest?.scheduledAt))} · ${safe(r.extra_data?.trialRequest?.state)}\nTasdiqlash/natija: CRM → Sinov darslari`).join('\n\n') || none;
    }
    // Yangi kunlik hisobotlar (HTML) — 20:00 dagi avtomatik hisobot bilan bir xil manba.
    if (['reports','income','digest','daily','funnel'].includes(actionId) && ['admin','rop','marketing'].includes(identity.role) && !options.legacy && !options.comparison) {
        const D = require('./dailyReports'), today = policy.today(options.now);
        if (actionId === 'digest') return { html: await D.adminText(db, today) };
        if (['daily','funnel'].includes(actionId) && identity.role === 'marketing') return { html: D.marketingText(await D.marketingDay(db, today)) };
        return { html: D.salesText(await D.salesDay(db, today)) };
    }
    if (['income','digest','daily','history','funnel','reports'].includes(actionId) && ['admin','rop','marketing'].includes(identity.role)) {
        const period = policy.monthPeriod(options.now), today=policy.today(options.now);
        const start=options.daily || actionId==='daily'?today:period.start, end=options.daily || actionId==='daily'?today:period.end;
        const totals = (await db.query(`SELECT COUNT(*) AS count,COALESCE(SUM(amount),0) AS amount FROM payment_records
            WHERE language='russian' AND paid_date BETWEEN $1 AND $2 AND ${await require('./dailyReports').validReceipt(db,'payment_records')}`, [start,end])).rows[0];
        const counts = (await db.query("SELECT status,COUNT(*) AS count FROM leads WHERE language='russian' AND deleted_at IS NULL GROUP BY status ORDER BY status")).rows;
        let output=`Davr: ${start} — ${end}\nKirim: ${money(totals.amount)}\nTo‘lovlar soni: ${totals.count}\n\nLidlar bosqichlar bo‘yicha:\n`+stageLines(counts);
        const debt=(await db.query(`SELECT s.extra_data FROM students s WHERE s.subject='russian' AND ${REAL}`)).rows.filter(r=>require('../../../js/attendanceRules').isActiveStudent(r)).reduce((sum,r)=>sum+Math.max(0,Number(r.extra_data?.debtAmount)||0),0);
        output+=`\nQoldiq qarz: ${money(debt)}`;
        if(identity.role==='admin' && actionId==='digest') {
            output+='\n\n'+await reports.academicDigest(db,start,end);
            const confirmed=(await db.query(`SELECT amount FROM salary_plan_confirmations WHERE language='russian'
                AND period_start=$1::date AND period_end=$2::date`,[period.start,period.end])).rows[0];
            const monthTotal=(await db.query(`SELECT COALESCE(SUM(amount),0) AS amount FROM payment_records
                WHERE language='russian' AND paid_date BETWEEN $1::date AND $2::date`,[period.start,today])).rows[0];
            const currentPlan=require('../../../js/payrollEngine').salesPlan({salesPlan:await json(db,'salesPlan')},'russian',
                {...period,days:Number(period.end.slice(8))});
            const plan=Number(confirmed?.amount)===currentPlan?Number(currentPlan)||0:0, actual=Number(monthTotal.amount)||0;
            output+=`\n\nOylik tasdiqlangan sotuv rejasi: ${plan>0?money(plan):'Tasdiqlanmagan'}\nOylik kirim: ${money(actual)}`
                +(plan>0?`\nReja bajarilishi: ${(actual/plan*100).toFixed(1)}%\nReja qoldig‘i: ${money(Math.max(0,plan-actual))}`:'');
        }
        if(actionId==='reports') {
            const rows=(await db.query(`SELECT h.id,h.name,
                (SELECT COUNT(*) FROM leads l WHERE l.language='russian' AND l.manager_id=h.id AND l.deleted_at IS NULL AND (l.created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN $1::date AND $2::date) AS new_leads,
                (SELECT COUNT(DISTINCT a.lead_id) FROM lead_audit a JOIN leads l ON l.id=a.lead_id WHERE l.language='russian' AND l.manager_id=h.id AND a.actor_id IN (SELECT u.id FROM users u LEFT JOIN user_sales_manager_links m ON m.user_id=u.id WHERE m.manager_id=h.id OR LOWER(TRIM(u.email))=LOWER(TRIM(h.login))) AND (a.created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN $1::date AND $2::date) AS processed,
                (SELECT COUNT(*) FROM leads l WHERE l.language='russian' AND l.manager_id=h.id AND l.status='sinov-darsida' AND l.deleted_at IS NULL) AS trial,
                (SELECT COUNT(*) FROM leads l WHERE l.language='russian' AND COALESCE(NULLIF(l.extra_data->>'saleManagerId',''), l.manager_id)=h.id AND l.status='tolov-yopildi' AND l.deleted_at IS NULL) AS won,
                (SELECT COALESCE(SUM(amount),0) FROM payment_records p WHERE p.language='russian' AND p.manager_id=h.id AND p.paid_date BETWEEN $1::date AND $2::date) AS receipts
                FROM hr_employees h WHERE h.role IN ('sotuv-menejeri','sotuv_menejeri','sotuv menejeri','sales_manager') AND h.lang='russian' AND COALESCE(h.status,'active')<>'inactive' ORDER BY h.name`,[start,end])).rows;
            output+='\n\n'+rows.map(r=>`${safe(r.name)} · Yangi: ${r.new_leads} · Ishlangan: ${r.processed} · Hozir sinovda: ${r.trial} · Hozir yopilgan: ${r.won} · Tushum: ${money(r.receipts)}`).join('\n');
        }
        if(identity.role==='marketing') output+='\n'+await marketing(db,start,end);
        return output;
    }
    if (actionId === 'budget' && identity.role === 'marketing') { const p=policy.monthPeriod(options.now);return marketing(db,p.start,p.end); }
    if (actionId === 'bindings' && identity.role === 'admin') return 'Guruhlarni boshqarish: https://myhomework.uz/index.html\nSozlamalar → Telegram guruhlari. Guruh nomi emas, aniq ustoz va chat_id bo‘yicha biriktiriladi.';
    if (actionId === 'configuration' && identity.role === 'admin') {
        const data = (await require('./store').settings(db)).data;
        return `Kunlik sotuv xabarlari: ${data.promotionsEnabled ? 'Yoqilgan' : 'O‘chiq'}\nGuruh xabarlari: ${data.groupNotificationsEnabled ? 'Yoqilgan' : 'O‘chiq'}\nSinov guruhidan chiqarish: ${data.trialRemovalEnabled ? 'Yoqilgan' : 'O‘chiq'}`;
    }
    if (actionId === 'leave-review' && identity.role === 'admin') {
        const rows = (await db.query(`SELECT h.name,l.id,l.reason,TO_CHAR(l.start_date,'YYYY-MM-DD') AS start,TO_CHAR(l.end_date,'YYYY-MM-DD') AS finish
            FROM domwork_bot_leave_requests l LEFT JOIN hr_employees h ON h.id=l.employee_id WHERE l.state='pending' ORDER BY l.created_at LIMIT 30`)).rows;
        return rows.map(r => `${safe(r.name)} · ${r.start} — ${r.finish}\n${safe(r.reason)}\nID: ${r.id}`).join('\n\n') || none;
    }
    return 'Bu funksiya hali ulanmagan. Hozircha CRM kabinetidan foydalaning.';
}
async function comparison(db,now) {
    const end=now.toISOString(),start=new Date(now.getTime()-24*3600000).toISOString();
    const rows=(await db.query(`WITH activity AS (
        SELECT a.*,COALESCE(a.snapshot->'after',a.snapshot) AS after_data,a.snapshot->'before' AS before_data
        FROM lead_audit a JOIN leads l ON l.id=a.lead_id
        WHERE l.language='russian' AND a.created_at>$1::timestamptz AND a.created_at<=$2::timestamptz
    ) SELECT h.id,h.name,
        (SELECT COUNT(DISTINCT a.lead_id) FROM activity a JOIN leads l ON l.id=a.lead_id WHERE a.after_data->>'managerId'=h.id
            AND COALESCE(a.before_data->>'managerId','')<>h.id AND l.created_at>$1::timestamptz) AS new_assigned,
        (SELECT COUNT(DISTINCT a.lead_id) FROM activity a JOIN leads l ON l.id=a.lead_id WHERE a.after_data->>'managerId'=h.id
            AND COALESCE(a.before_data->>'managerId','')<>h.id AND l.created_at<=$1::timestamptz) AS old_assigned,
        (SELECT COUNT(DISTINCT a.lead_id) FROM activity a WHERE a.actor_id IN
            (SELECT u.id FROM users u LEFT JOIN user_sales_manager_links m ON m.user_id=u.id
             WHERE m.manager_id=h.id OR (m.manager_id IS NULL AND LOWER(TRIM(u.email))=LOWER(TRIM(h.login))))) AS processed,
        (SELECT COUNT(DISTINCT a.lead_id) FROM activity a WHERE a.after_data->>'managerId'=h.id
            AND a.after_data->>'status'='sinov-darsida' AND COALESCE(a.before_data->>'status','')<>'sinov-darsida') AS trial,
        (SELECT COUNT(DISTINCT a.lead_id) FROM activity a WHERE a.after_data->>'managerId'=h.id
            AND a.after_data->>'status'='tolov-yopildi' AND COALESCE(a.before_data->>'status','')<>'tolov-yopildi') AS won,
        (SELECT COALESCE(SUM(p.amount),0) FROM payment_records p WHERE p.language='russian' AND p.manager_id=h.id
            AND p.paid_at>$1::timestamptz AND p.paid_at<=$2::timestamptz AND ${await require('./dailyReports').validReceipt(db,'p')}) AS receipts
        FROM hr_employees h WHERE h.role IN ('sotuv-menejeri','sotuv_menejeri','sotuv menejeri','sales_manager')
        AND h.lang='russian' AND COALESCE(h.status,'active')<>'inactive' ORDER BY h.name`,[start,end])).rows;
    const date=value=>new Date(value).toLocaleString('uz-UZ',{timeZone:'Asia/Tashkent'});
    return `Davr: ${date(start)} — ${date(end)}\n`+rows.map(r=>`${safe(r.name)}\nYangi biriktirilgan: ${r.new_assigned} · Eski biriktirilgan: ${r.old_assigned}\nIshlangan: ${r.processed} · Sinovga yozilgan: ${r.trial} · Yopilgan: ${r.won}\nVaqti aniq tushum: ${money(r.receipts)}`).join('\n\n')
        +'\nAudit tarixi yoki to‘lov vaqti yo‘q bo‘lgan eski yozuvlar 24 soatlik hisobotga taxminan qo‘shilmaydi.';
}
async function marketing(db,start,end) {
    const {total,known,plan}=await require('../targetAds').advertising(db,'russian',start,end);
    const leads=Number((await db.query(`SELECT COUNT(*) AS count FROM leads WHERE language='russian' AND lead_type='target' AND deleted_at IS NULL
        AND (created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN $1::date AND $2::date`,[start,end])).rows[0].count);
    return `Target lidlar: ${leads}\nRus tili reklama sarfi: ${known?total.toFixed(2)+' USD':'Kiritilmagan'}\n`
        +`Reklama rejasi: ${plan?.budget!=null?Number(plan.budget).toFixed(2)+' USD':'Belgilanmagan'}\n`
        +`Rus tili CPL: ${known && leads?(total/leads).toFixed(2)+' USD':'Sarf til bo‘yicha ajratilmaguncha taxmin qilinmaydi'}`;
}
module.exports = { action, salary, personalPlan, marketing, comparison };
