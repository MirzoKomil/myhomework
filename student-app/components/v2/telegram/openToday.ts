/**
 * Botdagi "Darsni ochish" tugmasi (?open=dars): ilova ochilgach "Bugungi dars"ga o'tadi —
 * bosh sahifa ostida qoladi, "Orqaga" unga qaytaradi. Bir ochilishda bir marta.
 */
import { router, type Href } from 'expo-router';

import { resolveCurrentLesson } from '@/components/v2/home/currentLesson';
import { R } from '@/constants/v2/routes';

let wanted = typeof window !== 'undefined' && !!window.location && new URLSearchParams(window.location.search).get('open') === 'dars';

export function openTodayIfAsked(): void {
  if (!wanted) return;
  wanted = false;
  resolveCurrentLesson()
    .then((lesson) => { if (lesson) router.push(R.lesson(lesson.id) as Href); })
    .catch(() => { /* dars topilmasa — bosh sahifa ochiq turadi */ });
}
