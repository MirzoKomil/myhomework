/**
 * v2 — yangi dizayn ekranlari uchun alohida bo'lim (/student/v2).
 *
 * Haqiqiy o'quvchilar hozircha eski ilovada qoladi; bu bo'lim faqat
 * sinov uchun. Yangi shriftlar faqat shu yerda yuklanadi, shuning uchun
 * eski ilovaning ochilish tezligiga ta'sir qilmaydi.
 */
import {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import {
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { useFonts } from 'expo-font';
import { router, Stack, usePathname, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { installPressFeedback } from '@/services/pressFeedback';
import { primeSfxOnFirstGesture } from '@/services/sfx';
import { primeVoiceOnFirstGesture } from '@/services/voicePraise';

import { DesktopSidebar, hasDesktopPage, isFocusPath } from '@/components/v2/desktop/Shell';
import { useIsDesktop } from '@/components/v2/desktop/useDesktop';
import { WEB_FONT_BASE } from '@/constants/webFonts';
import { colors, fontFiles } from '@/constants/v2/tokens';
import { recordV2Path, v2Back, v2Parent } from '@/services/v2Nav';
import { noteActivity, trackPath } from '@/services/learningTracker';
import { TelegramGate } from '@/components/v2/telegram/TelegramGate';
import { useAuth } from '@/services/studentAuthStore';
import { inTelegram, installTelegram, setTelegramBack, tgShell } from '@/services/telegramApp';
import { telegramPasswordBack, telegramReenter, useTelegramGate } from '@/services/telegramGate';
import { openTodayIfAsked } from '@/components/v2/telegram/openToday';

const nativeFonts = {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
};

// Webda shriftlar /student/fonts/ dan olinadi (eski Onest shriftlari kabi).
const webFonts = Object.fromEntries(
  Object.values(fontFiles).map((name) => [name, `${WEB_FONT_BASE}/${name}.ttf`]),
);

export default function V2Layout() {
  const [fontsLoaded, fontsFailed] = useFonts(Platform.OS === 'web' ? webFonts : nativeFonts);
  // Sekin internetda shriftlar uchun ko'pi bilan 4 soniya kutiladi: keyin ilova tizim shriftida ochiladi, o'z shrifti kelgach almashadi.
  const [fontsLate, setFontsLate] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const id = setTimeout(() => setFontsLate(true), 4000);
    return () => clearTimeout(id);
  }, []);
  const loaded = fontsLoaded || !!fontsFailed || fontsLate;
  const pathname = usePathname();
  const desktop = useIsDesktop();
  // Telegram ichida (@Domworkuz_bot): avval parolsiz kirish, keyin ilova (services/telegramGate.ts).
  const gate = useTelegramGate();
  const { token } = useAuth();
  const gateOpen = gate.s === 'off' || (gate.s === 'ok' && !!token);
  const lastPath = useRef('');
  const returnTo = useRef('');
  useEffect(() => {
    if (gateOpen) lastPath.current = pathname;
  }, [gateOpen, pathname]);
  useEffect(() => {
    // Ilova ochiq turganda sessiya tugadi: jim qayta kiriladi va o'quvchi turgan sahifasiga qaytadi.
    if (gate.s === 'ok' && !token) { returnTo.current = lastPath.current; telegramReenter(); }
    if (gate.s === 'signedout') returnTo.current = '';
  }, [gate.s, token]);
  useEffect(() => {
    if (!inTelegram() || !gateOpen || !loaded) return;
    openTodayIfAsked();
    const id = setTimeout(() => {
      tgShell()?.done?.();
      const path = returnTo.current;
      returnTo.current = '';
      if (path && path !== '/v2') router.replace(path as Href);
    }, 60);
    return () => clearTimeout(id);
  }, [gateOpen, loaded]);
  useEffect(() => {
    if (!inTelegram()) return;
    if (gate.s === 'password') { setTelegramBack(telegramPasswordBack); return; }
    const parent = gateOpen ? v2Parent(pathname) : null;
    setTelegramBack(parent ? () => v2Back(parent) : null);
  }, [gate.s, gateOpen, pathname]);
  // "‹" tugmalari eski ilovaga chiqib ketmasligi uchun v2 tarixini yozamiz.
  useEffect(() => {
    recordV2Path(pathname);
    // Ustoz kabineti uchun: qaysi dars/bo'limda qancha vaqt (learningTracker).
    trackPath(pathname);
  }, [pathname]);
  // Safari/iOS: ovoz effektlari bosishlar ichida "ochiladi" (audioUnlock.ts); tugmalarga bosish effekti.
  useEffect(() => {
    installTelegram();
    installPressFeedback();
    primeSfxOnFirstGesture();
    primeVoiceOnFirstGesture();
  }, []);

  if (!loaded) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.cobalt} accessibilityLabel="Yuklanmoqda" />
      </View>
    );
  }

  if (!gateOpen) return <TelegramGate state={gate.s === 'ok' ? { s: 'auth' } : gate} />;

  // Kompyuterda: chap menyu bir marta chiziladi, ekranlar o'ng tomonda almashadi.
  // Fokus ekranlar (dars qadamlari, o'yinlar, login) — menyusiz, to'liq oyna.
  // Daraxt tuzilishi o'zgarmasligi shart (aks holda Stack qayta yaratilib,
  // navigatsiya tarixi yo'qoladi) — shuning uchun menyu faqat qo'shiladi/olinadi.
  const sidebar = desktop && !isFocusPath(pathname) && hasDesktopPage(pathname);
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }} onTouchStart={noteActivity}>
      {sidebar && <DesktopSidebar />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
          {/* Birinchi turishi shart: Telegram'da qayta kirilganda Stack yangidan chiziladi va birinchi sahifasidan ochiladi. */}
          <Stack.Screen name="index" />
          {/* Seriya oynasi — ochilgan sahifa ustida (orqada bosh sahifa ko'rinadi, bo'sh kulrang fon emas). */}
          <Stack.Screen name="streak" options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }} />
        </Stack>
      </View>
    </View>
  );
}
