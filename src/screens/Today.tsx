import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { addExample, getQueue, getSettings } from '../data/repo';
import { errorText, toast } from '../ui/toast';
import { describeDue, formatDate, today as todayOf, daysBetween } from '../domain/dates';
import { navigate } from '../ui/router';

export function Today() {
  const data = useLiveQuery(async () => {
    const settings = await getSettings();
    const day = todayOf(new Date(), settings.day_boundary_hour);
    const queue = await getQueue();
    const overdue = queue.items.filter((i) => i.state.due_date < day).length;
    const drafts = await db.concepts.where('status').equals('draft').count();
    const learning = await db.concepts.where('status').equals('learning').count();
    const mastered = await db.concepts.where('status').equals('mastered').count();
    const upcoming = (await db.reviewStates.where('due_date').above(day).sortBy('due_date'))[0];
    return { settings, day, queue, overdue, drafts, learning, mastered, upcoming };
  });

  if (!data) return null;
  const { settings, day, queue, overdue, drafts, learning, mastered, upcoming } = data;
  const total = learning + mastered + drafts;
  const needBackup =
    total > 0 &&
    (!settings.last_export_at || daysBetween(settings.last_export_at.slice(0, 10), day) >= 7);

  return (
    <div className="stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">{formatDate(day)}</p>
          <h1>Сегодня</h1>
        </div>
        <button className="btn btn-sm btn-ghost hide-desktop" onClick={() => navigate('/settings')}>
          Настройки
        </button>
      </header>

      <section className="card hero">
        {queue.items.length > 0 ? (
          <>
            <p className="hero-number">{queue.items.length}</p>
            <p className="hero-label">
              {queue.items.length === 1 ? 'понятие ждёт' : 'понятий ждут'} воспроизведения
              {overdue > 0 && <span className="warn"> · из них просрочено {overdue}</span>}
            </p>
            <button className="btn btn-primary btn-lg" onClick={() => navigate('/review')}>
              Начать повторение
            </button>
            {queue.totalDue > queue.items.length + queue.doneToday && (
              <p className="muted small">
                Ещё {queue.totalDue - queue.items.length} отложены дневным лимитом — их срок не пропадёт.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="hero-title">{queue.doneToday > 0 ? 'На сегодня всё' : 'Повторений нет'}</p>
            <p className="muted">
              {queue.doneToday > 0 && `Сегодня воспроизведено: ${queue.doneToday}. `}
              {upcoming
                ? `Следующее повторение ${describeDue(upcoming.due_date, day)}.`
                : 'Разберите черновик и отправьте его в повторение — первое будет завтра.'}
            </p>
          </>
        )}
      </section>

      {total === 0 && (
        <section className="card practice-cta">
          <div>
            <p className="hero-title">Попробовать на примере</p>
            <p className="muted">
              Добавим разобранное понятие «апофения», которое можно повторить прямо сейчас, и черновик для разбора.
              Потом их можно удалить.
            </p>
          </div>
          <button
            className="btn btn-primary"
            onClick={() =>
              addExample()
                .then(() => toast('Пример добавлен — начните повторение'))
                .catch((e) => toast(errorText(e), { kind: 'error' }))
            }
          >
            Добавить пример
          </button>
        </section>
      )}

      <section className="grid-2 home-tiles">
        <button className="card tile" onClick={() => navigate('/inbox')}>
          <span className="tile-number">{drafts}</span>
          <span className="tile-label">во входящих</span>
          <span className="tile-cta">{drafts > 0 ? 'Разобрать →' : 'Добавить из заметок →'}</span>
        </button>
        <button className="card tile" onClick={() => navigate('/concepts')}>
          <span className="tile-number">{learning + mastered}</span>
          <span className="tile-label">в работе</span>
          <span className="tile-cta">
            {mastered > 0 ? `закреплено ${mastered}` : 'Все понятия →'}
          </span>
        </button>
      </section>

      <section className="card practice-cta">
        <div>
          <p className="hero-title">Короткая практика</p>
          <p className="muted">60 секунд вслух по случайному понятию — без заметок, по плану.</p>
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/practice')}>
          К практике
        </button>
      </section>

      {needBackup && (
        <section className="card notice">
          <p>
            <strong>Сделайте резервную копию.</strong> Данные хранятся только в этом браузере на этом устройстве.
            {settings.last_export_at ? ' Последний экспорт был больше недели назад.' : ' Экспорта ещё не было.'}
          </p>
          <button className="btn" onClick={() => navigate('/settings')}>
            Открыть настройки
          </button>
        </section>
      )}
    </div>
  );
}
