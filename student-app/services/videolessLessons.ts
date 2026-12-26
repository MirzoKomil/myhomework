/**
 * Videosi hali joylanmagan videodarslar ro'yxati (26-dek).
 *
 * Video havolasi yo'q darsda "Videoni ko'rish" qadamini bajarib bo'lmaydi —
 * shu sabab dars 67% dan oshmas va keyingi dars ochilmay qolardi. Endi bunday
 * darsda foiz faqat so'zlar va uyga vazifadan hisoblanadi. Video joylansa,
 * dars o'zi oddiy hisobga qaytadi. contentApi har yuklashda yangilaydi.
 */
let ids = new Set<string>();

export function setVideolessLessons(list: string[]) {
  ids = new Set(list);
}

export function isVideoless(lessonId: string): boolean {
  return ids.has(lessonId);
}
