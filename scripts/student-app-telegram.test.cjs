'use strict';
// O'quvchi ilovasi Telegram ichida (@Domworkuz_bot): sahifa qobig'i va "hozirgi dars" qoidasi. Baza kerak emas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../student-app/node_modules/typescript');
const shell = require('../server/services/telegramShell');
const lessonNow = require('../server/services/studentLessonNow');
const root = path.join(__dirname, '..');

const compiled = new Map();
function loadTs(relativePath, mocks = {}, globals = {}) {
    if (!compiled.has(relativePath)) {
        compiled.set(relativePath, ts.transpileModule(fs.readFileSync(path.join(root, relativePath), 'utf8'),
            { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText);
    }
    const exports = {};
    vm.runInNewContext(compiled.get(relativePath), { exports, console, URLSearchParams, setTimeout, ...globals,
        require: id => { if (!(id in mocks)) throw new Error(`Unexpected dependency: ${id}`); return mocks[id]; } });
    return exports;
}

test('current lesson on the server is the same lesson the app shows', async () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const lessons = Array.from({ length: 74 }, (_, i) => ({ id: 'l' + (i + 1), courseId: 'c', name: (i + 1) + '-dars' }));
    for (let n = 0; n < 250; n++) {
        const reach = Math.floor(rnd() * 75), contents = {}, progress = {}, attended = new Set();
        const list = lessons.map(l => (rnd() < 0.04 ? { ...l, lock: { enabled: true, requiredPercent: 20 + Math.floor(rnd() * 70) } } : l));
        list.forEach((l, i) => {
            const parts = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, k) => ({ id: 'p' + k, kind: 'matching', title: 'Mashq' }));
            if (rnd() < 0.3) parts.push({ id: 'x', kind: 'pronunciation', title: 'Talaffuz mashqi' });
            contents[l.id] = { videoUrl: rnd() < 0.9 ? 'https://youtu.be/a' : '', vocabulary: [{ id: 'v' }], homeworkParts: parts };
            if (rnd() < 0.6) attended.add(l.id);
            if (i < reach ? rnd() < 0.95 : rnd() < 0.05) {
                progress[l.id] = { videoWatch: rnd() < 0.8, slidesWatch: rnd() < 0.8, vocabList: rnd() < 0.8, vocabPractice: rnd() < 0.7,
                    homeworkParts: Object.fromEntries(parts.filter(p => p.kind === 'matching' && rnd() < 0.7).map(p => [p.id, true])) };
            }
        });
        const store = loadTs('student-app/services/lessonProgressStore.ts', {
            '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async k => (k === 'mh_lesson_progress' ? JSON.stringify(progress) : null), setItem: async () => {} } },
            'react-native': { Platform: { OS: 'web' } }, react: {},
            '@/services/studentAuthStore': { getStudent: () => null, getToken: () => null, ready: async () => {} } });
        await store.loadLessonProgress();
        const app = loadTs('student-app/data/lessonContent.ts', {
            '@expo/vector-icons': {}, '@/data/bookStories': { BOOK_STORIES: [] }, '@/services/contentApi': {}, '@/services/bookProgressStore': {},
            '@/services/lessonContentPolicy': loadTs('student-app/services/lessonContentPolicy.ts'), '@/services/lessonProgressStore': store,
            '@/services/videolessLessons': { isVideoless: id => !contents[id]?.videoUrl } });
        const locks = app.computeLessonLocks(list.map(l => ({ ...l, attendanceTaken: attended.has(l.id) })), contents, 'russian');
        const expected = Math.max(0, locks.filter(x => !x.locked).length - 1); // currentLesson.ts currentLessonIndex
        const now = lessonNow.current({ mc: { courses: [{ id: 'c', lang: 'russian' }], lessons: list, lessonContents: contents }, progress: { s: progress }, attended: { s: attended } },
            { id: 's', subject: 'russian', extra_data: {} });
        assert.equal(now.number, expected + 1, `holat ${n}`);
        assert.equal(now.percent, locks[expected].percent, `holat ${n}: foiz`);
    }
    // Ilovadagi "joriy dars" formulasi o'zgarsa — serverdagi ham ko'rib chiqilsin.
    assert.match(fs.readFileSync(path.join(root, 'student-app/components/v2/home/currentLesson.ts'), 'utf8'), /if \(!lock\[lessons\[i\]\.id\]\) unlocked\+\+;\s*last = Math\.max\(0, unlocked - 1\);/);
});

test('page headers: only Telegram is added, everything else stays closed', () => {
    const h = { 'Content-Security-Policy': "default-src 'self';script-src 'self' 'unsafe-inline';frame-ancestors 'self';object-src 'none'", 'X-Frame-Options': 'SAMEORIGIN' };
    const res = { getHeader: k => h[k], setHeader: (k, v) => { h[k] = v; }, removeHeader: k => { delete h[k]; } };
    shell.headers(res);
    assert.equal(h['Content-Security-Policy'], "default-src 'self';script-src 'self' https://telegram.org 'unsafe-inline';frame-ancestors 'self' https://web.telegram.org https://*.telegram.org;object-src 'none'");
    assert.equal(h['X-Frame-Options'], undefined);
    const none = { getHeader: () => undefined, setHeader: () => assert.fail(), removeHeader: () => assert.fail() };
    shell.headers(none); // CSP yo'q bo'lsa (masalan mahalliy) — hech narsa o'zgarmaydi
});

test('the built page really has the places the shell needs', () => {
    const html = fs.readFileSync(path.join(root, 'student-app/dist/v2/index.html'), 'utf8'), out = shell.inject(html);
    assert.equal(out.split('id="tg-splash"').length, 2);
    assert.ok(out.indexOf('mh_tg_launch') < out.indexOf('</head>') && out.indexOf('id="tg-splash"') > out.indexOf('<body'));
    assert.ok(out.includes(`<script async src="${shell.SCRIPT}"></script>`));
    const server = fs.readFileSync(path.join(root, 'server/index.js'), 'utf8');
    assert.match(server, /telegramShell/);
});

function boot({ hash = '', local = {}, reply = { state: 'ok', student: { name: 'Dilnoza Karimova' } } } = {}) {
    const calls = [], events = [], timers = [], listeners = {}, session = {};
    const el = id => ({ id, className: '', textContent: '', style: {} });
    const nodes = { 'tg-splash': el('tg-splash'), 'tg-splash-name': el('tg-splash-name'), 'tg-splash-text': el('tg-splash-text') };
    const window = { TelegramWebviewProxy: { postEvent: t => events.push(t) }, addEventListener: (t, f) => { listeners[t] = f; } };
    window.parent = window;
    const document = { documentElement: { className: '' }, getElementById: id => nodes[id] };
    const ctx = { window, document, location: { hash }, URLSearchParams, JSON, String, setTimeout: (f, ms) => timers.push({ f, ms }),
        sessionStorage: { setItem: (k, v) => { session[k] = v; } }, localStorage: { getItem: k => local[k] ?? null },
        fetch: async (url, o) => { calls.push({ url, ...o }); return { status: 200, json: async () => reply }; } };
    vm.runInNewContext(`(${shell.boot.toString()})()`, ctx);
    return { calls, events, timers, listeners, session, nodes, shell: window.__mhTg, root: document.documentElement };
}
const launchHash = id => '#tgWebAppData=' + encodeURIComponent('user=' + encodeURIComponent(JSON.stringify({ id })) + '&auth_date=1&hash=x') + '&tgWebAppVersion=8.0&tgWebAppPlatform=android';

test('an ordinary browser sees no Telegram screen and sends nothing', () => {
    const r = boot({ hash: '#dars' });
    assert.equal(r.root.className, ''); assert.equal(r.shell, undefined); assert.equal(r.calls.length, 0);
});
test('inside Telegram: the screen is shown, the login request leaves before the app is loaded', async () => {
    const r = boot({ hash: launchHash(5) });
    assert.match(r.root.className, /tg-app/); assert.deepEqual(r.events, ['web_app_ready', 'web_app_expand']);
    assert.equal(r.calls.length, 1); assert.equal(r.calls[0].url, '/api/student-app/telegram');
    assert.match(r.calls[0].headers['X-Telegram-Init-Data'], /^user=/); assert.equal(r.calls[0].headers.Authorization, undefined);
    assert.equal((await r.shell.early).body.state, 'ok'); assert.ok(JSON.parse(r.session.mh_tg_launch).initData);
});
test('a saved token is sent only for the same Telegram account; after "Chiqish" nothing is sent', () => {
    const local = { mh_student_token: 'T', mh_tg_owner: '5', mh_student_info: '{"name":"Dilnoza Karimova"}', mh_tg_manual: '1' };
    const same = boot({ hash: launchHash(5), local });
    assert.equal(same.calls[0].headers.Authorization, 'Bearer T'); assert.equal(same.calls[0].body, '{"manual":true}'); assert.equal(same.shell.first, 'Dilnoza');
    const other = boot({ hash: launchHash(6), local });
    assert.equal(other.calls[0].headers.Authorization, undefined); assert.equal(other.calls[0].body, '{"manual":false}'); assert.equal(other.shell.first, '');
    assert.equal(boot({ hash: launchHash(5), local: { ...local, mh_tg_out: '5' } }).calls.length, 0);
});
test('slow or broken internet: the screen says so and offers a retry; a loaded app is never covered again', () => {
    const r = boot({ hash: launchHash(5) }), text = () => r.nodes['tg-splash-text'].textContent, box = r.nodes['tg-splash'];
    r.timers.find(t => t.ms === 12000).f(); assert.match(text(), /sekin/); assert.equal(box.className, '');
    r.listeners.error({ target: { tagName: 'IMG', src: '/student/x.png' } }); assert.equal(box.className, '');
    r.listeners.error({ target: { tagName: 'SCRIPT', src: 'https://myhomework.uz/student/_expo/a.js' } }); assert.equal(box.className, 'stuck'); assert.match(text(), /yuklanmadi/);
    const ok = boot({ hash: launchHash(5) }); ok.shell.done(); assert.equal(ok.nodes['tg-splash'].className, 'out');
    ok.timers.find(t => t.ms === 40000).f(); assert.equal(ok.nodes['tg-splash'].className, 'out');
});
