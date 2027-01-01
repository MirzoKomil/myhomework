/**
 * Telegram ichidagi kirish ekranlari (dizayn: CRM kanvasi, "Telegram ilova · Telefon" —
 * TMA_ochilish, TMA_ulash, TMA_kirish, TMA_yopiq). Holatlar — services/telegramGate.ts.
 */
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { V2LoginMobile } from '@/app/v2/login';
import { supportUrl } from '@/components/v2/home/shared';
import { colors, fonts } from '@/constants/v2/tokens';
import { closeTelegramApp, tgShell } from '@/services/telegramApp';
import {
  telegramEnter,
  telegramPassword,
  telegramPasswordBack,
  telegramPasswordDone,
  telegramShareContact,
  type GateState,
} from '@/services/telegramGate';

const DOMIK = { uri: '/student/domik-icon-192.png' };

const stroke = (color: string, w: number) => ({ fill: 'none', stroke: color, strokeWidth: w, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const });
const hidden = { accessible: false, importantForAccessibility: 'no-hide-descendants' as const };
const PhoneIcon = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" {...hidden}><Rect x="7" y="2.5" width="10" height="19" rx="2.5" {...stroke('#FFFFFF', 2.2)} /><Path d="M11 18.5h2" {...stroke('#FFFFFF', 2.2)} /></Svg>
);
const KeyIcon = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" {...hidden}><Circle cx="8" cy="15" r="4" {...stroke(colors.ink, 2)} /><Path d="M11 12l8-8M16 7l3 3" {...stroke(colors.ink, 2)} /></Svg>
);
const LockIcon = () => (
  <Svg width={48} height={48} viewBox="0 0 24 24" {...hidden}><Rect x="5" y="11" width="14" height="9" rx="2.5" {...stroke(colors.cobalt, 2)} /><Path d="M8 11V8a4 4 0 0 1 8 0v3" {...stroke(colors.cobalt, 2)} /></Svg>
);
const ChatIcon = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" {...hidden}><Path d="M4 5h16v11H9l-5 4z" {...stroke('#FFFFFF', 2.2)} /></Svg>
);

function Btn({ label, icon, kind = 'primary', busy, onPress }: { label: string; icon?: ReactNode; kind?: 'primary' | 'secondary'; busy?: boolean; onPress: () => void }) {
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy, disabled: !!busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [st.btn, primary ? st.primary : st.secondary, pressed && (primary ? { backgroundColor: colors.cobaltPressed } : { opacity: 0.8 })]}
    >
      {busy ? <ActivityIndicator color={primary ? '#FFFFFF' : colors.cobalt} /> : icon}
      <Text style={[st.btnText, { color: primary ? '#FFFFFF' : colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

function Page({ art, title, text, note, children }: { art: ReactNode; title: string; text: string; note?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={st.screen} contentContainerStyle={[st.page, { paddingBottom: Math.max(26, insets.bottom + 12) }]}>
      <View style={st.column}>
        {art}
        <Text style={st.title} accessibilityRole="header">{title}</Text>
        <Text style={st.text}>{text}</Text>
        {!!note && (
          <View style={st.note}>
            <Text style={st.noteText} accessibilityLiveRegion="polite" accessibilityRole="alert">{note}</Text>
          </View>
        )}
        <View style={{ flex: 1, minHeight: 28 }} />
        <View style={st.actions}>{children}</View>
      </View>
    </ScrollView>
  );
}
const Domik = () => <Image source={DOMIK} style={st.domik} accessibilityLabel="Domik" />;
const manager = () => { void Linking.openURL(supportUrl('russian')); };

export function TelegramGate({ state }: { state: GateState }) {
  const shown = state.s !== 'auth';
  // Server qo'shgan ochilish ekrani shu ekranlardan biri chizilgach yopiladi.
  useEffect(() => {
    if (!shown) return;
    const id = requestAnimationFrame(() => tgShell()?.done?.());
    return () => cancelAnimationFrame(id);
  }, [shown]);

  switch (state.s) {
    case 'unlinked':
      if (state.staff) {
        return (
          <Page art={<Domik />} title="Bu xodim hisobi" text="Telegramingiz CRM xodimiga ulangan. Oʻquvchi ilovasini koʻrish uchun oʻquvchining login va parolini kiriting." note={state.message}>
            <Btn label="Login va parol bilan kirish" onPress={telegramPassword} />
          </Page>
        );
      }
      return (
        <Page art={<Domik />} title="Sizni tanib olaylik" text="Kursga yozilgan telefon raqamingizni yuboring. Bu bir marta soʻraladi." note={state.message}>
          <Btn label={state.busy ? 'Tekshirilmoqda…' : 'Raqamimni yuborish'} icon={<PhoneIcon />} busy={state.busy} onPress={() => void telegramShareContact()} />
          <Btn kind="secondary" label="Login va parol bilan kirish" icon={<KeyIcon />} onPress={telegramPassword} />
          {state.lead ? (
            <Pressable accessibilityRole="link" onPress={() => { window.location.href = '/miniapp/'; }} style={st.link}>
              <Text style={st.linkText}>Hali oʻquvchi emasman — namuna darsni ochish</Text>
            </Pressable>
          ) : !!state.message && (
            <Pressable accessibilityRole="link" onPress={manager} style={st.link}>
              <Text style={st.linkText}>Menejerga yozish</Text>
            </Pressable>
          )}
        </Page>
      );
    case 'password':
      return <V2LoginMobile onDone={() => void telegramPasswordDone()} onBack={telegramPasswordBack} />;
    case 'closed':
      return (
        <Page art={<View style={st.lock}><LockIcon /></View>} title="Kursingiz yakunlangan" text="Davom ettirish uchun menejeringiz bilan bogʻlaning.">
          <Btn label="Menejerga yozish" icon={<ChatIcon />} onPress={manager} />
        </Page>
      );
    case 'signedout':
      return (
        <Page art={<Domik />} title="Hisobdan chiqdingiz" text="Natijalaringiz saqlangan. Qaytib kirish uchun parol kerak emas.">
          <Btn label="Qayta kirish" onPress={() => void telegramEnter()} />
          <Btn kind="secondary" label="Boshqa hisob bilan kirish" icon={<KeyIcon />} onPress={telegramPassword} />
        </Page>
      );
    case 'error':
      return (
        <Page art={<Domik />} title="Ilova ochilmadi" text={state.message ?? 'Qayta urinib koʻring.'}>
          <Btn label="Qayta urinish" onPress={() => void telegramEnter()} />
          <Btn kind="secondary" label="Yopish" onPress={() => void closeTelegramApp()} />
        </Page>
      );
    default:
      return (
        <View style={st.splash} accessibilityState={{ busy: true }}>
          <Image source={DOMIK} style={st.splashIcon} accessibilityLabel="Domik" />
          <Text style={st.splashTitle}>Xush kelibsiz</Text>
          <Text style={st.splashText}>Darslaringiz ochilmoqda</Text>
          <ActivityIndicator color="#FFFFFF" style={{ marginTop: 10 }} />
        </View>
      );
  }
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  page: { flexGrow: 1, paddingTop: 56, paddingHorizontal: 20 },
  column: { flex: 1, width: '100%', maxWidth: 440, alignSelf: 'center', alignItems: 'center' },
  domik: { width: 104, height: 104, borderRadius: 28 },
  lock: { width: 104, height: 104, borderRadius: 28, backgroundColor: '#DFE6FF', alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 24, fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 25, lineHeight: 30, textAlign: 'center', color: colors.ink },
  text: { marginTop: 10, fontFamily: fonts.body, fontWeight: 'normal', fontSize: 16, lineHeight: 24, textAlign: 'center', color: '#3D4A5E' },
  note: { marginTop: 18, alignSelf: 'stretch', backgroundColor: colors.coinSoft, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  noteText: { fontFamily: fonts.bodyBold, fontWeight: 'normal', fontSize: 14, lineHeight: 20, textAlign: 'center', color: '#5C4000' },
  actions: { alignSelf: 'stretch', gap: 10 },
  btn: { minHeight: 54, borderRadius: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  primary: { backgroundColor: colors.cobalt },
  secondary: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#D5DBE8' },
  btnText: { fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 16 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 14, color: colors.cobalt, textAlign: 'center' },
  splash: { flex: 1, backgroundColor: colors.cobalt, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 },
  splashIcon: { width: 112, height: 112, borderRadius: 30 },
  splashTitle: { fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 26, color: '#FFFFFF' },
  splashText: { fontFamily: fonts.bodyBold, fontWeight: 'normal', fontSize: 16, color: '#FFFFFF' },
});
