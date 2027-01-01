/**
 * Telegram ichida parolsiz kirish (server: /api/student-app/telegram).
 *
 *  auth      — kirilmoqda (ko'k ochilish ekrani)
 *  ok        — ilova ochiq
 *  unlinked  — bu Telegram hali o'quvchiga ulanmagan: raqam yoki login bir marta so'raladi
 *  password  — login va parol oynasi
 *  closed    — kurs yopilgan
 *  signedout — o'quvchi o'zi "Chiqish"ni bosgan: avtomatik qayta kirilmaydi
 *  error     — aloqa yo'q yoki Telegram ma'lumoti eskirgan
 *
 * Token va o'quvchi ma'lumoti saytdagi bilan bir joyda (studentAuthStore) — progress umumiy.
 */
import { useEffect, useState } from 'react';

import { fetchMobileContent, invalidateCache } from '@/services/contentApi';
import { loadLessonProgress } from '@/services/lessonProgressStore';
import { clearAuth, getToken, ready, setAuth, type StudentInfo } from '@/services/studentAuthStore';
import { askContact, inTelegram, tgInitData, tgShell, tgUserId } from '@/services/telegramApp';

export type GateState = {
  s: 'off' | 'auth' | 'ok' | 'unlinked' | 'password' | 'closed' | 'signedout' | 'error';
  /** unlinked: xodim Telegrami / hali o'quvchi bo'lmagan lid. */
  staff?: boolean;
  lead?: boolean;
  busy?: boolean;
  message?: string;
};
type Reply = { status: number; body: { state?: string; token?: string; keep?: boolean; student?: StudentInfo; staff?: boolean; lead?: boolean; problem?: string; problemAt?: number; message?: string; error?: string } };

const API = '/api/student-app/telegram';
const OWNER_KEY = 'mh_tg_owner'; // token qaysi Telegram hisobiniki (bitta telefonda ikki Telegram bo'lishi mumkin)
const MANUAL_KEY = 'mh_tg_manual'; // login-parol bilan ataylab tanlangan hisob
const OUT_KEY = 'mh_tg_out'; // "Chiqish" bosilgan
const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => {
  try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* ixtiyoriy */ }
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let state: GateState = { s: inTelegram() ? 'auth' : 'off' };
const listeners = new Set<() => void>();
function set(next: GateState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useTelegramGate(): GateState {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    l();
    start();
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

async function request(): Promise<Reply> {
  await ready();
  const own = read(OWNER_KEY) === tgUserId();
  const token = own ? getToken() : null;
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': tgInitData(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ manual: own && read(MANUAL_KEY) === '1' }),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  } catch {
    return { status: 0, body: {} };
  }
}

/** true — ilova ochildi. */
async function apply({ status, body }: Reply): Promise<boolean> {
  if (status === 200 && body.state === 'ok' && body.student) {
    const token = body.keep ? getToken() : body.token;
    if (!token) { set({ s: 'error', message: 'Kirib boʻlmadi. Qayta urinib koʻring.' }); return false; }
    write(OWNER_KEY, tgUserId());
    write(OUT_KEY, null);
    if (!body.keep) { write(MANUAL_KEY, null); invalidateCache(); }
    await setAuth(token, body.student);
    // Ochilish ekrani yopilganda bosh sahifa tayyor tursin (aloqa sekin bo'lsa ko'pi bilan 2,5 soniya kutiladi).
    await Promise.race([Promise.allSettled([fetchMobileContent(), loadLessonProgress(true)]), wait(2500)]);
    lastOk = Date.now();
    set({ s: 'ok' });
    return true;
  }
  if (status === 200 && body.state === 'closed') { set({ s: 'closed', message: body.message }); return false; }
  if (status === 200 && body.state === 'unlinked') {
    // Boshqa Telegram hisobidan qolgan token shu odamga ko'rinmasin.
    if (getToken()) await clearAuth();
    set({ s: 'unlinked', staff: body.staff, lead: body.lead });
    return false;
  }
  // Ilova kunlab ochiq turib qayta yuklansa Telegram ma'lumoti eskiradi; shu Telegramning o'z tokeni bo'lsa — u bilan davom etadi
  // (yaroqsiz bo'lsa birinchi so'rovda tozalanadi).
  if (status === 401 && getToken() && read(OWNER_KEY) === tgUserId() && !retriedStale) { retriedStale = true; lastOk = Date.now(); set({ s: 'ok' }); return true; }
  if (status === 401) { set({ s: 'error', message: 'Ilovani yoping va botdagi «Darslarim» tugmasidan qayta oching.' }); return false; }
  set({ s: 'error', message: status === 0 ? 'Internet aloqasini tekshirib, qayta urinib koʻring.' : body.error || 'Kirib boʻlmadi. Qayta urinib koʻring.' });
  return false;
}

let started = false;
let lastOk = 0;
let retriedStale = false;
function start() {
  if (started || !inTelegram()) return;
  started = true;
  if (read(OUT_KEY) && read(OUT_KEY) === tgUserId()) { set({ s: 'signedout' }); return; }
  // Sahifa qobig'i so'rovni ilova kodi yuklanishidan oldin yuborgan bo'lsa — javobi shu yerda.
  const early = tgShell()?.early as Promise<Reply> | null | undefined;
  void (async () => { await ready(); await apply(early ? await early : await request()); })();
}

/** Qayta urinish / "Chiqish"dan keyin qaytish / sessiya tugaganda jim qayta kirish. */
export async function telegramEnter(): Promise<void> {
  set({ s: 'auth' });
  await apply(await request());
}
/** Ilova ochiq turib token yo'qolsa (sessiya boshqa joydan tugatilgan) — parolsiz qayta kiradi; aylanib qolmaydi. */
export function telegramReenter(): void {
  if (Date.now() - lastOk < 15000) { set({ s: 'error', message: 'Kirib boʻlmadi. Qayta urinib koʻring.' }); return; }
  void telegramEnter();
}

let shownProblemAt = 0; // ko'rsatilgan javob: qayta bosilganda eskisi yana chiqmasin
/** "Raqamimni yuborish": Telegram raqamni botga yuboradi, bot ulaydi, ilova natijani kutadi. */
export async function telegramShareContact(): Promise<void> {
  const base: GateState = { s: 'unlinked', staff: state.staff, lead: state.lead };
  set({ ...base, busy: true });
  const shared = await askContact();
  if (shared === null) { set({ ...base, message: 'Telegram ilovangiz eski. Login va parol bilan kiring yoki Telegramni yangilang.' }); return; }
  if (!shared) { set({ ...base, message: 'Raqam yuborilmadi. Qayta bosing yoki login va parol bilan kiring.' }); return; }
  for (let i = 0; i < 14; i++) {
    await wait(i < 2 ? 900 : 1500);
    const r = await request();
    if (r.status === 200 && r.body.state !== 'unlinked') { await apply(r); return; }
    const problem = r.body.problem;
    if (problem && r.body.problemAt !== shownProblemAt) {
      shownProblemAt = r.body.problemAt ?? 0;
      set({ ...base, message: problem === 'not-found' || problem === 'not-student'
        ? 'Bu raqam boʻyicha oʻquvchi topilmadi. Kursga boshqa raqam bilan yozilgan boʻlsangiz, login va parol bilan kiring.'
        : problem });
      return;
    }
  }
  set({ ...base, message: 'Bot hali javob bermadi. Birozdan keyin qayta bosing yoki login va parol bilan kiring.' });
}

let beforePassword: GateState = { s: 'unlinked' };
export function telegramPassword(): void {
  beforePassword = { ...state, busy: false };
  set({ s: 'password' });
}
export const telegramPasswordBack = () => set(beforePassword);

/** Login va parol to'g'ri kiritildi (setAuth bo'lgan): Telegramni ulab qo'yamiz — keyingi safar parol so'ralmaydi. */
export async function telegramPasswordDone(): Promise<void> {
  write(OWNER_KEY, tgUserId());
  write(OUT_KEY, null);
  write(MANUAL_KEY, '1');
  lastOk = Date.now();
  set({ s: 'ok' });
  try {
    const r = await fetch(API + '/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': tgInitData(), Authorization: `Bearer ${getToken() ?? ''}` },
      body: '{}',
    });
    if (r.ok) write(MANUAL_KEY, null); // endi Telegramning o'zi shu o'quvchini taniydi
  } catch { /* ulanmasa ham ilova ochiq; keyingi safar yana so'raladi */ }
}

/** "Chiqish" tasdiqlangach. Keyingi ochilishda avtomatik kirilmaydi. */
export async function telegramSignOut(): Promise<void> {
  write(OUT_KEY, tgUserId());
  write(MANUAL_KEY, null);
  set({ s: 'signedout' });
  await clearAuth();
  invalidateCache();
}
