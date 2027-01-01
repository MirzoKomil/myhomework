/**
 * Ilova @Domworkuz_bot ichida (Telegram Mini App) ochilganda Telegram bilan "ko'prik".
 *
 * Shu faylning o'zi hech qanday ekran chizmaydi: Telegram ichidami, Telegram'ning
 * yuqori sarlavhasi, "Orqaga" tugmasi, havolalar va raqam so'rash — shu yerda.
 * Kirish (parolsiz) — services/telegramGate.ts. Oddiy brauzer va APK'da hammasi o'chiq.
 */
import { Linking, Platform } from 'react-native';

export type TgLaunch = { initData: string; version: string; platform: string };

type TgWebApp = {
  initData: string;
  isVersionAtLeast: (v: string) => boolean;
  ready: () => void;
  expand: () => void;
  close: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  setBottomBarColor?: (c: string) => void;
  openLink?: (url: string) => void;
  openTelegramLink?: (url: string) => void;
  requestContact?: (cb: (shared: boolean) => void) => void;
  BackButton?: { show: () => void; hide: () => void; onClick: (cb: () => void) => void; offClick: (cb: () => void) => void };
};
/** Server qo'shgan qobiq (server/services/telegramShell.js): ochilish ekrani va erta ketgan kirish so'rovi. */
type Shell = { launch?: TgLaunch; early?: Promise<{ status: number; body: unknown }> | null; name?: (v: string) => void; done?: () => void };
type TgWindow = Window & { Telegram?: { WebApp?: TgWebApp }; __mhTg?: Shell };

const SCRIPT = 'https://telegram.org/js/telegram-web-app.js';
const LAUNCH_KEY = 'mh_tg_launch';
const isBrowser = Platform.OS === 'web' && typeof window !== 'undefined';
const win = () => window as unknown as TgWindow;

// Telegram ma'lumotni faqat birinchi ochilishda, manzilning '#' qismida beradi; sahifa qayta yuklansa — sessionStorage'dan.
function readLaunch(): TgLaunch | null {
  if (!isBrowser) return null;
  const fromHash = win().__mhTg?.launch;
  if (fromHash) return fromHash;
  try {
    const p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (p.get('tgWebAppData') || p.get('tgWebAppVersion')) {
      const launch = { initData: p.get('tgWebAppData') ?? '', version: p.get('tgWebAppVersion') ?? '', platform: p.get('tgWebAppPlatform') ?? '' };
      try { window.sessionStorage.setItem(LAUNCH_KEY, JSON.stringify(launch)); } catch { /* ixtiyoriy */ }
      return launch;
    }
    const saved = JSON.parse(window.sessionStorage.getItem(LAUNCH_KEY) || 'null') as TgLaunch | null;
    return saved && typeof saved.initData === 'string' ? saved : null;
  } catch {
    return null;
  }
}
const launch = readLaunch();

/** Ilova hozir Telegram ichida ochilganmi. */
export const inTelegram = () => launch !== null;
export const tgInitData = () => launch?.initData ?? '';
/** Telegram foydalanuvchisi ID'si — faqat shu qurilmadagi belgilar uchun (shaxsni server imzo bilan tekshiradi). */
export const tgUserId = (): string => {
  try { return String(JSON.parse(new URLSearchParams(tgInitData()).get('user') ?? 'null')?.id ?? ''); } catch { return ''; }
};

/** CRM ichidagi "O'quvchi ilovasi" ko'rinishi (iframe). Telegram Web ham iframe — u CRM emas, login talab qilinadi. */
export const isCrmEmbed = () => isBrowser && window.self !== window.top && !inTelegram();

/**
 * Ekran tepasidagi bo'sh joy. Telefonda va brauzerda — holat qatori uchun kamida 44;
 * Telegram ichida tepada uning o'z sarlavhasi turadi, shuning uchun kichik oraliq yetadi.
 */
export const topInset = (top: number) => (inTelegram() ? Math.max(top, 8) : Math.max(top, 44));

export const tgShell = (): Shell | undefined => (isBrowser ? win().__mhTg : undefined);

let scriptPromise: Promise<TgWebApp | null> | null = null;
/** Telegram skripti tayyor bo'lgach WebApp (yuklanmasa — null; kirish baribir ishlaydi). */
export function webApp(): Promise<TgWebApp | null> {
  if (!inTelegram()) return Promise.resolve(null);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve) => {
      const get = () => win().Telegram?.WebApp ?? null;
      if (get()) return resolve(get());
      let tag = document.querySelector<HTMLScriptElement>(`script[src^="${SCRIPT}"]`);
      if (!tag) {
        tag = document.createElement('script');
        tag.src = SCRIPT;
        tag.async = true;
        document.head.appendChild(tag);
      }
      const done = () => resolve(get());
      tag.addEventListener('load', done);
      tag.addEventListener('error', done);
      setTimeout(done, 8000);
    });
  }
  return scriptPromise;
}

const isTme = (url: URL) => /(^|\.)(t\.me|telegram\.me|telegram\.dog)$/i.test(url.hostname);

/** Havolalar: t.me — Telegram'ning o'zida, qolganlari — tashqi brauzerda (mini ilova yopilmaydi). */
export async function openFromTelegram(raw: string): Promise<void> {
  const url = new URL(raw, window.location.href);
  const wa = await webApp();
  if (/^https?:$/.test(url.protocol) && wa) {
    if (isTme(url) && wa.openTelegramLink) return wa.openTelegramLink(url.toString());
    if (wa.openLink) return wa.openLink(url.toString());
  }
  if (/^https?:$/.test(url.protocol)) window.open(url.toString(), '_blank', 'noopener');
  else window.location.href = url.toString(); // tel:, mailto:
}

/** Bir marta, ilova ochilganda: to'liq balandlik, ranglar, pastga surib yopilmasin, havolalar. */
let installed = false;
export function installTelegram(): void {
  if (installed || !inTelegram()) return;
  installed = true;
  Linking.openURL = (url: string) => openFromTelegram(url);
  void webApp().then((wa) => {
    if (!wa) return;
    const safe = (fn: () => void) => { try { fn(); } catch { /* eski Telegram versiyasi */ } };
    safe(() => wa.ready());
    safe(() => wa.expand());
    if (wa.isVersionAtLeast('7.7')) safe(() => wa.disableVerticalSwipes?.());
    if (wa.isVersionAtLeast('6.9')) safe(() => wa.setHeaderColor?.('#FFFFFF'));
    if (wa.isVersionAtLeast('6.1')) safe(() => wa.setBackgroundColor?.('#F4F6FA'));
    if (wa.isVersionAtLeast('7.10')) safe(() => wa.setBottomBarColor?.('#FFFFFF'));
  });
}

/** Telegram sarlavhasidagi "Orqaga" (Androidda telefonning orqaga tugmasi ham shu). null — yashirin. */
let onBack: (() => void) | null = null;
let backBound = false;
export function setTelegramBack(handler: (() => void) | null): void {
  onBack = handler;
  void webApp().then((wa) => {
    const button = wa?.isVersionAtLeast('6.1') ? wa.BackButton : undefined;
    if (!button) return;
    if (!backBound) {
      backBound = true;
      button.onClick(() => {
        // Ochiq oyna (popup) bo'lsa — avval o'sha yopiladi (react-native-web Modal Escape bilan yopiladi).
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
          document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
          return;
        }
        onBack?.();
      });
    }
    if (onBack) button.show();
    else button.hide();
  });
}

/** Telegram raqamni o'z oynasida so'raydi va botga yuboradi. false — rad etildi, null — Telegram juda eski. */
export async function askContact(): Promise<boolean | null> {
  const wa = await webApp();
  if (!wa?.requestContact || !wa.isVersionAtLeast('6.9')) return null;
  return new Promise((resolve) => {
    try { wa.requestContact!((ok) => resolve(!!ok)); } catch { resolve(null); }
  });
}

export async function closeTelegramApp(): Promise<void> {
  const wa = await webApp();
  try { wa?.close(); } catch { /* yopib bo'lmadi */ }
}
