// Akademik bo'lim va yagona dars jadvali — CRM ko'rinishlari (/api/school bilan).
// Bitta manba: hamma amal serverda bajariladi, keyin kesh qayta yuklanadi.
// Ustoz va yordamchiga tarif/to'lov summasi hech qachon chizilmaydi.
(function () {
    'use strict';
    const DAY = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
    const DAY_FULL = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
    const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
    const STUDENT_AVATARS = ['tulki', 'mushuk', 'ayiq', 'boyqush', 'panda', 'quyon', 'sher', 'pingvin', 'kuchukcha', 'toshbaqa'];

    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const role = () => (typeof getCurrentUser === 'function' ? getCurrentUser()?.role : '') || '';
    const isAdm = () => ['admin', 'boshliq'].includes(role());
    const isFull = () => ['admin', 'boshliq'].includes(role());
    const isManager = () => ['admin', 'boshliq', 'rop'].includes(role());
    const toast = (m, ms = 2600) => (typeof showMiniToast === 'function' ? showMiniToast(m, ms) : alert(m));
    async function api(path, opts = {}) {
        const o = { ...opts };
        if (o.body && typeof o.body !== 'string') o.body = JSON.stringify(o.body);
        return apiFetch('/api/school' + path, o);
    }
    const post = (p, body) => api(p, { method: 'POST', body: body || {} });
    async function refreshCache() { try { if (typeof reloadStateFromApi === 'function') await reloadStateFromApi(); } catch (e) { console.warn('[school] kesh yangilanmadi', e.message); } }

    // ── Sana / vaqt (Toshkent) ───────────────────────────────────────────────
    function today() { const t = new Date(Date.now() + 5 * 3600000); return t.toISOString().slice(0, 10); }
    function nowMin() { const t = new Date(Date.now() + 5 * 3600000); return t.getUTCHours() * 60 + t.getUTCMinutes(); }
    function addDays(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
    // Ustozni o'tgan sanadan almashtirish chegarasi — o'tgan oyning 1-sanasi (server studentOps.backdateMin bilan bir xil).
    function backMin() { return addDays(today().slice(0, 7) + '-01', -1).slice(0, 7) + '-01'; }
    function wd(d) { const x = new Date(d + 'T00:00:00Z').getUTCDay(); return x === 0 ? 7 : x; }
    function weekStart(d) { return addDays(d, 1 - wd(d)); }
    function fmtDate(d, withDay = true) { if (!d) return '—'; const [y, m, dd] = d.split('-').map(Number); return `${withDay ? DAY[wd(d) - 1] + ', ' : ''}${dd}-${MONTHS[m - 1]}`; }
    const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
    const pattern = d => ([1, 3, 5].includes(Number(d)) ? 'Du·Ch·Ju' : [2, 4, 6].includes(Number(d)) ? 'Se·Pa·Sh' : DAY[Number(d) - 1] || '—');

    // ── Avatarlar: o'quvchi — ilovadagi rasm yoki standart tulki; xodim — 3D personaj ──
    function studentAvatar(s, size = 32) {
        // Personaj tanlamagan o'quvchilar hammasi tulki bo'lib qolmasin: ID bo'yicha doimiy personaj.
        const pick = id => { let h = 0; for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return STUDENT_AVATARS[h % STUDENT_AVATARS.length]; };
        const url = s?.avatarUrl && /^(\/|https:)/.test(s.avatarUrl) ? s.avatarUrl : `/images/student-avatars/${pick(s?.id || s?.name)}.webp`;
        return `<img class="sc-av" src="${esc(url)}" width="${size}" height="${size}" alt="" loading="lazy" onerror="this.onerror=null;this.src='/images/student-avatars/tulki.webp'">`;
    }
    function staffAvatarUrl(avatar) {
        if (avatar && /^(\/|https:|data:image\/)/.test(avatar)) return avatar;
        return '';
    }
    let _avatars = {};
    let _avP = null;
    function loadStaffAvatars() { return (_avP ||= api('/staff-avatars').then(r => { _avatars = r.avatars || {}; }).catch(() => { _avP = null; })); }
    // Avatar tanlanmagan xodim — jinsiga mos 3D personaj (id bo'yicha doimiy; f01..f36 / m01..m36), bo'sh kulrang doira emas.
    function genderOf(person) {
        const e = person?.gender ? person : (staffList().find(x => x.id === person?.id) || person || {});
        const g = String(e.gender || '').toLowerCase();
        if (/^(f|female|ayol|a|qiz)/.test(g)) return 'f';
        if (/^(m|male|erkak|e)/.test(g)) return 'm';
        const last = String(e.name || '').trim().split(/\s+/)[1] || '';
        return /(ova|eva|yeva|qizi)$/i.test(last) ? 'f' : 'm';
    }
    function presetAvatar(person) {
        if (!person?.id) return '';
        let h = 0; for (const ch of String(person.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        return `/images/staff-avatars/${genderOf(person)}${String(h % 36 + 1).padStart(2, '0')}.webp`;
    }
    function staffAvatar(person, size = 32) {
        const url = staffAvatarUrl(person?.avatar || _avatars[person?.id]) || presetAvatar(person);
        return url ? `<img class="sc-av" src="${esc(url)}" width="${size}" height="${size}" alt="" loading="lazy">`
            : `<span class="sc-av sc-av--blank" style="width:${size}px;height:${size}px" aria-hidden="true"></span>`;
    }

    // ── Keshdan ma'lumot ─────────────────────────────────────────────────────
    const cache = key => (typeof getItem === 'function' && typeof STORAGE_KEYS !== 'undefined' ? getItem(STORAGE_KEYS[key], []) : []);
    const students = () => cache('students');
    const studentById = id => students().find(s => s.id === id) || null;
    function staffList() { return cache('hrEmployees'); }
    function teacherName(id, short = false) {
        const e = staffList().find(x => x.id === id) || cache('teachers').find(x => x.id === id);
        if (!e) return '—';
        if (!short) return e.name;
        const p = String(e.name || '').split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : e.name;
    }
    function teachersForSubject(subject = 'english') {
        return staffList().filter(e => ['oqituvchi', 'ingliz-oqituvchi', 'rus-oqituvchi'].includes(e.role) && (e.status || 'active') !== 'inactive'
            && (e.lang === 'both' || (e.role === 'rus-oqituvchi' ? 'russian' : e.role === 'ingliz-oqituvchi' ? 'english' : e.lang === 'russian' ? 'russian' : 'english') === subject));
    }
    function assistants() { return staffList().filter(e => e.role === 'yordamchi' && (e.status || 'active') !== 'inactive'); }
    function tgPill(group) {
        if (!group?.name) return '<span class="sc-pill sc-pill--mute">Telegram guruh yo\'q</span>';
        const inner = `<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M21.5 4.3 2.9 11.5c-1.3.5-1.2 1.3-.2 1.6l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.4-1.5Z"/></svg>${esc(group.name)}`;
        return group.tg_link || group.link ? `<a class="sc-tg" href="${esc(group.tg_link || group.link)}" target="_blank" rel="noopener" title="Telegram guruhni ochish">${inner}</a>`
            : `<span class="sc-tg sc-tg--nolink">${inner}</span>`;
    }

    // ── Umumiy oyna (drawer) ─────────────────────────────────────────────────
    let _drawer = null;
    function openDrawer({ title, sub = '', body = '', foot = '', wide = false, onClose = null }) {
        closeDrawer();
        const wrap = document.createElement('div');
        wrap.className = 'sc-dim';
        wrap.innerHTML = `<aside class="sc-drw${wide ? ' sc-drw--wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="scDrwTitle">
            <header class="sc-dh"><div><h2 id="scDrwTitle">${esc(title)}</h2>${sub ? `<p class="sc-mt">${sub}</p>` : ''}</div>
            <button type="button" class="sc-x" data-close aria-label="Yopish">✕</button></header>
            <div class="sc-db">${body}</div>${foot ? `<footer class="sc-df">${foot}</footer>` : ''}</aside>`;
        document.body.appendChild(wrap);
        watchFields(wrap);
        wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) closeDrawer(); });
        const onKey = e => { if (e.key === 'Escape') closeDrawer(); };
        document.addEventListener('keydown', onKey);
        _drawer = { el: wrap, onKey, onClose };
        setTimeout(() => wrap.querySelector('input,select,textarea,button:not([data-close])')?.focus(), 30);
        return wrap.querySelector('.sc-drw');
    }
    // Dars vaqti tanlovi — 24 soatlik "ss:dd" (07:00–22:00, 15 daqiqa qadam; joriy vaqt ro'yxatda bo'lmasa qo'shiladi).
    function timeOpts(cur) {
        const list = [];
        for (let m = 7 * 60; m <= 22 * 60; m += 15) list.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
        const c = /^\d{1,2}:\d{2}$/.test(String(cur || '')) ? String(cur).padStart(5, '0') : '';
        if (c && !list.includes(c)) list.push(c);
        return `${c ? '' : '<option value="">— tanlang —</option>'}${list.sort().map(x => `<option value="${x}"${x === c ? ' selected' : ''}>${x}</option>`).join('')}`;
    }
    // Drawer/oynadagi sana va vaqt maydonlari — CRM'ning o'z sana maydoni (js/teamApp.js enhanceDates: .team-date + "kk.oo.yyyy"
    // yuzi) bilan bir xil; vaqt — 24 soatlik "ss:dd" yuzi. Brauzer tili qanday bo'lmasin "10/31/2026", "10:05 AM" ko'rinmaydi.
    // teamApp faqat .main-area'ni kuzatadi, drawer esa body'ga qo'shiladi — shuning uchun shu yerda (bir xil belgi: data-team-date).
    const UZ_MON_FULL = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
    const UZ_WD = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
    const uzDateFace = v => { const [y, m, d] = v.split('-').map(Number); return `${d}-${UZ_MON_FULL[m - 1]}, ${UZ_WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`; };
    function uzFields(root) {
        root.querySelectorAll('input[type="date"]:not([data-team-date]), input[type="time"]:not([data-team-date])').forEach(input => {
            input.dataset.teamDate = '1';
            const isTime = input.type === 'time';
            const wrap = document.createElement('span');
            wrap.className = isTime ? 'team-date team-time sc-pick' : 'team-date sc-pick';
            input.parentNode.insertBefore(wrap, input);
            wrap.appendChild(input);
            const face = document.createElement('span');
            face.className = 'team-date-face';
            face.setAttribute('aria-hidden', 'true');
            wrap.appendChild(face);
            const paint = () => {
                const v = input.value;
                // Dizayn tanlagichi: "31-oktyabr, Sh" (bo'sh — "kk.oo.yyyy"); vaqt 24 soatlik.
                face.textContent = isTime ? (/^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : 'ss:dd') : (/^\d{4}-\d{2}-\d{2}$/.test(v) ? uzDateFace(v) : 'kk.oo.yyyy');
                wrap.classList.toggle('is-empty', !v);
                wrap.classList.toggle('is-off', input.disabled);
            };
            ['input', 'change', 'blur'].forEach(e => input.addEventListener(e, paint));
            if (!isTime) wrap.addEventListener('click', () => { if (!input.disabled) { try { input.showPicker?.(); } catch { /* ruxsat yo'q */ } } });
            const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            Object.defineProperty(input, 'value', { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); paint(); } });
            paint();
        });
    }
    function watchFields(wrap) {
        uzFields(wrap);
        let q = false;
        new MutationObserver(() => { if (q) return; q = true; requestAnimationFrame(() => { q = false; uzFields(wrap); }); }).observe(wrap, { childList: true, subtree: true });
    }
    function closeDrawer() {
        if (!_drawer) return;
        document.removeEventListener('keydown', _drawer.onKey);
        _drawer.el.remove();
        const cb = _drawer.onClose; _drawer = null; cb?.();
    }
    // Markazdagi oyna (Oynalar dizayni: "Qoplash darsi", "Ustoz biriktirish") — css/oquvchilar.css (.oqm-*).
    // Drawer bilan bitta "ochiq oyna" holati: closeDrawer() buni ham yopadi.
    const X_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    function openDialog({ title, sub = '', body = '', foot = '', onClose = null }) {
        closeDrawer();
        const wrap = document.createElement('div');
        wrap.className = 'oqm-back';
        wrap.innerHTML = `<section class="oqm-dlg" role="dialog" aria-modal="true" aria-labelledby="oqmTitle">
            <div class="oqm-dh"><div><h2 id="oqmTitle">${esc(title)}</h2>${sub ? `<div class="oqm-mt" data-dsub>${sub}</div>` : ''}</div><button type="button" class="oqm-x" data-close aria-label="Yopish">${X_SVG}</button></div>
            <div class="oqm-db sc-db">${body}</div>${foot ? `<div class="oqm-df">${foot}</div>` : ''}</section>`;
        document.body.appendChild(wrap);
        watchFields(wrap);
        wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) closeDrawer(); });
        const onKey = e => { if (e.key === 'Escape') closeDrawer(); };
        document.addEventListener('keydown', onKey);
        _drawer = { el: wrap, onKey, onClose };
        setTimeout(() => wrap.querySelector('input:not([disabled]),button.oqm-btn.is-pri:not([disabled])')?.focus(), 30);
        return wrap.querySelector('.oqm-dlg');
    }
    function busy(btn, on) { if (!btn) return; btn.disabled = on; btn.dataset.label ||= btn.textContent; btn.textContent = on ? 'Saqlanmoqda…' : btn.dataset.label; }
    function errBox(root, msg) {
        let el = root.querySelector('.sc-err');
        if (!el) { el = document.createElement('div'); el.className = 'sc-err'; el.setAttribute('role', 'alert'); root.querySelector('.sc-db')?.prepend(el) || root.prepend(el); }
        el.textContent = msg; el.hidden = !msg; if (msg) el.scrollIntoView({ block: 'nearest' });
    }
    const field = (label, inner, hint = '') => `<label class="sc-fd"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`;
    const chips = (name, list, sel) => `<div class="sc-chips" role="radiogroup">${list.map(([v, l]) => `<label class="sc-chip"><input type="radio" name="${name}" value="${esc(v)}"${v === sel ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
    const impact = items => `<ul class="sc-imp">${items.map(([i, t]) => `<li><span class="sc-ic" aria-hidden="true">${i}</span><span>${t}</span></li>`).join('')}</ul>`;

    // ── O'quvchi kartasi: to'liq sahifa (UstozOquvchiKarta, UstozKartaAloqa, YordamchiKarta, YordamchiKartaAloqa, AdminOquvchiKarta) ──
    // Ismni bosganda hamma joyda shu karta ochiladi. Ustoz va yordamchi to'lov, tarif, qarz va
    // sotuv tarixini HECH QACHON ko'rmaydi (server ham bermaydi); ROP va sotuv O'zlashtirishni faqat o'qiydi.
    const MON_SHORT = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'];
    const dShort = d => { if (!d) return '—'; const [, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${dd}-${MON_SHORT[m - 1]}`; };
    const num = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const shortName = n => { const p = String(n || '').trim().split(/\s+/); return p[0] ? p[0] + (p[1] ? ' ' + p[1][0] + '.' : '') : '—'; };
    const localDay = iso => (iso ? new Date(new Date(iso).getTime() + 5 * 3600000).toISOString().slice(0, 10) : '');
    const whenTxt = iso => { const d = localDay(iso); if (!d) return '—'; const t = today(); return d === t ? 'bugun' : d === addDays(t, -1) ? 'kecha' : dShort(d); };
    const advDaysOf = day => ([1, 3, 5].includes(Number(day)) ? [2, 4, 6] : [1, 3, 5]);
    const CHN = { phone: ['☎', 'Telefon'], zoom: ['Z', 'Zoom'], meet: ['M', 'Google Meet'], tg_video: ['▶', 'Telegram video'], tg_group: ['▶', 'Telegram guruh videodars'], tg_text: ['✉', 'Telegram yozishma'] };
    // Yordamchi aloqasi hisoblanmagan sababi (contacts-v1 holati) — YAGONA matn manbai: Davomat, Bosh, Dars jadvali,
    // o'quvchi kartasi va admin "Aloqalar" shu ro'yxatdan oladi (schoolUI.CST).
    const CST = Object.freeze({ counted: '', short: '5 daqiqadan qisqa', same_day: 'shu kuni 2-chi', extra_text: 'haftadagi 2-yozishma', over_cap: '13 dan ortiq', before_start: 'kurs boshlanishidan oldin · sanalmaydi' });
    // Yordamchi maoshi izohi. Summa har o'quvchi bo'yicha round(oylik tarif × aloqa / 13) (server assist.contactAmount),
    // shuning uchun "N × 3 077" yozilmaydi — u summaga teng chiqmaydi (142 × 3 077 = 436 934, summa 436 920).
    // rep — /assist/month yoki /staff/salary javobi ({ counted, cap, monthly?, rate }); monthly bo'lmasa — rate × 13 mingga yaxlitlanadi.
    // Qoplash: qoldirilgan kunida "Keldi" bor (server /makeups → missed_came) — "Keldi" ustun, qoplash maoshga o'tmaydi.
    // Admin qoplash ro'yxatlari va ustozning Davomat/Jadvalidagi qoplash joylari shu belgini ko'rsatadi.
    const MISSED_CAME = 'qoldirilgan kunda "Keldi" bor — maoshga o\'tmaydi';
    const missedCamePill = m => (m && m.missed_came === true ? `<span class="sc-pill sc-pill--warn" title="${MISSED_CAME}">${MISSED_CAME}</span>` : '');
    // "13 aloqa = 40 000 so'm" — yordamchi tarifining yagona matni (Bosh, Maosh, admin "Yordamchi aloqalari" sarlavhasi).
    function assistPayRule(rep) {
        const cap = Number(rep?.cap) || 13;
        const monthly = Number(rep?.monthly) > 0 ? Number(rep.monthly) : Math.round((Number(rep?.rate) || 0) * cap / 1000) * 1000;
        return `${cap} aloqa = ${num(monthly)} so'm`;
    }
    // Yordamchi o'quvchilar soni — BITTA yorliq (Bosh, Davomat "Jami", Mening maoshim "Jami"): hozir faol o'quvchilar
    // (AttendanceRules.isActiveStudent) + shu oy hisobida bor, lekin hozir faol bo'lmaganlar (muzlatilgan / chiqib ketgan) alohida.
    function assistStudentsLabel(active, extra = 0) {
        return `${Number(active) || 0} o'quvchi${extra ? ` + ${extra} muzlatilgan / chiqib ketgan` : ''}`;
    }
    // "mumkin" (oy rejasi — har o'quvchiga 13 aloqa/oy chegarasi) va "ko'pi bilan" (hisoblangan + qolgan tavsiya kunlari) farqi izohi.
    function assistPossibleNote(plan, possible, cap = 13) {
        if (possible == null || plan == null || Number(possible) >= Number(plan)) return '';
        return `Reja ${plan} — har o'quvchiga oyiga ${cap} aloqa chegarasi bo'yicha; ko'pi bilan ${possible} — hisoblangan + qolgan tavsiya kunlari (o'tgan kunlar qaytmaydi)`;
    }
    function assistPayNote(rep, counted = rep?.counted) {
        return `${Number(counted) || 0} hisoblangan aloqa · har o'quvchi: ${assistPayRule(rep)}`;
    }
    const LOCK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

    // ── Ilova natijalari (O'zlashtirish) — karta va "O'quvchini tekshirish" uchun umumiy ──
    const acad = {
        cls: v => (v == null ? '' : v < 55 ? 'lo' : v < 75 ? 'mid' : 'hi'),
        pct: v => (v == null ? '—' : Math.round(v) + '%'),
        dur(sec) { const m = Math.round((Number(sec) || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)} s ${m % 60} daq` : `${m} daq`; },
        lessonStats(l) {
            const rs = l.results || [], g = rs.filter(r => Number(r.total) > 0);
            const first = g.length ? Math.round(g.reduce((s, r) => s + (Number(r.firstPercent) || 0), 0) / g.length) : null;
            const attempts = g.length ? Math.max(...g.map(r => Number(r.attempts) || 0)) : 0;
            const mistakes = rs.reduce((s, r) => s + (r.mistakes || []).reduce((n, m) => n + (Number(m.count) || 1), 0), 0);
            const last = rs.map(r => r.updatedAt).filter(Boolean).sort().pop() || null;
            return { first, attempts, mistakes, last };
        },
        recent: (d, n = 3) => (d?.lessons || []).filter(l => l.started || (l.results || []).length).sort((a, b) => b.no - a.no).slice(0, n),
        current(d) { const r = d?.student?.reached || 0; if (!r) return 1; const l = d.lessons?.[r - 1]; return l && l.percent >= 100 && r < 72 ? r + 1 : r; },
        recentFirst(d) {
            const xs = acad.recent(d, 3).map(l => acad.lessonStats(l).first).filter(v => v != null);
            return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : (d?.student?.firstTryAvg ?? null);
        },
        mistakes(d, n = 3) {
            const out = [];
            for (const l of d?.lessons || []) for (const r of l.results || []) for (const m of r.mistakes || []) {
                if (!m?.question) continue;
                out.push({ no: l.no, part: r.title || '', attempts: Number(r.attempts) || 1, q: m.question, your: m.yourAnswer || '', right: m.correctAnswer || '', at: m.lastAt || r.updatedAt || '' });
            }
            return out.sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.no - a.no).slice(0, n);
        },
        // Ko'p xato qilingan mavzu: oxirgi 5 darsdan eng ko'p xatoli dars (va uning qismi).
        topic(d) {
            let best = null;
            for (const l of acad.recent(d, 5)) {
                const n = acad.lessonStats(l).mistakes; if (!n || (best && best.n >= n)) continue;
                const part = (l.results || []).slice().sort((a, b) => (b.mistakes || []).length - (a.mistakes || []).length)[0];
                best = { n, name: l.name && !/^\d+-dars$/.test(l.name) ? l.name : `${l.no}-dars`, part: part?.title || '' };
            }
            return best;
        },
        exams(d) {
            const by = new Map((d?.exams || []).filter(e => e.examId).map(e => [e.examId, e]));
            const reached = d?.student?.reached || 0, rows = [];
            for (let m = 1; m <= 6; m++) {
                const e = by.get(`interval-${m}`), a = m * 12 - 11, b = m * 12;
                const base = { m, title: `${m}-modul imtihoni`, range: `${a}–${b}-darslar` };
                if (e) { rows.push({ ...base, st: e.passed ? 'ok' : 'bad', pill: e.passed ? 'O\'tdi' : 'O\'tmadi', sub: `${whenTxt(e.time)} · ilovada`, right: e.passed ? 'topshirildi' : `${e.bestPercent ?? e.scorePercent ?? 0}%`, done: true, passed: !!e.passed }); continue; }
                rows.push({ ...base, st: 'mute', pill: rows.length ? 'Keyin' : 'Hali yo\'q', sub: reached >= b ? 'ochiq · hali topshirilmagan' : `${b}-darsdan keyin ochiladi`, right: '—' });
                break;
            }
            const f = by.get('final'); if (f) rows.push({ m: 7, title: 'Yakuniy imtihon', range: '1–72-darslar', st: f.passed ? 'ok' : 'bad', pill: f.passed ? 'O\'tdi' : 'O\'tmadi', sub: `${whenTxt(f.time)} · ilovada`, right: f.passed ? 'topshirildi' : `${f.bestPercent ?? 0}%`, done: true, passed: !!f.passed });
            return rows;
        },
        examFact(d) {
            const rows = acad.exams(d), last = rows.filter(r => r.done).pop();
            if (!last) { const nx = rows[0]; return { v: 'Hali yo\'q', cls: '', sub: nx ? `${nx.title} · ${nx.sub}` : '' }; }
            return { v: last.passed ? 'O\'tdi' : 'O\'tmadi', cls: last.passed ? 'hi' : 'lo', sub: `${last.title} · baho qo'yilmaydi` };
        },
        steps(l) {
            const s = l.steps || {}, hw = `Vazifa ${s.homeworkDone || 0}/${s.homeworkTotal || 0}`;
            const hwCls = s.homeworkTotal && s.homeworkDone >= s.homeworkTotal ? 'ok' : s.homeworkDone ? 'w' : '';
            return `<div class="scc-steps">${[[l.type === 'live' ? 'Slaydlar' : 'Video', s.watch], ['So\'zlar', s.vocabList], ['Mashq', s.vocabPractice]].map(([t, on]) => `<span class="${on ? 'ok' : ''}">${t}</span>`).join('')}${s.homeworkTotal ? `<span class="${hwCls}">${hw}</span>` : ''}</div>`;
        },
        lessonsTable(d, { compact = false } = {}) {
            const rows = acad.recent(d, 3);
            if (!rows.length) return '<p class="sc-mt scc-pad">Ilovada hali dars boshlanmagan</p>';
            return `<div class="scc-tw"><table class="scc-kt${compact ? ' is-compact' : ''}"><thead><tr><th scope="col">Dars</th><th scope="col">Bosqichlar</th><th scope="col">1-urinish</th><th scope="col">Urinish</th><th scope="col">Xato</th><th scope="col">Vaqt</th></tr></thead><tbody>
              ${rows.map(l => { const x = acad.lessonStats(l), type = l.type === 'live' ? 'jonli' : 'video';
                return `<tr><td data-l="Dars"><b>${l.no}-dars</b>${compact ? ` <small>${type}</small>` : `<small>${type} · ${esc(whenTxt(x.last))}${l.type === 'live' && x.last ? ', ustoz bilan' : ''}</small>`}</td><td data-l="Bosqichlar">${acad.steps(l)}</td>
                  <td data-l="1-urinish"><b class="scc-pc ${acad.cls(x.first)}">${acad.pct(x.first)}</b></td><td data-l="Urinish">${x.attempts || '—'}</td><td data-l="Xato">${x.mistakes}</td><td data-l="Vaqt">${esc(acad.dur(l.seconds))}</td></tr>`; }).join('')}
            </tbody></table></div>`;
        },
        mistakesList(d, { compact = false, n = 3 } = {}) {
            const xs = acad.mistakes(d, n);
            if (!xs.length) return `<p class="sc-mt${compact ? '' : ' scc-pad'}">Xato yo'q</p>`;
            if (compact) return `<div class="scc-errs">${xs.map(m => `<div class="scc-er"><span class="sc-pill sc-pill--info">${m.no}-dars${m.part ? ' · ' + esc(m.part) : ''}</span><span class="sc-grow">${esc(m.q)} <span class="sc-mt">O'quvchi: "${esc(m.your)}" · To'g'risi: "${esc(m.right)}"</span></span><b class="scc-bad">${m.attempts} urinish</b></div>`).join('')}</div>`;
            return xs.map(m => `<div class="scc-err"><small>${m.no}-dars${m.part ? ' · ' + esc(m.part) : ''} · ${m.attempts} urinish</small><b>${esc(m.q)}</b><span>O'quvchi: <em class="a">"${esc(m.your)}"</em> · To'g'risi: <em class="r">"${esc(m.right)}"</em></span></div>`).join('');
        },
        examsList(d, { compact = false } = {}) {
            const rows = acad.exams(d);
            const pill = r => `<span class="sc-pill ${r.st === 'ok' ? 'sc-pill--ok' : r.st === 'bad' ? 'sc-pill--bad' : 'sc-pill--mute'}">${esc(r.pill)}</span>`;
            if (compact) return `<div class="scc-errs">${rows.map(r => `<div class="scc-er">${pill(r)}<span class="sc-grow">${esc(r.title)}${r.done ? '' : ' · ' + esc(r.sub)}</span><b class="${r.st === 'ok' ? 'scc-ok' : 'scc-bad'}">${r.done ? esc(r.right === 'topshirildi' ? 'o\'tdi' : r.right) : '—'}</b></div>`).join('')}</div>`;
            return rows.map(r => `<div class="scc-ex">${pill(r)}<span class="sc-grow"><b>${esc(r.title)} · ${esc(r.range)}</b><small>${esc(r.sub)}</small></span><b class="${r.st === 'ok' ? 'scc-ok' : r.st === 'bad' ? 'scc-bad' : ''}">${esc(r.right)}</b></div>`).join('');
        },
        path(d) {
            const cur = acad.current(d);
            const cells = Array.from({ length: 72 }, (_, i) => {
                const no = i + 1, l = d?.lessons?.[i], done = (l && l.percent >= 100) || no < cur;
                const c = [no % 2 === 0 ? 'lv' : '', no % 12 === 0 ? 'ex' : '', no === cur ? 'cur' : done ? 'd' : ''].filter(Boolean).join(' ');
                return `<i class="${c}" title="${no}-dars${no % 12 === 0 ? ' · imtihon' : no % 2 === 0 ? ' · jonli' : ''}${l?.percent ? ' · ' + l.percent + '%' : ''}"></i>`;
            });
            return `<div class="scc-path" role="img" aria-label="Kurs yo'li: ${cur}-dars ochiq">${cells.join('')}</div>`;
        },
        legend: '<div class="scc-pl"><span><i class="d"></i>Tugatgan</span><span><i class="cur"></i>Hozirgi</span><span><i class="lv"></i>Jonli dars (ustoz bilan)</span><span><i class="ex"></i>Imtihon</span><span><i></i>Hali ochilmagan</span></div>',
        bars(d) {
            const t = today(), days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
            const v = days.map(x => Math.round((d?.timeByDay?.[x] || 0) / 60)), max = Math.max(1, ...v);
            return `<div class="scc-bars" role="img" aria-label="14 kunlik faollik">${days.map((x, i) => `<i class="${v[i] ? '' : 'z'}" style="height:${v[i] ? Math.max(4, Math.round(v[i] / max * 100)) : 3}%" title="${dShort(x)} · ${v[i]} daq"></i>`).join('')}</div>
              <div class="scc-bl"><span>${dShort(days[0])}</span><span>bugun</span></div>`;
        },
        facts(d) {
            const s = d.student, ex = acad.examFact(d), f = acad.recentFirst(d);
            const behind = s.expected && s.expected - (s.reached || 0) >= (window.AcademicRules?.BEHIND_LESSONS || 4);
            return `<div class="scc-facts">
              <div class="scc-fact"><small>Ilovada erishgan dars</small><b>${s.reached || 0} / 72</b><span>${s.expected ? `reja bo'yicha ${s.expected} · ${behind ? 'orqada' : 'farq me\'yorda'}` : 'ilovadagi oxirgi ochilgan dars'}</span></div>
              <div class="scc-fact"><small>Uy vazifasi · 1-urinish</small><b class="scc-pc ${acad.cls(f)}">${acad.pct(f)}</b><span>oxirgi 3 dars o'rtachasi</span></div>
              <div class="scc-fact"><small>Faol vaqt · 7 kun</small><b>${esc(acad.dur(s.time?.week))}</b><span>7 kunning ${s.activeDays7 || 0} tasida faol</span></div>
              <div class="scc-fact"><small>Imtihonlar</small><b class="scc-pc ${ex.cls}">${esc(ex.v)}</b><span>${esc(ex.sub)}</span></div></div>`;
        },
        insight(d, { peer = null, who = 'other', next = '' } = {}) {
            const s = d.student, keys = new Set((s.flags || []).map(f => f.key)), lab = k => (s.flags || []).find(f => f.key === k)?.label || '';
            const parts = [];
            if (keys.has('struggling')) {
                const f = acad.recentFirst(d), tp = acad.topic(d);
                const peerTxt = peer != null ? ` (${who === 'assistant' ? 'siz yordam beradigan o\'quvchilar' : who === 'teacher' ? 'o\'quvchilaringiz' : 'ustoz o\'quvchilari'} o'rtachasi ${peer}%)` : '';
                parts.push(`<b>Uy vazifasida qiynalyapti.</b> Oxirgi 3 darsda birinchi urinishdagi natija ${acad.pct(f)}${peerTxt}.${tp ? ` Ko'p xato: <b>${esc(tp.name)}</b>${tp.part ? ` (${esc(tp.part)})` : ''}.` : ''} ${who === 'assistant' ? `Keyingi aloqada${next ? ` (${esc(next)})` : ''} shu mavzuni og'zaki mashq qiling.` : 'Keyingi jonli darsda shu mavzuni takrorlash tavsiya etiladi.'}`);
            }
            if (keys.has('idle')) parts.push(`<b>${esc(lab('idle'))}.</b> ${s.lastActive ? `Ilovada oxirgi faollik: ${esc(whenTxt(s.lastActive))}.` : ''} Sababini so'rash tavsiya etiladi.`);
            if (keys.has('behind')) parts.push(`<b>${esc(lab('behind'))}.</b> Ilovada ${s.reached || 0}-dars ochiq.`);
            if (keys.has('frozen')) parts.push('<b>Muzlatilgan.</b> Shu davrda reja hisoblanmaydi.');
            if (!parts.length) return '<div class="scc-flag is-ok"><span aria-hidden="true">✓</span><span>Rejada — e\'tibor talab qiladigan holat yo\'q.</span></div>';
            return `<div class="scc-flag"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3 2 21h20L12 3z"/><path d="M12 10v5M12 18h.01"/></svg><span>${parts.join(' ')}</span></div>`;
        },
        flagPill(d) {
            const k = new Set((d?.student?.flags || []).map(f => f.key));
            return k.has('struggling') ? ['Qiynalyapti', 'sc-pill--warn'] : k.has('idle') ? ['Faol emas', 'sc-pill--warn'] : k.has('behind') ? ['Rejadan orqada', 'sc-pill--warn'] : null;
        }
    };

    // ── Sahifa ──
    let _page = null;      // { id, card, tab, data: {} }
    let _onSaved = null;   // tahrir/holat oynasi saqlangach
    function saved(c) { const f = _onSaved; _onSaved = null; closeDrawer(); if (f) f(); else openStudent(c.id); }
    function pageEl() {
        let el = document.getElementById('scCardPage');
        if (!el) {
            el = document.createElement('div');
            el.id = 'scCardPage'; el.className = 'sc-root scc-page';
            el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'O\'quvchi kartasi');
            (document.querySelector('.content-main') || document.body).appendChild(el);
        }
        document.body.classList.add('sc-card-open');
        return el;
    }
    function closeStudent() {
        document.getElementById('scCardPage')?.remove();
        document.body.classList.remove('sc-card-open');
        _page = null;
    }
    async function openStudent(studentId, tab = 'umumiy') {
        loadStaffAvatars();
        // Eski chaqiriqlar (o'quvchi paneli, guruhlar): tahrir va holat — alohida oyna.
        if (tab === 'tahrir' || tab === 'holat') return openCardForm(studentId, tab, () => {});
        closeDrawer();
        const el = pageEl();
        el.innerHTML = `<button type="button" class="scc-back" data-back>← O'quvchilar</button><div class="sc-skel"></div>`;
        el.querySelector('[data-back]').onclick = () => { if (!window.adminApp?.cardBack?.()) closeStudent(); };
        el.scrollTop = 0;
        let card;
        try { card = (await api(`/students/${encodeURIComponent(studentId)}/card`)).card; }
        catch (e) {
            // Bitta xato naqshi (js/loadError.js): sabab + "Qayta urinish".
            const sk = el.querySelector('.sc-skel');
            if (sk) { sk.outerHTML = window.LoadErr.html({ title: 'O\'quvchi kartasini yuklab bo\'lmadi', err: e, note: '' }); window.LoadErr.bind(el, () => openStudent(studentId, tab)); }
            return;
        }
        if (!document.getElementById('scCardPage')) return;
        _page = { id: studentId, card, tab, data: {} };
        renderStudent(el, card, tab);
    }
    // preset (Dars jadvali v3 → "Ko'chirish"): { act: 'teacher', teacherId } — oyna shu amal va ustoz tanlangan holda ochiladi.
    let _preset = null;
    async function openCardForm(studentId, tab, done, preset = null) {
        _preset = preset;
        const box = openDrawer({ title: tab === 'tahrir' ? 'O\'quvchini tahrirlash' : 'Holatni o\'zgartirish', sub: 'Yuklanmoqda…', body: '<div class="sc-skel"></div>', wide: true });
        let card = _page?.id === studentId ? _page.card : null;
        if (!card) { try { card = (await api(`/students/${encodeURIComponent(studentId)}/card`)).card; } catch (e) { errBox(box, e.message); return; } }
        box.querySelector('.sc-dh .sc-mt')?.remove();
        // Dizayn: AdminOquvchiTahrir "O'quvchini tahrirlash · Ism · #7712", SotuvOquvchiTahrir "Xatoni tuzatish · Ism";
        // holat oynalari (AdminMuzlatish …) — sarlavha ostida "Hozir: Faol · Se·Pa·Sh 10:00 · Dilnoza S.".
        const sales = role() === 'sales_manager';
        const nowTxt = `Hozir: ${{ active: 'Faol', frozen: 'Muzlatilgan', left: card.finished ? 'Kursni tugatgan' : 'Chiqib ketgan' }[card.status] || card.status} · ${card.schedule?.days || ''} ${card.schedule?.time || ''} · ${shortName(teacherName(card.teacherId))}${(card.managerId || card.group?.manager_id) ? ` · sotuv ${shortName(teacherName(card.managerId || card.group.manager_id))}` : ''}`;
        box.querySelector('#scDrwTitle').textContent = tab === 'tahrir' ? (sales ? `Xatoni tuzatish · ${card.name}` : 'O\'quvchini tahrirlash') : `O'quvchi holati · ${card.name}`;
        box.querySelector('.sc-dh > div').insertAdjacentHTML('beforeend', tab === 'tahrir'
            ? `<p class="sc-mt">${sales ? 'o\'zi sotgan o\'quvchi · shaxsiy maydonlar darhol, tarif va ustoz — tasdiq bilan' : `${esc(card.name)}${card.serialCode ? ' · #' + esc(card.serialCode) : ''} · o'zgarish butun tizimga bir vaqtda tarqaladi`}</p>`
            : `<p class="sc-mt">${esc(nowTxt)}</p>`);
        const body = box.querySelector('.sc-db'); body.innerHTML = '';
        _onSaved = done || (() => {});
        (tab === 'tahrir' ? editForm : statusForm)(box, body, card);
    }
    function statusPill(card) {
        const st = card.status;
        if (st === 'frozen') { const f = card.statuses.filter(s => s.status === 'frozen').pop(); return `<span class="sc-pill sc-pill--info">Muzlatilgan${f?.to ? ' · ' + esc(fmtDate(f.to, false)) + ' gacha' : ''}</span>`; }
        if (st === 'left' && card.finished) { const l = card.statuses.filter(s => s.status === 'left').pop(); return `<span class="sc-pill sc-pill--ok">Kursni tugatgan${l ? ' · ' + esc(fmtDate(addDays(l.from, -1), false)) : ''}</span>`; }
        if (st === 'left') { const l = card.statuses.filter(s => s.status === 'left').pop(); return `<span class="sc-pill sc-pill--bad">Chiqib ketgan${l ? ' · ' + esc(fmtDate(l.from, false)) : ''}</span>`; }
        const fr = card.statuses.find(s => s.status === 'frozen' && s.from > today());
        return `<span class="sc-pill sc-pill--ok">Faol</span>${fr ? ` <span class="sc-pill sc-pill--info">Muzlatiladi: ${esc(fmtDate(fr.from, false))}–${esc(fmtDate(fr.to, false))}</span>` : ''}`;
    }
    // Ma'lumot bir marta yuklanadi (karta ochiq turganda tablar o'rtasida qayta so'ralmaydi).
    function load(c, key, fn) {
        if (!_page || _page.id !== c.id) return fn();
        return (_page.data[key] ||= fn().catch(e => { if (_page) delete _page.data[key]; throw e; }));
    }
    const getProg = c => load(c, 'prog', () => api(`/students/${encodeURIComponent(c.id)}/progress`));
    const getAtt = (c, month) => load(c, 'att:' + month, () => api(`/students/${encodeURIComponent(c.id)}/attendance?month=${month}`));
    const getCon = (c, month) => load(c, 'con:' + month, () => api(`/students/${encodeURIComponent(c.id)}/contacts?month=${month}`));
    const getPay = c => load(c, 'pay', () => api(`/students/${encodeURIComponent(c.id)}/payments`));
    const getSales = c => load(c, 'sales', () => api(`/students/${encodeURIComponent(c.id)}/sales`));
    // Taqqoslash uchun o'rtacha 1-urinish (faqat Darslik markaziga kira oladiganlar: admin, ROP, ustoz).
    const _peer = {};
    async function peerAvg(c) {
        if (!['admin', 'boshliq', 'rop', 'teacher'].includes(role())) return null;
        const lang = c.subject === 'russian' ? 'russian' : 'english';
        try {
            const list = (await (_peer[lang] ||= apiFetch(`/api/academic/students?lang=${lang}`).catch(e => { delete _peer[lang]; throw e; }))).students || [];
            const mine = c.scope === 'assistant' ? list.filter(s => s.role === 'assistant') : c.scope === 'teacher' ? list.filter(s => s.role === 'main') : list.filter(s => studentById(s.id)?.teacherId === c.teacherId);
            const xs = mine.map(s => s.firstTryAvg).filter(v => v != null);
            return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
        } catch { return null; }
    }
    function nextAdvice(c, n = 2) {
        const days = advDaysOf(c.schedule?.day), out = [];
        for (let i = 1; i <= 14 && out.length < n; i++) { const d = addDays(today(), i); if (days.includes(wd(d))) out.push(`${DAY[wd(d) - 1]} ${dShort(d)}${c.schedule?.time ? ' ' + c.schedule.time : ''}`); }
        return out;
    }
    function nextLesson(c) {
        const days = T_PATTERN(c.schedule?.day), t = today(), tm = toMin(c.schedule?.time);
        for (let i = 0; i <= 14; i++) { const d = addDays(t, i); if (!days.includes(wd(d))) continue; if (i === 0 && tm != null && tm <= nowMin()) continue; return d; }
        return null;
    }
    const T_PATTERN = day => ([1, 3, 5].includes(Number(day)) ? [1, 3, 5] : [2, 4, 6].includes(Number(day)) ? [2, 4, 6] : [Number(day) || 1]);
    // Kurs oxiri: boshlanishdan 90 kalendar kun (AcademicRules.COURSE_DAYS; 01.10 → 29.12) + muzlatilgan kunlar.
    function courseEnd(c, { withFreeze = true } = {}) {
        if (!c.startDate) return null;
        const start = String(c.startDate).slice(0, 10);
        const frozen = !withFreeze ? 0 : (c.statuses || []).filter(x => x.status === 'frozen' && x.from && x.to && String(x.to) >= String(x.from))
            .reduce((n, x) => n + Math.round((Date.parse(String(x.to).slice(0, 10)) - Date.parse(String(x.from).slice(0, 10))) / 86400000) + 1, 0);
        return addDays(start, (window.AcademicRules?.COURSE_DAYS || 90) - 1 + frozen);
    }
    const ddmm = d => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : '');

    function renderStudent(el, c, tab) {
        const sc = c.scope, money = sc === 'full' || sc === 'sales';
        const local = studentById(c.id) || {};
        const serial = c.serialCode || local.serialCode || '';
        const canEdit = isManager() || (role() === 'sales_manager' && sc === 'sales');
        const tabs = [['umumiy', 'Umumiy']];
        if (sc !== 'past') tabs.push(['davomat', 'Davomat va aloqalar'], ['oz', 'O\'zlashtirish']);
        if (money) tabs.push(['tolov', 'To\'lovlar'], ['sotuv', 'Sotuv tarixi']);
        if (c.history) tabs.push(['tarix', 'O\'zgarishlar tarixi']);
        const lock = sc === 'teacher' ? 'To\'lov va sotuv ma\'lumotlari ustozga ko\'rsatilmaydi' : sc === 'assistant' ? 'To\'lov va sotuv ma\'lumotlari yordamchi ustozga ko\'rsatilmaydi'
            : sc === 'past' ? 'Faqat siz bilan bo\'lgan davr' : role() === 'rop' || sc === 'sales' ? 'O\'zlashtirish — faqat o\'qish uchun' : '';
        const s = c.schedule || {};
        const end = courseEnd(c);
        const meta = sc === 'assistant'
            ? `asosiy ustoz ${esc(teacherName(c.teacherId))} · darslari ${esc(s.days || '')} ${esc(s.time || '')} · aloqa tavsiyasi ${advDaysOf(s.day).map(x => DAY[x - 1]).join('·')} ${esc(s.time || '')} · <span data-acount>…</span> / 13 aloqa`
            : money ? [serial && '#' + esc(serial), esc(c.phone || '')].filter(Boolean).join(' · ')
            : sc === 'past' ? 'oldingi o\'quvchingiz'
            : [serial && '#' + esc(serial), s.days && `${esc(s.days)} ${esc(s.time || '')} · ${esc(s.duration || '')} daq`, c.startDate && `kurs ${ddmm(String(c.startDate).slice(0, 10))}${end ? ' → ' + ddmm(end) : ''}`, c.assistantId && `yordamchi ${esc(teacherName(c.assistantId))}`].filter(Boolean).join(' · ');
        // YordamchiKartaAloqa: "Davomat va aloqalar" tabida sarlavhada tugmalar yo'q, meta — o'quvchi ma'lumoti qatori.
        const metaAloqa = sc === 'assistant' ? [serial && '#' + esc(serial), s.days && `${esc(s.days)} ${esc(s.time || '')}${s.duration ? ` · ${esc(s.duration)} daq` : ''}`,
            `asosiy ustoz ${esc(teacherName(c.teacherId))}`, `yordamchi ${esc(teacherName(c.assistantId))} (${advDaysOf(s.day).map(x => DAY[x - 1]).join('·')}${s.time ? ' ' + esc(s.time) : ''})`].filter(Boolean).join(' · ') : '';
        const acts = [];
        if (sc === 'teacher' && c.status !== 'left') acts.push(['makeup', 'Qoplash darsi qo\'yish', ''], ['req', 'Adminga so\'rov', '']);
        if (sc === 'assistant') acts.push(['write', 'Asosiy ustozga yozish', ''], ['mat', 'Dars materiallari', 'pri']);
        if (canEdit) acts.push(['edit', '✎ Tahrirlash', 'pri']);
        if (isManager()) acts.push(['status', 'Holatni o\'zgartirish', '']);
        if (money && typeof inflowUI !== 'undefined' && typeof inflowUI?.openPayment === 'function') acts.push(['pay', '+ To\'lov qabul qilish', '']);
        // Admin telefon ilovasi (kanvas "7 · O'quvchi kartasi"): ko'k sarlavha, amal plitkalari, qarz chizig'i, tablar — chip.
        // Tablar va ularning mazmuni o'zgarmaydi (bir xil karta, faqat sarlavha telefon uchun).
        const mob = document.body.classList.contains('adm-on') && !!window.matchMedia?.('(max-width: 900px)').matches;
        if (mob) { renderStudentMob(el, c, tab, { tabs, acts, lock, serial, money }); return; }
        el.innerHTML = `<button type="button" class="scc-back" data-back>← ${sc === 'assistant' ? 'O\'quvchilarim' : 'O\'quvchilar'}</button>
          <section class="sc-card scc-head${sc === 'full' ? ' scc-head--stack' : ''}">
            <div class="scc-hrow">${studentAvatar(c, 44)}<div class="scc-hmain">
              <div class="scc-hname"><h1>${esc(c.name)}</h1>${sc === 'assistant' ? '<button type="button" class="scc-call" data-act="call"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>Qo\'ng\'iroq</button>' : ''}</div>
              <div class="scc-pills">${sc === 'past' ? '' : tgPill(c.group)} ${statusPill(c)} <span class="sc-pill sc-pill--info">${c.subject === 'russian' ? 'Rus tili' : 'Ingliz tili'}</span><span data-flag></span><span class="scc-meta" data-meta>${meta}</span></div>
            </div>
            ${acts.length ? `<div class="scc-acts">${acts.map(([k, l, p]) => `<button type="button" class="sc-btn${p ? ' sc-btn--pri' : ''}" data-act="${k}"${k === 'write' ? ` title="${esc(writeTitle(c))}"` : ''}>${esc(k === 'write' ? writeLabel(c) : l)}</button>`).join('')}</div>` : ''}</div>
            <div class="scc-tabs"><div role="tablist" aria-label="Karta bo'limlari">${tabs.map(([k, l]) => `<button type="button" role="tab" class="scc-tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div>${lock ? `<span class="scc-lock">${LOCK}${esc(lock)}</span>` : ''}</div>
          </section>
          <div class="scc-body" data-body></div>`;
        el.querySelector('[data-back]').onclick = closeStudent;
        const body = el.querySelector('[data-body]');
        // Sarlavhadagi bayroq / to'lov holati / aloqalar soni — fonda.
        if (sc === 'teacher' || sc === 'assistant') getProg(c).then(r => {
            const fp = r.detail && acad.flagPill(r.detail); const f = el.querySelector('[data-flag]');
            if (fp && f) f.outerHTML = `<span class="sc-pill ${fp[1]}">${fp[0]}</span>`;
            const m = el.querySelector('[data-act="mat"]'); if (m && r.detail) { m.textContent = `${acad.current(r.detail)}-dars materiallari`; m.dataset.no = acad.current(r.detail); }
        }).catch(() => {});
        if (money) getPay(c).then(p => { const f = el.querySelector('[data-flag]'); const pp = payPill(p); if (f && pp) f.outerHTML = pp; }).catch(() => {});
        const metaTitle = () => { const mt = el.querySelector('[data-meta]'); if (mt) mt.title = mt.textContent.trim(); };
        metaTitle();
        if (sc === 'assistant') getCon(c, today().slice(0, 7)).then(r => { c._acount = r.counted; const x = el.querySelector('[data-acount]'); if (x) x.textContent = r.counted; metaTitle(); }).catch(() => {});
        el.querySelectorAll('[data-act]').forEach(b => b.onclick = () => cardAction(b.dataset.act, c, b));
        const show = k => {
            if (_page) _page.tab = k;
            if (sc === 'assistant') {
                const aloqa = k === 'davomat', ac = el.querySelector('.scc-acts'), mt = el.querySelector('[data-meta]');
                if (ac) ac.style.display = aloqa ? 'none' : '';
                if (mt && aloqa && mt.dataset.mode !== 'aloqa') { mt._full = mt.innerHTML; mt.innerHTML = metaAloqa; mt.dataset.mode = 'aloqa'; }
                else if (mt && !aloqa && mt.dataset.mode === 'aloqa') {
                    mt.innerHTML = mt._full; mt.dataset.mode = 'full';
                    const x = mt.querySelector('[data-acount]'); if (x && c._acount != null) x.textContent = c._acount;
                }
                metaTitle();
            }
            el.querySelectorAll('.scc-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === k)));
            if (k === 'umumiy') summaryTab(body, c);
            else if (k === 'davomat') attendanceTab(body, c);
            else if (k === 'oz') progressTab(body, c);
            else if (k === 'tolov') paymentsTab(body, c);
            else if (k === 'sotuv') salesTab(body, c);
            else if (k === 'tarix') historyTab(body, c);
        };
        el.querySelectorAll('.scc-tab').forEach(b => b.onclick = () => show(b.dataset.tab));
        show(tabs.some(t => t[0] === tab) ? tab : 'umumiy');
    }
    const MIC = {
        back: 'M15 6l-6 6 6 6',
        call: 'M22 16.9v3a2 2 0 01-2.2 2A19.8 19.8 0 013 5.2 2 2 0 015 3h3a2 2 0 012 1.7c.1 1 .4 1.9.7 2.8a2 2 0 01-.5 2.1L9 10.8a16 16 0 006 6l1.3-1.2a2 2 0 012.1-.5c.9.3 1.8.6 2.8.7a2 2 0 011.7 2z',
        edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z',
        status: 'M6 4h4v16H6zM14 4h4v16h-4z',
        pay: 'M3 6h18v12H3zM3 10h18M7 15h3',
        req: 'M4 4h16v12H5.2L4 17.2zM8 9h8M8 12h5',
        makeup: 'M3 9.5h18M5 4.5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2v-12a2 2 0 012-2z'
    };
    const mic = (k, sz = 20) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${MIC[k] || MIC.edit}"/></svg>`;
    function renderStudentMob(el, c, tab, { tabs, acts, lock, serial, money }) {
        const sc = c.scope, month = today().slice(0, 7);
        const stTxt = { active: 'Faol', frozen: 'Muzlatilgan', left: c.finished ? 'Kursni tugatgan' : 'Chiqib ketgan' }[c.status] || '';
        const sub = [c.subject === 'russian' ? 'Rus tili' : 'Ingliz tili', serial && '#' + serial, money && c.phone, stTxt].filter(Boolean).map(esc).join(' · ');
        const SHORT = { edit: 'Tahrir', status: 'Holat', pay: 'To\'lov', req: 'So\'rov', makeup: 'Qoplash' };
        const digits = String(c.phone || '').replace(/[^\d+]/g, '');
        const tiles = [];
        if (money && digits.replace(/\D/g, '').length >= 9) tiles.push(`<a class="scm-tile is-call" href="tel:${esc(digits)}">${mic('call')}Qo'ng'iroq</a>`);
        acts.forEach(([k, l]) => tiles.push(`<button type="button" class="scm-tile${k === 'pay' ? ' is-pay' : ''}" data-act="${k}">${mic(k)}${esc(SHORT[k] || l.replace(/^[✎+]\s*/, ''))}</button>`));
        el.innerHTML = `<div class="scm-top"><button type="button" class="scm-ib" data-back aria-label="Orqaga">${mic('back')}</button><strong>O'quvchi</strong></div>
          <section class="scm-hero">
            <div class="scm-hrow">${studentAvatar(c, 56)}<div class="scm-hmain"><h1>${esc(c.name)}</h1><p>${sub}</p></div></div>
            ${sc === 'past' ? '' : `<div class="scm-stats"><span><small>Dars</small><b data-h-reach>…</b></span><span><small>Davomat · ${esc(MON_SHORT[Number(month.slice(5)) - 1])}</small><b data-h-att>…</b></span><span><small>Ilova</small><b data-h-app>…</b></span></div>`}
          </section>
          <div class="scm-pills">${sc === 'past' ? '' : tgPill(c.group)} ${statusPill(c)}<span data-flag></span></div>
          ${tiles.length ? `<div class="scm-acts" style="--n:${Math.min(4, tiles.length)}">${tiles.join('')}</div>` : ''}
          <div data-h-debt></div>
          <div class="scm-tabs" role="tablist" aria-label="Karta bo'limlari">${tabs.map(([k, l]) => `<button type="button" role="tab" class="scc-tab scm-tab" data-tab="${k}" aria-selected="${k === tab}">${esc(l)}</button>`).join('')}</div>
          ${lock ? `<p class="scm-lock">${LOCK}${esc(lock)}</p>` : ''}
          <div class="scc-body scm-body" data-body></div>`;
        el.querySelector('[data-back]').onclick = () => { if (!window.adminApp?.cardBack?.()) closeStudent(); };
        const body = el.querySelector('[data-body]');
        const set = (sel, v) => { const x = el.querySelector(sel); if (x) x.textContent = v; };
        const wire = root => root.querySelectorAll('[data-act]').forEach(b => b.onclick = () => cardAction(b.dataset.act, c, b));
        wire(el);
        if (sc !== 'past') {
            getProg(c).then(r => {
                set('[data-h-reach]', `${r.progress?.reached ?? 0} / 72`);
                set('[data-h-app]', r.progress?.lastActive ? whenTxt(r.progress.lastActive) : 'kirmagan');
                const fp = r.detail && acad.flagPill(r.detail); const f = el.querySelector('[data-flag]');
                if (fp && f && !money) f.outerHTML = `<span class="sc-pill ${fp[1]}">${fp[0]}</span>`;
            }).catch(() => { set('[data-h-reach]', '—'); set('[data-h-app]', '—'); });
            getAtt(c, month).then(a => { const x = attStats(a, c); set('[data-h-att]', x.passed ? `${Math.round(Math.min(x.counted, x.passed) / x.passed * 100)}%` : '—'); }).catch(() => set('[data-h-att]', '—'));
        }
        if (money) getPay(c).then(p => {
            const due = p.paymentDueDate ? String(p.paymentDueDate).slice(0, 10) : '';
            const debt = Number(p.debtAmount) || 0, late = due && due < today();
            // Qarz/muddat chizig'i chiqsa — xuddi shu pill takrorlanmaydi; aks holda "Noyabr to'langan" pill.
            const f = el.querySelector('[data-flag]'); const pp = payPill(p); if (f && pp && !debt && !late) f.outerHTML = pp;
            const box = el.querySelector('[data-h-debt]'); if (!box || (!debt && !late)) return;
            const canPay = acts.some(a => a[0] === 'pay');
            box.innerHTML = `<div class="scm-debt${debt ? '' : ' is-warn'}"><span><b>${debt ? `Qarz: ${esc(num(debt))} so'm` : 'To\'lov muddati o\'tdi'}</b><small>${due ? `${late ? 'Muddati o\'tgan' : 'To\'lov muddati'} · ${esc(dShort(due))}` : 'muddat kiritilmagan'}</small></span>${canPay ? '<button type="button" class="scm-debt-btn" data-act="pay">To\'lov qabul</button>' : ''}</div>`;
            wire(box);
        }).catch(() => {});
        const show = k => {
            if (_page) _page.tab = k;
            el.querySelectorAll('.scc-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === k)));
            if (k === 'umumiy') summaryTab(body, c);
            else if (k === 'davomat') attendanceTab(body, c);
            else if (k === 'oz') progressTab(body, c);
            else if (k === 'tolov') paymentsTab(body, c);
            else if (k === 'sotuv') salesTab(body, c);
            else if (k === 'tarix') historyTab(body, c);
        };
        el.querySelectorAll('.scc-tab').forEach(b => b.onclick = () => show(b.dataset.tab));
        show(tabs.some(t => t[0] === tab) ? tab : 'umumiy');
    }
    function payPill(p) {
        const MON = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];
        if (Number(p.debtAmount) > 0) return `<span class="sc-pill sc-pill--bad">Qarz ${esc(num(p.debtAmount))} so'm</span>`;
        const due = p.paymentDueDate ? String(p.paymentDueDate).slice(0, 10) : '';
        if (due && due >= today()) return `<span class="sc-pill sc-pill--ok">${MON[Number(today().slice(5, 7)) - 1]} to'langan</span>`;
        if (due) return `<span class="sc-pill sc-pill--warn">To'lov muddati o'tdi</span>`;
        return '';
    }
    // Asosiy ustozning Telegram username'i (profil → Telegram "@username"); server yordamchiga faqat shuni beradi.
    function mainTeacherTg(c) {
        const raw = String(c.mainTeacher?.telegram || '').trim().replace(/^https?:\/\/(www\.)?t(elegram)?\.me\//i, '').replace(/^@/, '').split(/[/?#\s]/)[0];
        return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(raw) ? raw : '';
    }
    const groupLink = c => { const l = String(c.group?.tg_link || c.group?.link || '').trim(); return /^https?:\/\//i.test(l) && !c.group?.archived ? l : ''; };
    // Tugma matni: username bo'lsa "Asosiy ustozga yozish", bo'lmasa guruh orqali — aniq yoziladi.
    const writeLabel = c => (!mainTeacherTg(c) && groupLink(c) ? 'Asosiy ustozga yozish · o\'quvchi guruhida' : 'Asosiy ustozga yozish');
    const writeTitle = c => (mainTeacherTg(c) ? `Telegram: @${mainTeacherTg(c)}` : groupLink(c) ? "Asosiy ustozning Telegram username'i kiritilmagan — o'quvchining Telegram guruhi ochiladi (asosiy ustoz ham shu guruhda)" : writeHint(c));
    function writeHint(c) {
        const nm = c.mainTeacher?.name || teacherName(c.teacherId) || 'Asosiy ustoz';
        return `${nm} profilida Telegram username kiritilmagan, o'quvchining Telegram guruhi ham yo'q — admin orqali bog'laning`;
    }
    function cardAction(k, c, btn) {
        const reopen = () => openStudent(c.id, _page?.tab || 'umumiy');
        if (k === 'edit') return openCardForm(c.id, 'tahrir', reopen);
        if (k === 'status') return openCardForm(c.id, 'holat', reopen);
        if (k === 'pay') return payAndRefresh(c);
        if (k === 'req') return studentRequestDrawer(c);
        if (k === 'makeup') {
            if (window.schoolSchedule?.makeupDrawer) return window.schoolSchedule.makeupDrawer(() => { if (_page) delete _page.data['att:' + today().slice(0, 7)]; reopen(); }, { studentId: c.id });
            return typeof switchTab === 'function' && switchTab('teachers-section');
        }
        if (k === 'call') {
            const link = c.group?.tg_link || c.group?.link;
            if (link) window.open(link, '_blank', 'noopener');
            const s = studentById(c.id) || { id: c.id, name: c.name };
            if (window.schoolTeacher?.markDrawer) window.schoolTeacher.markDrawer(s, () => { if (_page) Object.keys(_page.data).filter(x => x.startsWith('con:')).forEach(x => delete _page.data[x]); reopen(); });
            return;
        }
        if (k === 'write') {
            // Xodimlar chati CRM'da faqat rahbarlar uchun — asosiy ustozga Telegram orqali. Yordamchiga ustozning shaxsiy
            // telefoni ochilmaydi: server kartada faqat Telegram username'ni beradi (card.mainTeacher.telegram).
            const tg = mainTeacherTg(c);
            if (tg) return window.open(`https://t.me/${tg}`, '_blank', 'noopener');
            const t = staffList().find(x => x.id === c.teacherId);
            const digits = String(t?.phone || '').replace(/\D/g, '');
            if (c.scope !== 'assistant' && digits.length >= 9) return window.open(`https://t.me/+${digits.length === 9 ? '998' + digits : digits}`, '_blank', 'noopener');
            // Ustozning username'i yo'q — o'quvchining Telegram guruhi (asosiy ustoz ham shu guruhda).
            const grp = groupLink(c);
            if (grp) { toast(`${c.mainTeacher?.name || teacherName(c.teacherId) || 'Asosiy ustoz'} Telegram username kiritmagan — o'quvchi guruhida yozing`, 3500); return window.open(grp, '_blank', 'noopener'); }
            return toast(writeHint(c), 4500);
        }
        if (k === 'mat') {
            const no = Number(btn?.dataset.no) || 1, lang = c.subject === 'russian' ? 'russian' : 'english';
            const S = window.LessonHub?._state; if (S) { S.selected = S.selected || {}; S.selected[lang] = no; S.view = 'lessons'; }
            closeStudent();
            if (typeof switchTab === 'function') switchTab('teachers-section', { teachersSection: 'textbook' });
        }
    }
    function studentRequestDrawer(c, topic = 'freeze') {
        const box = openDrawer({ title: 'Adminga so\'rov', sub: `${esc(c.name)} · admin ko'rib chiqadi va javob beradi`, body: `
            <div class="sc-sec"><h3>Mavzu</h3>${chips('topic', [['freeze', 'Muzlatish'], ['teacher', 'Ustozni almashtirish'], ['schedule', 'Jadvalni o\'zgartirish'], ['other', 'Boshqa']], topic)}</div>
            <div class="sc-sec">${field('Izoh', '<textarea name="reason" rows="3" placeholder="Masalan: o\'quvchi 2 haftaga safarga ketmoqda, ota-onasi so\'radi"></textarea>', 'Kamida 3 belgi · admin "Ustozlar so\'rovlari"da ko\'radi')}</div>
            <div class="sc-note">To'lov va tarif masalalari ustozga ko'rsatilmaydi — ularni admin hal qiladi.</div>`,
            foot: '<button type="button" class="sc-btn" data-close>Bekor</button><button type="button" class="sc-btn sc-btn--pri" data-save>Yuborish</button>' });
        box.querySelector('[data-save]').onclick = async e => {
            const reason = box.querySelector('[name=reason]').value.trim();
            if (reason.length < 3) return errBox(box, 'Izohni yozing');
            busy(e.target, true);
            try { await post('/requests', { type: 'student', studentId: c.id, topic: box.querySelector('[name=topic]:checked')?.value || 'other', reason }); toast('So\'rov adminga yuborildi'); closeDrawer(); }
            catch (err) { busy(e.target, false); errBox(box, err.message); }
        };
    }

    // ── Umumiy ──
    async function summaryTab(body, c) {
        const sc = c.scope, money = sc === 'full' || sc === 'sales', s = c.schedule || {};
        const month = today().slice(0, 7), mName = MONTHS[Number(month.slice(5)) - 1];
        const frozenUsed = (c.statuses || []).filter(x => x.status === 'frozen').length;
        const frozenNext = (c.statuses || []).find(x => x.status === 'frozen' && x.from > today());
        const end = courseEnd(c);
        const teachers = (c.teachers || []).filter(t => t.from > '2001-01-01');
        // Chiqib ketgan / kursni tugatgan o'quvchi (dizayn AdminQaytaTiklash kartasi): "Oxirgi o'qish" va "Chiqish" (sana, sabab, kim).
        const leftNow = c.status === 'left' && (sc === 'full' || sc === 'sales');
        const exitCard = () => {
            const l = (c.statuses || []).filter(x => x.status === 'left').pop() || {};
            const h = (c.history || []).find(x => x.action === 'stop' || x.action === 'finish');
            const who = h ? `${shortName(h.actor_name)}${{ admin: ' (admin)', boshliq: ' (boshliq)', rop: ' (ROP)' }[h.actor_role] || ''}` : '';
            return `<section class="sc-card"><header class="sc-ch"><h2>${c.finished ? 'Kursni tugatdi' : 'Chiqish'}</h2>${statusPill(c)}</header>
              <dl class="scc-dl"><dt>Sana</dt><dd>${l.from ? esc(fmtDate(c.finished ? addDays(l.from, -1) : l.from, false)) : '—'}</dd>
                <dt>Sabab</dt><dd>${esc(l.reason || h?.reason || '—')}</dd>
                <dt>Kim</dt><dd>${esc(who || '—')}</dd>
                ${h?.changes?.lastLesson ? `<dt>Oxirgi dars</dt><dd>${esc(dShort(h.changes.lastLesson))}</dd>` : ''}</dl></section>`;
        };
        body.innerHTML = `<div class="scc-g3${money ? '' : ' is-two'}">
            <section class="sc-card"><header class="sc-ch"><h2>${leftNow ? 'Oxirgi o\'qish' : 'O\'qish'}</h2><span class="sc-pill sc-pill--info">${c.subject === 'russian' ? 'Rus' : 'Ingliz'}${s.duration ? ' · ' + esc(s.duration) + ' daq' : ''}</span></header>
              <dl class="scc-dl"><dt>Asosiy ustoz</dt><dd>${esc(teacherName(c.teacherId))}</dd><dt>Yordamchi ustoz</dt><dd>${c.assistantId ? esc(teacherName(c.assistantId)) : '—'}</dd>
                ${s.days ? `<dt>Jadval</dt><dd>${esc(s.days)} ${esc(s.time || '')}</dd>` : ''}
                <dt>Kurs</dt><dd>${c.startDate ? `${ddmm(String(c.startDate).slice(0, 10))}${end ? ' → ' + ddmm(end) : ''} · ` : ''}<span data-reached>…</span> / 72 dars</dd>
                ${sc === 'past' ? '' : `<dt>Muzlatish</dt><dd>${c.status === 'frozen' ? 'hozir muzlatilgan' : frozenNext ? `rejada · ${esc(dShort(frozenNext.from))} – ${esc(dShort(frozenNext.to))}` : frozenUsed ? 'ishlatilgan · qolmadi' : 'yo\'q · 1 marta qoldi'}</dd>`}
                ${c.pendingTeacherChange ? `<dt>Ustoz almashadi</dt><dd>${esc(teacherName(c.pendingTeacherChange.teacherId))} · ${esc(fmtDate(c.pendingTeacherChange.from))}</dd>` : ''}
                ${teachers.length > 1 ? `<dt>Ustozlar tarixi</dt><dd>${teachers.map(t => `${esc(shortName(teacherName(t.teacherId)))} ${esc(dShort(t.from))}`).join(' → ')}</dd>` : ''}</dl></section>
            ${leftNow ? exitCard() : sc === 'past' ? '' : `<section class="sc-card" data-attcard><header class="sc-ch"><h2>Davomat · ${esc(mName)}</h2><button type="button" class="scc-lnk" data-go="davomat">Batafsil →</button></header><div class="sc-skel scc-skel"></div></section>`}
            ${money ? `<section class="sc-card" data-paycard><header class="sc-ch"><h2>To'lov</h2><span data-pp></span></header><div class="sc-skel scc-skel"></div></section>` : ''}
          </div>
          ${sc === 'past' ? '' : `<div class="scc-g2k${money ? '' : ' is-one'}">
            <section class="sc-card" data-ozcard><header class="sc-ch"><h2>O'zlashtirish · qisqacha</h2><button type="button" class="scc-lnk" data-go="oz">To'liq ko'rish →</button></header><div class="sc-skel scc-skel"></div></section>
            ${money ? '<section class="sc-card" data-salecard><header class="sc-ch"><h2>Sotuv tarixi</h2></header><div class="sc-skel scc-skel"></div></section>' : ''}
          </div>`}
          ${(c.requests || []).filter(r => r.status === 'pending').map(r => `<div class="sc-note sc-note--warn">So'rov №${esc(r.number)} (${esc(REQ_KIND[r.kind])}) — admin yoki ROP tasdig'ini kutmoqda</div>`).join('')}`;
        body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => document.querySelector(`#scCardPage .scc-tab[data-tab="${b.dataset.go}"]`)?.click());
        const fill = (sel, html) => { const x = body.querySelector(sel); if (x) x.innerHTML = html; };
        const swap = (card, html) => { const x = body.querySelector(card); x?.querySelector('.scc-skel')?.insertAdjacentHTML('afterend', html); x?.querySelector('.scc-skel')?.remove(); };
        // Karta bloki yuklanmasa — soxta matn emas, bitta xato naqshi (js/loadError.js): sabab + "Qayta urinish" (Umumiy qayta chiziladi, kelgan bloklar keshdan).
        const fail = (card, title) => e => { swap(card, `<div class="scc-pad">${window.LoadErr.html({ title, err: e, note: '', compact: true })}</div>`); window.LoadErr.bind(body.querySelector(card), () => summaryTab(body, c)); };
        // O'tgan o'quvchi: server ilova natijasini bermaydi (/progress → 403, faqat o'z davri) — so'rov yuborilmaydi (konsolda 403 chiqmasin).
        if (sc === 'past') { fill('[data-reached]', '—'); return; }
        // Davomat (chiqib ketgan o'quvchida — "Chiqish" kartasi; davomat "Davomat va aloqalar" tabida)
        if (!leftNow) Promise.all([getAtt(c, month), c.assistantId ? getCon(c, month) : null]).then(([a, con]) => {
            const x = attStats(a, c), ws = weekStart(today());
            const last = Object.entries(a.entries).sort((p, q) => Number(q[0]) - Number(p[0]))[0];
            const lastDate = last ? `${month}-${String(last[0]).padStart(2, '0')}` : '';
            swap('[data-attcard]', `<dl class="scc-dl">
              <dt>Hisobga o'tdi</dt><dd>${x.counted} / ${x.plan} · ${x.present} keldi${x.approved ? ` + ${x.approved} qoplash` : ''}${x.review ? ` · +${x.review} tekshiruvda` : ''}</dd>
              <dt>Kelmadi</dt><dd>${x.absent}${x.coveredAbsent || x.review ? ` · ${[x.coveredAbsent && `${x.coveredAbsent} tasi qoplandi`, x.review && `${x.review} tekshiruvda`].filter(Boolean).join(', ')}` : ''}</dd>
              <dt>Qoplanmagan</dt><dd class="${x.open.length ? 'scc-teal' : ''}">${x.open.length ? x.open.map(d => Number(d.slice(8))).join(', ').replace(/, (\d+)$/, ' va $1') + '-' + MON_SHORT[Number(month.slice(5)) - 1] : '—'}</dd>
              <dt>Tekshiruvda</dt><dd>${x.review ? `${x.review} qoplash · ${x.reviewDays.map(dShort).join(', ')}` : '—'}</dd>
              ${c.assistantId ? `<dt>Yordamchi aloqalari</dt><dd>${con ? `${con.counted} / ${con.cap} · bu hafta ${con.items.filter(i => i.day >= ws && i.status === 'counted').length} / 3` : '—'}</dd>` : ''}
              <dt>Oxirgi dars</dt><dd>${lastDate ? `${lastDate === today() ? 'bugun' : dShort(lastDate)}${s.time ? ' ' + esc(s.time) : ''} · ${last[1].present ? 'keldi' : 'kelmadi'}` : '—'}</dd></dl>`);
        }).catch(fail('[data-attcard]', 'Davomatni yuklab bo\'lmadi'));
        // O'zlashtirish qisqacha
        getProg(c).then(r => {
            fill('[data-reached]', String(r.progress?.reached ?? 0));
            if (!r.detail) return swap('[data-ozcard]', '<p class="sc-mt scc-pad">Ilova ma\'lumoti hali yo\'q</p>');
            const d = r.detail, f = acad.recentFirst(d), ex = acad.examFact(d);
            swap('[data-ozcard]', `<div class="scc-mini"><div><small>Ilovada</small><b>${d.student.reached || 0} / 72</b></div><div><small>1-urinish</small><b class="scc-pc ${acad.cls(f)}">${acad.pct(f)}</b></div>
              <div><small>Faol · 7 kun</small><b>${esc(acad.dur(d.student.time?.week).replace(' daq', ' d'))}</b></div><div><small>Imtihon</small><b class="scc-pc ${ex.cls}">${esc(ex.v)}</b></div></div>
              <div class="scc-pathw">${acad.path(d)}</div>`);
        }).catch(fail('[data-ozcard]', 'O\'zlashtirishni yuklab bo\'lmadi'));
        if (!money) return;
        // To'lov
        getPay(c).then(p => {
            const M = { card: 'Karta', uzum: 'Uzum', paylater: 'Bo\'lib to\'lash', bank: 'Bank', payme: 'Payme', click: 'Click', cash: 'Naqd', unknown: '' };
            const live = p.payments.filter(x => !x.voided), lp = live[0];
            const due = p.paymentDueDate ? String(p.paymentDueDate).slice(0, 10) : '';
            const left = due ? Math.round((Date.parse(due) - Date.parse(today())) / 864e5) : null;
            fill('[data-paycard] [data-pp]', payPill(p));
            swap('[data-paycard]', `<dl class="scc-dl"><dt>Tarif</dt><dd>${esc(p.tariff || '—')}${p.monthlyPrice ? ' · ' + esc(num(p.monthlyPrice)) + ' so\'m/oy' : ''}</dd>
              <dt>Oxirgi to'lov</dt><dd>${lp ? `${esc(dShort(lp.date))} · ${esc(num(lp.amount))}${M[lp.method] ? ' · ' + esc(M[lp.method]) : ''}` : '—'}</dd>
              <dt>Keyingi to'lov</dt><dd>${due ? `${esc(dShort(due))} · ${left >= 0 ? left + ' kun qoldi' : -left + ' kun o\'tdi'}` : '—'}</dd>
              <dt>Qarz</dt><dd class="${Number(p.debtAmount) > 0 ? 'scc-bad' : ''}">${p.debtAmount != null ? esc(num(p.debtAmount)) + ' so\'m' : '—'}</dd>
              <dt>To'lovlar</dt><dd>${live.length} ta · jami ${esc(num(live.reduce((n, x) => n + x.amount, 0)))} so'm</dd></dl>`);
        }).catch(fail('[data-paycard]', 'To\'lov ma\'lumotini yuklab bo\'lmadi'));
        // Sotuv tarixi
        getSales(c).then(r => {
            const L = r.lead;
            if (!L) return swap('[data-salecard]', '<p class="sc-mt scc-pad">Lidga bog\'lanmagan (eski yoki qo\'lda qo\'shilgan yozuv)</p>');
            const ev = [[L.createdAt, `${esc(L.source || 'Lid')} lid${L.manager ? ' · menejer ' + esc(String(L.manager).split(' ')[0]) : ''}`],
                [L.trialLessonAt, `sinov darsi · ${esc(shortName(teacherName(c.teacherId)))}`], [L.closedDate, `to'lov yopildi${L.saleManager ? ' · ' + esc(String(L.saleManager).split(' ')[0]) : ''}`],
                [c.startDate, 'o\'quvchiga aylandi · ilova login berildi']].filter(x => x[0]);
            swap('[data-salecard]', `<ul class="scc-tl">${ev.map(([d, t]) => `<li><b>${esc(dShort(String(d).slice(0, 10)))}</b> · ${t}</li>`).join('')}</ul>`);
        }).catch(fail('[data-salecard]', 'Sotuv tarixini yuklab bo\'lmadi'));
    }
    const REQ_KIND = { tariff: 'tarif', teacher: 'ustoz', payment: 'to\'lov', due: 'to\'lov muddati' };

    // Oy bo'yicha davomat hisobi — AttendanceRules.monthTotals bilan bir xil qoida (Davomat, O'quvchilar ro'yxati, maosh):
    // hisobga o'tgan = dars kunidagi "Keldi" + tasdiqlangan qoplash (rejadan oshmaydi); qoldirilgan kunida "Keldi" bor qoplash
    // (missed_came) sanalmaydi va "tekshiruvda" ham emas; "qoplandi" — faqat tasdiqlangani.
    function attStats(a, c) {
        const month = a.month, td = today(), strict = month >= '2026-10', R = window.AttendanceRules;
        const lessonSet = new Set(a.lessonDays);
        const vals = Object.entries(a.entries).map(([d, e]) => ({ date: `${month}-${String(d).padStart(2, '0')}`, ...e }));
        const marks = Object.fromEntries(Object.entries(a.entries).map(([d, e]) => [d, e.present ? 1 : 0]));
        const came = m => (R ? R.missedCame({ missed_date: m.missed }, marks, month) : !!a.entries[Number(String(m.missed || '').slice(8))]?.present);
        const mks = (a.makeups || []).filter(m => m.status !== 'rejected' && m.status !== 'cancelled');
        const inMonth = m => String(m.held || '').slice(0, 7) === month;
        const presentDays = vals.filter(v => v.present && (!strict || lessonSet.has(v.date))).map(v => v.date);
        const seen = new Set(presentDays);
        let approved = 0;
        for (const m of mks.filter(m => m.status === 'approved' && inMonth(m) && !came(m))) {
            if (m.kind === 'double') approved++; else if (!seen.has(m.held)) { seen.add(m.held); approved++; }
        }
        const review = mks.filter(m => m.status === 'review' && inMonth(m) && !came(m));
        const present = presentDays.length, absentDays = vals.filter(v => !v.present).map(v => v.date).sort();
        const covered = new Set(mks.map(m => m.missed)), done = new Set(mks.filter(m => m.status === 'approved' && !came(m)).map(m => m.missed));
        return { plan: a.lessonDays.length, passed: a.lessonDays.filter(d => d <= td).length, present, absent: absentDays.length, approved, review: review.length,
            reviewDays: review.map(m => m.held).sort(), counted: Math.min(present + approved, a.lessonDays.length),
            coveredAbsent: absentDays.filter(d => done.has(d)).length, open: absentDays.filter(d => !covered.has(d)) };
    }

    // ── Davomat va aloqalar: kunma-kun ro'yxat + KPI (asosiy ustoz) va yordamchi aloqalari ──
    async function attendanceTab(body, c, month = today().slice(0, 7)) {
        const sc = c.scope;
        const scope = { teacher: `o'z o'quvchingiz · o'z darslaringiz${c.assistantId ? ` va yordamchi ${esc(shortName(teacherName(c.assistantId)))} aloqalari · ikkalasi alohida, aralashmaydi` : ''}`,
            assistant: 'sizga biriktirilgan o\'quvchi · asosiy ustoz darslari (faqat o\'qish) va o\'z aloqalaringiz',
            sales: 'o\'zingiz sotgan o\'quvchi · asosiy ustoz darslari va yordamchi aloqalari · faqat o\'qish',
            full: 'asosiy ustoz darslari va yordamchi aloqalari alohida · tuzatish — Davomat va Yordamchi aloqalari bo\'limlarida' }[sc] || '';
        const [y, m] = month.split('-').map(Number), mName = MONTHS[m - 1];
        const prev = addDays(month + '-01', -1).slice(0, 7), next = addDays(month + '-28', 7).slice(0, 7);
        body.innerHTML = `<div class="scc-scope"><span><b>Siz ko'ryapsiz:</b> ${scope}</span><span class="scc-mon"><button type="button" data-m="${prev}" aria-label="Oldingi oy">‹</button><span>${esc(mName)} ${y}</span><button type="button" data-m="${next}" aria-label="Keyingi oy"${month >= today().slice(0, 7) ? ' disabled' : ''}>›</button></span></div>
          <div class="scc-g2"><section class="sc-card" data-main><div class="sc-skel scc-skel"></div></section>
          <section class="sc-card" data-asst>${c.assistantId ? '<div class="sc-skel scc-skel"></div>' : `<header class="sc-ch"><h2>Yordamchi aloqalari</h2></header><p class="sc-mt scc-pad">Yordamchi ustoz biriktirilmagan</p>`}</section></div>`;
        body.querySelectorAll('[data-m]').forEach(b => b.onclick = () => attendanceTab(body, c, b.dataset.m));
        const mainEl = body.querySelector('[data-main]'), asEl = body.querySelector('[data-asst]');
        getAtt(c, month).then(a => {
            const x = attStats(a, c), td = today();
            const mk = (a.makeups || []).filter(q => q.status !== 'rejected' && q.status !== 'cancelled');
            const days = new Set(a.lessonDays);
            for (const q of mk) if (q.kind !== 'double' && String(q.held || '').slice(0, 7) === month) days.add(q.held);
            Object.keys(a.entries).forEach(d => days.add(`${month}-${String(d).padStart(2, '0')}`));
            let n = Number(a.presentBefore) || 0;
            const MK = { approved: ['tasdiqlandi', 'sc-pill--teal'], review: ['tekshiruvda', 'sc-pill--warn'], planned: ['rejada', 'sc-pill--info'] };
            const rows = [...days].sort().map(d => {
                const e = a.entries[Number(d.slice(8))], sep = mk.find(q => q.held === d && q.kind !== 'double'), dbl = mk.find(q => q.held === d && q.kind === 'double');
                let pill, txt = '';
                if (sep) { const st = MK[sep.status] || MK.planned; if (sep.status !== 'planned') n++; pill = `<span class="sc-pill ${st[1]}">Qoplash</span>`; txt = `${sep.status !== 'planned' ? n * 2 + '-dars · ' : ''}${esc(dShort(sep.missed))} o'rniga · ${st[0]}`; }
                else if (e?.present) { n++; const a1 = n * 2; if (dbl && dbl.status !== 'planned') n++; pill = '<span class="sc-pill sc-pill--ok">Keldi</span>'; txt = dbl ? `${a1}- va ${a1 + 2}-dars · qo'shaloq (${esc(dShort(dbl.missed))} o'rniga · ${(MK[dbl.status] || MK.planned)[0]})` : `${a1}-dars`; }
                else if (e) pill = '<span class="sc-pill sc-pill--bad">Kelmadi</span>';
                else if (d < td) pill = '<span class="sc-pill sc-pill--warn">Belgilanmagan</span>';
                else { pill = `<span class="sc-pill sc-pill--mute">${d === td ? 'Bugun' : 'Rejada'}</span>`; txt = `${(n + 1) * 2}-dars · jonli`; n++; }
                return `<li><span class="scc-date"><b>${esc(dShort(d))}</b><small>${DAY[wd(d) - 1]}</small></span>${pill}<span class="scc-rt">${txt}</span></li>`;
            });
            mainEl.innerHTML = `<header class="sc-ch"><h2>Asosiy ustoz darslari · ${esc(shortName(teacherName(c.teacherId)))}</h2><span class="sc-pill sc-pill--info">${esc(mName)} · rejada ${x.plan}</span></header>
              <div class="scc-k4"><div><small>Keldi</small><b>${x.present}</b></div><div><small>Kelmadi</small><b class="${x.absent ? 'scc-bad' : ''}">${x.absent}</b></div>
                <div><small>Qoplandi</small><b>${x.approved}${x.review ? ` <em>+${x.review} tekshiruvda</em>` : ''}</b></div><div><small>Hisobga o'tgan</small><b>${x.counted} / ${x.plan}</b></div></div>
              <ul class="scc-days">${rows.join('') || '<li class="sc-mt">Bu oyda dars yo\'q</li>'}</ul>`;
        }).catch(e => { mainEl.innerHTML = `<header class="sc-ch"><h2>Asosiy ustoz darslari</h2></header><div class="scc-pad">${window.LoadErr.html({ title: 'Darslar davomatini yuklab bo\'lmadi', err: e, note: '', compact: true })}</div>`;
            window.LoadErr.bind(mainEl, () => attendanceTab(body, c, month)); });
        if (!c.assistantId) return;
        getCon(c, month).then(r => {
            const ws = weekStart(today()), items = r.items.slice().reverse();
            const mins = r.items.filter(i => i.outcome !== 'no_answer' && Number(i.minutes) > 0).map(i => Number(i.minutes));
            const avg = mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length * 10) / 10 : null;
            const adv = month === today().slice(0, 7) ? nextAdvice(c) : [];
            asEl.innerHTML = `<header class="sc-ch"><h2>Yordamchi aloqalari · ${esc(shortName(teacherName(c.assistantId)))}</h2><span class="sc-pill sc-pill--info">${esc(mName)} · ${r.cap} tagacha</span></header>
              <div class="scc-k4"><div><small>Hisoblangan</small><b>${r.counted} / ${r.cap}</b></div><div><small>Bu hafta</small><b>${r.items.filter(i => i.day >= ws && i.status === 'counted').length} / 3</b></div>
                <div><small>Javob bermadi</small><b class="${r.noAnswer ? 'scc-bad' : ''}">${r.noAnswer}</b></div><div><small>O'rtacha</small><b>${avg != null ? avg + ' daq' : '—'}</b></div></div>
              <ul class="scc-days">${items.map(i => { const ch = CHN[i.channel] || ['•', i.channel];
                const pill = i.outcome === 'no_answer' ? '<span class="sc-pill sc-pill--bad">✕ Javob bermadi</span>' : `<span class="sc-pill ${i.status === 'counted' ? 'sc-pill--ok' : 'sc-pill--mute'}">${ch[0]} ${esc(ch[1])}${i.minutes ? ' · ' + i.minutes + ' daq' : ''}</span>`;
                const txt = i.outcome === 'no_answer' ? 'hisoblanmaydi' : [i.note && esc(i.note), CST[i.status] && esc(CST[i.status]) + ' · hisoblanmadi'].filter(Boolean).join(' · ');
                return `<li><span class="scc-date"><b>${esc(dShort(i.day))}</b><small>${DAY[wd(i.day) - 1]}</small></span>${pill}<span class="scc-rt">${txt}</span></li>`; }).join('') || '<li class="sc-mt">Bu oyda aloqa yo\'q</li>'}</ul>
              ${adv.length ? `<p class="scc-foot">Keyingi tavsiya: ${adv.map(esc).join(' · ')}</p>` : ''}`;
        }).catch(e => { asEl.innerHTML = `<header class="sc-ch"><h2>Yordamchi aloqalari</h2></header><div class="scc-pad">${window.LoadErr.html({ title: 'Aloqalarni yuklab bo\'lmadi', err: e, note: '', compact: true })}</div>`;
            window.LoadErr.bind(asEl, () => attendanceTab(body, c, month)); });
    }

    // ── O'zlashtirish: ilovadagi natija (faqat o'qish) ──
    async function progressTab(body, c) {
        body.innerHTML = '<div class="sc-skel"></div>';
        let r; try { r = await getProg(c); } catch (e) { body.innerHTML = `<section class="sc-card sc-pad">${window.LoadErr.html({ title: 'Ilova natijalarini yuklab bo\'lmadi', err: e, note: '' })}</section>`; window.LoadErr.bind(body, () => progressTab(body, c)); return; }
        if (!r.detail) { body.innerHTML = '<section class="sc-card sc-pad"><p class="sc-mt">Ilova ma\'lumoti hali yo\'q — o\'quvchi ilovaga kirgach shu yerda chiqadi</p></section>'; return; }
        const d = r.detail, cur = acad.current(d), nl = nextLesson(c);
        const nextLive = cur % 2 === 0 ? cur : cur + 1;
        const who = c.scope === 'assistant' ? 'assistant' : c.scope === 'teacher' ? 'teacher' : 'other';
        const adv = nextAdvice(c, 1)[0];
        body.innerHTML = `<div data-ins>${acad.insight(d, { who, next: adv })}</div>
          ${acad.facts(d)}
          <section class="sc-card"><header class="sc-ch"><h2>Kurs yo'li · 72 dars</h2><span class="sc-mt">${cur}-dars ochiq${nl && nextLive <= 72 ? ` · keyingi jonli dars ${nextLive}-dars, ${DAY[wd(nl) - 1]} ${esc(dShort(nl))}` : ''}</span></header>${acad.path(d)}${acad.legend}</section>
          <div class="scc-g2k"><section class="sc-card"><header class="sc-ch"><h2>Darslar bo'yicha</h2><span class="sc-mt">o'quvchi ilovasidan</span></header>${acad.lessonsTable(d)}
              <header class="sc-ch scc-ch2"><h2>Oxirgi xatolar</h2><span class="sc-mt">to'g'ri javob o'quvchiga keyin ko'rsatilgan</span></header>${acad.mistakesList(d)}</section>
            <div class="scc-col"><section class="sc-card"><header class="sc-ch"><h2>Ilovadagi faollik · 14 kun</h2><span class="sc-mt">daqiqa/kun</span></header>${acad.bars(d)}</section>
              <section class="sc-card"><header class="sc-ch"><h2>Imtihonlar</h2></header>${acad.examsList(d)}</section></div></div>
          ${role() === 'rop' || c.scope === 'sales' ? '<p class="sc-mt">Faqat o\'qish uchun · ma\'lumot o\'quvchi ilovasidan.</p>' : ''}`;
        // Taqqoslash (o'rtacha) keyin qo'shiladi.
        if ((d.student.flags || []).some(f => f.key === 'struggling')) peerAvg(c).then(p => { const x = body.querySelector('[data-ins]'); if (x && p != null) x.innerHTML = acad.insight(d, { who, next: adv, peer: p }); });
    }

    // ── To'lovlar (admin, ROP, sotuv) — AdminOquvchiTolov ──
    // Pul faqat to'liq (admin/ROP/boshliq) va o'z o'quvchisini ko'radigan sotuv uchun; server ham 403 qaytaradi.
    const PAY_M = { card: 'Karta', uzum: 'Uzum', paylater: 'Bo\'lib to\'lash', bank: 'Bank', payme: 'Payme', click: 'Click', cash: 'Naqd', unknown: '—' };
    const MON_UP = MONTHS.map(m => m[0].toUpperCase() + m.slice(1));
    const addMonths = (d, n) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(dd, last)); return x.toISOString().slice(0, 10); };
    // To'lov qabul qilingach karta yangilanadi (inflowUI oynasi yopilganini kutamiz).
    function payAndRefresh(c) {
        inflowUI.openPayment(c.id);
        let n = 0;
        const t = setInterval(() => {
            if (++n > 1200 || !_page || _page.id !== c.id) return clearInterval(t);
            if (document.getElementById('inflowSave')) return;
            clearInterval(t);
            if (n < 3) return; // oyna ochilmadi (xato) — yangilash shart emas
            delete _page.data.pay; openStudent(c.id, _page.tab || 'tolov');
        }, 500);
    }
    // Kurs oylari: boshlanishdan kurs oxirigacha (90 kun, muzlatishsiz — muzlatish to'lov sanasini suradi, oy qo'shmaydi)
    // bo'lgan kalendar oylari; to'lovlar ketma-ket oylarni yopadi.
    function payPlan(c, r) {
        const price = Number(r.monthlyPrice) || 0, start = String(r.startDate || c.startDate || '').slice(0, 10), end = courseEnd(c, { withFreeze: false });
        if (!price || !start) return null;
        const months = [];
        for (let d = start.slice(0, 7) + '-01'; d.slice(0, 7) <= (end || start).slice(0, 7) && months.length < 24; d = addMonths(d, 1)) months.push(d.slice(0, 7));
        const live = r.payments.filter(x => !x.voided).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
        let cum = 0; const cover = new Map();
        for (const p of live) {
            const a = Math.floor(cum / price + 1e-9); cum += p.amount; const b = Math.ceil(cum / price - 1e-9) - 1;
            const names = []; for (let i = a; i <= Math.max(a, b); i++) names.push(MON_UP[Number(addMonths(months[0] + '-01', i).slice(5, 7)) - 1]);
            cover.set(p.id, names.join(' · ') + (cum % price && cum < price * months.length ? ' (qisman)' : ''));
        }
        const paid = Math.min(months.length, Math.floor(cum / price + 1e-9));
        const plan = [];
        let due = r.paymentDueDate ? String(r.paymentDueDate).slice(0, 10) : '';
        for (let i = paid; i < months.length; i++) { plan.push({ month: months[i], due, amount: price }); due = due ? addMonths(due, 1) : ''; }
        return { months, paid, cover, plan, start, end };
    }
    async function paymentsTab(body, c) {
        body.innerHTML = '<div class="sc-skel"></div>';
        let r; try { r = await getPay(c); } catch (e) { body.innerHTML = window.LoadErr.html({ title: 'To\'lovlarni yuklab bo\'lmadi', err: e, note: 'To\'lov va qarz summalari ko\'rsatilmadi.' }); window.LoadErr.bind(body, () => paymentsTab(body, c)); return; }
        const live = r.payments.filter(x => !x.voided), total = live.reduce((n, x) => n + x.amount, 0);
        const plan = payPlan(c, r), debt = Number(r.debtAmount) || 0, td = today();
        const due = r.paymentDueDate ? String(r.paymentDueDate).slice(0, 10) : '';
        const canPay = typeof inflowUI !== 'undefined' && typeof inflowUI?.openPayment === 'function';
        const ct = r.contract;
        const kpis = [
            ['Tarif', r.monthlyPrice ? num(r.monthlyPrice) : esc(r.tariff || '—'), [c.schedule?.duration && `${esc(c.schedule.duration)} daq`, r.monthlyPrice && 'oyiga'].filter(Boolean).join(' · ') || esc(r.tariff || '')],
            ['Shartnoma', plan ? `${plan.months.length} oy` : ct?.number ? '№' + esc(ct.number) : '—', [plan && `${ddmm(plan.start)}${plan.end ? ' → ' + ddmm(plan.end) : ''}`, ct?.number && plan && '№' + esc(ct.number), ct?.total ? 'kurs ' + num(ct.total) : plan && 'oylik to\'lov'].filter(Boolean).join(' · ')],
            ['To\'langan', num(total), plan ? `${plan.paid} / ${plan.months.length} oy` : `${live.length} ta to'lov`],
            ['Qarz', r.debtAmount != null ? num(debt) : '—', due ? `keyingi: ${esc(dShort(due))}${plan?.plan[0] ? ' · ' + num(plan.plan[0].amount) : ''}` : '', debt > 0 ? 'bad' : '']];
        const who = x => x.actor ? `${esc(shortName(x.actor))}${ROLE_UZ[x.actorRole] ? ` (${esc(ROLE_UZ[x.actorRole])})` : ''}` : x.manager ? `${esc(String(x.manager).split(' ')[0])} (sotuv)` : '—';
        const rows = r.payments.map(x => `<tr${x.voided ? ' class="is-void"' : ''}><td>${esc(dShort(x.date))}</td><td>${x.voided ? '—' : esc(plan?.cover.get(x.id) || '—')}</td>
            <td class="r">${x.voided ? `<s>${num(x.amount)}</s>` : `<b>${num(x.amount)}</b>`}</td><td>${esc(PAY_M[x.method] || x.method)}</td><td>${who(x)}</td>
            <td>${x.voided ? `<span class="sc-pill sc-pill--mute" title="${esc(x.voidReason)}">Bekor qilingan</span>` : `<span class="sc-pill sc-pill--ok">To'langan</span>${x.form === 'partial' ? ' <small class="sc-mt">qisman</small>' : ''}`}</td>
            <td class="kp-act">${x.receipt ? `<a class="sc-btn sc-btn--sm" href="${esc(x.receipt)}" target="_blank" rel="noopener">Chek</a>` : ''}</td></tr>`);
        (plan?.plan || []).forEach((p, i) => {
            const left = p.due ? Math.round((Date.parse(p.due) - Date.parse(td)) / 864e5) : null;
            const pill = i > 0 || left == null ? '<span class="sc-pill sc-pill--mute">Rejada</span>' : left < 0 ? `<span class="sc-pill sc-pill--bad">${-left} kun o'tdi</span>` : `<span class="sc-pill sc-pill--warn">${left ? left + ' kun qoldi' : 'bugun'}</span>`;
            rows.push(`<tr class="is-plan"><td>${p.due ? esc(dShort(p.due)) : '—'}</td><td>${esc(MON_UP[Number(p.month.slice(5)) - 1])}</td><td class="r">${num(p.amount)}</td><td>—</td><td>—</td><td>${pill}</td><td></td></tr>`);
        });
        body.innerHTML = `<div class="kp-kpis">${kpis.map(([l, v, s, cls]) => `<div class="kp-kpi${cls ? ' is-' + cls : ''}"><small>${l}</small><b>${v}</b>${s ? `<span>${s}</span>` : ''}</div>`).join('')}</div>
          <section class="sc-card"><header class="sc-ch"><h2>To'lovlar tarixi</h2>${canPay ? '<button type="button" class="sc-btn sc-btn--pri" data-pay>+ To\'lov qabul qilish</button>' : ''}</header>
            <div class="scc-tw"><table class="kp-t"><thead><tr><th scope="col">Sana</th><th scope="col">Qaysi oy uchun</th><th scope="col" class="r">Summa</th><th scope="col">Usul</th><th scope="col">Qabul qildi</th><th scope="col">Holat</th><th scope="col" aria-label="Chek"></th></tr></thead>
            <tbody>${rows.join('') || '<tr><td colspan="7" class="sc-mt">To\'lov yozuvi topilmadi</td></tr>'}</tbody></table></div>
            <p class="kp-foot">To'lovni tahrirlash yoki bekor qilish faqat sabab bilan — Moliya bo'limida · o'chirilmaydi, tarixda qoladi · Moliya bo'limi va Qarzdorlar ro'yxati shu yozuvlardan yangilanadi.${plan ? ' "Qaysi oy uchun" — oylik narx bo\'yicha hisoblangan.' : ''}</p></section>`;
        body.querySelector('[data-pay]')?.addEventListener('click', () => payAndRefresh(c));
    }
    // ── Sotuv tarixi (admin, ROP, sotuv) ──
    async function salesTab(body, c) {
        body.innerHTML = '<div class="sc-skel"></div>';
        let r; try { r = await getSales(c); } catch (e) { body.innerHTML = window.LoadErr.html({ title: 'Sotuv tarixini yuklab bo\'lmadi', err: e, note: '' }); window.LoadErr.bind(body, () => salesTab(body, c)); return; }
        const L = r.lead;
        if (!L) { body.innerHTML = '<section class="sc-card sc-pad"><p class="sc-mt">Bu o\'quvchi lidga bog\'lanmagan (eski yoki qo\'lda qo\'shilgan yozuv)</p></section>'; return; }
        const d = v => v ? esc(dShort(String(v).slice(0, 10))) : '—';
        const ev = [[L.createdAt, `${esc(L.source || 'Lid')} lid${L.manager ? ' · menejer ' + esc(shortName(L.manager)) : ''}`],
            [L.trialLessonAt, `sinov darsi · ${esc(shortName(teacherName(c.teacherId)))}`], [L.closedDate, `to'lov yopildi${L.saleManager ? ' · ' + esc(shortName(L.saleManager)) : ''}`],
            [c.startDate, 'o\'quvchiga aylandi · ilova login berildi']].filter(x => x[0]);
        body.innerHTML = `<div class="scc-g2k"><section class="sc-card"><header class="sc-ch"><h2>Lid izohlari va bosqichlar</h2><span class="sc-mt">${L.comments.length} ta yozuv</span></header>
            <ul class="kp-cm">${L.comments.map(x => `<li><div><b>${d(x.at)}</b><span class="sc-mt">${esc(x.author || '')}</span></div><p>${esc(x.text)}</p></li>`).join('') || '<li class="sc-mt">Izoh yo\'q</li>'}</ul></section>
          <div class="scc-col"><section class="sc-card"><header class="sc-ch"><h2>Sotuv</h2></header><dl class="scc-dl"><dt>Manba</dt><dd>${esc(L.source || '—')}</dd><dt>Menejer</dt><dd>${esc(L.saleManager || L.manager || '—')}</dd>
              <dt>Lid kelgan</dt><dd>${d(L.createdAt)}</dd><dt>Sinov darsi</dt><dd>${d(L.trialLessonAt)}</dd><dt>To'lov yopildi</dt><dd>${d(L.closedDate)}</dd></dl></section>
            <section class="sc-card"><header class="sc-ch"><h2>Yo'l</h2></header><ul class="scc-tl">${ev.map(([x, t]) => `<li><b>${d(x)}</b> · ${t}</li>`).join('')}</ul></section></div></div>`;
    }
    // ── O'zgarishlar tarixi — AdminOquvchiTarix: kim, qachon, nima edi, qayerga tarqaldi ──
    const ROLE_UZ = { admin: 'admin', boshliq: 'boshliq', rop: 'ROP', sales_manager: 'sotuv', teacher: 'ustoz', system: 'tizim' };
    const SPREAD = { name: 'CRM · ilova · ustoz ro\'yxati', phone: 'CRM · ilova login', parentPhone: 'CRM', login: 'Ilova login', password: 'Ilova · keyingi kirishda almashtiriladi',
        tariff: 'Moliya · qarzdorlar', monthlyPrice: 'Moliya · qarzdorlar', schedule: 'Ustoz jadvali · yordamchi tavsiya jadvali', assistant: 'Yordamchi aloqalari · tavsiya jadvali (o\'tgan aloqalar avvalgi xodimda qoladi)',
        freeze: 'Ustoz jadvali · yordamchi aloqalari · to\'lov sanasi', 'unfreeze-early': 'Ustoz jadvali · yordamchi aloqalari', 'freeze-cancelled': 'Ustoz jadvali',
        stop: 'Jadvaldan chiqdi · sotuv "Faol emas" · guruh arxivi', finish: 'Jadvaldan chiqdi · "Tugatgan" bo\'limi · guruh arxivi', restore: 'Ustoz jadvali · yordamchi · guruh qaytdi', 'teacher-change': 'Ustoz kabineti · jadval · guruh',
        group: 'CRM · student app · ustoz kabineti', 'request-tariff': 'Admin va ROP tasdig\'iga', 'request-teacher': 'Admin va ROP tasdig\'iga', 'request-payment': 'Admin va ROP tasdig\'iga', 'request-due': 'Admin va ROP tasdig\'iga',
        paymentDueDate: 'Qarzdorlar · muddat tarixi', comment: 'Qarzdorlar', note: 'Qarzdorlar',
        'request-approved': 'Menejerga xabar', 'request-rejected': 'Menejerga xabar', 'request-returned': 'Menejerga xabar',
        'makeup-approved': 'Ustoz maoshi · davomat', 'assist-correct': 'Yordamchi aloqalari · yordamchi maoshi' };
    const CH_UZ = { phone: 'Telefon', zoom: 'Zoom', meet: 'Google Meet', tg_video: 'Telegram video', tg_group: 'Telegram guruh videodars', tg_text: 'Telegram yozishma' };
    const contactText = k => k ? `${dShort(k.day)}${k.at ? ' ' + k.at : ''} · ${k.outcome === 'no_answer' ? 'javob bermadi' : `${CH_UZ[k.channel] || k.channel}${k.minutes ? ', ' + k.minutes + ' daq' : ''}`}` : '';
    function historyRows(c) {
        // So'rov yozuvlarida o'zgarish matni reqSummary orqali (o'quvchining hozirgi qiymati bilan).
        const out = [];
        for (const h of c.history || []) {
            const ch = h.changes || {}, base = { at: h.created_at, who: h.actor_name ? `${shortName(h.actor_name)}${ROLE_UZ[h.actor_role] ? ' · ' + ROLE_UZ[h.actor_role] : ''}` : (h.changes?.backfill ? 'Tizim · avvalgi qaror' : 'Tizim'), reason: h.reason || '' };
            const lbl = ACTION_LABEL[h.action] || h.action;
            if (h.action === 'edit') {
                const ks = Object.keys(ch).filter(k => Array.isArray(ch[k]));
                for (const k of ks) { const [a, b] = ch[k], m = k === 'monthlyPrice'; out.push({ ...base, field: FIELD_LABEL[k] || k, from: m ? num(a) : a, to: m ? num(b) : b, spread: SPREAD[k] }); }
                if (!ks.length) out.push({ ...base, field: lbl, to: '', spread: '' });
                continue;
            }
            const x = { ...base, field: lbl, spread: SPREAD[h.action] || '' };
            if (h.action === 'group') Object.assign(x, { field: 'Telegram guruh', from: ch.before ? ch.before.name || '' : null, to: `${ch.before ? '' : 'yaratildi: '}${ch.after?.name || ''}${ch.after?.link ? ' · ' + String(ch.after.link).replace(/^https:\/\//, '') : ''}` });
            else if (h.action === 'teacher-change') Object.assign(x, { field: 'Asosiy ustoz', from: teacherName(ch.from), to: `${teacherName(ch.to)} · ${dShort(ch.date)}${ch.schedule ? ', ' + ch.schedule : ''}` });
            else if (h.action === 'freeze') Object.assign(x, { field: 'Holat', from: 'Faol', to: `Muzlatilgan · ${dShort(ch.from)} → ${dShort(ch.to)} · ${ch.days} kun` });
            else if (h.action === 'unfreeze-early') Object.assign(x, { field: 'Holat', from: 'Muzlatilgan', to: `Faol · ${dShort(ch.from)} dan` });
            else if (h.action === 'freeze-cancelled') Object.assign(x, { field: 'Muzlatish', from: `${dShort(ch.from)} → ${dShort(ch.to)}`, to: 'bekor qilindi' });
            else if (h.action === 'stop') Object.assign(x, { field: 'Holat', from: 'Faol', to: `Chiqib ketgan · oxirgi dars ${dShort(ch.lastLesson)}` });
            else if (h.action === 'finish') Object.assign(x, { field: 'Holat', from: 'Faol', to: `Kursni tugatgan · oxirgi dars ${dShort(ch.lastLesson)}` });
            else if (h.action === 'restore') Object.assign(x, { field: 'Holat', from: 'Faol emas', to: `Faol · ${dShort(ch.from)}${ch.schedule ? ', ' + ch.schedule : ''}` });
            else if (h.action === 'makeup-approved' || h.action === 'makeup-rejected') Object.assign(x, { field: lbl, from: `${dShort(ch.missedDate)} qoldirilgan`,
                to: `${h.action === 'makeup-approved' ? 'tasdiqlandi' : 'rad etildi'}${ch.heldDate ? ' · ' + dShort(ch.heldDate) + ' o\'tildi' : ''}${ch.teacherId ? ' · ' + shortName(teacherName(ch.teacherId)) : ''}` });
            else if (h.action === 'assist-correct') Object.assign(x, { field: lbl,
                from: ch.before ? contactText(ch.before) : null,
                to: ch.kind === 'remove' ? 'o\'chirildi' : `${ch.kind === 'late-request' ? 'so\'rov tasdiqlandi: ' : !ch.before ? 'qo\'shildi: ' : ''}${contactText(ch.after)}` });
            else if (h.action === 'assistant-assign') Object.assign(x, { field: lbl, from: ch.assistantId?.from ? teacherName(ch.assistantId.from) : null, to: teacherName(ch.assistantId?.to) });
            else if (h.action.startsWith('request-')) Object.assign(x, { field: lbl, to: ch.kind ? (REQ_KIND[ch.kind] || ch.kind) + ' o\'zgarishi' : reqSummary({ changes: ch, student_id: c.id, kind: h.action.slice(8) }, true) });
            out.push(x);
        }
        return out;
    }
    const dueShort = d => (d ? dShort(String(d).slice(0, 10)) : '—');
    const tshort = iso => { const d = new Date(iso); if (Number.isNaN(d.getTime())) return '—'; const l = new Date(d.getTime() + 5 * 3600000).toISOString(); return `${dShort(l.slice(0, 10))} ${l.slice(11, 16)}`; };
    // onlyNew — tarix uchun: faqat so'ralgan qiymat (o'quvchining hozirgi qiymati keyin o'zgargan bo'lishi mumkin).
    function reqSummary(r, onlyNew = false) {
        const ch = r.changes || {}, s = studentById(r.student_id) || {}, parts = [], was = v => (onlyNew ? '' : `${v} → `);
        if (r.kind === 'teacher') parts.push(`asosiy ustoz: ${was(teacherName(s.teacherId))}${teacherName(ch.teacherId)}${ch.from ? ' · ' + dShort(ch.from) + ' dan' : ''}`);
        if ('tariff' in ch) parts.push(`tarif: ${was(s.tariff || '—')}${ch.tariff}`);
        if ('monthlyPrice' in ch) parts.push(`narx: ${was(s.monthlyPrice ? num(s.monthlyPrice) : '—')}${num(ch.monthlyPrice)}`);
        if ('lessonTime' in ch || 'lessonDuration' in ch) parts.push(`jadval: ${pattern(ch.lessonDay ?? s.lessonDayOfWeek)} ${ch.lessonTime || s.lessonTime || ''} · ${ch.lessonDuration || s.lessonDuration || ''} daq`);
        if (ch.effectiveFrom && r.kind !== 'teacher') parts.push(dShort(ch.effectiveFrom) + ' dan');
        // 'due' (Qarzdorlar · muddatni surish): eski sana so'rov paytidagi (prevDueDate) — o'quvchida keyin o'zgargan bo'lishi mumkin.
        if (r.kind === 'due') {
            if ('paymentDueDate' in ch) parts.push(`to'lov sanasi: ${was(dueShort('prevDueDate' in ch ? ch.prevDueDate : s.paymentDueDate))}${dueShort(ch.paymentDueDate)}`);
            if ('comment' in ch) parts.push(`izoh: ${ch.comment ? `"${ch.comment}"` : 'o\'chiriladi'}`);
            if ('note' in ch) parts.push(`eslatma: ${ch.note ? `"${ch.note}"` : 'o\'chiriladi'}`);
        }
        return parts.join(' · ');
    }
    function historyTab(body, c) {
        const pend = (c.requests || []).filter(r => r.status === 'pending');
        const rows = historyRows(c);
        body.innerHTML = `${pend.map(r => `<section class="kp-pend" data-req="${esc(r.id)}"><div class="sc-grow"><b>Kutilmoqda · admin tasdig'i</b>
              <span>${esc(tshort(r.created_at))} · ${esc(shortName(r.requester_name))} · sotuv · ${esc(reqSummary(r))}${r.reason ? ` · sabab: "${esc(r.reason)}"` : ''}</span>
              <div class="kp-rej" hidden><textarea rows="2" maxlength="300" placeholder="Rad etish sababi (majburiy) — menejerga boradi" aria-label="Rad etish sababi"></textarea><button type="button" class="sc-btn sc-btn--dg" data-rej-ok>Rad etish</button></div></div>
            ${isManager() ? '<div class="kp-pend-a"><button type="button" class="sc-btn" data-rej>Rad etish</button><button type="button" class="sc-btn sc-btn--pri" data-ok>Tasdiqlash</button></div>' : '<span class="sc-pill sc-pill--warn">admin yoki ROP ko\'radi</span>'}</section>`).join('')}
          <section class="sc-card"><header class="sc-ch"><h2>O'zgarishlar tarixi</h2><span class="sc-mt">har bir tahrir — kim, qachon, nima edi, qayerga tarqaldi</span></header>
            ${rows.length ? `<div class="scc-tw"><table class="kp-t kp-h"><thead><tr><th scope="col">Vaqt</th><th scope="col">Kim</th><th scope="col">Maydon</th><th scope="col">O'zgarish</th><th scope="col">Tarqaldi</th></tr></thead><tbody>
              ${rows.map(x => `<tr><td>${esc(tshort(x.at))}</td><td>${esc(x.who)}</td><td><b>${esc(x.field)}</b></td>
                <td><span class="kp-diff">${x.from != null && x.from !== '' ? `${esc(x.from)} → ` : x.from === '' ? '— → ' : ''}${esc(x.to ?? '')}</span>${x.reason ? `<small>${esc(x.reason)}</small>` : ''}</td>
                <td>${x.spread ? `<span class="sc-pill sc-pill--ok">✓ ${esc(x.spread)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sc-mt scc-pad">Hali o\'zgarish yo\'q</p>'}</section>`;
        body.querySelectorAll('[data-req]').forEach(box => {
            const id = box.dataset.req, rej = box.querySelector('.kp-rej');
            const decide = async (btn, decision, note = '') => {
                busy(btn, true);
                try { await post(`/edit-requests/${encodeURIComponent(id)}/decide`, { decision, note }); toast(decision === 'approve' ? 'Tasdiqlandi' : 'Rad etildi'); await refreshCache(); openStudent(c.id, 'tarix'); }
                catch (e) { busy(btn, false); toast(e.message, 4000); }
            };
            box.querySelector('[data-ok]')?.addEventListener('click', e => decide(e.currentTarget, 'approve'));
            box.querySelector('[data-rej]')?.addEventListener('click', () => { rej.hidden = false; rej.querySelector('textarea').focus(); });
            box.querySelector('[data-rej-ok]')?.addEventListener('click', e => { const t = rej.querySelector('textarea').value.trim(); if (t.length < 3) { rej.querySelector('textarea').focus(); return toast('Sababni yozing'); } decide(e.currentTarget, 'reject', t); });
        });
    }

    // O'quvchini tahrirlash (AdminOquvchiTahrir) va sotuvda "Xatoni tuzatish" (SotuvOquvchiTahrir) — bitta forma, rolga qarab qulflar.
    // Jadval yoki ustoz o'zgarsa — bo'sh vaqt jonli tekshiriladi (/schedule/free, server saqlashda qayta tekshiradi).
    function editForm(box, body, c) {
        const sales = role() === 'sales_manager';
        const dur = Number(c.schedule?.duration) || 30;
        const curDay = [1, 3, 5].includes(Number(c.schedule?.day)) ? 1 : 2;
        const mains = teachersForSubject(c.subject);
        const assts = assistants().filter(e => e.lang === 'both' || (e.lang === 'russian' ? 'russian' : 'english') === (c.subject === 'russian' ? 'russian' : 'english'));
        const lock = '<span class="ad-lock" aria-hidden="true">🔒</span>';
        const was = (k, v) => `<span class="ad-was" data-was="${k}" hidden>edi: ${esc(v || '—')}</span>`;
        const course = c.startDate ? `${fmtDate(String(c.startDate).slice(0, 10), false)} · 72 dars` : '72 dars';
        const opt = (list, cur, empty) => `${empty ? `<option value="">${empty}</option>` : ''}${list.map(t => `<option value="${esc(t.id)}"${t.id === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}${cur && !list.some(t => t.id === cur) ? `<option value="${esc(cur)}" selected>${esc(teacherName(cur))}</option>` : ''}`;
        body.innerHTML = `
          ${sales ? '<div class="sc-note">Ism, telefon, Telegram, login va parol darhol saqlanadi. Tarif, jadval va asosiy ustoz o\'zgarishi admin yoki ROP tasdig\'iga boradi.</div>' : ''}
          <div class="sc-sec"><h3>Shaxsiy</h3><div class="sc-g2">
            ${field('Ism familiya', `<input name="name" value="${esc(c.name)}" maxlength="80" required>`)}
            ${field('Telefon (ilova login)', `<input name="phone" value="${esc(c.phone || '')}" inputmode="tel">`)}
            ${field('Ota-ona telefoni', `<input name="parentPhone" value="${esc(c.parentPhone || '')}" inputmode="tel">`)}
            ${field('Telegram', `<input name="telegram" value="${esc(c.telegram ? '@' + c.telegram : '')}" placeholder="@username" autocomplete="off">`)}
            ${field('Ilova login', `<input name="login" value="${esc(c.login || '')}" autocomplete="off" placeholder="${esc(c.phone ? (typeof formatPhoneDisplay === 'function' ? formatPhoneDisplay(c.phone) : c.phone) + ' · telefon' : '')}">`)}
            ${field('Ilova paroli', `<div class="ad-pw"><input value="••••••" disabled aria-label="Joriy parol yashirin"><button type="button" class="sc-btn sc-btn--sm" data-newpw>Yangi parol berish</button></div><input name="newPassword" type="text" autocomplete="new-password" placeholder="vaqtinchalik parol" hidden>`, 'Birinchi kirishda o\'quvchi almashtiradi')}
          </div></div>
          <div class="sc-sec"><h3>O'qish${sales ? ' · tasdiq bilan' : ''}</h3><div class="sc-g2">
            ${field('Fan', `<select disabled aria-label="Fan (o'zgarmaydi)" title="Fan o'zgarmaydi — yangi o'quvchi sifatida yoziladi"><option>${c.subject === 'russian' ? 'Rus tili' : 'Ingliz tili'}</option></select>`)}
            ${field('Tarif', `<select name="lessonDuration" aria-label="Tarif">${[...new Set([15, 30, 60, dur])].sort((a, b) => a - b).map(d => `<option value="${d}"${d === dur ? ' selected' : ''}>${d} daq${d === dur && Number(c.monthlyPrice) ? ` · ${num(c.monthlyPrice)} so'm/oy` : ''}</option>`).join('')}</select>`)}
            ${field('Asosiy ustoz', `<select name="teacherId">${opt(mains, c.teacherId)}</select>`)}
            ${field(`Yordamchi ustoz${sales ? ' ' + lock : ''}`, `<select name="assistantTeacherId"${sales ? ' disabled' : ''}>${opt(assts, c.assistantId, '— yo\'q —')}</select>`, sales ? 'faqat admin va ROP' : '')}
            ${field(`Dars kunlari ${was('day', c.schedule?.days)}`, `<select name="lessonDay"><option value="1"${curDay === 1 ? ' selected' : ''}>Du·Ch·Ju</option><option value="2"${curDay === 2 ? ' selected' : ''}>Se·Pa·Sh</option></select>`)}
            ${field(`Dars vaqti ${was('time', c.schedule?.time)}`, `<select name="lessonTime">${timeOpts(c.schedule?.time)}</select>`)}
            ${field('Qaysi sanadan', `<input name="effectiveFrom" type="date" value="${addDays(today(), 1)}" min="${sales ? today() : backMin()}">`, sales ? '' : 'Ustoz almashsa — o\'tgan sana ham mumkin (o\'tgan oy boshidan)')}
            ${field(`Kurs ${lock}`, `<input value="${esc(course)}" disabled aria-label="Kurs">`)}
          </div><div data-live aria-live="polite"></div>
          <details class="ad-more"${c.tariff && c.tariff !== `${dur} daq` ? ' open' : ''}><summary>Narx va tarif nomi</summary><div class="sc-g2">
            ${field('Oylik narx, so\'m', `<input name="monthlyPrice" value="${esc(c.monthlyPrice ?? '')}" inputmode="numeric" placeholder="masalan, 300 000">`)}
            ${field('Tarif nomi', `<input name="tariff" value="${esc(c.tariff || '')}" maxlength="40" placeholder="${dur} daq">`, 'shartnomadagi nom (ixtiyoriy)')}
          </div></details></div>
          <div class="sc-sec"><h3>Telegram guruh</h3>${isManager() ? `<div class="sc-g2">
            ${field('Guruh nomi', `<input name="groupName" value="${esc(c.group?.name || '')}" placeholder="C40 | onlayn ${c.subject === 'russian' ? 'rus' : 'ingliz'} tili">`)}
            ${field('Havola', `<input name="groupLink" value="${esc(c.group?.tg_link || '')}" placeholder="https://t.me/+…">`)}</div>
            <p class="sc-mt">Ustoz yoki yordamchi almashsa "guruhga qo'shing" eslatmasi Telegram guruhlar sahifasida chiqadi.</p>` : `<p class="sc-mt">${tgPill(c.group)} · nom va havolani admin yoki ROP o'zgartiradi</p>`}</div>
          <div class="sc-sec"><h3>Holat${sales ? ' ' + lock : ''}</h3><div class="sc-row sc-wrap">${statusPill(c)}${sales ? '<span class="sc-mt">holat va chegirma — faqat admin va ROP</span>' : '<button type="button" class="sc-btn sc-btn--sm" data-holat>Holatni o\'zgartirish</button>'}</div></div>
          <div class="sc-sec">${field('Sabab (majburiy)', '<textarea name="reason" rows="2" required placeholder="Masalan: telefon raqamida 2 raqam almashgan"></textarea>', 'O\'zgarishlar tarixiga yoziladi')}</div>`;
        box.insertAdjacentHTML('beforeend', `<footer class="sc-df ad-efooter"><span class="sc-mt ad-efoot"><span>Admin, ROP — hamma maydon · sotuv menejeri — o'zi sotgan o'quvchida xatoni tuzatadi · ustoz ko'rmaydi</span><span data-fcount></span></span><div class="sc-row"><button type="button" class="sc-btn" data-close>Bekor</button><b class="ad-fwarn" data-fwarn role="status"></b><button type="button" class="sc-btn sc-btn--pri" data-save>Saqlash</button></div></footer>`);
        const v = n => body.querySelector(`[name="${n}"]`)?.value?.trim() ?? '';
        const save = box.querySelector('[data-save]'), live = body.querySelector('[data-live]');
        body.querySelector('[data-newpw]').onclick = e => { const i = body.querySelector('[name=newPassword]'); i.hidden = false; e.currentTarget.closest('.ad-pw').hidden = true; i.focus(); };
        body.querySelector('[data-holat]')?.addEventListener('click', () => { closeDrawer(); openCardForm(c.id, 'holat', _onSaved); });
        const schedTouched = () => Number(v('lessonDay')) !== curDay || v('lessonTime') !== (c.schedule?.time || '') || Number(v('lessonDuration')) !== dur;
        const teacherTouched = () => v('teacherId') && v('teacherId') !== (c.teacherId || '');
        let band = false, seq = 0;
        const count = () => {
            const direct = ['name', 'phone', 'parentPhone', 'login'].filter(k => v(k) !== String(c[k] || '')).length + (v('newPassword') ? 1 : 0) + (v('telegram').replace(/^@/, '') !== (c.telegram || '') ? 1 : 0)
                + (!sales && v('assistantTeacherId') !== (c.assistantId || '') ? 1 : 0);
            const appr = (v('tariff') !== (c.tariff || '') || (v('monthlyPrice') !== '' && v('monthlyPrice') !== String(c.monthlyPrice ?? '')) ? 1 : 0) + (schedTouched() ? 1 : 0) + (teacherTouched() ? 1 : 0);
            box.querySelector('[data-fcount]').textContent = sales && (direct || appr) ? ` · ${direct} ta o'zgarish darhol · ${appr} ta admin tasdig'iga` : '';
            body.querySelectorAll('[data-was]').forEach(el => { el.hidden = el.dataset.was === 'day' ? Number(v('lessonDay')) === curDay : v('lessonTime') === (c.schedule?.time || ''); });
        };
        // Jonli bo'sh vaqt tekshiruvi: tanlangan ustozda shu kunlar va vaqtda (2 hafta, 5+ dars) bo'sh doimiy oraliq.
        const check = async () => {
            count();
            const my = ++seq;
            if (!schedTouched() && !teacherTouched()) { live.innerHTML = ''; band = false; sync(); return; }
            const tid = v('teacherId') || c.teacherId, day = v('lessonDay'), time = v('lessonTime'), d = Number(v('lessonDuration')) || dur;
            if (!tid || !/^\d{1,2}:\d{2}$/.test(time)) { live.innerHTML = ''; band = false; sync(); return; }
            live.innerHTML = '<p class="sc-mt">Bo\'sh vaqt tekshirilmoqda…</p>';
            const r = await window.LoadErr.settle(freeSlotsFor(tid, v('effectiveFrom') || addDays(today(), 1), d, day, c.id));
            if (my !== seq) return;
            if (!r.ok) { band = false; live.innerHTML = window.LoadErr.html({ title: 'Bo\'sh vaqtni tekshirib bo\'lmadi', err: r.err, note: 'Saqlashda server baribir tekshiradi.', compact: true }); window.LoadErr.bind(live, check); sync(); return; }
            const times = r.value, ok = times.includes(time);
            band = !ok;
            const near = times.slice().sort((a, b) => Math.abs((toMin(a) ?? 0) - (toMin(time) ?? 0)) - Math.abs((toMin(b) ?? 0) - (toMin(time) ?? 0))).slice(0, 4).sort();
            live.innerHTML = ok ? `<div class="sc-note sc-note--ok"><b>${esc(time)} — ${esc(shortName(teacherName(tid)))} bo'sh</b> · ${esc(pattern(day))} · ${d} daq</div>`
                : `<div class="sc-note sc-note--bad ad-band"><b>${esc(time)} — ${esc(shortName(teacherName(tid)))} band</b> (${esc(pattern(day))}). ${near.length ? `Bo'sh vaqtlar: ${near.map(t => `<button type="button" class="ad-slot" data-t="${esc(t)}">${esc(t)}</button>`).join('')}` : 'Bu kunlarda bo\'sh doimiy vaqt yo\'q — boshqa ustoz yoki kunni tanlang.'}</div>`;
            live.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { body.querySelector('[name=lessonTime]').value = b.dataset.t; check(); });
            sync();
        };
        const sync = () => { save.disabled = band; box.querySelector('[data-fwarn]').textContent = band ? `${v('lessonTime')} band — bo'sh vaqt tanlang` : ''; body.querySelector('[name=lessonTime]')?.closest('.sc-fd')?.classList.toggle('is-band', band); };
        body.querySelectorAll('[name=lessonDay],[name=lessonDuration],[name=teacherId],[name=effectiveFrom]').forEach(i => i.addEventListener('change', check));
        // Tarif (davomiylik) tanlansa — standart tarif nomi ("30 daq") ham yangilanadi; qo'lda yozilgan nom tegilmaydi.
        body.querySelector('[name=lessonDuration]')?.addEventListener('change', e => { const ti = body.querySelector('[name=tariff]'); if (ti && (!ti.value.trim() || /^\d+\s*daq$/i.test(ti.value.trim()))) ti.value = c.tariff || ti.value.trim() ? `${e.target.value} daq` : ''; count(); });
        const lt = body.querySelector('[name=lessonTime]'); lt.addEventListener('change', check); lt.addEventListener('input', () => { clearTimeout(lt._t); lt._t = setTimeout(check, 500); });
        body.querySelectorAll('input:not([name=lessonTime]),select,textarea').forEach(i => i.addEventListener('input', count));
        save.onclick = async e => {
            const changes = {};
            if (v('name') !== c.name) changes.name = v('name');
            if (v('phone') && v('phone') !== (c.phone || '')) changes.phone = v('phone');
            if (v('parentPhone') !== (c.parentPhone || '')) changes.parentPhone = v('parentPhone');
            if (v('telegram').replace(/^@/, '') !== (c.telegram || '')) changes.telegram = v('telegram');
            if (v('login') && v('login') !== (c.login || '')) changes.login = v('login');
            if (v('newPassword')) changes.newPassword = v('newPassword');
            if (v('tariff') !== (c.tariff || '')) changes.tariff = v('tariff');
            if (v('monthlyPrice') !== String(c.monthlyPrice ?? '') && v('monthlyPrice') !== '') changes.monthlyPrice = Number(v('monthlyPrice').replace(/\D/g, ''));
            if (!sales && v('assistantTeacherId') !== (c.assistantId || '')) changes.assistantTeacherId = v('assistantTeacherId');
            const tChange = teacherTouched();
            if (tChange && sales) Object.assign(changes, { teacherId: v('teacherId'), teacherFrom: v('effectiveFrom'), lessonDay: Number(v('lessonDay')), lessonTime: v('lessonTime') });
            else if (schedTouched() && !tChange) Object.assign(changes, { lessonDay: Number(v('lessonDay')), lessonTime: v('lessonTime'), lessonDuration: Number(v('lessonDuration')), effectiveFrom: v('effectiveFrom') });
            const groupChanged = isManager() && (v('groupName') !== (c.group?.name || '') || v('groupLink') !== (c.group?.tg_link || ''));
            if (!Object.keys(changes).length && !groupChanged && !(tChange && !sales)) return errBox(box, 'O\'zgarish yo\'q');
            if (v('reason').length < 5) return errBox(box, 'Sababni yozing (kamida 5 belgi)');
            if (band) return errBox(box, `${v('lessonTime')} band — bo'sh vaqt tanlang`);
            busy(e.target, true); errBox(box, '');
            try {
                let msg = 'Saqlandi';
                if (Object.keys(changes).length) {
                    const r = await post(`/students/${encodeURIComponent(c.id)}/edit`, { changes, reason: v('reason') });
                    if (r.request) msg = r.applied?.changed ? 'Saqlandi · tarif/jadval o\'zgarishi tasdiqqa yuborildi' : 'Tasdiqqa yuborildi';
                }
                // Admin/ROP: asosiy ustoz — ustozlar tarixi bilan (qaysi sanadan), server bo'sh vaqtni qayta tekshiradi.
                if (tChange && !sales) await post(`/students/${encodeURIComponent(c.id)}/teacher`, { teacherId: v('teacherId'), from: v('effectiveFrom'), lessonDay: Number(v('lessonDay')), lessonTime: v('lessonTime'), reason: v('reason') });
                if (groupChanged) await api(`/students/${encodeURIComponent(c.id)}/group`, { method: 'PUT', body: { name: v('groupName'), link: v('groupLink'), reason: v('reason') } });
                toast(msg); await refreshCache(); window.dispatchEvent(new CustomEvent('school:changed'));
                saved(c);
            } catch (err) { busy(e.target, false); errBox(box, err.message); }
        };
        count();
    }

    // Holat: muzlatish / ustozni almashtirish / qayta tiklash / kursni to'xtatish — alohida bitta oyna.
    function statusForm(box, body, c) {
        const st = c.status;
        const acts = [
            // 17-dek (direktor): admin kurs davomida qayta, o'tgan sanadan va 30 kundan uzoq muzlata oladi (server `force`).
            ['freeze', 'Muzlatish', isAdm() ? 'vaqtincha · admin: qayta, o\'tgan sanadan ham' : 'vaqtincha · kursda 1 marta, 30 kungacha', st !== 'active' || (!isAdm() && c.statuses.some(s => s.status === 'frozen'))],
            ['teacher', 'Ustozni almashtirish', 'yangi ustoz va sana · tarix saqlanadi', st === 'left'],
            // 13-noy (direktor): muzlatilgan o'quvchi uchun "Eritish".
            ['restore', st === 'frozen' ? 'Eritish' : 'Qayta tiklash', st === 'frozen' ? 'muzlatishni erta tugatib, darsga qaytarish' : 'chiqib ketgan o\'quvchini qaytarish', st === 'active'],
            ['stop', 'Kursni to\'xtatish', 'o\'quvchi chiqib ketadi', st === 'left'],
            ['finish', 'Kursni tugatdi', 'kurs oxirigacha o\'qidi · "Tugatgan" bo\'limiga o\'tadi', st === 'left']
        ];
        const first = (_preset?.act && acts.find(a => a[0] === _preset.act && !a[3]))?.[0] || acts.find(a => !a[3])?.[0] || 'freeze';
        body.innerHTML = `<div class="sc-sec"><h3>Amal</h3><div class="sc-alst" role="radiogroup">${acts.map(([k, l, h, off]) =>
            `<label class="sc-ai${k === 'stop' ? ' sc-ai--dg' : ''}${off ? ' is-off' : ''}"><input type="radio" name="act" value="${k}"${off ? ' disabled' : ''}${k === first ? ' checked' : ''}><span><b>${l}</b><small>${h}</small></span></label>`).join('')}</div></div><div class="sc-actbody"></div>`;
        const ab = body.querySelector('.sc-actbody');
        const render = k => { box.querySelector('.sc-df')?.remove(); ({ freeze: freezeForm, teacher: teacherForm, restore: restoreForm, stop: stopForm, finish: finishForm })[k](box, ab, c); };
        body.querySelectorAll('input[name="act"]').forEach(r => r.onchange = () => render(r.value));
        render(first);
        // Fokus — oynaning o'zida (drawer birinchi radioga — "Muzlatish"ga — fokus berib, tanlanmagan bandni ramka bilan ko'rsatardi).
        // Tab bosilsa tanlangan amal radiosiga o'tiladi (radiogroup).
        setTimeout(() => { box.setAttribute('tabindex', '-1'); box.focus({ preventScroll: true }); }, 40);
    }
    function footer(box, label, danger, onSave) {
        box.insertAdjacentHTML('beforeend', `<footer class="sc-df"><span class="sc-mt">Admin va ROP · sabab majburiy</span><div class="sc-row"><button type="button" class="sc-btn" data-close>Bekor</button><button type="button" class="${danger ? 'sc-btn sc-btn--dg' : 'sc-btn sc-btn--pri'}" data-save>${label}</button></div></footer>`);
        box.querySelector('[data-save]').onclick = async e => {
            busy(e.target, true); errBox(box, '');
            try { await onSave(); await refreshCache(); window.dispatchEvent(new CustomEvent('school:changed')); }
            catch (err) { busy(e.target, false); errBox(box, err.message); }
        };
    }
    const reasonBlock = (opts, sel) => `<div class="sc-sec"><h3>Sabab</h3>${chips('rcode', opts, sel)}<textarea name="reason" rows="2" class="sc-mtop" placeholder="Batafsil yozing"></textarea></div>`;
    const val = (root, n) => root.querySelector(`[name="${n}"]`)?.value?.trim() ?? '';
    const radio = (root, n) => root.querySelector(`[name="${n}"]:checked`)?.value || '';
    const fullReason = root => [radio(root, 'rcode'), val(root, 'reason')].filter(Boolean).join(': ');

    function freezeForm(box, ab, c) {
        const from = addDays(today(), 1);
        ab.innerHTML = `<div class="sc-sec"><h3>Muddat</h3><div class="sc-g2">${field('Qaysi sanadan', `<input type="date" name="from" value="${from}"${isAdm() ? '' : ` min="${today()}"`}>`)}${field('Qaysi sanagacha', `<input type="date" name="to" value="${addDays(from, 13)}">`)}</div><p class="sc-mt" data-days></p></div>
          ${reasonBlock([['Kasallik', 'Kasallik'], ['Safar', 'Safar'], ['Imtihonlar', 'Imtihonlar'], ['Boshqa', 'Boshqa']], 'Safar')}
          <div class="sc-sec"><h3>Saqlansa nima bo'ladi</h3>${impact([
            ['▦', `${esc(teacherName(c.teacherId, true))} jadvali: ${esc(c.schedule?.days || '')} ${esc(c.schedule?.time || '')} — shu davrda faqat sinov darslariga ochiladi, vaqt o'quvchi uchun saqlanadi`],
            ['◷', 'Yordamchi aloqalari shu kunlarda belgilanmaydi · chegara va narx o\'zgarmaydi'],
            ['₪', 'Keyingi to\'lov sanasi va kurs oxiri muzlatish kunlariga suriladi'],
            ['▣', 'Ilova: o\'tgan darslar ochiq · Telegram guruh qoladi'],
            ['↻', 'Tugash sanasidan keyingi kuni avtomatik faollashadi — oldin qaytarish ham mumkin']])}</div>`;
        const upd = () => { const a = val(ab, 'from'), b = val(ab, 'to'); const n = a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1 : 0; ab.querySelector('[data-days]').textContent = n > 0 ? `${n} kun${n > (isAdm() ? 62 : 30) ? ` — ${isAdm() ? 62 : 30} kundan oshmaydi` : ''} · qaytadi: ${fmtDate(addDays(b, 1))}` : ''; };
        ab.querySelectorAll('input[type=date]').forEach(i => i.oninput = upd); upd();
        footer(box, 'Muzlatish', false, async () => { await post(`/students/${encodeURIComponent(c.id)}/freeze`, { from: val(ab, 'from'), to: val(ab, 'to'), reasonCode: radio(ab, 'rcode'), reason: fullReason(ab), force: isAdm() }); toast('Muzlatildi'); saved(c); });
    }
    function stopForm(box, ab, c) {
        ab.innerHTML = `<div class="sc-sec"><h3>Oxirgi dars</h3><div class="sc-g2">${field('Oxirgi dars sanasi', `<input type="date" name="last" value="${today()}">`)}
            ${field('O\'tilgan darslar', '<input data-passed value="…" disabled aria-label="O\'tilgan darslar">')}</div></div>
          ${reasonBlock([['Vaqti yo\'q', 'Vaqti yo\'q'], ['Moliyaviy', 'Moliyaviy'], ['Boshqa markaz', 'Boshqa markaz'], ['Natijadan norozi', 'Natijadan norozi'], ['Boshqa', 'Boshqa']], 'Vaqti yo\'q')}
          <div class="sc-sec"><h3>To'lov</h3><div data-stpay><p class="sc-mt">Yuklanmoqda…</p></div></div>
          <div class="sc-sec"><h3>Saqlansa nima bo'ladi</h3>${impact([
            ['▦', `${esc(teacherName(c.teacherId, true))} jadvalida ${esc(c.schedule?.days || '')} ${esc(c.schedule?.time || '')} keyingi kundan bo'shaydi → sinovga ochiladi`],
            ['◷', 'Yordamchi ro\'yxatidan chiqadi · tarix arxivda qoladi'],
            ['✈', `Telegram guruh${c.group?.name ? ' "' + esc(c.group.name) + '"' : ''} arxivlanadi`],
            ['☏', 'Sotuv menejeriga vazifa: 30 kundan keyin qayta qo\'ng\'iroq'],
            ['▣', 'Ilova: faqat o\'tgan darslar · yangi dars ochilmaydi'],
            ['☎', 'Sotuv menejerining "Faol emas" ro\'yxatiga tushadi'],
            ['▤', 'Faol o\'quvchilar, davomat va reytingdan chiqadi · qoplanmagan darslar bekor bo\'ladi']])}</div>
          <div class="sc-note sc-note--bad">Qaytarib bo'lmaydigan amal emas — "Qayta tiklash" bilan qaytariladi, vaqti band bo'lsa yangi vaqt tanlanadi.</div>`;
        // O'tilgan darslar (ilova progressi + shu oy davomati) va to'lov holati — faqat ko'rsatish; pul qaytarish Moliyada.
        const month = today().slice(0, 7);
        Promise.all([window.LoadErr.settle(getProg(c)), window.LoadErr.settle(getAtt(c, month))]).then(([pr, at]) => {
            const el = ab.querySelector('[data-passed]'); if (!el) return;
            const reached = pr.ok ? (pr.value?.progress?.reached ?? null) : null;
            const came = at.ok ? Object.values(at.value?.entries || {}).filter(e => e.present).length : null;
            el.value = [reached != null ? `${reached} / 72` : '—', came != null ? `${came} keldi (${MON_UP[Number(month.slice(5)) - 1].toLowerCase()})` : ''].filter(Boolean).join(' · ');
        });
        window.LoadErr.settle(getPay(c)).then(r => {
            const el = ab.querySelector('[data-stpay]'); if (!el) return;
            if (!r.ok) { el.innerHTML = window.LoadErr.html({ title: 'To\'lovlarni yuklab bo\'lmadi', err: r.err, note: '', compact: true }); window.LoadErr.bind(el, () => stopForm(box, ab, c)); return; }
            const live = (r.value.payments || []).filter(x => !x.voided);
            const mine = live.filter(x => String(x.date || '').slice(0, 7) === month), sum = mine.reduce((n, x) => n + Number(x.amount || 0), 0);
            const debt = Number(r.value.debtAmount) || 0;
            el.innerHTML = `<dl class="ad-kv"><dt>${esc(MON_UP[Number(month.slice(5)) - 1])}</dt><dd>${sum ? `${num(sum)} so'm to'langan` : 'shu oy to\'lov yo\'q'}</dd>
              <dt>Qarz</dt><dd>${r.value.debtAmount != null ? (debt > 0 ? `<b class="ad-bad">${num(debt)} so'm</b>` : 'yo\'q') : '—'}</dd>
              <dt>Qaytarish</dt><dd>avtomatik emas — kerak bo'lsa Moliya → To'lovlar orqali, sabab bilan</dd></dl>`;
        });
        footer(box, 'Kursni to\'xtatish', true, async () => { await post(`/students/${encodeURIComponent(c.id)}/stop`, { lastLesson: val(ab, 'last'), reasonCode: radio(ab, 'rcode'), reason: fullReason(ab) }); toast('Kurs to\'xtatildi'); saved(c); });
    }
    // "Kursni tugatdi": jadval/maosh bo'yicha "Kursni to'xtatish" bilan bir xil, lekin ustoz, yordamchi va sotuvda "Tugatgan" bo'lib ko'rinadi.
    function finishForm(box, ab, c) {
        ab.innerHTML = `<div class="sc-sec"><h3>Oxirgi dars</h3>${field('Oxirgi dars sanasi', `<input type="date" name="last" value="${today()}">`)}<p class="sc-mt" data-fin-prog>Ilovadagi kurs yo'li tekshirilmoqda…</p></div>
          <div class="sc-sec"><h3>Izoh</h3><textarea name="note" rows="2" maxlength="300" placeholder="masalan: 72-dars va yakuniy imtihon topshirildi (ixtiyoriy)"></textarea></div>
          <div class="sc-sec"><h3>Saqlansa nima bo'ladi</h3>${impact([
            ['✓', 'Ustoz, yordamchi va sotuv menejerida "Tugatgan" bo\'limiga o\'tadi — "Chiqib ketgan" qatoriga qo\'shilmaydi'],
            ['▦', `${esc(teacherName(c.teacherId, true))} jadvalida ${esc(c.schedule?.days || '')} ${esc(c.schedule?.time || '')} keyingi kundan bo'shaydi → sinovga ochiladi`],
            ['◷', 'Yordamchi ro\'yxatidan chiqadi · aloqalar tarixi saqlanadi'],
            ['✈', 'Telegram guruh arxivlanadi'],
            ['▣', 'Ilova: o\'tgan darslar ochiq qoladi · yangi dars ochilmaydi'],
            ['▤', 'Faol o\'quvchilar, davomat va reytingdan chiqadi · o\'tgan darslar maoshda qoladi']])}</div>
          <div class="sc-note">Yangi kursga yozilsa — "Qayta tiklash" bilan qaytariladi.</div>`;
        getProg(c).then(r => {
            const p = ab.querySelector('[data-fin-prog]'); if (!p) return;
            const reached = r?.detail?.student?.reached ?? r?.progress?.reached ?? null;
            p.textContent = reached == null ? 'Ilova ma\'lumoti yo\'q — kurs tugaganini ustoz bilan tekshiring.' : `Ilovada ${reached} / 72 dars${reached < 72 ? ' — kurs hali oxirigacha o\'tilmagan, tekshirib ko\'ring' : ' · kurs yo\'li to\'liq'}`;
            p.classList.toggle('sc-warn-t', reached != null && reached < 72);
        }).catch(() => { const p = ab.querySelector('[data-fin-prog]'); if (p) p.textContent = ''; });
        footer(box, 'Kursni tugatdi', false, async () => { await post(`/students/${encodeURIComponent(c.id)}/finish`, { lastLesson: val(ab, 'last'), note: val(ab, 'note') }); toast('Kursni tugatganlar qatoriga o\'tdi'); saved(c); });
    }
    async function freeSlotsFor(teacherId, from, duration, day, excludeStudentId = '') {
        const to = addDays(from, 13);
        const r = await api(`/schedule/free?purpose=lesson&teacherId=${encodeURIComponent(teacherId)}&from=${from}&to=${to}&duration=${duration}${excludeStudentId ? '&excludeStudentId=' + encodeURIComponent(excludeStudentId) : ''}`);
        const days = [1, 3, 5].includes(Number(day)) ? [1, 3, 5] : [2, 4, 6];
        // Haftalik dars: shu vaqt naqshdagi uchala kunda ham bo'sh bo'lishi kerak.
        const byTime = new Map();
        for (const s of r.slots) { if (!days.includes(wd(s.date))) continue; const k = s.time; byTime.set(k, (byTime.get(k) || new Set()).add(s.date)); }
        const out = [...byTime.entries()].filter(([, set]) => set.size >= 5).map(([t]) => t).sort();
        // Ish vaqti kiritilmagan ustoz — server 07:00–22:00 deb taxmin qiladi; taklif sifatida ishlatilmaydi (noHours).
        out.noHours = (r.noHours || []).includes(teacherId);
        return out;
    }
    // Eng yaqin bo'sh vaqt (joriy vaqtga) — ro'yxatning birinchisi (07:00) emas.
    const nearestTime = (times, cur) => { const c = toMin(cur); return c == null ? times[0] || null : times.slice().sort((a, b) => Math.abs(toMin(a) - c) - Math.abs(toMin(b) - c))[0] || null; };
    function restoreForm(box, ab, c) {
        const frozen = c.status === 'frozen';
        const from = addDays(today(), 1);
        ab.innerHTML = frozen ? `<div class="sc-sec"><h3>Eritish</h3>${field('Birinchi dars', `<input type="date" name="from" value="${from}" min="${today()}">`, 'Ishlatilmagan kunlar to\'lov sanasidan qaytarib olinadi')}</div>${reasonBlock([['Erta qaytdi', 'Erta qaytdi'], ['Boshqa', 'Boshqa']], 'Erta qaytdi')}`
            : `<div class="sc-sec"><h3>Qachondan</h3><div class="sc-g2">${field('Birinchi dars', `<input type="date" name="from" value="${from}" min="${today()}">`)}${field('Kurs', `<select name="cont"><option value="next">To'xtagan joyidan davom</option><option value="restart">Boshidan (progress arxivga)</option></select>`)}</div></div>
              <div class="sc-sec"><h3>Ustoz va vaqt</h3><div class="sc-g2">${field('Ustoz', `<select name="teacher">${teachersForSubject(c.subject).map(t => `<option value="${esc(t.id)}"${t.id === c.teacherId ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
                ${field('Dars kunlari', `<select name="day"><option value="1"${[1, 3, 5].includes(Number(c.schedule?.day)) ? ' selected' : ''}>Du·Ch·Ju</option><option value="2"${[2, 4, 6].includes(Number(c.schedule?.day)) ? ' selected' : ''}>Se·Pa·Sh</option></select>`)}</div>
                <div class="sc-old" data-old></div><p class="sc-mt sc-mtop">Bo'sh vaqtlar · ${esc(c.schedule?.duration || 30)} daq</p><div class="sc-slots" data-slots><span class="sc-mt">Yuklanmoqda…</span></div></div>
              ${reasonBlock([['Qayta yozildi', 'Qayta yozildi'], ['Sabab bartaraf etildi', 'Sabab bartaraf etildi'], ['Boshqa', 'Boshqa']], 'Qayta yozildi')}
              <div class="sc-sec"><h3>Saqlansa nima bo'ladi</h3>${impact([['▦', 'Tanlangan vaqt ustoz jadvalida band bo\'ladi'], ['◷', 'Yordamchi ro\'yxatiga qaytadi'], ['✈', 'Telegram guruh arxivdan qaytadi'], ['₪', 'Yangi to\'lov davri birinchi darsdan · sotuv menejeriga vazifa'], ['▣', 'Ilova: eski login ishlaydi']])}</div>`;
        let pick = null;
        const load = async () => {
            if (frozen) return;
            const slotsEl = ab.querySelector('[data-slots]'); slotsEl.innerHTML = '<span class="sc-mt">Yuklanmoqda…</span>';
            const tid = val(ab, 'teacher'), day = val(ab, 'day');
            try {
                const times = await freeSlotsFor(tid, val(ab, 'from'), c.schedule?.duration || 30, day);
                const old = c.schedule?.time; const oldFree = tid === c.teacherId && pattern(day) === c.schedule?.days && times.includes(old);
                ab.querySelector('[data-old]').innerHTML = old && tid === c.teacherId ? (oldFree ? `<div class="sc-note sc-note--ok">Eski vaqt bo'sh: ${esc(c.schedule.days)} ${esc(old)}</div>` : `<div class="sc-note sc-note--bad"><b>Eski vaqt band: ${esc(c.schedule.days)} ${esc(old)}</b> — yangi vaqt tanlang</div>`) : '';
                pick = oldFree ? old : null;
                slotsEl.innerHTML = (times.noHours ? '<p class="sc-note sc-note--warn">Bu ustozning ish vaqti kiritilmagan — vaqtlar taxminiy (07:00–22:00). Dars jadvalida ish vaqtini kiriting.</p>' : '')
                    + (times.length ? times.map(t => `<button type="button" class="sc-slot" aria-pressed="${t === pick}" data-t="${t}">${esc(pattern(day))} ${t}</button>`).join('') : '<span class="sc-mt">Bu ustozda 2 hafta ichida bo\'sh doimiy vaqt yo\'q — boshqa ustozni tanlang</span>');
                slotsEl.querySelectorAll('.sc-slot').forEach(b => b.onclick = () => { pick = b.dataset.t; slotsEl.querySelectorAll('.sc-slot').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
            } catch (e) { slotsEl.innerHTML = window.LoadErr.html({ title: 'Bo\'sh vaqtlarni yuklab bo\'lmadi', err: e, note: '', compact: true }); window.LoadErr.bind(slotsEl, load); }
        };
        ab.querySelectorAll('select[name=teacher],select[name=day],input[name=from]').forEach(i => i.onchange = load); load();
        footer(box, frozen ? 'Eritish' : 'Qayta tiklash', false, async () => {
            if (!frozen && !pick) throw new Error('Bo\'sh vaqtni tanlang');
            await post(`/students/${encodeURIComponent(c.id)}/restore`, frozen ? { from: val(ab, 'from'), reason: fullReason(ab) }
                : { from: val(ab, 'from'), teacherId: val(ab, 'teacher'), lessonDay: Number(val(ab, 'day')), lessonTime: pick, continueFrom: val(ab, 'cont'), reasonCode: radio(ab, 'rcode'), reason: fullReason(ab) });
            toast('Qayta tiklandi'); saved(c);
        });
    }
    function teacherForm(box, ab, c) {
        const from = addDays(today(), 1);
        const list = teachersForSubject(c.subject).filter(t => t.id !== c.teacherId && t.id !== c.assistantId);
        const oldT = shortName(teacherName(c.teacherId));
        // Eski ustoz bilan oxirgi dars: yangi ustozning birinchi darsidan oldingi o'quvchi dars kuni.
        const lastWith = f => { const days = [1, 3, 5].includes(Number(c.schedule?.day)) ? [1, 3, 5] : [2, 4, 6]; let d = addDays(f, -1); for (let k = 0; k < 7 && !days.includes(wd(d)); k++) d = addDays(d, -1); return d; };
        const hist = (c.teachers || []).slice().sort((a, b) => String(b.from).localeCompare(String(a.from)));
        ab.innerHTML = `<div class="sc-sec"><h3>Yangi ustoz</h3><p class="sc-mt">${esc(c.schedule?.days || '')} ${esc(c.schedule?.time || '')} · ${esc(c.schedule?.duration || '')} daq bo'yicha tekshiriladi</p><div class="sc-tch" data-tch><span class="sc-mt">Tekshirilmoqda…</span></div></div>
          <div class="sc-sec"><h3>Sana</h3><div class="sc-g2">${field('Yangi ustoz bilan birinchi dars', `<input type="date" name="from" value="${from}" min="${backMin()}">`, 'Shu kungacha eski ustoz. O\'tgan sana tanlansa — o\'sha kundan beri darslar va davomat yangi ustozga o\'tadi')}
            ${field(`${esc(oldT)} bilan oxirgi dars`, `<input data-lastwith value="${esc(fmtDate(lastWith(from)))}" disabled>`)}</div></div>
          ${reasonBlock([['Ota-ona so\'radi', 'Ota-ona so\'radi'], ['Ustoz yuklamasi', 'Ustoz yuklamasi'], ['Ustoz ketmoqda', 'Ustoz ketmoqda'], ['Boshqa', 'Boshqa']], 'Ota-ona so\'radi')}
          <div class="sc-sec"><h3>Saqlansa nima bo'ladi</h3>${impact([['▦', `${esc(oldT)} jadvalida vaqt bo'shaydi → sinovga ochiladi · yangi ustozda band`],
            ['↺', 'Qoplanmagan darslar oxirgi kungacha eski ustozda, keyin yangisiga o\'tadi'],
            ['₪', 'Ustozlar maoshi dars bo\'yicha bo\'linadi (ustozlar tarixi) · o\'quvchi to\'lovi o\'zgarmaydi'],
            ['◷', c.assistantId ? `Yordamchi ${esc(shortName(teacherName(c.assistantId)))} o'zgarmaydi` : 'Yordamchi biriktirilmagan'],
            ['✈', `Telegram guruh${c.group?.name ? ' "' + esc(c.group.name) + '"' : ''}: yangi ustozni qo'shing, eskisini chiqaring`],
            ['▣', 'Ilova: progress saqlanadi · yangi ustoz rasmi va ismi'],
            ['✉', 'Ustozlarga va sotuv menejeriga xabar · tarixga yoziladi']])}</div>
          <div class="sc-sec ad-thbox"><h3>Ustozlar tarixi</h3><div data-thist></div></div>`;
        let pick = null;
        // Dizayn AdminUstozAlmashtirish: tarix + saqlansa qanday bo'lishi (eski ustoz "→ oxirgi dars", yangisi "birinchi dars →").
        const paintHist = () => {
            const f = val(ab, 'from'), past = hist.filter(h => h.teacherId !== c.teacherId || h.to).slice().reverse();
            const cur = hist.find(h => h.teacherId === c.teacherId && !h.to);
            const li = (id, txt, cls = '') => `<li class="${cls}">${staffAvatar({ id }, 24)}<b>${esc(teacherName(id))}</b><span class="sc-mt">${txt}</span></li>`;
            ab.querySelector('[data-thist]').innerHTML = `<ul class="ad-th">${past.map(h => li(h.teacherId, `${h.from > '2001-01-01' ? esc(fmtDate(h.from, false)) : 'kurs boshidan'} → ${h.to ? esc(fmtDate(h.to, false)) : 'hozir'}`)).join('')}
              ${li(c.teacherId, `${cur?.from > '2001-01-01' ? esc(fmtDate(cur.from, false)) : 'kurs boshidan'} → ${f ? esc(fmtDate(lastWith(f), false)) : 'hozir'}`)}
              ${pick ? li(pick, `${f ? esc(fmtDate(f, false)) : '—'} →`, 'is-new') : '<li class="sc-mt">Yangi ustozni tanlang</li>'}</ul>`;
        };
        ab.querySelector('input[name=from]').addEventListener('change', e => { const el = ab.querySelector('[data-lastwith]'); if (el && e.target.value) el.value = fmtDate(lastWith(e.target.value)); paintHist(); });
        paintHist();
        const load = async () => {
            const el = ab.querySelector('[data-tch]');
            const rows = await Promise.all(list.map(async t => {
                try { const times = await freeSlotsFor(t.id, val(ab, 'from'), c.schedule?.duration || 30, c.schedule?.day); return { t, ok: times.includes(c.schedule?.time), alt: times.noHours ? null : nearestTime(times, c.schedule?.time), noHours: times.noHours }; }
                catch (err) { return { t, ok: false, alt: null, err }; }
            }));
            // Bo'sh vaqtni tekshirib bo'lmasa — "mos vaqt yo'q" deb ko'rsatilmaydi (soxta bo'sh holat), LoadErr.
            const failed = rows.filter(r => r.err);
            if (failed.length && failed.length === rows.length) { el.innerHTML = window.LoadErr.html({ title: 'Ustozlarning bo\'sh vaqtini yuklab bo\'lmadi', err: failed[0].err, note: '', compact: true }); window.LoadErr.bind(el, load); el._rows = []; pick = null; return; }
            rows.sort((a, b) => (b.ok - a.ok) || (!!b.alt - !!a.alt));
            pick = (_preset?.teacherId && rows.find(r => r.ok && r.t.id === _preset.teacherId)?.t.id) || rows.find(r => r.ok)?.t.id || null;
            el.innerHTML = rows.map(r => r.err ? `<label class="sc-tc is-off"><input type="radio" name="tch" disabled>${staffAvatar(r.t, 34)}<span class="sc-grow"><b>${esc(r.t.name)}</b><small>bo'sh vaqtini tekshirib bo'lmadi</small></span><span class="sc-pill sc-pill--mute">?</span></label>` : `<label class="sc-tc${!r.ok && !r.alt ? ' is-off' : ''}"><input type="radio" name="tch" value="${esc(r.t.id)}"${r.t.id === pick ? ' checked' : ''}${!r.ok && !r.alt ? ' disabled' : ''}>${staffAvatar(r.t, 34)}<span class="sc-grow"><b>${esc(r.t.name)}</b><small>${r.ok ? 'vaqt o\'zgarmaydi' : r.alt ? 'shu vaqt band · bo\'sh: ' + esc(r.alt) : r.noHours ? 'ish vaqti kiritilmagan — Dars jadvalida kiriting' : 'mos bo\'sh vaqt yo\'q'}</small></span><span class="sc-pill ${r.ok ? 'sc-pill--ok' : r.alt ? 'sc-pill--warn' : 'sc-pill--mute'}">${r.ok ? esc(c.schedule?.time) + ' bo\'sh' : r.alt ? 'band' : '—'}</span></label>`).join('') || '<span class="sc-mt">Boshqa ustoz yo\'q</span>';
            el.querySelectorAll('input[name=tch]').forEach(i => { if (pick && i.value === pick) i.checked = true; i.onchange = () => { pick = i.value; paintHist(); }; });
            el._rows = rows; paintHist();
        };
        ab.querySelector('input[name=from]').onchange = load; load();
        footer(box, 'Almashtirish', false, async () => {
            if (!pick) throw new Error('Yangi ustozni tanlang');
            const r = ab.querySelector('[data-tch]')._rows?.find(x => x.t.id === pick);
            await post(`/students/${encodeURIComponent(c.id)}/teacher`, { teacherId: pick, from: val(ab, 'from'), lessonTime: r && !r.ok ? r.alt : undefined, reason: fullReason(ab) });
            toast('Ustoz almashtirildi'); saved(c);
        });
    }
    const ACTION_LABEL = { edit: 'Tahrir', freeze: 'Muzlatildi', stop: 'Kurs to\'xtatildi', finish: 'Kursni tugatdi', restore: 'Qayta tiklandi', 'unfreeze-early': 'Eritildi',
        'teacher-change': 'Ustoz almashtirildi', group: 'Telegram guruh', 'request-tariff': 'So\'rov: tarif', 'request-teacher': 'So\'rov: ustoz', 'request-due': 'So\'rov: to\'lov muddati',
        'request-approved': 'So\'rov tasdiqlandi', 'request-rejected': 'So\'rov rad etildi', 'request-returned': 'So\'rov qaytarildi',
        'makeup-approved': 'Qoplash darsi', 'makeup-rejected': 'Qoplash darsi', 'assist-correct': 'Yordamchi aloqasi', 'assistant-assign': 'Yordamchi ustoz' };
    const FIELD_LABEL = { name: 'Ism', phone: 'Telefon', parentPhone: 'Ota-ona', login: 'Login', password: 'Parol', tariff: 'Tarif', monthlyPrice: 'Narx', schedule: 'Jadval', assistant: 'Yordamchi ustoz',
        paymentDueDate: 'To\'lov sanasi', comment: 'Izoh', note: 'Eslatma' };
    function historyList(c) {
        if (!c.history?.length) return '<p class="sc-mt">Hali o\'zgarish yo\'q</p>';
        return `<ol class="sc-tl">${c.history.map(h => {
            const ch = h.changes || {};
            let diff = Object.entries(ch).filter(([, v]) => Array.isArray(v)).map(([k, [a, b]]) => `<div class="sc-diff"><span>${esc(FIELD_LABEL[k] || k)}</span><s>${esc(a)}</s> → <b>${esc(b)}</b></div>`).join('');
            if (h.action === 'group') diff = `<div class="sc-diff"><span>Guruh</span>${ch.before ? `<s>${esc(ch.before.name)}</s> → ` : ''}<b>${esc(ch.after?.name || '')}</b></div>`;
            if (h.action === 'teacher-change') diff = `<div class="sc-diff"><span>Ustoz</span><s>${esc(teacherName(ch.from))}</s> → <b>${esc(teacherName(ch.to))}</b> · ${esc(fmtDate(ch.date))}</div>`;
            if (h.action === 'freeze') diff = `<div class="sc-diff"><span>Muddat</span><b>${esc(fmtDate(ch.from, false))} – ${esc(fmtDate(ch.to, false))}</b> · ${esc(ch.days)} kun</div>`;
            if (h.action === 'stop' || h.action === 'finish') diff = `<div class="sc-diff"><span>Oxirgi dars</span><b>${esc(fmtDate(ch.lastLesson))}</b></div>`;
            if (h.action === 'restore') diff = `<div class="sc-diff"><span>Qaytdi</span><b>${esc(fmtDate(ch.from))} · ${esc(ch.schedule || '')}</b></div>`;
            return `<li><div class="sc-tl-h"><b>${esc(ACTION_LABEL[h.action] || h.action)}</b><span class="sc-mt">${esc(new Date(h.created_at).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))} · ${esc(h.actor_name)}</span></div>${diff}${h.reason ? `<p class="sc-mt">${esc(h.reason)}</p>` : ''}</li>`;
        }).join('')}</ol>`;
    }

    // ── Sotuv tahrirlari · tasdiq (admin va ROP) — dizayn AdminSotuvTasdiq / RopTasdiq ─────────────
    const BACK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';
    const backLink = (tab, label, section = '') => `<button type="button" class="ad-back" data-back-tab="${tab}"${section ? ` data-back-section="${section}"` : ''}>${BACK_ICON} ${esc(label)}</button>`;
    const whenShort = iso => { const d = new Date(iso); if (!Number.isFinite(d.getTime())) return '';
        const day = d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tashkent' }), t = d.toLocaleTimeString('uz-UZ', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });
        const td = today(); return day === td ? `bugun ${t}` : day === addDays(td, -1) ? `kecha ${t}` : `${fmtDate(day, false)} ${t}`; };
    const sched = (day, time, dur) => `${pattern(day)}${time ? ' ' + time : ''}${dur && toMin(time) != null ? `–${hm(toMin(time) + Number(dur))}` : ''}`;
    // Ro'yxatdagi qisqa mazmun: "30 → 60 daq", "Otabek → Kamola".
    function apSummary(r, s) {
        const ch = r.changes || {};
        if (r.kind === 'teacher') return `${esc(shortName(teacherName(s.teacherId)))} → ${esc(shortName(teacherName(ch.teacherId)))}`;
        if (r.kind === 'payment') return esc(ch.method || ch.summary || 'to\'lov tuzatish');
        if (r.kind === 'due') return esc('paymentDueDate' in ch ? `${dueShort('prevDueDate' in ch ? ch.prevDueDate : s.paymentDueDate)} → ${dueShort(ch.paymentDueDate)}` : 'izoh / eslatma');
        const parts = [];
        if ('lessonDuration' in ch && Number(ch.lessonDuration) !== Number(s.lessonDuration)) parts.push(`${s.lessonDuration || '—'} → ${ch.lessonDuration} daq`);
        if ('monthlyPrice' in ch) parts.push(`${s.monthlyPrice ? num(s.monthlyPrice) : '—'} → ${num(ch.monthlyPrice)}`);
        if ('lessonTime' in ch && ch.lessonTime !== s.lessonTime) parts.push(`${s.lessonTime || '—'} → ${ch.lessonTime}`);
        return esc(parts.join(' · ') || 'tarif');
    }
    // Ikkinchi tasdiqlovchi (admin ↔ ROP) — "… ham ko'ryapti" izohi uchun.
    function otherApprover(s) {
        const me = (typeof getCurrentUser === 'function' && getCurrentUser()) || {};
        const lang = s?.subject === 'russian' ? 'russian' : 'english';
        if (me.role === 'rop') return 'Admin';
        const rop = staffList().find(e => e.role === 'rop' && (e.status || 'active') !== 'inactive' && (e.lang === 'both' || (e.lang === 'russian' ? 'russian' : 'english') === lang));
        return rop ? `${shortName(rop.name)} (ROP)` : 'ROP';
    }
    async function renderApprovals(root) {
        const filter = root.dataset.filter || 'all';
        if (!root.querySelector('.sc-lay2')) root.innerHTML = `${backLink('students', 'O\'quvchilar')}<div class="sc-skel"></div>`;
        const [, res, gr] = await Promise.all([loadStaffAvatars(), window.LoadErr.settle(api('/edit-requests')), window.LoadErr.settle(api('/groups'))]);
        _apGroups = new Map(((gr.ok && gr.value?.groups) || []).filter(g => !g.archived).map(g => [g.student_id, g]));
        if (!res.ok) {
            root.innerHTML = `${backLink('students', 'O\'quvchilar')}<div class="sc-head"><div><h1>Sotuv tahrirlari · tasdiq</h1></div></div>${window.LoadErr.html({ title: 'So\'rovlarni yuklab bo\'lmadi', err: res.err })}`;
            window.LoadErr.bind(root, () => renderApprovals(root));
            return;
        }
        const data = res.value, all = data.requests || [];
        const counts = { all: all.length, ...(data.counts || {}) };
        window.refreshApprovalsBadge?.(data.counts || {});
        const list = all.filter(r => filter === 'all' || r.status === filter);
        const tabs = [['all', 'Hammasi'], ['pending', 'Kutilmoqda'], ['approved', 'Tasdiqlangan'], ['rejected', 'Rad etilgan'], ['returned', 'Qaytarilgan']].filter(([k]) => k !== 'returned' || counts.returned);
        const selId = list.some(r => r.id === root.dataset.sel) ? root.dataset.sel : (list.find(r => r.status === 'pending') || list[0])?.id || '';
        const item = r => { const s = studentById(r.student_id) || {}; const mgr = staffList().find(e => e.name === r.requester_name) || { id: r.requested_by, name: r.requester_name };
            return `<button type="button" class="sc-it ad-ri${r.id === selId ? ' sel' : ''}" data-id="${esc(r.id)}"${r.id === selId ? ' aria-current="true"' : ''}>${staffAvatar(mgr, 36)}<span class="sc-grow"><b>${esc(shortName(r.requester_name))} · ${esc(REQ_KIND[r.kind] || r.kind)}</b><small>${esc(r.student_name || s.name || '')} · ${apSummary(r, s)}</small><small>${esc(whenShort(r.created_at))}</small></span>${reqPill(r)}</button>`; };
        root.innerHTML = `${backLink('students', 'O\'quvchilar')}<div class="sc-head"><div><h1>Sotuv tahrirlari · tasdiq</h1><p class="sc-sub">Sotuv menejerlari so'rovlari · admin va ROP ko'radi · tasdiqlansa butun tizimda yangilanadi</p></div>
            <div class="sc-seg" role="group" aria-label="Holat">${tabs.map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${k === filter}">${l}${(k === 'all' || k === 'pending') && counts[k] ? ' ' + counts[k] : ''}</button>`).join('')}</div></div>
          <div class="sc-note"><b>Qaysi tahrir tasdiq so'raydi:</b> tarif yoki narx · asosiy ustoz · jadval · to'lov muddatini surish (Qarzdorlar). Ism, telefon, ota-ona raqami, login va parolni menejer o'zi tuzatadi — faqat tarixga yoziladi.</div>
          <div class="sc-lay2 ad-ap"><section class="sc-card sc-inbox" aria-label="So'rovlar">${list.map(item).join('') || `<p class="sc-mt sc-pad">${filter === 'pending' ? 'Kutilayotgan so\'rov yo\'q' : 'So\'rov yo\'q'}</p>`}</section>
          <section class="sc-card" data-detail aria-live="polite">${list.length ? '<div class="sc-skel"></div>' : '<p class="sc-mt sc-pad">So\'rovni tanlang</p>'}</section></div>`;
        root.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { root.dataset.filter = b.dataset.f; root.dataset.sel = ''; renderApprovals(root); });
        const open = id => { root.dataset.sel = id; root.querySelectorAll('.ad-ri').forEach(x => { const on = x.dataset.id === id; x.classList.toggle('sel', on); on ? x.setAttribute('aria-current', 'true') : x.removeAttribute('aria-current'); }); approvalDetail(root, list.find(r => r.id === id)); };
        root.querySelectorAll('.ad-ri').forEach(b => b.onclick = () => { open(b.dataset.id); if (window.matchMedia?.('(max-width: 900px)').matches) root.querySelector('[data-detail]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
        if (selId) open(selId);
    }
    const reqPill = r => `<span class="sc-pill ${{ pending: 'sc-pill--warn', approved: 'sc-pill--ok', rejected: 'sc-pill--bad', returned: 'sc-pill--mute' }[r.status]}">${{ pending: 'Kutilmoqda', approved: 'Tasdiqlandi', rejected: 'Rad etildi', returned: 'Qaytarildi' }[r.status]}</span>`;
    // "Nima o'zgaradi": o'zgarmagan qatorlar ham (Dars vaqti, Tarif, Ustoz, Qachondan) — dizayndagidek to'liq jadval.
    function approvalRows(r, s) {
        const ch = r.changes || {};
        if (r.kind === 'due') {
            // Hozir — o'quvchining joriy qiymati; so'ralgan — yangi sana/izoh/eslatma. Qarz bu so'rovda o'zgarmaydi.
            const debt = s.debtAmount == null ? 'aniqlanmagan' : num(Number(s.debtAmount) || 0) + ' so\'m';
            const was = r.status !== 'pending' && 'prevDueDate' in ch ? ch.prevDueDate : s.paymentDueDate; // hal qilinganda — so'rov paytidagi sana
            const rows = [['To\'lov sanasi', dueShort(was), 'paymentDueDate' in ch ? dueShort(ch.paymentDueDate) : dueShort(s.paymentDueDate)],
                ['Qoldiq qarz', debt, debt]];
            if ('comment' in ch) rows.push(['Izoh', s.comment || '—', ch.comment || '—']);
            if ('note' in ch) rows.push(['Eslatma', s.note || '—', ch.note || '—']);
            return rows;
        }
        const curT = s.lessonDuration ? `${s.lessonDuration} daq${s.monthlyPrice ? ' · ' + num(s.monthlyPrice) + ' so\'m/oy' : ''}` : (s.tariff || '—');
        const newDur = 'lessonDuration' in ch ? ch.lessonDuration : s.lessonDuration, newPrice = 'monthlyPrice' in ch ? ch.monthlyPrice : s.monthlyPrice;
        const newT = newDur ? `${newDur} daq${newPrice ? ' · ' + num(newPrice) + ' so\'m/oy' : ''}` : (ch.tariff || s.tariff || '—');
        const curS = sched(s.lessonDayOfWeek, s.lessonTime, s.lessonDuration);
        const newS = sched(ch.lessonDay ?? s.lessonDayOfWeek, ch.lessonTime || s.lessonTime, newDur);
        const from = r.kind === 'teacher' ? ch.from : ch.effectiveFrom;
        return [['Tarif', curT, newT], ['Dars vaqti', curS, newS], ['Ustoz', teacherName(s.teacherId), r.kind === 'teacher' ? teacherName(ch.teacherId) : teacherName(s.teacherId)],
            ['Qachondan', '—', from ? `${fmtDate(from)}` : 'tasdiqlangan kundan']];
    }
    // "Tasdiqlansa" — qaysi joylar yangilanadi (bitta manba: jadval, moliya, maosh, ilova, yordamchi, tarix).
    function approvalImpact(r, s) {
        const ch = r.changes || {}, out = [];
        if (r.kind === 'due') {
            const nd = String(ch.paymentDueDate || '');
            if ('paymentDueDate' in ch) out.push(['fin', nd ? `Qarzdorlar: kelishilgan sana ${dueShort(nd)}${nd >= today() ? ' · "Muddati o\'tgan"dan chiqadi' : ''}` : 'Qarzdorlar: "Sana kelishilmagan" bo\'ladi']);
            if ('paymentDueDate' in ch) out.push(['log', 'Sana oʻzgarishlari tarixiga: eski → yangi sana, sabab, kim tasdiqladi']);
            if ('comment' in ch || 'note' in ch) out.push(['app', 'Qarzdorlar ro\'yxatidagi izoh / eslatma yangilanadi']);
            out.push(['log', `Tarixga: so'rov, qaror, kim va qachon · ${shortName(r.requester_name)}ga xabar`]);
            return out;
        }
        const tName = shortName(teacherName(r.kind === 'teacher' ? ch.teacherId : s.teacherId));
        const from = (r.kind === 'teacher' ? ch.from : ch.effectiveFrom) ? fmtDate(r.kind === 'teacher' ? ch.from : ch.effectiveFrom) : 'tasdiqlangan kundan';
        const newDur = 'lessonDuration' in ch ? ch.lessonDuration : s.lessonDuration;
        const schedChanged = r.kind === 'teacher' || 'lessonTime' in ch || 'lessonDay' in ch || ('lessonDuration' in ch && Number(ch.lessonDuration) !== Number(s.lessonDuration));
        if (schedChanged) out.push(['cal', `${tName} jadvali: ${sched(ch.lessonDay ?? s.lessonDayOfWeek, ch.lessonTime || s.lessonTime, newDur)} band · sinov uchun yopiladi · ${from}`]);
        if ('monthlyPrice' in ch) out.push(['fin', `Moliya: yangi narx ${num(ch.monthlyPrice)} so'm/oy · qarz shu narxdan hisoblanadi`]);
        if (r.kind === 'teacher') out.push(['pay', `Maosh: ${from} darslari ${tName}ga, oldingilari ${shortName(teacherName(s.teacherId))}ga`]);
        else if ('lessonDuration' in ch) out.push(['pay', `${tName} maoshi: ${from} darslar ${newDur} daqiqalik stavka bo'yicha`]);
        if ('lessonDuration' in ch) out.push(['app', `Ilova: dars davomiyligi ${newDur} daq · darslik progressi o'zgarmaydi`]);
        if (s.assistantTeacherId) out.push(['asst', `Yordamchi ${shortName(teacherName(s.assistantTeacherId))}: o'zgarish yo'q · oyiga 13 aloqa`]);
        if (r.kind === 'teacher') out.push(['tg', 'Telegram guruh: yangi ustozni guruhga qo\'shish kerak']);
        out.push(['log', `Tarixga: so'rov, qaror, kim va qachon · ${shortName(r.requester_name)}ga xabar`]);
        return out;
    }
    const IMP_ICON = { cal: '▦', fin: '₴', pay: '›', app: '▣', asst: '◷', tg: '✈', log: '✎' };
    let _apSeq = 0, _apGroups = new Map();
    async function approvalDetail(root, r) {
        const el = root.querySelector('[data-detail]');
        if (!el || !r) return;
        const seq = ++_apSeq;
        const s = studentById(r.student_id) || {};
        const pending = r.status === 'pending';
        el.innerHTML = '<div class="sc-skel"></div>';
        // Server tekshiruvi faqat kutilayotgan so'rovda (yozmaydi; tasdiqlashdagi bilan bir qoida).
        const chk = pending ? await window.LoadErr.settle(api(`/edit-requests/${encodeURIComponent(r.id)}/check`)) : null;
        if (seq !== _apSeq) return;
        const rows = approvalRows(r, s);
        const mgr = staffList().find(e => e.name === r.requester_name) || { id: r.requested_by, name: r.requester_name };
        const group = _apGroups.get(r.student_id) || null;
        const ICON = { ok: '✓', warn: '!', bad: '✕' };
        const checksHtml = !pending ? '' : !chk.ok ? window.LoadErr.html({ title: 'Server tekshiruvini bajarib bo\'lmadi', err: chk.err, note: 'Tasdiqlashda server baribir qayta tekshiradi.', compact: true })
            : `<ul class="ad-chk">${chk.value.checks.map(c => `<li class="is-${c.level}"><i aria-hidden="true">${ICON[c.level] || '·'}</i><span>${esc(c.text)}</span></li>`).join('')}</ul>`;
        const blocked = pending && chk?.ok && chk.value.ok === false;
        el.innerHTML = `<header class="sc-ch"><h2>${esc(r.student_name || s.name || '')} · ${r.kind === 'teacher' ? 'ustozni almashtirish' : r.kind === 'payment' ? 'to\'lov tuzatish' : r.kind === 'due' ? 'to\'lov muddatini surish' : 'tarif o\'zgarishi'}</h2><span class="sc-mt">yuborildi ${esc(whenShort(r.created_at))} · №${esc(r.number)}</span></header>
          <div class="sc-pad ad-apd">
            <div class="ad-who"><span class="ad-whom">${staffAvatar(mgr, 36)}<span><b>${esc(r.requester_name)}</b><small>so'rov yubordi · o'z sotgan o'quvchisi</small></span></span>
              <span class="ad-whos">${studentAvatar(s, 36)}<span><b>${esc(r.student_name || s.name || '')}</b>${tgPill(group)}</span><button type="button" class="sc-btn sc-btn--sm" data-card>Kartani ochish</button></span></div>
            <h3>Nima o'zgaradi</h3>
            <table class="sc-df-t ad-dt"><thead><tr><th></th><th>Hozir</th><th></th><th>So'ralgan</th></tr></thead><tbody>${rows.map(([l, a, b]) => { const same = String(a) === String(b);
              return `<tr${same ? ' class="same"' : ''}><td>${esc(l)}</td><td>${esc(a)}</td><td aria-hidden="true">${same ? '=' : '→'}</td><td>${same ? esc(b) : `<b>${esc(b)}</b>`}</td></tr>`; }).join('')}</tbody></table>
            <h3>Menejer sababi</h3><blockquote class="sc-quote">"${esc(r.reason)}"</blockquote>
            ${pending ? `<h3>Server tekshiruvi</h3>${checksHtml}
              <h3>Tasdiqlansa</h3><ul class="ad-imp">${approvalImpact(r, s).map(([k, t]) => `<li><i aria-hidden="true">${IMP_ICON[k]}</i><span>${esc(t)}</span></li>`).join('')}</ul>
              <h3>Qaror</h3><div class="sc-dec" role="radiogroup" aria-label="Qaror">
              <label class="sc-dc sc-dc--ok"><input type="radio" name="dec" value="approve"${blocked ? ' disabled' : ''}><b>Tasdiqlash</b><small>${blocked ? 'bo\'sh vaqt yo\'q — avval vaqtni o\'zgartiring' : r.kind === 'due' ? 'yangi sana qarzdorlarda va sana tarixida' : 'server bo\'sh vaqtni qayta tekshiradi'}</small></label>
              <label class="sc-dc sc-dc--no"><input type="radio" name="dec" value="reject"><b>Rad etish</b><small>sabab majburiy · menejerga boradi</small></label>
              <label class="sc-dc"><input type="radio" name="dec" value="return"><b>Qaytarish</b><small>menejer tuzatib qayta yuboradi</small></label></div>
              <textarea name="note" rows="2" class="sc-mtop" placeholder="Izoh (ixtiyoriy) — menejer va tarixda ko'rinadi" aria-label="Izoh"></textarea>`
            : `<div class="sc-note">${reqPill(r)} ${esc(r.decided_by_name || '')}${r.decided_at ? ' · ' + esc(whenShort(r.decided_at)) : ''}${r.decision_note ? ' — ' + esc(r.decision_note) : ''}</div>`}
          </div>
          ${pending ? `<footer class="sc-df"><span class="sc-mt" data-hint>Avval qarorni tanlang · ${esc(otherApprover(s))} ham ko'ryapti — kim birinchi qaror qilsa, ikkinchisida yopiladi</span><span class="sc-row"><button type="button" class="sc-btn" data-cancel>Bekor</button><button type="button" class="sc-btn sc-btn--pri" data-save disabled>Qarorni saqlash</button></span></footer>` : ''}`;
        el.querySelector('[data-card]').onclick = () => openStudent(r.student_id);
        window.LoadErr.bind(el, () => approvalDetail(root, r));
        if (!pending) return;
        const save = el.querySelector('[data-save]');
        const note = el.querySelector('[name=note]');
        el.querySelectorAll('[name=dec]').forEach(i => i.onchange = () => { save.disabled = false; note.placeholder = i.value === 'approve' ? 'Izoh (ixtiyoriy) — menejer va tarixda ko\'rinadi' : 'Sabab (majburiy) — menejerga boradi'; note.required = i.value !== 'approve'; });
        el.querySelector('[data-cancel]').onclick = () => { el.querySelectorAll('[name=dec]').forEach(i => { i.checked = false; }); note.value = ''; save.disabled = true; };
        save.onclick = async () => {
            const decision = el.querySelector('[name=dec]:checked')?.value;
            if (decision !== 'approve' && note.value.trim().length < 3) { note.focus(); return toast('Sababni yozing'); }
            busy(save, true);
            try { await post(`/edit-requests/${r.id}/decide`, { decision, note: note.value.trim() }); toast('Qaror saqlandi'); await refreshCache(); root.dataset.sel = ''; renderApprovals(root); }
            catch (e) { busy(save, false); toast(e.message, 4000); }
        };
    }

    // ── Telegram guruhlar (admin, ROP) — dizayn AdminGuruhlar / RopGuruhlar ─────────────────────────
    // A'zolar: kutilgan jamoa (o'quvchi, ustoz, yordamchi, sotuv, ROP) va admin/ROP belgilagani (members). Belgilanmagan guruhda
    // soxta "5/5" yo'q — "belgilanmagan". Ustoz yoki yordamchi almashsa, eski belgi mos kelmaydi → "A'zo yetishmaydi".
    function groupTeam(g) {
        const lang = g.subject === 'russian' ? 'russian' : 'english';
        const rop = staffList().find(e => e.role === 'rop' && (e.status || 'active') !== 'inactive' && (e.lang === 'both' || (e.lang === 'russian' ? 'russian' : 'english') === lang));
        const want = [['student', true, 'o\'quvchi'], ['teacher', g.teacher_id, 'ustoz'], ['assistant', g.assistant_teacher_id, 'yordamchi'], ['sales', g.manager_id, 'sotuv'], ['rop', rop?.id, 'ROP']].filter(x => x[1]);
        const m = g.members || {};
        const marked = Object.keys(m).length > 0;
        const missing = marked ? want.filter(([k, id]) => (k === 'student' ? m.student !== true : m[k] !== id)) : [];
        const changed = missing.filter(([k]) => m[k] && k !== 'student').map(([k, id, l]) => `${l === 'ustoz' ? 'Ustoz' : l === 'yordamchi' ? 'Yordamchi' : l} almashdi: ${shortName(teacherName(id))} guruhga qo'shilmagan`);
        return { want, rop, marked, missing, changed, have: want.length - missing.length };
    }
    async function renderGroups(root) {
        const isRop = (typeof getCurrentUser === 'function' && getCurrentUser()?.role) === 'rop';
        // Kirish — O'quvchilar bo'limi navigatsiyasidan (admin, boshliq, ROP — BAHO-6 #6), qaytish ham o'sha yerga.
        // Dizayn AdminGuruhlar: sarlavha ustida orqaga havola yo'q (sahifa yon menyudagi "Akademik bo'lim" ostida).
        if (!root.querySelector('.ad-gr')) root.innerHTML = '<div class="sc-skel"></div>';
        const [, res] = await Promise.all([loadStaffAvatars(), window.LoadErr.settle(api('/groups'))]);
        const back = '';
        if (!res.ok) {
            root.innerHTML = `${back}<div class="sc-head"><div><h1>Telegram guruhlar</h1></div></div>${window.LoadErr.html({ title: 'Guruhlarni yuklab bo\'lmadi', err: res.err })}`;
            window.LoadErr.bind(root, () => renderGroups(root));
            return;
        }
        const d = res.value;
        const groups = d.groups.filter(g => !g.archived).concat(d.groups.filter(g => g.archived));
        const team = new Map(groups.map(g => [g.student_id, groupTeam(g)]));
        const q = (root.dataset.q || '').toLowerCase(), f = root.dataset.f || 'all';
        const live = groups.filter(g => !g.archived);
        const noLink = live.filter(g => !g.tg_link).length, auto = live.filter(g => g.name_source === 'auto').length;
        const short = live.filter(g => team.get(g.student_id).missing.length).length, unmarked = live.filter(g => !team.get(g.student_id).marked).length;
        const list = groups.filter(g => (!q || g.name.toLowerCase().includes(q) || String(g.student_name).toLowerCase().includes(q))
            && (f === 'all' || (f === 'auto' && g.name_source === 'auto' && !g.archived) || (f === 'short' && team.get(g.student_id).missing.length && !g.archived)));
        const editing = root.dataset.edit || '';
        const tgIco = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M21.5 4.3 2.9 11.5c-1.3.5-1.2 1.3-.2 1.6l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.4-1.5Z"/></svg>';
        const linkTxt = l => String(l || '').replace(/^https:\/\//, '');
        const row = g => {
            const t = team.get(g.student_id), s = studentById(g.student_id) || { id: g.student_id, name: g.student_name };
            const mem = !t.marked ? `<button type="button" class="ad-mem is-none" data-mem="${esc(g.student_id)}" title="Kim qo'shilganini belgilang">belgilanmagan</button>`
                : `<button type="button" class="ad-mem ${t.missing.length ? 'is-bad' : 'is-ok'}" data-mem="${esc(g.student_id)}">${t.missing.length ? '' : '✓ '}${t.have} / ${t.want.length}${t.missing.length ? ' · ' + esc(t.missing.map(x => x[2] + ' yo\'q').join(', ')) : ''}</button>`;
            const nameCell = editing === g.student_id
                ? `<div class="ad-ged"><input name="gname" value="${esc(g.name)}" aria-label="Guruh nomi" maxlength="80"><input name="glink" value="${esc(g.tg_link || '')}" placeholder="https://t.me/+…" aria-label="Havola"><button type="button" class="sc-btn sc-btn--pri sc-btn--sm" data-gsave="${esc(g.student_id)}">Saqlash</button><button type="button" class="sc-btn sc-btn--sm" data-gcancel>Bekor</button></div>
                   <small class="sc-mt">${g.name_source === 'auto' ? `eski nom: "${esc(g.name)}" · avtomatik berilgan` : 'nom o\'zgarsa CRM va ilovada darhol yangilanadi'}</small>`
                : `<b class="ad-gn">${tgIco} ${esc(g.name)}</b>${g.name_source === 'auto' && !g.archived ? ' <span class="sc-pill sc-pill--warn">avtomatik nom</span>' : ''}${g.archived ? ' <span class="sc-pill sc-pill--mute">arxiv</span>' : ''}
                   <small class="ad-gl">${g.tg_link ? esc(linkTxt(g.tg_link)) : '<span class="ad-bad">havola yo\'q</span>'}</small>${t.changed.map(c => `<small class="ad-bad">${esc(c)}</small>`).join('')}`;
            return `<tr class="${g.archived ? 'is-muted' : ''}${editing === g.student_id ? ' is-edit' : ''}"><td class="ad-gc" data-label="Guruh">${nameCell}</td>
              <td data-label="O'quvchi"><button type="button" class="sc-link ad-gs" data-st="${esc(g.student_id)}">${studentAvatar(s, 28)}<span>${esc(g.student_name)}</span></button></td>
              <td class="ad-team" data-label="Jamoa"><small>ustoz <b>${esc(teacherName(g.teacher_id, true))}</b></small><small>yordamchi <b>${g.assistant_teacher_id ? esc(teacherName(g.assistant_teacher_id, true)) : '—'}</b></small><small>sotuv <b>${g.manager_id ? esc(teacherName(g.manager_id, true)) : '—'}</b></small></td>
              <td data-label="A'zolar">${g.archived ? '—' : mem}</td>
              <td class="ad-gact">${editing === g.student_id ? '' : `<button type="button" class="sc-btn sc-btn--sm ad-ib" data-edit="${esc(g.student_id)}" aria-label="${esc(g.name)} — tahrirlash" title="Nom va havolani tahrirlash">✎</button>`}${g.tg_link ? `<a class="sc-btn sc-btn--sm ad-ib ad-tg" href="${esc(g.tg_link)}" target="_blank" rel="noopener" aria-label="Telegramda ochish" title="Telegramda ochish">${tgIco}</a>` : ''}</td></tr>`;
        };
        root.innerHTML = `${back}<div class="sc-head ad-gr"><div><h1>Telegram guruhlar</h1><p class="sc-sub">Har o'quvchining individual guruhi · a'zolar: o'quvchi, ustoz, yordamchi, ROP, sotuv menejeri · nom va havolani admin va ROP tahrirlaydi</p></div></div>
          <div class="ad-gq"><input type="search" placeholder="Guruh nomi yoki o'quvchi" value="${esc(root.dataset.q || '')}" data-q aria-label="Qidirish"></div>
          <div class="sc-kpis ad-k4"><div class="sc-kpi"><small>Guruhlar</small><b>${live.length}</b><span>har faol o'quvchiga bitta</span></div><div class="sc-kpi"><small>Avtomatik nom</small><b>${auto}</b><span>eski guruhlar · nomini tekshiring</span></div>
            <div class="sc-kpi"><small>A'zo yetishmaydi</small><b${short ? ' class="ad-bad"' : ''}>${short}</b><span>${unmarked ? `ustoz yoki yordamchi almashgan · ${unmarked} tasi belgilanmagan` : 'ustoz yoki yordamchi almashgan'}</span></div><div class="sc-kpi"><small>Havolasiz</small><b>${noLink}</b><span>yangi o'quvchida havola majburiy</span></div></div>
          <section class="sc-card"><header class="sc-ch"><h2>Guruhlar</h2><div class="sc-seg" role="group" aria-label="Filtr">${[['all', 'Hammasi', live.length], ['auto', 'Avtomatik nom', auto], ['short', 'A\'zo yetishmaydi', short]].map(([k, l, n]) => `<button type="button" data-gf="${k}" aria-pressed="${f === k}">${l} ${n}</button>`).join('')}</div></header>
          <div class="ad-tw"><table class="sc-table ad-gt"><thead><tr><th>Guruh</th><th>O'quvchi</th><th>Jamoa</th><th>A'zolar</th><th><span class="sr-only">Amallar</span></th></tr></thead><tbody>
          ${list.map(row).join('') || `<tr><td colspan="5" class="sc-mt">${q || f !== 'all' ? 'Mos guruh topilmadi' : 'Guruh yo\'q'}</td></tr>`}
          </tbody></table></div>
          ${isFull() && f === 'auto' && auto ? '<div class="sc-pad ad-gauto"><button type="button" class="sc-btn" data-auto>Avtomatik nomli guruhlarga nom berish</button></div>' : ''}
          <p class="sc-mt sc-pad ad-gfoot">Guruh nomi bosilsa Telegram'da ochiladi — ustoz, yordamchi, sotuv va ROP kabinetida ham. Nom o'zgarsa CRM va o'quvchi ilovasida darhol yangilanadi; Telegram'dagi nomni bot ham o'zgartiradi.${isRop ? ' · ROP ko\'rinishi — guruhni o\'chirish faqat adminda.' : ''}</p></section>`;
        const sb = root.querySelector('[data-q]'); sb.oninput = () => { root.dataset.q = sb.value; clearTimeout(sb._t); sb._t = setTimeout(() => renderGroups(root).then(() => { const i = root.querySelector('[data-q]'); i?.focus(); i?.setSelectionRange?.(i.value.length, i.value.length); }), 300); };
        root.querySelectorAll('[data-gf]').forEach(b => b.onclick = () => { root.dataset.f = b.dataset.gf; renderGroups(root); });
        root.querySelectorAll('[data-st]').forEach(b => b.onclick = () => openStudent(b.dataset.st));
        root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { root.dataset.edit = b.dataset.edit; renderGroups(root).then(() => root.querySelector('[name=gname]')?.focus()); });
        root.querySelector('[data-gcancel]')?.addEventListener('click', () => { root.dataset.edit = ''; renderGroups(root); });
        root.querySelector('[data-gsave]')?.addEventListener('click', async e => {
            const id = e.currentTarget.dataset.gsave, name = root.querySelector('[name=gname]').value.trim(), link = root.querySelector('[name=glink]').value.trim();
            busy(e.currentTarget, true);
            try { await api(`/students/${encodeURIComponent(id)}/group`, { method: 'PUT', body: JSON.stringify({ name, link, reason: 'Telegram guruhlar sahifasidan tahrirlandi' }) }); toast('Guruh saqlandi'); root.dataset.edit = ''; renderGroups(root); }
            catch (err) { busy(e.currentTarget, false); toast(err.message, 4000); }
        });
        root.querySelectorAll('[data-mem]').forEach(b => b.onclick = () => membersDrawer(groups.find(g => g.student_id === b.dataset.mem), team.get(b.dataset.mem), () => renderGroups(root)));
        root.querySelector('[data-auto]')?.addEventListener('click', async e => { busy(e.target, true); try { const r = await post('/groups/auto-name'); toast(`${r.named} ta guruhga nom berildi`); renderGroups(root); } catch (err) { busy(e.target, false); toast(err.message); } });
    }
    // Kim guruhga qo'shilganini belgilash (Telegram'ni bot kuzatmaydi — admin/ROP qo'lda tasdiqlaydi).
    function membersDrawer(g, t, done) {
        if (!g || !t) return;
        const m = g.members || {};
        const box = openDrawer({ title: `A'zolar · ${g.name}`, sub: esc(g.student_name), body: `<p class="sc-mt">Telegram guruhga kim qo'shilganini belgilang. Ustoz yoki yordamchi almashsa, yangi xodim qo'shilmaguncha "A'zo yetishmaydi" ro'yxatida turadi.</p>
            <div class="ad-mems">${t.want.map(([k, id, l]) => { const on = k === 'student' ? m.student === true : m[k] === id; const nm = k === 'student' ? g.student_name : teacherName(id);
              return `<label class="sc-chk"><input type="checkbox" data-k="${k}" value="${esc(k === 'student' ? '1' : id)}"${on || !t.marked ? ' checked' : ''}><span><b>${esc(nm)}</b> <small class="sc-mt">${esc(l)}</small></span></label>`; }).join('')}</div>`,
            foot: '<button type="button" class="sc-btn" data-close>Bekor</button><button type="button" class="sc-btn sc-btn--pri" data-save>Saqlash</button>' });
        box.querySelector('[data-save]').onclick = async e => {
            const members = {};
            box.querySelectorAll('[data-k]').forEach(c => { if (c.checked) members[c.dataset.k] = c.dataset.k === 'student' ? true : c.value; });
            busy(e.target, true);
            try { await api(`/students/${encodeURIComponent(g.student_id)}/group/members`, { method: 'PUT', body: JSON.stringify({ members }) }); toast('A\'zolar saqlandi'); closeDrawer(); done(); }
            catch (err) { busy(e.target, false); errBox(box, err.message); }
        };
    }

    // ── Yordamchi aloqalari: admin ko'rinishi (tuzatish, kech belgilash, oy yopish) ──
    async function renderAssistAdmin(root) {
        await loadStaffAvatars();
        const month = root.dataset.month || today().slice(0, 7);
        const list = assistants();
        const aid = root.dataset.aid || list[0]?.id || '';
        root.innerHTML = '<div class="sc-skel"></div>';
        let rep = null, reqs = [];
        try {
            if (aid) rep = await api(`/assist/month?assistantId=${encodeURIComponent(aid)}&month=${month}`);
            reqs = (await api('/requests?status=new')).requests.filter(r => r.type === 'assist_late');
        } catch (e) { root.innerHTML = window.LoadErr.html({ title: 'Yordamchi aloqalarini yuklab bo\'lmadi', err: e, note: '' }); window.LoadErr.bind(root, () => renderAssistAdmin(root)); return; }
        const st = rep?.state || {};
        const locked = month < today().slice(0, 7);
        const step = !locked ? 'Oy davom etmoqda' : !st.prelim_at ? 'Qulflangan · dastlabki tasdiq kutilmoqda' : !st.final_at ? `Dastlabki tasdiq · e'tiroz ${st.objection_until ? fmtDate(String(st.objection_until).slice(0, 10), false) + ' gacha' : ''}` : !st.paid_at ? 'Yakuniy tasdiq · to\'lov kutilmoqda' : 'To\'langan';
        root.innerHTML = `<div class="sc-head"><div><h1>Yordamchi aloqalari</h1><p class="sc-sub">Har o'quvchi bilan oyiga ${esc(assistPayRule(rep || { cap: 13, monthly: 40000 }))} · kamida 5 daqiqa · "javob bermadi" hisoblanmaydi</p></div>
            <div class="sc-row"><select data-aid>${list.map(a => `<option value="${esc(a.id)}"${a.id === aid ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select><input type="month" value="${month}" data-month></div></div>
          ${reqs.length ? `<section class="sc-card"><header class="sc-ch"><h2>Kechikib belgilash so'rovlari · ${reqs.length}</h2></header>${reqs.map(r => `<div class="sc-it"><span class="sc-grow"><b>${esc(r.requester_name)} · ${esc(studentById(r.payload?.studentId)?.name || '')}</b><small>${esc(fmtDate(r.payload?.day))} · ${esc(r.payload?.channel || '')} ${esc(r.payload?.minutes || '')} daq — ${esc(r.reason)}</small></span><button type="button" class="sc-btn sc-btn--pri sc-btn--sm" data-late="${esc(r.id)}">Qo'shish</button></div>`).join('')}</section>` : ''}
          ${rep ? `<div class="sc-kpis"><div class="sc-kpi"><small>Hisoblangan</small><b>${rep.counted}</b><span>${formatMoney(rep.amount)}</span></div><div class="sc-kpi"><small>Javob bermadi</small><b>${rep.noAnswer}</b></div><div class="sc-kpi"><small>Limitdan ortiq</small><b>${rep.overCap}</b></div><div class="sc-kpi"><small>Holat</small><b class="sc-small">${esc(step)}</b></div></div>
          <section class="sc-card"><header class="sc-ch"><h2>O'quvchilar bo'yicha</h2>${isFull() && locked ? `<div class="sc-row">${!st.prelim_at ? '<button type="button" class="sc-btn sc-btn--pri sc-btn--sm" data-step="prelim">Dastlabki tasdiq</button>' : !st.final_at ? '<button type="button" class="sc-btn sc-btn--pri sc-btn--sm" data-step="final">Yakuniy tasdiq</button>' : !st.paid_at ? '<button type="button" class="sc-btn sc-btn--pri sc-btn--sm" data-step="paid">To\'landi</button>' : ''}</div>` : isFull() ? '<div class="sc-row"><button type="button" class="sc-btn sc-btn--sm" data-bulk>O\'tgan kunlarni kiritish</button><button type="button" class="sc-btn sc-btn--sm" data-add>+ Aloqani tuzatish</button></div>' : ''}</header>
          <table class="sc-table"><thead><tr><th>O'quvchi</th><th class="r">Hisoblangan</th><th class="r">Summa</th><th>Izoh</th></tr></thead><tbody>${rep.students.map(s => `<tr><td>${studentAvatar(studentById(s.studentId), 26)} ${esc(studentById(s.studentId)?.name || s.studentId)}</td><td class="r"><b>${s.counted}</b> / 13</td><td class="r">${formatMoney(s.amount)}</td><td class="sc-mt">${[s.noAnswer && `${s.noAnswer} javob bermadi`, s.overCap && `${s.overCap} ta limitdan ortiq`, s.short && `${s.short} ta 5 daqiqadan qisqa`].filter(Boolean).join(' · ') || '—'}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Jami</td><td class="r">${rep.counted}</td><td class="r">${formatMoney(rep.amount)}</td><td></td></tr></tfoot></table></section>` : '<p class="sc-mt">Yordamchi ustoz yo\'q</p>'}`;
        root.querySelector('[data-aid]').onchange = e => { root.dataset.aid = e.target.value; renderAssistAdmin(root); };
        root.querySelector('[data-month]').onchange = e => { root.dataset.month = e.target.value; renderAssistAdmin(root); };
        root.querySelectorAll('[data-step]').forEach(b => b.onclick = async () => { busy(b, true); try { await post(`/assist/months/${month}/${b.dataset.step}`); toast('Saqlandi'); renderAssistAdmin(root); } catch (e) { busy(b, false); toast(e.message, 4000); } });
        root.querySelectorAll('[data-late]').forEach(b => b.onclick = () => correctionDrawer(reqs.find(r => r.id === b.dataset.late), () => renderAssistAdmin(root)));
        root.querySelector('[data-add]')?.addEventListener('click', () => correctionDrawer({ teacher_id: aid, payload: {} }, () => renderAssistAdmin(root)));
        root.querySelector('[data-bulk]')?.addEventListener('click', () => bulkDrawer(aid, month, rep, () => renderAssistAdmin(root)));
    }
    // O'tgan kunlardagi aloqalarni bir martada kiritish (oktyabr: belgilash tizimi 27-oktgacha bo'lmagan).
    // Har o'quvchi uchun kun tanlanadi; tavsiya kunlari ajratib ko'rsatiladi; mavjud yozuvli kunlar yopiq.
    function bulkDrawer(aid, month, rep, done) {
        const [y, m] = month.split('-').map(Number);
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const tday = today();
        const days = Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`).filter(d => d < tday);
        const advice = dow => { const d = Number(dow); return [1, 3, 5].includes(d) ? [2, 4, 6] : [2, 4, 6].includes(d) ? [1, 3, 5] : [1, 2, 3, 4, 5, 6].filter(x => x !== d); };
        const mine = students().filter(s => s.assistantTeacherId === aid && s.status !== 'inactive').sort((a, b) => String(a.name).localeCompare(String(b.name)));
        const repBy = new Map((rep?.students || []).map(s => [s.studentId, s]));
        const sel = new Map(mine.map(s => [s.id, new Set()]));
        const row = s => {
            const r = repBy.get(s.id) || { counted: 0, items: [] };
            const taken = new Set((r.items || []).map(i => i.day));
            const adv = advice(s.lessonDayOfWeek);
            const chips = days.map(d => {
                const w = new Date(`${d}T00:00:00Z`).getUTCDay() || 7;
                if (w === 7) return '';
                const isAdv = adv.includes(w), on = sel.get(s.id).has(d), has = taken.has(d);
                return `<button type="button" class="sc-bk${isAdv ? ' is-adv' : ''}${on ? ' is-on' : ''}" data-s="${esc(s.id)}" data-d="${d}"${has ? ' disabled title="Yozuv bor"' : ''}>${Number(d.slice(8))}<i>${DAY[w - 1]}</i></button>`;
            }).join('');
            const n = r.counted + sel.get(s.id).size;
            return `<div class="sc-bkrow" data-row="${esc(s.id)}"><div class="sc-bkh"><b>${esc(s.name)}</b><small>darslari ${esc(pattern(s.lessonDayOfWeek))} · tavsiya ${adv.map(x => DAY[x - 1]).join('·')} · hozir ${r.counted}/13</small>
                <span class="sc-bkn${n > 13 ? ' is-over' : ''}">${n}/13</span><button type="button" class="sc-btn sc-btn--sm" data-fill="${esc(s.id)}">Tavsiya kunlari</button></div><div class="sc-bkd">${chips}</div></div>`;
        };
        const box = openDrawer({ wide: true, title: `O'tgan kunlarni kiritish · ${month}`, sub: `${esc(teacherName(aid))} · har bir belgilangan kun = 1 aloqa · bir kunda bittadan, oyiga 13 tagacha hisoblanadi`, body: `
            <div class="sc-g2">${field('Usul (hammasi uchun)', `<select name="ch">${Object.entries({ phone: 'Telefon', zoom: 'Zoom', meet: 'Google Meet', tg_video: 'Telegram video', tg_group: 'Telegram guruh videodars', tg_text: 'Telegram yozishma' }).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`)}
            ${field('Davomiylik, daqiqa', '<input name="min" inputmode="numeric" value="10">')}</div>
            ${field('Sabab (tarixga yoziladi)', `<textarea name="reason" rows="2">${esc(`${month}: aloqa belgilash tizimi 27-oktyabrgacha bo'lmagan — yordamchi ustoz ma'lumoti asosida kiritildi`)}</textarea>`)}
            <p class="sc-mt">Ko'k — tavsiya kunlari (asosiy darslar oralig'i). Kulrang — o'sha kunga yozuv bor. "Tavsiya kunlari" tugmasi 13 tagacha tavsiya kunini belgilaydi.</p>
            <div class="sc-bklist">${mine.map(row).join('') || '<p class="sc-mt">O\'quvchi yo\'q</p>'}</div>`,
            foot: '<span class="sc-mt" data-total></span><button type="button" class="sc-btn" data-close>Bekor</button><button type="button" class="sc-btn sc-btn--pri" data-save>Saqlash</button>' });
        const total = () => { const n = [...sel.values()].reduce((a, s) => a + s.size, 0); box.querySelector('[data-total]').textContent = n ? `${n} ta aloqa tanlandi` : ''; };
        const rerow = id => { const s = mine.find(x => x.id === id); const el = box.querySelector(`[data-row="${CSS.escape(id)}"]`); if (s && el) el.outerHTML = row(s); bindRows(); total(); };
        const bindRows = () => {
            box.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const set = sel.get(b.dataset.s); set.has(b.dataset.d) ? set.delete(b.dataset.d) : set.add(b.dataset.d); rerow(b.dataset.s); });
            box.querySelectorAll('[data-fill]').forEach(b => b.onclick = () => {
                const s = mine.find(x => x.id === b.dataset.fill), r = repBy.get(s.id) || { counted: 0, items: [] };
                const taken = new Set((r.items || []).map(i => i.day)), adv = advice(s.lessonDayOfWeek), set = sel.get(s.id);
                for (const d of days) { if (r.counted + set.size >= 13) break; const w = new Date(`${d}T00:00:00Z`).getUTCDay() || 7; if (adv.includes(w) && !taken.has(d)) set.add(d); }
                rerow(s.id);
            });
        };
        bindRows();
        box.querySelector('[data-save]').onclick = async e => {
            const items = [...sel.entries()].flatMap(([studentId, set]) => [...set].map(day => ({ studentId, day })));
            if (!items.length) return errBox(box, 'Kamida bitta kun tanlang');
            busy(e.target, true);
            try {
                const r = await post('/assist/corrections/bulk', { assistantId: aid, items, channel: val(box, 'ch'), minutes: Number(val(box, 'min')), reason: val(box, 'reason') });
                toast(`${r.added} ta aloqa qo'shildi${r.skipped ? ` · ${r.skipped} tasi oldin bor edi` : ''}`, 4000); closeDrawer(); done();
            } catch (err) { busy(e.target, false); errBox(box, err.message); }
        };
    }
    function correctionDrawer(req, done) {
        const p = req.payload || {};
        const my = students().filter(s => s.assistantTeacherId === req.teacher_id);
        const box = openDrawer({ title: 'Aloqani tuzatish', sub: req.id ? `${esc(req.requester_name)} so'rovi` : 'Admin tuzatishi · sabab bilan tarixga yoziladi', body: `
            <div class="sc-g2">${field('O\'quvchi', `<select name="st">${my.map(s => `<option value="${esc(s.id)}"${s.id === p.studentId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`)}
            ${field('Sana', `<input type="date" name="day" value="${esc(p.day || today())}" max="${today()}">`)}
            ${field('Usul', `<select name="ch">${Object.entries({ phone: 'Telefon', zoom: 'Zoom', meet: 'Google Meet', tg_video: 'Telegram video', tg_group: 'Telegram guruh videodars', tg_text: 'Telegram yozishma' }).map(([k, l]) => `<option value="${k}"${k === p.channel ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}
            ${field('Davomiylik, daqiqa', `<input name="min" inputmode="numeric" value="${esc(p.minutes || '')}">`)}</div>
            ${field('Tuzatish sababi', `<textarea name="reason" rows="2">${esc(req.reason || '')}</textarea>`)}`,
            foot: '<button type="button" class="sc-btn" data-close>Bekor</button><button type="button" class="sc-btn sc-btn--pri" data-save>Saqlash</button>' });
        box.querySelector('[data-save]').onclick = async e => {
            busy(e.target, true);
            try { await post('/assist/corrections', { studentId: val(box, 'st'), day: val(box, 'day'), channel: val(box, 'ch'), minutes: Number(val(box, 'min')), reason: val(box, 'reason'), requestId: req.id }); toast('Aloqa qo\'shildi'); closeDrawer(); done(); }
            catch (err) { busy(e.target, false); errBox(box, err.message); }
        };
    }

    window.schoolUI = Object.assign(window.schoolUI || {}, {
        api, post, esc, today, addDays, wd, weekStart, fmtDate, hm, toMin, pattern, DAY, DAY_FULL,
        studentAvatar, staffAvatar, staffAvatarUrl, tgPill, teacherName, studentById, teachersForSubject,
        openDrawer, openDialog, closeDrawer, errBox, busy, field, impact, toast, refreshCache, nowMin,
        openStudent, openCardForm, closeStudent, renderApprovals, renderGroups, renderAssistAdmin, loadStaffAvatars, staffAvatarOf: id => staffAvatarUrl(_avatars[id]) || presetAvatar(staffList().find(x => String(x.id) === String(id)) || { id }), acad, dShort, whenTxt, shortName, num,
        bulkDrawer, correctionDrawer, CHN, CST, assistPayNote, assistPayRule, assistStudentsLabel, assistPossibleNote, MISSED_CAME, missedCamePill, studentRequestDrawer
    });
})();
