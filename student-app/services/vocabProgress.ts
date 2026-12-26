import { computeLessonLocks, VocabWord } from '@/data/lessonContent';

import { fetchMobileContent } from './contentApi';
import { loadLessonProgress } from './lessonProgressStore';

// O'quvchi hozirgacha ochib ulgurgan darslarning (1-darsdan joriy darsigacha)
// birlashtirilgan lug'ati — so'z o'yinlari (word-chain, word-search,
// mystery-word, memory-match, battle) shu so'zlardan foydalanadi, shunda
// o'quvchi darslarda o'rganayotgan so'zlarini o'yin orqali qayta-qayta
// takrorlaydi. Qulflanish mantig'i homework/roadmap/[courseId].tsx'dagi
// recomputeLessons bilan bir xil — u yerdagi haqiqiy manba, bu yerda alohida
// hisoblanadi, chunki o'yinlar courseId route parametrisiz ochiladi.
//
// MUHIM: barcha 72 slot bo'ylab to'liq aylanish shart — CRM'da qo'lda
// qulflangan darslar (lock.enabled) ketma-ket emas, har biri o'zining
// alohida shart (davomat/foiz)i bilan qulflanadi, shuning uchun oldingi
// dars qulflangan bo'lsa ham keyingisi qayta ochiq bo'lishi mumkin —
// birinchi qulflangan darsda to'xtab qolish (early-break) xato natija beradi.
export async function getAccumulatedVocabulary(): Promise<VocabWord[]> {
  await loadLessonProgress();
  const mc = await fetchMobileContent();
  const course = mc.courses[0];
  const adminLessons = course ? mc.lessons.filter((l) => l.courseId === course.id) : [];

  const seen = new Set<string>();
  const words: VocabWord[] = [];
  const lang = course?.lang === 'russian' ? 'russian' : 'english';
  for (const x of computeLessonLocks(adminLessons, mc.lessonContents, lang)) {
    if (x.locked) continue;
    for (const w of x.content.vocabulary) {
      const key = w.english.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        words.push(w);
      }
    }
  }

  return words;
}
