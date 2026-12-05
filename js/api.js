// Myhomework.uz — API client

const TOKEN_KEY = 'mh_token';

function getToken() {
    return localStorage.getItem(TOKEN_KEY);
}

function setSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem('mh_currentUser', JSON.stringify(user));
}

function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('mh_currentUser');
}

// Bir xil GET so'rovlarni birlashtirish: bitta sahifa yuklanishida bir nechta blok (Bosh sahifa: davomat, maosh,
// reyting, bildirishnomalar…) bir xil manzilni bir vaqtda so'raydi. Bir xil foydalanuvchi + manzil uchun
// jarayondagi so'rov va 2 soniya ichidagi javob qayta ishlatiladi. Har chaqiruvchi javobning o'z nusxasini oladi
// (biri o'zgartirsa, boshqasiga ta'sir qilmaydi). Har qanday yozish (POST/PUT/PATCH/DELETE) kesh'ni tozalaydi —
// yozishdan keyingi o'qish doim yangi. Xato javoblar saqlanmaydi.
const API_SHARE_MS = 2000;
const _apiShared = new Map();
const _apiClone = d => { try { return typeof structuredClone === 'function' ? structuredClone(d) : JSON.parse(JSON.stringify(d)); } catch { return d; } };
async function apiFetch(path, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    if (method !== 'GET' || options.body != null || options.fresh) {
        if (method !== 'GET') _apiShared.clear();
        try { return await _apiFetchRaw(path, options); } finally { if (method !== 'GET') _apiShared.clear(); }
    }
    const key = `${getToken() || ''} ${path}`;
    const hit = _apiShared.get(key);
    if (hit && (hit.pending || Date.now() - hit.at < API_SHARE_MS)) return hit.p.then(_apiClone);
    const entry = { pending: true, at: Date.now() };
    entry.p = _apiFetchRaw(path, options).then(d => { entry.pending = false; entry.at = Date.now(); return d; },
        e => { if (_apiShared.get(key) === entry) _apiShared.delete(key); throw e; });
    _apiShared.set(key, entry);
    if (_apiShared.size > 200) _apiShared.delete(_apiShared.keys().next().value);
    return entry.p.then(_apiClone);
}
async function _apiFetchRaw(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const timeoutMs = options.timeout || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res;
    try {
        res = await fetch(path, { ...options, headers, signal: controller.signal });
    } catch (e) {
        clearTimeout(timer);
        if (e.name === 'AbortError') {
            // timeout=true — chaqiruvchi so'rov serverda davom etayotgan bo'lishi mumkinligini biladi (masalan SMS yuborish).
            const te = new Error('So\'rov vaqti tugadi. Internet aloqasini tekshiring.');
            te.timeout = true;
            throw te;
        }
        throw e;
    }
    clearTimeout(timer);

    let data = {};
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok) {
        const err = new Error(data.error || `HTTP ${res.status}`);
        err.status = res.status;
        err.data = data; // masalan: bo'sh vaqt o'zgarishi band darslarga tegsa — conflicts ro'yxati
        throw err;
    }
    return data;
}

async function apiUploadAvatar(dataUrl) {
    return apiFetch('/api/auth/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
        timeout: 30000
    });
}

async function apiUploadAvatarForUser(userLogin, dataUrl) {
    return apiFetch(`/api/auth/avatar-for/${encodeURIComponent(userLogin)}`, {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
        timeout: 30000
    });
}

async function apiLogin(email, password) {
    const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
    });
    setSession(data.token, data.user);
    return data.user;
}

async function apiRegister(payload) {
    return apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload)
    });
}

// only: faqat kerakli kalitlar (masalan ['students','teachers']) — polling uchun yengil javob.
async function apiLoadState(only) {
    return apiFetch('/api/state' + (Array.isArray(only) && only.length ? '?only=' + encodeURIComponent(only.join(',')) : ''));
}

// Admin paneldagi darslar ro'yxatini umumiy CRM snapshotidan mustaqil
// ravishda serverdagi mobile_content qatoridan yangilaydi. Javob ikkala
// tilni ham o'z ichiga oladi; student endpointidagi til filtri qo'llanmaydi.
async function apiFetchAdminMobileContent() {
    return apiFetch('/api/state/mobile-content/admin');
}

async function apiPatchState(partial) {
    return apiFetch('/api/state', {
        method: 'PATCH',
        body: JSON.stringify(partial)
    });
}

// Ustoz davomatni umumiy CRM snapshotini qayta yozmasdan saqlaydi. Server
// foydalanuvchi aynan shu ustoz va shu o'quvchiga biriktirilganini tekshiradi.
async function apiSaveTeacherAttendance(payload) {
    return apiFetch('/api/state/teacher-attendance', {
        method: 'POST',
        body: JSON.stringify(payload)
    });
}

// Ustoz Bosh sahifasidagi "Ustozlar reytingi" kartochkasi uchun - faqat
// yakuniy (ism, ball, o'rin) ro'yxatini qaytaradi, boshqa ustozlarning
// xom ma'lumoti bu javobda umuman bo'lmaydi.
async function apiFetchTeacherRating(type) {
    return apiFetch('/api/state/teacher-rating' + (type ? `?type=${encodeURIComponent(type)}` : ''));
}

async function apiFetchLeads() {
    return apiFetch('/api/leads');
}

async function apiFetchTeacherTrialLessons() {
    return apiFetch('/api/trial-lessons');
}

async function apiSaveTeacherTrialLesson(id, payload) {
    return apiFetch(`/api/trial-lessons/${encodeURIComponent(id)}`, {
        method: 'POST', body: JSON.stringify(payload)
    });
}

async function apiFetchDeletedLeads() {
    return apiFetch('/api/leads/deleted');
}

async function apiSaveLead(language, lead, opts = {}) {
    if (!lead?.id) throw new Error('Lid ID topilmadi');
    return apiFetch(`/api/leads/${encodeURIComponent(lead.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ language, lead, ...(opts.skipAutoSms ? { skipAutoSms: true } : {}) })
    });
}

async function apiDeleteLead(id) {
    return apiFetch(`/api/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

async function apiRestoreLead(id) {
    return apiFetch(`/api/leads/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        body: JSON.stringify({})
    });
}

async function apiPreviewMetaLeadRecovery() {
    return apiFetch('/api/meta/recovery/preview', { timeout: 60000 });
}

async function apiApplyMetaLeadRecovery(formLanguages, includePhoneMatches = false) {
    return apiFetch('/api/meta/recovery/apply', {
        method: 'POST',
        body: JSON.stringify({ formLanguages: formLanguages || {}, includePhoneMatches }),
        timeout: 120000
    });
}

// 6-vazifa: lid o'quvchiga aylanayotganda shartnoma raqami endi qo'lda
// kiritilmaydi — shu yerdan serverdagi atomik hisoblagichdan olinadi.
async function apiGetNextContractNumber() {
    return apiFetch('/api/state/contracts/next-number', { method: 'POST', body: JSON.stringify({}) });
}

async function apiHealth() {
    return apiFetch('/api/health');
}

async function apiMe() {
    const data = await apiFetch('/api/auth/me');
    if (data.user) {
        // Mijozda aniqlangan bog'lanishlar (app.js: linkedTeacherId — HR login bo'yicha) serverda yo'q;
        // Sozlamalar (renderProfile → apiMe) ularni o'chirib yubormasin — aks holda shu sahifada
        // "Yordamchi ustoz" yozuvi, sidebar son belgilari va qoplanmagan darslar yo'qolardi.
        let prev = null;
        try { prev = JSON.parse(localStorage.getItem('mh_currentUser') || 'null'); } catch { prev = null; }
        if (prev && prev.id === data.user.id && prev.linkedTeacherId !== undefined && data.user.linkedTeacherId === undefined) data.user.linkedTeacherId = prev.linkedTeacherId;
        if (prev && prev.id === data.user.id) Object.keys(prev).forEach(k => { if (/^linked/.test(k) && data.user[k] === undefined) data.user[k] = prev[k]; }); // ROP/menejer tili Sozlamalarda yo'qolmasin
        setSession(getToken(), data.user);
    }
    return data.user;
}

async function apiUpdateProfile(payload) {
    const data = await apiFetch('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(payload)
    });
    if (data.user) setSession(getToken(), data.user);
    return data.user;
}

async function apiChangePassword(currentPassword, newPassword, logoutOthers = false) {
    return apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, logoutOthers })
    });
}

async function apiLoginHistory() {
    return apiFetch('/api/auth/login-history');
}

async function apiCreateHrUser(data) {
    return apiFetch('/api/auth/create-user', {
        method: 'POST',
        body: JSON.stringify(data)
    });
}

// 4-vazifa: eski buggy rol-mapping orqali "employee" bo'lib qolgan
// xodim login hisoblarini parolga tegmasdan to'g'irlash uchun.
async function apiSyncHrRoles(entries) {
    return apiFetch('/api/auth/sync-roles', {
        method: 'POST',
        body: JSON.stringify({ entries })
    });
}

// 7-vazifa: xodimning o'ziga avtomatik yaratilgan demo o'quvchi hisobi
// uchun token — CRM "Mobil ilova" iframe'ini login talab qilinmasdan
// xodimning o'z nomiga ochish uchun ishlatiladi.
async function apiGetMyDemoToken() {
    return apiFetch('/api/auth/my-demo-token');
}

async function apiGetSessions() {
    return apiFetch('/api/auth/sessions');
}

async function apiDeleteSession(id) {
    return apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
}

async function apiDeleteOtherSessions() {
    return apiFetch('/api/auth/sessions/others', { method: 'DELETE' });
}

async function apiLogout() {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch {}
    clearSession();
}

// 5-dek (direktor): telefonda chek yuklash "Failed to fetch" bilan uzilardi (katta rasm + sekin internet,
// yoki Telegram/galereyadan olingan fayl ochilmay qolishi). Endi: rasm kichraytiriladi (eng uzun tomoni 2000px, JPEG),
// fayl xotiraga o'qib olinadi va tarmoq uzilsa 2 marta qayta urinadi.
async function _uploadPrepare(file) {
    let blob = file;
    try { blob = new Blob([await file.arrayBuffer()], { type: file.type || 'application/octet-stream' }); }
    catch (e) { throw new Error('Faylni ochib bo‘lmadi — rasmni telefon xotirasiga saqlab, qaytadan tanlang'); }
    if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 1.5 * 1024 * 1024 && typeof createImageBitmap === 'function') {
        try {
            const bmp = await createImageBitmap(blob), k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
            const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
            c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
            const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
            if (out && out.size < blob.size) return { blob: out, name: String(file.name || 'chek').replace(/\.\w+$/, '') + '.jpg' };
        } catch (e) { /* kichraytirib bo'lmasa — asl fayl */ }
    }
    return { blob, name: file.name || 'fayl' };
}
async function apiUploadFile(file) {
    const token = getToken();
    const prep = await _uploadPrepare(file);
    let res;
    for (let i = 0; ; i++) {
        const formData = new FormData();
        formData.append('file', prep.blob, prep.name);
        try {
            res = await fetch('/api/upload', { method: 'POST', headers: token ? { 'Authorization': 'Bearer ' + token } : {}, body: formData });
            break;
        } catch (e) {
            if (i >= 2) throw new Error('Internet uzildi — chek yuklanmadi. Internetni tekshirib, qayta bosing');
            await new Promise(r => setTimeout(r, 1500 * (i + 1)));
        }
    }
    if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Yuklash xatoligi' }));
        throw new Error(err.error || 'Yuklash xatoligi');
    }
    return res.json();
}

async function apiDeleteUpload(filename) {
    return apiFetch('/api/upload/' + encodeURIComponent(filename), { method: 'DELETE' });
}

async function apiFetchCommunity() {
    return apiFetch('/api/state/community');
}

async function apiFetchPersonaMessages() {
    return apiFetch('/api/state/demo-persona-messages');
}

async function apiFetchNotificationRules() {
    return apiFetch('/api/state/notification-rules');
}

async function apiSaveNotificationRules(rules) {
    return apiFetch('/api/state/notification-rules', {
        method: 'POST',
        body: JSON.stringify(rules)
    });
}

async function apiFetchDemoNotifications() {
    return apiFetch('/api/state/demo-notifications');
}

async function apiSendManualNotification(title, message) {
    return apiFetch('/api/state/notifications/manual', {
        method: 'POST',
        body: JSON.stringify({ title, message })
    });
}

async function apiFetchSmsBalance() {
    return apiFetch('/api/sms/balance');
}

async function apiFetchSmsHistory(limit) {
    return apiFetch(`/api/sms/history${limit ? `?limit=${limit}` : ''}`);
}

// Har bir qabul qiluvchiga alohida so'rov ketadi (Eskiz'da batch endpoint
// ishonchliligi tekshirilmagan) — shu sabab katta ro'yxatlarda javob
// standart 15s'dan uzoqroq kutilishi kerak.
// opts.skipAlreadySent — ommaviy yuborishda: server yaqinda shu raqamga aynan shu matn
// ketgan bo'lsa qayta yubormaydi (timeoutdan keyin qayta bosilganda ikki marta pul yechilmaydi).
// Timeout'da xato `err.timeout === true` bilan keladi — server yuborishda davom etgan bo'lishi mumkin.
async function apiSendSms(recipients, message, audience, opts = {}) {
    return apiFetch('/api/sms/send', {
        method: 'POST',
        body: JSON.stringify({ recipients, message, audience, ...(opts.skipAlreadySent ? { skipAlreadySent: true } : {}) }),
        timeout: Math.min(120000, 15000 + recipients.length * 1500)
    });
}

async function apiDeleteManualNotification(id) {
    return apiFetch('/api/state/notifications/manual/' + encodeURIComponent(id), { method: 'DELETE' });
}

async function apiFetchHomeworkRadioSchedule() {
    return apiFetch('/api/state/homework-radio-schedule');
}

async function apiSaveHomeworkRadioDay(dateStr, blocks) {
    return apiFetch('/api/state/homework-radio-schedule/' + encodeURIComponent(dateStr), {
        method: 'POST',
        body: JSON.stringify({ blocks })
    });
}

async function apiFetchContentComments() {
    return apiFetch('/api/state/content-comments');
}

async function apiReplyContentComment(id, text) {
    return apiFetch('/api/state/content-comments/' + encodeURIComponent(id) + '/reply', {
        method: 'POST',
        body: JSON.stringify({ text })
    });
}

async function apiDeleteContentComment(id) {
    return apiFetch('/api/state/content-comments/' + encodeURIComponent(id), { method: 'DELETE' });
}

// 45-vazifa: bitta lidga tegishli qo'ng'iroq yozuvlari ("Zapis").
async function apiFetchCallRecordings(lang, leadId) {
    return apiFetch('/api/state/call-recordings?lang=' + encodeURIComponent(lang) + '&leadId=' + encodeURIComponent(leadId));
}

async function apiGetStaffDirectory() {
    const data = await apiFetch('/api/auth/staff-directory');
    return Array.isArray(data.users) ? data.users : [];
}

async function apiFetchCallRecordingCounts() {
    return apiFetch('/api/state/call-recordings/counts');
}

async function apiAddCallRecording(lang, leadId, url, fileName, duration, missingId) {
    return apiFetch('/api/state/call-recordings', {
        method: 'POST',
        body: JSON.stringify({ lang, leadId, url, fileName, duration, ...(missingId ? { missingId } : {}) })
    });
}

// Noto'g'ri yuklangan zapisni o'chirish. lang/leadId server tomonida
// "bu zapisni kim yuklagan" tekshiruvi uchun kerak.
async function apiDeleteCallRecording(id, lang, leadId) {
    return apiFetch('/api/state/call-recordings/' + encodeURIComponent(id)
        + '?lang=' + encodeURIComponent(lang)
        + '&leadId=' + encodeURIComponent(leadId), { method: 'DELETE' });
}

// 4-vazifa: studentId berilsa (ustoz kabinetidan aniq o'quvchi tanlanganda),
// shu o'quvchining o'ziga tegishli yozuvlar keladi — berilmasa eskicha
// "Namuna o'quvchi" (demo) natijasi qaytadi.
async function apiFetchCreativeSubmissions(studentId) {
    return studentId
        ? apiFetch('/api/state/creative-submissions/student/' + encodeURIComponent(studentId))
        : apiFetch('/api/state/creative-submissions');
}

async function apiGradeCreativeSubmission(lessonId, { scorePercent, feedback }, studentId) {
    return apiFetch('/api/state/creative-submissions/' + encodeURIComponent(lessonId) + '/grade', {
        method: 'POST',
        body: JSON.stringify({ scorePercent, feedback, studentId })
    });
}

async function apiDeleteCommunityPost(postId) {
    return apiFetch('/api/state/community/posts/' + encodeURIComponent(postId), { method: 'DELETE' });
}

async function apiDeleteCommunityComment(postId, commentId) {
    return apiFetch('/api/state/community/posts/' + encodeURIComponent(postId) + '/comments/' + encodeURIComponent(commentId), { method: 'DELETE' });
}
