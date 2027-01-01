require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/auth');
const stateRoutes = require('./routes/state');
const leadsRoutes = require('./routes/leads');
const { router: uploadsRouter, UPLOADS_DIR } = require('./routes/uploads');
const telephonyRoutes = require('./routes/telephony');
const smsRoutes = require('./routes/sms');
const metaRoutes = require('./routes/meta');
const telegramRoutes = require('./routes/telegram');
const publicSalesApiRoutes = require('./routes/publicSalesApi');
const publicCrmApiRoutes = require('./routes/publicCrmApi');
const hrRoutes = require('./routes/hr');
const trialLessonsRoutes = require('./routes/trialLessons');
const payrollRoutes = require('./routes/payroll');
const inflowRoutes = require('./routes/inflow');
const financeRoutes = require('./routes/finance');
const investorRoutes = require('./routes/investor');
const domworkGroups = require('./services/domworkGroups');
const domworkGroupsRouter = require('./routes/domworkGroups');
const { createRuntime: createDomworkBot } = require('./services/domworkBot/runtime');
const domworkBotRouter = require('./routes/domworkBot');
const crmDb = require('./db');
const domworkBot = createDomworkBot({ pool: crmDb.pool,
    crm: { ...crmDb, staffAction: require('./services/domworkBot/staff').action } });

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..');

// Railway ilovani bitta reverse-proxy orqasida ishga tushiradi va har bir
// so'rovga X-Forwarded-For header'ini qo'shadi. Express'ning standart
// "trust proxy=false" sozlamasida bu header'ga ishonilmaydi, natijada
// express-rate-limit uni ANIQLAMAY, xavfsizlik tekshiruvi sifatida
// ValidationError tashlab, so'rovni servergacha yetkazmay to'xtatib
// qo'yishi mumkin edi (jumladan webhook so'rovlarini). "1" qiymati faqat
// BITTA ishonchli proxy qatlamiga (Railway'ning o'ziga) ishonishni
// bildiradi — undan uzoqroqdagi (soxta) header'lar hisobga olinmaydi.
app.set('trust proxy', 1);

// ── Xavfsizlik middleware'lari ────────────────────────────────────────────────

// Muhim xavfsizlik headerlari: CSP, HSTS, X-Frame-Options, X-Content-Type va h.k.
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],   // vanilla JS uchun
            // Helmet standart bo'yicha scriptSrcAttr'ni 'none' qilib qo'yadi (scriptSrc'dan mustaqil
            // ravishda), bu esa butun ilova bo'ylab ishlatiladigan onclick="..." kabi inline
            // atributlarni block qilib qo'yardi (masalan, Skriptlar bo'limida "Tahrirlash" tugmasi).
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            imgSrc: ["'self'", "data:", "blob:", "https:"],
            fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
            // Radio bo'limi: stansiya qidiruvi radio-browser.info'ning turli oyna
            // (mirror) subdomenlaridan birortasiga so'rov yuborishi mumkin (de1, nl1,
            // at1, all va h.k.) — shuning uchun konkret bitta subdomen emas, butun
            // *.api.radio-browser.info joylashuvi ruxsat etiladi.
            // Tarjimon bo'limi: Google Translate'ning bepul, kalitsiz endpointiga
            // to'g'ridan-to'g'ri brauzerdan so'rov yuboriladi
            // (student-app/app/(tabs)/translator.tsx) — 154-ish qayta ish 12'da
            // MyMemory'dan almashtirildi, chunki uning "tarjima xotirasi" bazasi
            // ko'pincha butunlay noto'g'ri (yoki tarjima qilinmagan) natija berardi.
            // "blob:" — ImagePicker orqali tanlangan rasm/audio faylni serverga
            // yuklashdan oldin haqiqiy Blob'ga aylantirish uchun `fetch(blob:...)`
            // chaqiriladi (masalan Hamjamiyat posti, kutubxona rasm/audio yuklash).
            // imgSrc'da "blob:" bor edi (shu sabab tanlangan rasm mahalliy oldindan
            // ko'rishda ko'rinardi), lekin connectSrc'da yo'q edi — natijada haqiqiy
            // yuklash bosqichi jim xato bilan (`TypeError: Failed to fetch`) buzilardi.
            // Video dars (LiveKit Cloud): signal — wss://<loyiha>.livekit.cloud, sozlamalar — https://*.livekit.cloud.
            connectSrc: ["'self'", "blob:", "https://*.api.radio-browser.info", "https://translate.googleapis.com", "wss://*.livekit.cloud", "https://*.livekit.cloud"],
            // Real radio stansiyalarining audio oqimi (stream) manzili oldindan
            // ma'lum emas — radio-browser.info katalogidan qaysi haqiqiy translyatsiya
            // serveri qaytishi har xil bo'ladi (BBC, Capital, NPR va h.k. o'zlarining
            // domenlaridan translyatsiya qiladi) — imgSrc'dagi kabi keng https: ruxsati.
            mediaSrc: ["'self'", "https:", "blob:"],
            // YouTube video darslarni CRM'da va ilovada ko'rsatish uchun (Videodars/
            // Slaydlar bo'limlariga qo'yilgan havolalar) — boshqa hamma joyda 'none' qoladi.
            frameSrc: ["'self'", "https://www.youtube.com", "https://www.youtube-nocookie.com"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
        }
    },
    crossOriginEmbedderPolicy: false,  // rasm/media uchun
    // Helmet standart bo'yicha "no-referrer" qo'yadi — bu esa YouTube'ga sahifamiz
    // manzilini butunlay yashiradi, natijada YouTube o'zining "faqat ruxsat etilgan
    // saytlarda ko'rsatish" tekshiruvini o'tkaza olmay, aslida joylashtirishga (embed)
    // ruxsat berilgan videolarni ham "Xato 153" bilan rad etadi.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));

// CORS: faqat ruxsat berilgan manzillar — CRM'ning login/o'quvchi/holat
// API'lari uchun. Agar Railway'da ALLOWED_ORIGINS o'zgaruvchisi qo'lda
// o'rnatilgan bo'lsa, bu ro'yxat TO'LIQ almashtiriladi.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://myhomework.uz,http://localhost:3000')
    .split(',').map(o => o.trim());

// /api/leads — lid-qo'lga kiritish (landing page) webhooki. Bu saytlar
// (domwork/homework va h.k.) turli hosting'larda (Netlify, Vercel, bepul
// subdomenlar) joylashishi va domeni istalgan vaqt o'zgarishi mumkin —
// shu sabab bu bitta endpoint uchun CORS domen bo'yicha CHEKLANMAYDI,
// istalgan manbadan so'rov qabul qilinadi. Xavfsizlik X-Webhook-Secret
// orqali ta'minlanadi (server/middleware/webhook.js) — bu faqat yangi lid
// yaratish huquqini beradi, boshqa hech qanday CRM ma'lumotiga kirish yo'q.
const corsOptionsDelegate = (req, cb) => {
    if (req.path === '/api/leads' || req.path.startsWith('/api/leads/')) {
        return cb(null, { origin: true, credentials: false });
    }
    // /api/public/* — tashqi (server-to-server) tahlil vositalari uchun,
    // brauzer cookie/sessiyasiga bog'liq emas — X-Api-Key orqali
    // himoyalangan (server/middleware/publicApiKey.js), shu sabab domen
    // bo'yicha CHEKLANMAYDI.
    if (req.path.startsWith('/api/public/')) {
        return cb(null, { origin: true, credentials: false });
    }
    const origin = req.headers.origin;
    if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        return cb(null, { origin: true, credentials: true });
    }
    cb(new Error(`CORS: ${origin} ruxsat etilmagan`));
};

app.use(cors(corsOptionsDelegate));

// ── Rate limiting ─────────────────────────────────────────────────────────────

// Login: daqiqada 10 urinish — brute-force oldini oladi
const loginLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    message: { error: 'Juda ko\'p urinish. 1 daqiqa kutib qayta urining.' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,  // muvaffaqiyatli loginlar hisoblanmaydi
});

// API umumiy: minutiga 200 so'rov
const apiLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 200,
    message: { error: 'So\'rovlar haddan oshdi. Biroz kuting.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Webhook: minutiga 60 so'rov (lead import uchun)
const webhookLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    message: { error: 'Webhook so\'rovlar haddan oshdi.' },
});

// HR boti webhooki: minutiga 120 update. Bir nechta nomzod bir vaqtda
// anketa to'ldirsa ham yetadi (har bir javob = 1 update). Chegaradan oshsa
// Telegram o'sha update'ni keyinroq qayta yuboradi — ariza yo'qolmaydi.
const hrBotLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    message: { error: 'So\'rovlar haddan oshdi.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Tashqi read-only API (/api/public/*): minutiga 30 so'rov — davriy so'rov
// yuboradigan bitta tashqi tahlil vositasi uchun yetarli, lekin ma'lumotni
// haddan tashqari tez-tez so'rab, DB'ga ortiqcha yuklama bermaydi.
const publicApiLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: 'So\'rovlar haddan oshdi. Biroz kuting.' },
    standardHeaders: true,
    legacyHeaders: false,
});

app.use(express.json({
    limit: '6mb',
    // Meta webhook imzosini tekshirish uchun aynan kelgan baytlarni saqlaymiz.
    verify: (req, res, buffer) => { req.rawBody = buffer; },
}));

// Har bir so'rov uchun kontekst (arxivga "kim o'chirdi" shu yerdan yoziladi).
app.use(require('./services/archiveContext').middleware);

// ── API routes ────────────────────────────────────────────────────────────────

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'Myhomework.uz API', version: '1.0.0' });
});

app.use(['/api/auth/login', '/api/auth/student-login'], loginLimit);
app.use('/api/leads', webhookLimit);
app.use('/api/telephony', webhookLimit);
app.use('/api/meta', webhookLimit);
app.use('/api/telegram', webhookLimit);
app.use('/api/hr/bot-webhook', hrBotLimit);
app.use('/api/public', publicApiLimit);
app.use('/api', apiLimit);

// Targetolog kabi "faqat ko'rish" rollari uchun barcha /api o'zgartirishlari bitta joyda yopiladi.
app.use('/api', require('./middleware/readOnlyRoles').readOnlyRoles({ findUserById: crmDb.findUserById }));
// Investor roli: /api/investor va o'z akkaunti (auth) dan boshqa hech qaysi API'ga kira olmaydi.
app.use('/api', require('./middleware/investorOnly').investorOnly({ findUserById: crmDb.findUserById }));
app.use('/api/auth', authRoutes);
app.use('/api/state', stateRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/upload', uploadsRouter);
app.use('/api/call-ai', require('./routes/callAi').router);
app.use('/api/telephony', telephonyRoutes);
app.use('/api/sms', smsRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/telegram', telegramRoutes);
app.use('/api/public/sales', publicSalesApiRoutes);
app.use('/api/public/crm', publicCrmApiRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/trial-lessons', trialLessonsRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/inflow', inflowRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/investor', investorRoutes);
// Akademik rahbar kabineti (/api/academic/head/*, /api/academic/problems*) — Darslik markazidan oldin.
app.use('/api/academic', require('./routes/academicHead')({ db: crmDb, authRequired: require('./middleware/auth').authRequired }));
app.use('/api/academic', require('./routes/academicHub')({ pool: crmDb.pool,
    authRequired: require('./middleware/auth').authRequired, studentAuthOptional: require('./middleware/auth').studentAuthOptional }));
// Yagona dars jadvali, o'quvchi holati/tahriri, sotuv so'rovlari, Telegram guruh, yordamchi aloqalari.
// Video dars (LiveKit, pilot) — server/routes/video.js; sahifa — /dars/ va /d/<kod>.
app.use('/api/video', require('./routes/video')({ db: crmDb, authRequired: require('./middleware/auth').authRequired, findUserById: crmDb.findUserById }));
app.use('/api/school', require('./routes/school')({ db: crmDb, authRequired: require('./middleware/auth').authRequired, findUserById: crmDb.findUserById }));
app.use('/api/domwork/groups', domworkGroupsRouter(require('./db').pool, require('./middleware/auth').authRequired));
app.use('/api/domwork/marketing', require('./routes/domworkMarketing')({pool:crmDb.pool,authRequired:require('./middleware/auth').authRequired}));
app.use('/api/target-ads', require('./routes/targetAds'));
app.use('/api/bot-funnel', require('./routes/botFunnel'));
app.use('/api/sales-cash', require('./routes/salesCash'));
app.use('/api/archive', require('./routes/archive'));
app.use('/api/staff-lifecycle', require('./routes/staffLifecycle'));
app.use('/api/domwork/staff-telegram', require('./routes/staffTelegram')({pool:crmDb.pool,runtime:domworkBot,
    authRequired:require('./middleware/auth').authRequired}));
app.use('/api/domwork/student-telegram', require('./routes/studentTelegram')({pool:crmDb.pool,runtime:domworkBot,
    authRequired:require('./middleware/auth').authRequired}));
// O'quvchi ilovasiga bot ichidan parolsiz kirish (Telegram imzosi bilan).
app.use('/api/student-app', require('./routes/studentApp')({ pool: crmDb.pool, crm: crmDb, authRequired: require('./middleware/auth').authRequired,
    signToken: require('./middleware/auth').signToken, jwtSecret: require('./middleware/auth').JWT_SECRET }));
app.use('/api/miniapp', require('./routes/miniapp')({ pool: crmDb.pool, authRequired: require('./middleware/auth').authRequired,
    getSalesManagerIdForUser: crmDb.getSalesManagerIdForUser }));
app.use('/api/domwork/group-gate', require('./routes/groupGate')({ pool: crmDb.pool,
    authRequired: require('./middleware/auth').authRequired, getSalesManagerIdForUser: crmDb.getSalesManagerIdForUser }));
app.use('/api/domwork/bot', domworkBotRouter({ pool: crmDb.pool, runtime: domworkBot,
    authRequired: require('./middleware/auth').authRequired }));
// Xodimlar davomati (Face ID + lokatsiya) va ustozlar dars nazorati
app.use('/api/staff-attendance', require('./routes/staffAttendance')({ pool: crmDb.pool,
    authRequired: require('./middleware/auth').authRequired }));
// Jarimalar va rag'bat (davomat avtomatik + rahbar yozadigan, yuvish, e'tiroz, admin sozlamalari)
app.use('/api/fines', require('./routes/fines')({ pool: crmDb.pool, authRequired: require('./middleware/auth').authRequired }));
// Jonli ofis: xodimlar, ustozlar, o'quvchilar holati (faqat o'qish, rolga qarab).
app.use('/api/office', require('./routes/office')({ pool: crmDb.pool, authRequired: require('./middleware/auth').authRequired }));
// Platformadagi faollik: xodim saytda faol bo'lgan daqiqalar, reyting, hozir onlayn (direktor va rahbarlar).
app.use('/api/staff-activity', require('./routes/staffActivity')({ pool: crmDb.pool, authRequired: require('./middleware/auth').authRequired }));
// Xodim sozlamalari: profil qo'shimchalari, maosh tafsiloti, bildirishnomalar, yo'riqnoma bilan tanishish.
app.use('/api/staff', require('./routes/staffSettings')({ pool: crmDb.pool,
    authRequired: require('./middleware/auth').authRequired, findUserById: crmDb.findUserById }));

// ── Static files ──────────────────────────────────────────────────────────────

// ── Uploaded files ────────────────────────────────────────────────────────────
app.use('/uploads', express.static(UPLOADS_DIR, {
    setHeaders: (res, filePath) => {
        // PDF va boshqa hujjatlar brauzerda ko'rinsin (yuklanmasin)
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=31536000');
    }
}));

// Video dars sahifasi: /dars/ (ustoz, kuzatuvchi) va /d/<kod> (o'quvchi va sinov darsi lidi — login shart emas).
app.use('/dars', express.static(path.join(ROOT, 'dars'), { index: 'index.html', setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));
app.get('/d/:code', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(ROOT, 'dars', 'index.html')); });

const studentWebDist = path.join(ROOT, 'student-app', 'dist');
// HTML'dagi bundle havolasiga ?v= qo'shiladi (13-noy): bundle fayl nomi o'zgarmay yamalsa ham telefonlar
// 4 soatlik keshdagi eskisini emas, yangisini oladi. Yangi tuzatishda shu raqamni oshiring.
const STUDENT_JS_VER = '20270102a';
const telegramShell = require('./services/telegramShell');
function sendStudentHtml(req, res, file, onMissing) {
    require('fs').readFile(file, 'utf8', (err, html) => {
        if (err) return onMissing();
        res.setHeader('Cache-Control', 'no-cache');
        // Yangi ilova (v2) Telegram ichida ham ochiladi; bot tugmasidan kelganda ochilish ekrani qo'shiladi.
        if (/^\/student\/v2(\/|$)/.test(req.baseUrl + req.path)) {
            telegramShell.headers(res);
            if (req.query.tg !== undefined) html = telegramShell.inject(html);
        }
        res.type('html').send(html.replace(/(\/_expo\/static\/js\/web\/entry-[a-f0-9]+\.js)(?!\?)/g, `$1?v=${STUDENT_JS_VER}`));
    });
}
app.use('/student', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let rel; try { rel = decodeURIComponent(req.path); } catch { return next(); }
    let file = path.join(studentWebDist, rel);
    if (!file.startsWith(studentWebDist)) return next();
    const fsm = require('fs');
    try { if (fsm.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { if (!path.extname(file)) file += '.html'; }
    if (!file.endsWith('.html') || !fsm.existsSync(file)) return next();
    sendStudentHtml(req, res, file, next);
});
app.use('/student', express.static(studentWebDist, {
    extensions: ['html'], index: 'index.html', redirect: false,
    setHeaders: (res, filePath) => {
        // .html qobiqlari (index.html va h.k.) hash'langan JS bundle'ga ?v= emas,
        // fayl nomining o'zidagi hash orqali ishora qiladi — shu sabab HTML
        // keshda qolib ketsa, brauzer eskirgan bundle nomiga abadiy ishonib
        // qoladi (yangi kod serverga chiqqan bo'lsa ham). JS/CSS assetlar esa
        // hash nomli bo'lgani uchun cheksiz keshlansa ham xavfsiz.
        if (/\.html$/.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache');
        }
    }
}));
app.get(['/student', '/student/*'], (req, res, next) => {
    if (path.extname(req.path)) return next();
    // Yangi ilova (v2) sahifalari o'z <head>'i bilan (manifest, nom, ikonka)
    // borishi kerak — aks holda iPhone'da "Bosh ekranga qo'shish" eski
    // ilovani ochadi. Dinamik yo'llar (/student/v2/dars/...) ham shunga.
    const isV2 = /^\/student\/v2(\/|$)/.test(req.path);
    sendStudentHtml(req, res, path.join(studentWebDist, isV2 ? 'v2/index.html' : 'index.html'), () => res.status(404).send('O\'quvchi ilovasi topilmadi.'));
});

// Domwork Teacher — ustoz/yordamchi telefon ilovasi (Android qobig'i shu sahifani ochadi).
app.get(['/teacher', '/teacher/'], (req, res) => {
    if (req.path === '/teacher') return res.redirect(301, '/teacher/');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(ROOT, 'teacher', 'index.html'));
});

// Jonli ofis (alohida ilova, PWA): /ofis — rasm va skript /ofis/ papkasida.
app.get(['/ofis', '/ofis/'], (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(ROOT, 'ofis.html'));
});

// @Domworkuz_bot ichidagi "1-dars" mini ilovasi (Telegram WebApp). Telegram skripti va Telegram Web (iframe) uchun alohida CSP.
app.get(['/miniapp', '/miniapp/'], (req, res) => {
    if (req.path === '/miniapp') return res.redirect(301, '/miniapp/');
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', ["default-src 'self'", "script-src 'self' https://telegram.org", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com", "img-src 'self' data: blob:", "media-src 'self' blob: https:", "connect-src 'self'",
        "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
        "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org", "base-uri 'none'", "form-action 'none'", "object-src 'none'"].join('; '));
    // Telegram WebView JS/CSS ni qattiq keshlaydi — har deployda fayllar mazmunidan versiya (?v=) qo'yiladi.
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(miniappHtml());
});
const fs = require('fs');
let miniappCache = null;
function miniappHtml() {
    const dir = path.join(ROOT, 'miniapp'), files = ['app.css', 'lesson.js', 'app.js'];
    const stamp = files.map(f => { try { return fs.statSync(path.join(dir, f)).mtimeMs + ':' + fs.statSync(path.join(dir, f)).size; } catch { return f; } }).join('|');
    if (miniappCache?.stamp === stamp) return miniappCache.html;
    const v = require('crypto').createHash('sha1').update(files.map(f => { try { return fs.readFileSync(path.join(dir, f)); } catch { return ''; } }).join('')).digest('hex').slice(0, 10);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace(/(href|src)="(app\.css|lesson\.js|app\.js)"/g, `$1="$2?v=${v}"`);
    miniappCache = { stamp, html };
    return html;
}

// Kitobdagi audio dialog QR-kodlari: /audio/L05-1 → /audio/L05_d1.mp3
app.get(/^\/audio\/L\d{1,2}-[1-3]\/?$/i, require('./routes/bookAudio').bookAudioHandler(ROOT));

app.use(express.static(ROOT, {
    index: false,
    extensions: ['html'],
    setHeaders: (res, filePath) => {
        // CRM'ning JS/CSS fayllari tez-tez yangilanadi, lekin index.html'dagi
        // versiya so'rov-satri (?v=...) har safar qo'lda oshirilishi shart emas —
        // brauzer har doim serverdan tekshirib olsin (ETag orqali tez, keshsiz
        // "304 o'zgarmagan" javobi kifoya), aks holda foydalanuvchi eski JS'ni
        // keshdan olib, yangi funksiyalarni ko'ra olmay qoladi.
        if (/\.(js|css|html)$/.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache');
        }
    }
}));
app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(ROOT, 'login.html'));
});

// Catch-all: faqat .html fayllar, path traversal himoyasi
app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API topilmadi' });
    }
    // /.. yoki boshqa traversal urinishlarni bloklash
    const safePath = req.path.replace(/\.\./g, '').replace(/\/+/g, '/');
    const file = path.join(ROOT, safePath.endsWith('.html') ? safePath : safePath + '.html');
    // ROOT dan tashqariga chiqishga ruxsat bermaslik
    if (!file.startsWith(ROOT)) return res.status(403).send('Ruxsat yo\'q');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(file, err => {
        if (err) res.status(404).send('Sahifa topilmadi');
    });
});

app.use((err, req, res, next) => {
    if (err.message?.startsWith('CORS:')) {
        return res.status(403).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Server xatoligi' });
});

// ── Start ─────────────────────────────────────────────────────────────────────

const { init } = require('./db');

// Ishga tushishda default secretlar haqida ogohlantirish
if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'myhomework-dev-secret-change-in-production') {
    console.warn('[XAVFSIZLIK] JWT_SECRET .env da o\'rnatilmagan! Ishlab chiqarish uchun o\'zgartiring.');
}
if (!process.env.LEADS_WEBHOOK_SECRET || process.env.LEADS_WEBHOOK_SECRET === 'myhomework-leads-dev-secret') {
    console.warn('[XAVFSIZLIK] LEADS_WEBHOOK_SECRET .env da o\'rnatilmagan!');
}

const { initHrSchema } = require('./services/hrCandidates');

init().then(async () => {
    // HR Vakansiya jadvallari (18-vazifa) — o'z sxemasini o'zi yaratadi,
    // db.js ga tegilmagan. Xato bo'lsa ham server ko'tariladi: qolgan
    // bo'limlar HR bo'limi tufayli to'xtab qolmasligi kerak.
    await initHrSchema().catch(err =>
        console.error('[hr] Jadval yaratilmadi:', err.message));
    await require('./services/academicHub').initSchema(crmDb.pool).catch(err =>
        console.error('[academic] Jadval yaratilmadi:', err.code || err.name));
    await domworkGroups.initSchema(require('./db').pool).catch(err =>
        console.error('[domwork-groups] Jadval yaratilmadi:', err.code || err.name));
    // Bot is opt-in. Missing credentials/Redis never starts polling or changes Telegram webhooks.
    await require('./services/domworkBot/store').initSchema(crmDb.pool).catch(err =>
        console.error('[domwork-bot] Jadval yaratilmadi:', err.code || err.name));
    // Akademik bo'lim: qo'shimcha jadvallar + soatlik holat yangilash (muzlatish boshlanishi/tugashi,
    // rejalashtirilgan ustoz almashinuvi, muddati o'tgan sinov ushlab turishlari).
    await require('./services/school/schema').initSchema(crmDb.pool).then(async () => {
        // 29-okt: yordamchi ustoz — alohida lavozim. Bir martalik ko'chirish (Mohinur A. → Ayubxon A.), qayta ishga tushsa hech narsa qilmaydi.
        await require('./services/school/assistantSeparation').migrate(crmDb.pool)
            .catch(err => console.error('[yordamchi-alohida] migratsiya xatosi:', err.code || err.message));
        // 30-okt: qolgan barcha asosiy ustozlardagi yordamchi o'quvchilar ham Ayubxonga (bir marta, audit bilan).
        await require('./services/school/assistantSeparation').migrateAll(crmDb.pool)
            .catch(err => console.error('[yordamchi-hammasi] migratsiya xatosi:', err.code || err.message));
        // Eski Davomat ekranida Se·Pa·Sh o'quvchilarga Du·Ch·Ju sanalariga qo'yilgan "Keldi"lar — o'quvchining o'z dars kunlariga
        // (bir marta, audit bilan; yakuniy/to'langan oylarga tegilmaydi). Qayta ishga tushsa hech narsa qilmaydi.
        await require('./services/school/legacyAttendance').migrate(crmDb.pool)
            .catch(err => console.error('[eski-davomat] migratsiya xatosi:', err.code || err.message));
        const run = () => crmDb.tx(c => require('./services/school/studentOps').applyDue(c), { id: 'system' })
            .catch(err => console.error('[school] holat yangilash xatosi:', err.code || err.message));
        setInterval(run, 60 * 60 * 1000).unref();
        setTimeout(run, 90 * 1000).unref();
    }).catch(err => console.error('[school] Jadval yaratilmadi:', err.code || err.message));
    // Akademik rahbar: muammo kartalari va qoplash tekshiruvi ustunlari (school_makeups dan keyin).
    await require('./services/academicHead').initSchema(crmDb.pool).then(() => {
        // Muddati o'tgan muammolar: kuniga bir marta (09:00 dan keyin) eslatma hisobi — har 30 daqiqada tekshiriladi, takrorlanmaydi.
        const run = () => crmDb.tx(c => require('./services/academicHead').remindOverdue(c), { id: 'system' })
            .catch(err => console.error('[akademik] eslatma xatosi:', err.code || err.message));
        setInterval(run, 30 * 60 * 1000).unref();
        setTimeout(run, 2 * 60 * 1000).unref();
    }).catch(err => console.error('[akademik] Jadval yaratilmadi:', err.code || err.message));
    await require('./services/staffSettings').initSchema(crmDb.pool).catch(err =>
        console.error('[staff] Jadval yaratilmadi:', err.code || err.message));
    // Jonli ofis: e'lon va personaj jadvallari + kun yakuni (19:00 dan keyin Domwork "sotuv" guruhiga bir marta).
    await require('./services/office').initSchema(crmDb.pool).then(() => {
        const run = () => require('./services/office').daySummaryTick(crmDb.pool).catch(err => console.error('[office] kun yakuni xatosi:', err.code || err.message));
        setInterval(run, 10 * 60 * 1000).unref();
        setTimeout(run, 3 * 60 * 1000).unref();
    }).catch(err => console.error('[office] Jadval yaratilmadi:', err.code || err.message));
    // Platformadagi faollik: jadvallar + har 10 daqiqada kun yakuni (23:00 dan, @Domworkuz_bot) tekshiruvi.
    await require('./services/staffActivity').initSchema(crmDb.pool).then(() => {
        const run = () => require('./services/staffActivity').tick(crmDb.pool).catch(err => console.error('[faollik] tekshiruv xatosi:', err.code || err.message));
        setInterval(run, 10 * 60 * 1000).unref();
        setTimeout(run, 4 * 60 * 1000).unref();
    }).catch(err => console.error('[faollik] Jadval yaratilmadi:', err.code || err.message));
    // Avatarsiz xodimlarga jinsiga mos 3D personaj (yangi qo'shilganlarga ham — har 10 daqiqada).
    {
        const run = () => require('./services/staffAvatars').assignMissing(crmDb.pool)
            .catch(err => console.error('[avatars] avtomatik avatar xatosi:', err.code || err.message));
        setTimeout(run, 30 * 1000).unref();
        setInterval(run, 10 * 60 * 1000).unref();
    }
    // Xodimlar davomati: jadvallar + har 5 daqiqalik tekshiruv ("kelmadi" xabari, eski rasmlarni tozalash).
    // Xato bo'lsa ham server ko'tariladi — boshqa bo'limlar shu sabab to'xtamasligi kerak.
    const staffAttendance = require('./services/staffAttendance');
    await staffAttendance.initSchema(crmDb.pool).then(() => {
        const run = () => staffAttendance.tick(crmDb.pool).catch(err => console.error('[staff-attendance] tekshiruv xatosi:', err.message));
        setInterval(run, 5 * 60 * 1000).unref();
        setTimeout(run, 60 * 1000).unref();
    }).catch(err => console.error('[staff-attendance] Jadval yaratilmadi:', err.code || err.message));
    // Jarimalar: davomat kun natijalaridan avtomatik (har 5 daqiqa), takrorlanmaydi.
    const fines = require('./services/fines');
    await fines.initSchema(crmDb.pool).then(() => {
        const run = () => fines.tick(crmDb.pool).catch(err => console.error('[fines] tekshiruv xatosi:', err.message));
        setInterval(run, 5 * 60 * 1000).unref();
        setTimeout(run, 90 * 1000).unref();
    }).catch(err => console.error('[fines] Jadval yaratilmadi:', err.code || err.message));
    // "Domwork Team" Android ilovasiga push (FCM): har daqiqada yangi xodim xabarlari telefonga.
    // FCM_SERVICE_ACCOUNT env bo'lmasa — jadval yaratiladi, yuborish o'tkazib yuboriladi.
    const staffPush = require('./services/staffPush');
    await staffPush.initSchema(crmDb.pool).then(() => {
        const fcm = require('./services/fcm');
        console.log('[push] FCM:', fcm.configured() ? `ulangan (${fcm.status().project})` : 'sozlanmagan — FCM_SERVICE_ACCOUNT env kerak');
        const run = () => staffPush.tick(crmDb.pool).catch(err => console.error('[push] tekshiruv xatosi:', err.code || err.message));
        setInterval(run, 60 * 1000).unref();
        setTimeout(run, 45 * 1000).unref();
    }).catch(err => console.error('[push] Jadval yaratilmadi:', err.code || err.message));
    void domworkBot.start();
    // Qo'ng'iroq AI tahlili: qayta ishga tushganda chala qolgan tahlillar navbatga qaytadi.
    setTimeout(() => require('./routes/callAi').getCallAi().resume().catch(err => console.error('[callAi] resume:', err.message)), 30 * 1000).unref();
    // Rivojlanish rejalari va haftalik AI hisobot: har dushanba 09:00 dan keyin (server/services/callPlans.js)
    require('./routes/callAi').startWeekly();
    // Kunlik avtomatik SMS'lar: "Keyin sotib olmoqchi" sanasi, qarz eslatmalari (server/services/leadStageSms.js)
    require('./services/leadStageSms').startDaily();
    // SMS xarajati → Moliya: har kuni o'tgan kun uchun Eskiz balansidan yechilgan summa (server/services/eskizFinance.js)
    require('./services/eskizFinance').start(crmDb.pool);
    // AI qo'ng'iroq tahlili xarajati → Moliya: har kuni o'tgan kun uchun Gemini/Claude narxi (server/services/aiCostFinance.js)
    require('./services/aiCostFinance').start(crmDb.pool);
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Myhomework.uz server: port ${PORT}`);
    });
}).catch(err => {
    console.error('Server ishga tushmadi:', err.message);
    process.exit(1);
});
