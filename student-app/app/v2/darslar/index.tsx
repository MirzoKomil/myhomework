/**
 * v2 Darslar yo'li (dizayn: 07 Path).
 *
 * Ma'lumot eski "Darslar yo'li" (roadmap/[courseId].tsx) bilan bir xil:
 * qulf holati getLessonLockMap'dan, foiz — lessonProgressStore'dan.
 * Ro'yxatda butun kurs (72 dars, oylarga bo'lingan) ko'rsatiladi va joriy darsdan ikki
 * dars oldingi joyga aylantiriladi — dizayndagi ko'rinish shu.
 * Yopiq dars bosilsa — "dars yopiq" oynasi (LessonLocked); ?popup=locked
 * bilan ochilsa, joriy darsdan keyingi birinchi yopiq dars uchun ochiladi.
 */
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { topInset } from '@/services/telegramApp';

import { useHomeworkScores } from '@/components/v2/homework/scoreStore';
import {
  courseMonths,
  EXAM_INTERVAL,
  getAudioTracks,
  getListened,
  hasCyrillic,
  lessonSteps,
  loadCourseData,
  MONTH_SIZE,
  scheduleDates,
  shortDay,
  splitTitle,
  stepsDone,
  whenLabel,
  type CourseData,
  type LessonInfo,
} from '@/components/v2/lessons/data';
import { Check, LockIcon, PencilIcon, PlayIcon } from '@/components/v2/lessons/icons';
import { LessonLockedPopup } from '@/components/v2/popups/LessonLocked';
import { TabBar } from '@/components/v2/TabBar';
import { designImages } from '@/constants/v2/designImages';
import { R } from '@/constants/v2/routes';
import { fonts } from '@/constants/v2/tokens';
import { fetchDemoGrades, fetchDemoSchedule, liveGradeScore, type LiveGradeEntry } from '@/services/contentApi';
import { useLessonCoins } from '@/services/coinsStore';
import { useCachedState } from '@/services/v2Cache';
import { DPath } from '@/components/v2/desktop/lessons/DPath';
import { useIsDesktop } from '@/components/v2/desktop/useDesktop';

// Oylar nomi serverda yo'q — dizayndagi nomlar (1-oy "Tanishuv", 2-oy
// "Kundalik hayot"). 3-oy nomi dizaynda yo'q, shuning uchun faqat raqam.
const MONTH_TITLES: Record<number, string> = { 1: 'Tanishuv', 2: 'Kundalik hayot' };

// Kompyuterda (keng web oyna) — DPath dizayni; telefonda mobil ekran o'zgarishsiz.
export default function PathScreen() {
  return useIsDesktop() ? <DPath /> : <PathScreenMobile />;
}

function PathScreenMobile() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useCachedState<CourseData | null>('darslar.data', null);
  const [error, setError] = useState(false);
  const [grades, setGrades] = useCachedState<LiveGradeEntry[]>('darslar.grades', []);
  const [schedule, setSchedule] = useCachedState<{ startsAt: Date | null; pattern: 'mwf' | 'tts' }>('darslar.schedule', { startsAt: null, pattern: 'mwf' });
  const scrollRef = useRef<ScrollView>(null);
  const scrolled = useRef(false);
  const monthY = useRef<Record<number, number>>({});
  // Ekranda ko'rinib turgan oy (aylantirilganda yangilanadi) — tugmalarda belgilanadi.
  const [viewMonth, setViewMonth] = useState<number | null>(null);
  const scores = useHomeworkScores();
  const { popup } = useLocalSearchParams<{ popup?: string }>();
  const [lockedIdx, setLockedIdx] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = () =>
        loadCourseData()
          .then((d) => !cancelled && setData(d))
          .catch(() => !cancelled && setError(true));
      load();
      fetchDemoGrades().then((g) => !cancelled && setGrades(g.grades)).catch(() => {});
      fetchDemoSchedule()
        .then((s) => !cancelled && setSchedule({ startsAt: s.startsAt ? new Date(s.startsAt) : null, pattern: s.schedulePattern }))
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const lessons = data?.lessons ?? [];
  const active = data ? lessons[data.activeIndex] : undefined;
  const doneCount = lessons.filter((l) => l.completed).length;
  const monthNo = active ? Math.floor(active.index / MONTH_SIZE) + 1 : 1;
  // 26-dek: butun kurs (72 dars, 3 oy) bitta yo'lda — o'tgan oylar darslari ham doim ko'rinadi.
  const months = courseMonths(lessons);
  const examAfter = active ? Math.ceil(active.number / EXAM_INTERVAL) * EXAM_INTERVAL : EXAM_INTERVAL;
  const dates = schedule.startsAt && data ? scheduleDates(schedule.startsAt, schedule.pattern, data.activeIndex, lessons.length) : {};
  const scrollTarget = active ? Math.max(0, active.index - 2) : -1;
  const lockedLesson = lockedIdx !== null ? lessons[lockedIdx] : undefined;

  const jumpTo = (no: number) => {
    setViewMonth(no);
    scrollRef.current?.scrollTo({ y: monthY.current[no] ?? 0, animated: true });
  };
  const onScroll = (y: number) => {
    const no = months.reduce((cur, m) => ((monthY.current[m.no] ?? Infinity) <= y + 80 ? m.no : cur), 1);
    if (no !== viewMonth) setViewMonth(no);
  };

  // ?popup=locked — oynani to'g'ridan-to'g'ri ochish (skrinshot/havola uchun).
  useEffect(() => {
    if (popup !== 'locked' || !data) return;
    const first = data.lessons.find((l) => l.index > data.activeIndex && l.locked);
    if (first) setLockedIdx(first.index);
  }, [popup, data]);

  return (
    <View style={styles.screen}>
      <View style={styles.column}>
        <View style={[styles.top, { paddingTop: topInset(insets.top) + 14 }]}>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={styles.h1}>Darslar</Text>
            <Text style={styles.count}>{doneCount} / {lessons.length || 72} tugadi</Text>
          </View>
          <View accessibilityRole="tablist" style={styles.tabs}>
            <View accessibilityRole="tab" accessibilityState={{ selected: true }} style={[styles.tab, styles.tabOn]}>
              <Text style={styles.tabOnText}>Yoʻl</Text>
            </View>
            <Pressable accessibilityRole="tab" accessibilityState={{ selected: false }} onPress={() => router.push(R.exams as Href)} style={styles.tab}>
              <Text style={styles.tabText}>Imtihonlar</Text>
            </Pressable>
            <Pressable accessibilityRole="tab" accessibilityState={{ selected: false }} onPress={() => router.push(R.bonus as Href)} style={styles.tab}>
              <Text style={styles.tabText}>Bonus</Text>
              <View accessibilityLabel="yangi" style={styles.newDot} />
            </Pressable>
          </View>
        </View>

        {data && (
          <View accessibilityLabel="Oylar" style={styles.jumps}>
            {months.map((m) => {
              const on = m.no === (viewMonth ?? monthNo);
              return (
                <Pressable
                  key={m.no}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${m.no}-oy darslariga oʻtish`}
                  onPress={() => jumpTo(m.no)}
                  style={[styles.jump, on && styles.jumpOn]}
                >
                  <Text style={[styles.jumpText, on && { color: '#FFFFFF' }]}>{m.no}-oy</Text>
                  <Text style={[styles.jumpSub, on && { color: '#B8C1D6' }]}>{m.start + 1}–{m.start + m.list.length}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} scrollEventThrottle={100} onScroll={(e) => onScroll(e.nativeEvent.contentOffset.y)}>
          {error && !data ? (
            <Text style={styles.sub}>Darslarni yuklab boʻlmadi. Internetni tekshirib, qayta urinib koʻring.</Text>
          ) : !data ? (
            <Text style={styles.sub}>Yuklanmoqda…</Text>
          ) : (
            <>
              {months.flatMap((m) => [
                <View key={`oy-${m.no}`} onLayout={(e) => { monthY.current[m.no] = e.nativeEvent.layout.y; }} style={m.no > 1 && { paddingTop: 14 }}>
                  <MonthCard no={m.no} start={m.start} list={m.list} examAfter={m.no === monthNo ? examAfter : null} />
                </View>,
                ...m.list.map((l, i) => (
                  <View
                    key={l.id}
                    onLayout={(e) => {
                      if (l.index === scrollTarget && !scrolled.current) {
                        scrolled.current = true;
                        const y = e.nativeEvent.layout.y;
                        // Kontent o'lchami yangilangach suriladi (aks holda brauzer 0 ga qaytaradi).
                        if (y > 0) setTimeout(() => scrollRef.current?.scrollTo({ y, animated: false }), 50);
                      }
                    }}
                  >
                    <PathRow
                      lesson={l}
                      isActive={l.index === data.activeIndex}
                      isLast={i === m.list.length - 1}
                      nextDone={!!m.list[i + 1] && (m.list[i + 1].completed || m.list[i + 1].index === data.activeIndex)}
                      data={data}
                      grade={grades.find((g) => g.lessonId === l.id)}
                      date={dates[l.index]}
                      score={scores[l.id]}
                      onLocked={() => setLockedIdx(l.index)}
                    />
                  </View>
                )),
              ])}
            </>
          )}
        </ScrollView>
      </View>
      <TabBar active="lessons" />
      <LessonLockedPopup
        visible={!!lockedLesson}
        onClose={() => setLockedIdx(null)}
        data={data}
        lesson={lockedLesson ?? null}
        date={lockedLesson ? dates[lockedLesson.index] : undefined}
        activeLiveAt={active && !active.isVideo ? dates[active.index] : undefined}
      />
    </View>
  );
}

/** Oy sarlavhasi — har oy darslari boshida. */
function MonthCard({ no, start, list, examAfter }: { no: number; start: number; list: LessonInfo[]; examAfter: number | null }) {
  const done = list.filter((l) => l.completed).length;
  const exam = examAfter ? `${examAfter}-darsdan keyin` : `${start + EXAM_INTERVAL}- va ${start + MONTH_SIZE}-darsdan keyin`;
  return (
    <View style={styles.month}>
      <View style={styles.monthIcon}>
        <Image source={designImages.d9b3ac63886f3fdd8214701a31f0956a} style={{ width: 42, height: 42 }} resizeMode="contain" />
      </View>
      <View style={styles.monthBody}>
        <Text style={styles.monthTitle} numberOfLines={1}>
          {no}-oy{MONTH_TITLES[no] ? ` · ${MONTH_TITLES[no]}` : ''} ({start + 1}–{start + list.length})
        </Text>
        <View style={styles.monthTrack}>
          <View style={[styles.monthFill, { width: `${Math.round((done / Math.max(1, list.length)) * 100)}%` }]} />
        </View>
        <Text style={styles.monthSub}>{done} / {list.length} dars · imtihon {exam}</Text>
      </View>
    </View>
  );
}

function PathRow({
  lesson,
  isActive,
  isLast,
  nextDone,
  data,
  grade,
  date,
  score,
  onLocked,
}: {
  lesson: LessonInfo;
  isActive: boolean;
  isLast: boolean;
  nextDone: boolean;
  data: CourseData;
  grade?: LiveGradeEntry;
  date?: Date;
  score?: Record<string, { correct: number; total: number; finished: boolean }>;
  onLocked: () => void;
}) {
  const coins = useLessonCoins(lesson.id);
  const kind = lesson.isVideo ? 'Videodars' : 'Jonli dars';
  const lineColor = lesson.completed && nextDone ? '#0FA968' : '#D5DBE7';

  if (isActive) {
    const tracks = getAudioTracks(data.mc, lesson.id);
    const steps = lessonSteps(lesson, tracks.length, getListened(lesson.id).filter((id) => tracks.some((t) => t.id === id)).length);
    // "Qadam 2 / 5" — hozir turgan qadam raqami (bajarilganlar + 1).
    const done = Math.min(steps.length, stepsDone(steps) + (steps.every((x) => x.done) ? 0 : 1));
    const { title, phrase } = splitTitle(lesson.name);
    const when = !lesson.isVideo && date ? ` · ${whenLabel(date)}` : '';
    const hwCount = lesson.content.homeworkParts.length;
    return (
      <View style={styles.row}>
        <View style={styles.rail}>
          <View style={styles.activeDot}>
            <Text style={styles.activeNum}>{lesson.number}</Text>
          </View>
          {!isLast && <View style={[styles.line, { backgroundColor: '#D5DBE7' }]} />}
        </View>
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
              <Text style={[styles.overline, { color: '#1E3FD1' }]}>{kind}{when}</Text>
              <Text style={[styles.cardTitle, { fontFamily: hasCyrillic(title) ? fonts.displayCyrillic : fonts.display }]}>{title}</Text>
              {!!phrase && <Text style={styles.cardPhrase}>{phrase}</Text>}
            </View>
            <Image source={designImages.c04932e65803a7f5c40ff5868fd21516} style={styles.cardImg} resizeMode="contain" />
          </View>
          <View style={styles.segs} accessibilityLabel={`Qadam ${done} / ${steps.length}`}>
            {steps.map((s, k) => (
              <View key={s.key} style={styles.seg}>
                <View style={{ width: `${Math.round((s.done ? 1 : s.fraction) * 100)}%`, height: 6, backgroundColor: s.done ? '#0FA968' : '#2F5BFF' }} />
              </View>
            ))}
          </View>
          <View style={styles.cardBtns}>
            <Pressable accessibilityRole="link" onPress={() => router.push(R.lesson(lesson.id) as Href)} style={({ pressed }) => [styles.primary, pressed && { backgroundColor: '#1E3FD1' }]}>
              <Text style={styles.primaryText} numberOfLines={1}>Davom etish · {done}/{steps.length}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`Uyga vazifa, ${hwCount} qism`}
              onPress={() => router.push(R.homework(lesson.id) as Href)}
              style={({ pressed }) => [styles.hwBtn, pressed && { opacity: 0.85 }]}
            >
              <PencilIcon />
              <Text style={styles.hwText}>Vazifa</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  if (lesson.locked) {
    const when = date ? ` · ${shortDay(date)}` : '';
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${lesson.number}-dars, yopiq: nima uchun?`}
        onPress={onLocked}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
      >
        <View style={styles.rail}>
          <View style={[styles.dot, { backgroundColor: '#E7EBF3' }]}><LockIcon /></View>
          {!isLast && <View style={[styles.line, { backgroundColor: '#D5DBE7' }]} />}
        </View>
        <View style={[styles.body, isLast && { paddingBottom: 0 }]}>
          <Text style={[styles.overline, { color: '#5B6478' }]}>{lesson.number}-dars · {kind}{when}</Text>
          <Text style={[styles.name, { color: '#4A5468' }]}>{lesson.name}</Text>
        </View>
      </Pressable>
    );
  }

  // Tugagan (yoki ochiq, lekin hali tugamagan) dars.
  let sub = '';
  if (lesson.isVideo) {
    const parts = Object.values(score ?? {});
    const correct = parts.reduce((a, p) => a + p.correct, 0);
    const total = parts.reduce((a, p) => a + p.total, 0);
    sub = [total > 0 ? `Vazifa ${correct} / ${total} toʻgʻri` : lesson.completed ? 'Vazifa bajarildi' : `${lesson.percent}% bajarildi`, coins > 0 ? `+${coins} coin` : '']
      .filter(Boolean)
      .join(' · ');
  } else {
    const avg = liveGradeScore(grade);
    sub = [lesson.attendanceTaken ? 'Qatnashdingiz' : `${lesson.percent}% bajarildi`, avg !== null ? `baho ${avg.toFixed(1)} / 5` : '']
      .filter(Boolean)
      .join(' · ');
  }
  const color = lesson.completed ? '#087A4A' : '#1E3FD1';
  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <View style={[styles.dot, { backgroundColor: lesson.completed ? '#0FA968' : '#D4DEFF' }]}>
          {lesson.completed ? <Check /> : <Text style={[styles.overline, { color: '#1E3FD1' }]}>{lesson.number}</Text>}
        </View>
        {!isLast && <View style={[styles.line, { backgroundColor: lineColor }]} />}
      </View>
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push(R.lesson(lesson.id) as Href)}
        style={[styles.body, styles.bodyRow, isLast && { paddingBottom: 0 }]}
      >
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text style={[styles.overline, { color }]}>{lesson.number}-dars · {kind}</Text>
          <Text style={styles.name}>{lesson.name}</Text>
          {!!sub && <Text style={styles.sub}>{sub}</Text>}
        </View>
        {lesson.isVideo && (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${lesson.number}-darsni qayta koʻrish`}
            onPress={() => router.push(R.video(lesson.id) as Href)}
            style={({ pressed }) => [styles.replay, pressed && { opacity: 0.85 }]}
          >
            <PlayIcon />
          </Pressable>
        )}
      </Pressable>
    </View>
  );
}

const shadowCard = { boxShadow: '0 6px 20px rgba(47, 91, 255, 0.14)' } as object;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F6FA' },
  column: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' },
  top: { paddingHorizontal: 20, paddingBottom: 14, gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  h1: { fontFamily: fonts.display, fontSize: 30, lineHeight: 30, letterSpacing: -0.6, color: '#0B1220', fontWeight: 'normal' },
  count: { fontFamily: fonts.bodyBold, fontSize: 14, color: '#4A5468', fontWeight: 'normal' },
  tabs: { flexDirection: 'row', backgroundColor: '#E7EBF3', borderRadius: 16, padding: 4, gap: 4 },
  tab: { flex: 1, height: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  tabOn: { backgroundColor: '#FFFFFF', boxShadow: '0 1px 3px rgba(11,18,32,0.08)' } as object,
  tabOnText: { fontFamily: fonts.bodyHeavy, fontSize: 14, color: '#0B1220', fontWeight: 'normal' },
  tabText: { fontFamily: fonts.bodyBold, fontSize: 14, color: '#4A5468', fontWeight: 'normal' },
  newDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF7A1A' },
  content: { paddingHorizontal: 20, paddingBottom: 20 },
  jumps: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 12 },
  jump: { flex: 1, height: 48, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 3px rgba(11,18,32,0.08)' } as object,
  jumpOn: { backgroundColor: '#0B1220' },
  jumpText: { fontFamily: fonts.bodyHeavy, fontSize: 14, lineHeight: 18, color: '#0B1220', fontWeight: 'normal' },
  jumpSub: { fontFamily: fonts.bodyBold, fontSize: 12, lineHeight: 15, color: '#4A5468', fontWeight: 'normal' },
  month: { backgroundColor: '#0B1220', borderRadius: 22, paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  monthIcon: { width: 48, height: 48, borderRadius: 15, backgroundColor: '#FFF4D1', alignItems: 'center', justifyContent: 'center' },
  monthBody: { flex: 1, gap: 6, minWidth: 0 },
  monthTitle: { fontFamily: fonts.bodyHeavy, fontSize: 15, color: '#FFFFFF', fontWeight: 'normal' },
  monthTrack: { height: 6, borderRadius: 3, backgroundColor: '#26304A', overflow: 'hidden' },
  monthFill: { height: 6, borderRadius: 3, backgroundColor: '#3DDC97' },
  monthSub: { fontFamily: fonts.body, fontSize: 13, color: '#B8C1D6', fontWeight: 'normal' },
  row: { flexDirection: 'row', gap: 12 },
  rail: { width: 48, alignItems: 'center' },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  line: { width: 3, flex: 1, minHeight: 12 },
  activeDot: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#2F5BFF',
    borderWidth: 4,
    borderColor: '#D4DEFF',
    marginTop: -2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeNum: { fontFamily: fonts.display, fontSize: 17, color: '#FFFFFF', fontWeight: 'normal' },
  body: { flex: 1, paddingTop: 2, paddingBottom: 12, gap: 2, minWidth: 0 },
  bodyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  overline: { fontFamily: fonts.bodyHeavy, fontSize: 12, letterSpacing: 0.48, textTransform: 'uppercase', fontWeight: 'normal' },
  name: { fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 21, color: '#0B1220', fontWeight: 'normal' },
  sub: { fontFamily: fonts.body, fontSize: 13, color: '#4A5468', fontWeight: 'normal' },
  replay: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(11,18,32,0.08)' } as object,
  card: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 22, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, marginBottom: 12, gap: 10, minWidth: 0, ...shadowCard },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  cardTitle: { fontSize: 19, lineHeight: 21, letterSpacing: -0.19, color: '#0B1220', fontWeight: 'normal' },
  cardPhrase: { fontFamily: fonts.bodyHeavy, fontSize: 15, color: '#4A5468', fontWeight: 'normal' },
  cardImg: { width: 70, height: 66, marginTop: -4, marginRight: -4 },
  segs: { flexDirection: 'row', gap: 5 },
  seg: { flex: 1, height: 6, borderRadius: 3, backgroundColor: '#E7EBF3', overflow: 'hidden' },
  cardBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primary: { flex: 1, minWidth: 0, height: 46, borderRadius: 14, backgroundColor: '#2F5BFF', alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: fonts.bodyHeavy, fontSize: 15, color: '#FFFFFF', fontWeight: 'normal' },
  hwBtn: { height: 46, paddingHorizontal: 12, borderRadius: 14, backgroundColor: '#FFF4D1', flexDirection: 'row', alignItems: 'center', gap: 5 },
  hwText: { fontFamily: fonts.bodyHeavy, fontSize: 14, color: '#7A5300', fontWeight: 'normal' },
});
