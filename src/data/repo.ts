import { db } from './db';
import { initialState, schedule } from '../domain/scheduler';
import { addDays, today as todayOf } from '../domain/dates';
import type { ParsedLine } from '../domain/parseImport';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type Concept,
  type ConceptStatus,
  type PracticeSession,
  type PromptType,
  type Rating,
  type ReviewAttempt,
  type ReviewState,
} from '../domain/types';

const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

export async function getSettings(): Promise<AppSettings> {
  return (await db.settings.get('settings')) ?? DEFAULT_SETTINGS;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  const current = await getSettings();
  await db.settings.put({ ...current, ...patch, id: 'settings' });
}

export async function currentDay(): Promise<string> {
  const s = await getSettings();
  return todayOf(new Date(), s.day_boundary_hour);
}

export function emptyConcept(term = '', context = ''): Concept {
  const ts = nowIso();
  return {
    id: uuid(),
    term,
    context_note: context,
    source_definition: '',
    source_reference: '',
    own_explanation: '',
    example: '',
    contrast_concept: '',
    contrast_note: '',
    usage_patterns: '',
    tags: [],
    status: 'draft',
    created_at: ts,
    updated_at: ts,
    archived_at: null,
  };
}

export async function addDrafts(lines: Pick<ParsedLine, 'term' | 'context'>[]): Promise<number> {
  const base = Date.now();
  // Разнесённое время создания сохраняет порядок строк из заметки.
  const concepts = lines.map((l, i) => {
    const ts = new Date(base + i).toISOString();
    return { ...emptyConcept(l.term, l.context), created_at: ts, updated_at: ts };
  });
  await db.concepts.bulkAdd(concepts);
  return concepts.length;
}

export async function saveConcept(c: Concept): Promise<void> {
  if (!c.term.trim()) throw new Error('Термин не может быть пустым.');
  await db.concepts.put({ ...c, term: c.term.trim(), updated_at: nowIso() });
}

/** Черновик готов: переводим в «Изучается» и назначаем первое повторение. */
export async function activateConcept(c: Concept): Promise<ReviewState> {
  if (!c.own_explanation.trim()) throw new Error('Сначала напишите объяснение своими словами.');
  const s = await getSettings();
  const day = todayOf(new Date(), s.day_boundary_hour);
  return db.transaction('rw', db.concepts, db.reviewStates, async () => {
    await saveConcept({ ...c, status: 'learning', archived_at: null });
    const existing = await db.reviewStates.get(c.id);
    const state = existing ?? initialState(c.id, day, s.interval_days);
    await db.reviewStates.put(state);
    return state;
  });
}

export async function setStatus(id: string, status: ConceptStatus): Promise<void> {
  const c = await db.concepts.get(id);
  if (!c) return;
  // Возврат из архива/отложенных: если планировщик уже был — снова в изучение, иначе в черновики.
  let next = status;
  if (status === 'learning' && !(await db.reviewStates.get(id))) next = 'draft';
  await db.concepts.put({
    ...c,
    status: next,
    archived_at: status === 'archived' ? nowIso() : null,
    updated_at: nowIso(),
  });
}

export interface DeletedSnapshot {
  concept: Concept;
  state?: ReviewState;
  attempts: ReviewAttempt[];
}

export async function deleteConcept(id: string): Promise<DeletedSnapshot | null> {
  return db.transaction('rw', db.concepts, db.reviewStates, db.attempts, async () => {
    const concept = await db.concepts.get(id);
    if (!concept) return null;
    const state = await db.reviewStates.get(id);
    const attempts = await db.attempts.where('concept_id').equals(id).toArray();
    await db.concepts.delete(id);
    await db.reviewStates.delete(id);
    await db.attempts.where('concept_id').equals(id).delete();
    return { concept, state, attempts };
  });
}

export async function restoreConcept(snap: DeletedSnapshot): Promise<void> {
  await db.transaction('rw', db.concepts, db.reviewStates, db.attempts, async () => {
    await db.concepts.put(snap.concept);
    if (snap.state) await db.reviewStates.put(snap.state);
    await db.attempts.bulkPut(snap.attempts);
  });
}

export async function recordReview(
  conceptId: string,
  rating: Rating,
  promptType: PromptType,
  responseNote = '',
  responseSeconds: number | null = null,
): Promise<{ state: ReviewState; mastered: boolean; intervalDays: number }> {
  const s = await getSettings();
  const day = todayOf(new Date(), s.day_boundary_hour);
  return db.transaction('rw', db.concepts, db.reviewStates, db.attempts, async () => {
    const prev = await db.reviewStates.get(conceptId);
    const concept = await db.concepts.get(conceptId);
    if (!prev || !concept) throw new Error('Карточка не найдена — возможно, её удалили.');
    const ts = nowIso();
    const result = schedule(prev, rating, day, s.interval_days, ts);
    await db.reviewStates.put(result.state);
    await db.attempts.add({
      id: uuid(),
      concept_id: conceptId,
      occurred_at: ts,
      prompt_type: promptType,
      rating,
      response_note: responseNote,
      next_due_date: result.state.due_date,
      response_seconds: responseSeconds,
    });
    let status: ConceptStatus = concept.status;
    if (result.mastered) status = 'mastered';
    else if (rating === 'again' && status === 'mastered') status = 'learning';
    if (status !== concept.status) await db.concepts.put({ ...concept, status, updated_at: ts });
    return result;
  });
}

export interface QueueItem {
  concept: Concept;
  state: ReviewState;
  attemptCount: number;
}

/**
 * Очередь на сегодня: сначала просроченные, затем сегодняшние.
 * Лимиты считаются с учётом уже сделанного сегодня.
 */
export async function getQueue(): Promise<{ items: QueueItem[]; totalDue: number; doneToday: number }> {
  const s = await getSettings();
  const day = todayOf(new Date(), s.day_boundary_hour);
  const due = await db.reviewStates.where('due_date').belowOrEqual(day).sortBy('due_date');
  const doneToday = await countDoneToday(s);

  const items: QueueItem[] = [];
  let newCount = 0;
  let totalDue = 0;
  for (const state of due) {
    const concept = await db.concepts.get(state.concept_id);
    if (!concept || (concept.status !== 'learning' && concept.status !== 'mastered')) continue;
    totalDue++;
    const isNew = state.last_reviewed_at === null;
    if (isNew && newCount >= s.daily_new_limit) continue;
    if (items.length + doneToday >= s.daily_review_limit) continue;
    if (isNew) newCount++;
    const attemptCount = await db.attempts.where('concept_id').equals(concept.id).count();
    items.push({ concept, state, attemptCount });
  }
  return { items, totalDue, doneToday };
}

async function countDoneToday(s: AppSettings): Promise<number> {
  const day = todayOf(new Date(), s.day_boundary_hour);
  // Учебный день начинается в day_boundary_hour локального времени.
  const [y, m, d] = day.split('-').map(Number);
  const start = new Date(y, m - 1, d, s.day_boundary_hour).toISOString();
  const attempts = await db.attempts.where('occurred_at').aboveOrEqual(start).toArray();
  return new Set(attempts.map((a) => a.concept_id)).size;
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

/** Активные понятия для практики (изучается/закреплено). */
export async function activeConcepts(): Promise<Concept[]> {
  return db.concepts.where('status').anyOf('learning', 'mastered').toArray();
}

/**
 * Сохраняет устную/письменную сессию. Понятия с ошибками или пропусками
 * переносятся на завтра, если их срок был позже, — чтобы вернуться к ним раньше.
 */
export async function savePracticeSession(session: PracticeSession): Promise<{ movedEarlier: number }> {
  const s = await getSettings();
  const tomorrow = addDays(todayOf(new Date(), s.day_boundary_hour), 1);
  return db.transaction('rw', db.practiceSessions, db.reviewStates, async () => {
    await db.practiceSessions.put(session);
    let movedEarlier = 0;
    for (const id of session.weak_concept_ids) {
      const st = await db.reviewStates.get(id);
      if (st && st.due_date > tomorrow) {
        await db.reviewStates.put({ ...st, due_date: tomorrow });
        movedEarlier++;
      }
    }
    return { movedEarlier };
  });
}

export const newId = uuid;

/**
 * Пример для знакомства с приложением: одна разобранная карточка, которую можно
 * повторить прямо сейчас, и один черновик, чтобы попробовать разбор.
 */
export async function addExample(): Promise<void> {
  const s = await getSettings();
  const day = todayOf(new Date(), s.day_boundary_hour);
  const ready: Concept = {
    ...emptyConcept('апофения', 'Пример: услышал в подкасте про теории заговора'),
    source_definition:
      'Склонность воспринимать значимые связи и закономерности в случайных или не связанных между собой данных.',
    source_reference: 'https://ru.wikipedia.org/wiki/Апофения',
    own_explanation: 'Когда мозг видит смысл и закономерность там, где на самом деле случайность.',
    example: 'Три раза за день попалось число 7 — и кажется, что это «знак».',
    contrast_concept: 'парейдолия',
    contrast_note: 'Парейдолия — частный случай: увидеть образ (лицо в облаке, в розетке). Апофения шире — про любые мнимые связи.',
    usage_patterns: 'Это уже апофения: ты ищешь систему в случайных совпадениях.\nСклонность к апофении.',
    tags: ['пример'],
    status: 'learning',
  };
  const draft: Concept = {
    ...emptyConcept('эвристика доступности', 'Пример черновика: в книге Канемана «Думай медленно… решай быстро»'),
    tags: ['пример'],
  };
  await db.transaction('rw', db.concepts, db.reviewStates, async () => {
    await db.concepts.bulkAdd([ready, draft]);
    // Срок — сегодня, чтобы повторение можно было попробовать сразу.
    await db.reviewStates.put({ ...initialState(ready.id, day, s.interval_days), due_date: day });
  });
}
