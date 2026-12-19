import type { LocalDate } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

/** Текущая учебная дата с учётом часа начала дня (например, до 4:00 ещё «вчера»). */
export function today(now: Date = new Date(), dayBoundaryHour = 4): LocalDate {
  const shifted = new Date(now.getTime() - dayBoundaryHour * 3600_000);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

function parse(d: LocalDate): Date {
  const [y, m, day] = d.split('-').map(Number);
  // Полдень, чтобы переход на летнее время не сдвигал дату.
  return new Date(y, m - 1, day, 12);
}

export function addDays(d: LocalDate, days: number): LocalDate {
  const date = parse(d);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

/** «сегодня», «завтра», «через 3 дня», «просрочено на 2 дня». */
export function describeDue(due: LocalDate, ref: LocalDate): string {
  const diff = daysBetween(ref, due);
  if (diff === 0) return 'сегодня';
  if (diff === 1) return 'завтра';
  if (diff < 0) return `просрочено на ${pluralDays(-diff)}`;
  return `через ${pluralDays(diff)}`;
}

export function pluralDays(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  let word = 'дней';
  if (mod10 === 1 && mod100 !== 11) word = 'день';
  else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) word = 'дня';
  return `${n} ${word}`;
}

export function formatDate(d: LocalDate): string {
  return parse(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}
