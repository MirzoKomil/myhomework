'use strict';
// O'quvchi ilovasi sahifasi (student/v2) uchun Telegram qobig'i.
//  • headers(res) — Telegram skriptiga va Telegram Web (iframe) ichida ochilishga ruxsat (faqat shu sahifalar uchun);
//  • inject(html) — bot tugmasidan ochilganda (?tg=1) ilova yuklanguncha ko'rinadigan ochilish ekrani va erta kirish so'rovi.
// Ilova (student-app/services/telegramApp.ts) bu qobiqsiz ham ishlaydi: u faqat ochilishni tezlashtiradi.
const SCRIPT = 'https://telegram.org/js/telegram-web-app.js';

function headers(res) {
    const csp = String(res.getHeader('Content-Security-Policy') || '');
    if (!csp) return;
    res.removeHeader('X-Frame-Options'); // o'rnini frame-ancestors bosadi: o'z saytimiz va Telegram'dan boshqasi baribir ocholmaydi
    res.setHeader('Content-Security-Policy', csp
        .replace(/script-src 'self'/, `script-src 'self' https://telegram.org`)
        .replace(/frame-ancestors [^;]*/, `frame-ancestors 'self' https://web.telegram.org https://*.telegram.org`));
}

const STYLE = `<style id="tg-splash-css">
@font-face{font-family:'TgSplash';src:url('/student/fonts/Manrope_800ExtraBold.ttf') format('truetype');font-display:optional}
#tg-splash{position:fixed;inset:0;z-index:99999;background:#2F5BFF;color:#fff;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:24px;box-sizing:border-box;font-family:'TgSplash','Manrope_800ExtraBold',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;transition:opacity .25s ease}
.tg-app #tg-splash{display:flex}
#tg-splash.out{opacity:0;pointer-events:none}
#tg-splash img{width:112px;height:112px;border-radius:30px;display:block}
#tg-splash b{font-size:26px;line-height:1.2;font-weight:800}
#tg-splash span{font-size:16px;font-weight:600;opacity:.95}
#tg-splash i{width:140px;height:6px;border-radius:3px;background:#1E3FC4;overflow:hidden;margin-top:10px;display:block}
#tg-splash i:before{content:'';display:block;height:100%;width:100%;border-radius:3px;background:#fff;transform-origin:left;animation:tgload 9s cubic-bezier(.1,.7,.2,1) forwards}
#tg-splash button{display:none;min-height:50px;padding:0 24px;border:0;border-radius:16px;background:#fff;color:#0A0F1E;font:inherit;font-size:16px;cursor:pointer}
#tg-splash.stuck i{display:none}
#tg-splash.stuck button{display:block}
@keyframes tgload{from{transform:scaleX(.06)}to{transform:scaleX(.94)}}
@media (prefers-reduced-motion:reduce){#tg-splash i:before{animation:none;transform:scaleX(.6)}}
</style>`;

// Brauzerda bajariladigan qism. ES5: eski Telegram WebView'larda ham ishlashi kerak.
function boot() {
    /* global window, document, location, sessionStorage, localStorage, fetch, URLSearchParams */
    var params = null;
    try { params = new URLSearchParams(location.hash.replace(/^#/, '')); } catch (e) { return; }
    var initData = params.get('tgWebAppData') || '', version = params.get('tgWebAppVersion') || '';
    if (!initData && !version) return; // oddiy brauzer
    document.documentElement.className += ' tg-app';
    var launch = { initData: initData, version: version, platform: params.get('tgWebAppPlatform') || '' };
    try { sessionStorage.setItem('mh_tg_launch', JSON.stringify(launch)); } catch (e) { /* ixtiyoriy */ }
    function post(type, data) {
        var body = data || {};
        try {
            if (window.TelegramWebviewProxy) window.TelegramWebviewProxy.postEvent(type, JSON.stringify(body));
            else if (window.external && 'notify' in window.external) window.external.notify(JSON.stringify({ eventType: type, eventData: body }));
            else if (window.parent !== window) window.parent.postMessage(JSON.stringify({ eventType: type, eventData: body }), '*');
        } catch (e) { /* eski Telegram */ }
    }
    post('web_app_ready'); post('web_app_expand');
    var userId = '', name = '';
    try { userId = String(JSON.parse(new URLSearchParams(initData).get('user')).id || ''); } catch (e) { /* imzosiz ochilgan */ }
    var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
    var own = !!userId && get('mh_tg_owner') === userId;
    try { if (own) name = String(JSON.parse(get('mh_student_info')).name || '').trim().split(/\s+/)[0]; } catch (e) { /* birinchi kirish */ }
    window.__mhTg = { launch: launch, early: null, name: function (v) { var b = document.getElementById('tg-splash-name'); if (b && v) b.textContent = ', ' + v; },
        done: function () { var s = document.getElementById('tg-splash'); finished = true; if (!s || s.className === 'out') return; s.className = 'out'; setTimeout(function () { s.style.display = 'none'; }, 300); } };
    window.__mhTg.first = name;
    // Internet sekin yoki uzilgan: ekran "ochilmoqda" bo'lib qotib qolmaydi — sababi aytiladi va qayta yuklash tugmasi chiqadi.
    var finished = false;
    function say(text, stuck) {
        var s = document.getElementById('tg-splash'), t = document.getElementById('tg-splash-text');
        if (finished || !s || !t) return;
        t.textContent = text;
        if (stuck) s.className = 'stuck';
    }
    setTimeout(function () { say('Internet sekin, yana biroz kuting'); }, 12000);
    setTimeout(function () { say('Ilova yuklanmadi. Internetni tekshirib, qayta urining.', true); }, 40000);
    window.addEventListener('error', function (e) {
        var t = e.target;
        if (t && t.tagName === 'SCRIPT' && /\/student\//.test(t.src || '')) say('Ilova yuklanmadi. Internetni tekshirib, qayta urining.', true);
    }, true);
    // Kirish so'rovi ilova kodi yuklanishini kutmasdan ketadi. O'zi "Chiqish"ni bosgan bo'lsa — avtomatik kirilmaydi.
    if (!initData || get('mh_tg_out') === userId) return;
    var headers = { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData }, token = own ? get('mh_student_token') : '';
    if (token) headers.Authorization = 'Bearer ' + token;
    window.__mhTg.early = fetch('/api/student-app/telegram', { method: 'POST', headers: headers, body: JSON.stringify({ manual: own && get('mh_tg_manual') === '1' }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (body) { return { status: r.status, body: body }; }); })
        .catch(function () { return { status: 0, body: {} }; });
}

function inject(html) {
    const head = `${STYLE}<script>(${boot.toString()})();</script><script async src="${SCRIPT}"></script>`;
    const splash = `<section id="tg-splash" aria-live="polite"><img src="/student/domik-icon-192.png" alt=""><b>Xush kelibsiz<span id="tg-splash-name" style="font-size:inherit;font-weight:inherit;opacity:1"></span></b><span id="tg-splash-text">Darslaringiz ochilmoqda</span><i aria-hidden="true"></i><button type="button" onclick="location.reload()">Qayta urinish</button></section>`
        + `<script>(function(){var t=window.__mhTg;if(!t)return;t.name(t.first);if(t.early)t.early.then(function(r){var s=r.body&&r.body.student;if(s&&s.name)t.name(String(s.name).trim().split(/\\s+/)[0]);});})();</script>`;
    return html.replace('</head>', () => head + '</head>').replace(/<\/body>(?![\s\S]*<\/body>)/, () => splash + '</body>');
}
module.exports = { headers, inject, boot, SCRIPT };
