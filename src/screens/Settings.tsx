import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { db } from '../data/db';
import { downloadJson, exportAll, importReplace, validateBackup, type Backup } from '../data/backup';
import { getSettings, requestPersistentStorage, saveSettings } from '../data/repo';
import { PageHeader } from '../ui/common';
import { errorText, toast } from '../ui/toast';

export function Settings() {
  const settings = useLiveQuery(getSettings);
  const count = useLiveQuery(() => db.concepts.count());
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [intervals, setIntervals] = useState('');
  const [newLimit, setNewLimit] = useState(10);
  const [reviewLimit, setReviewLimit] = useState(30);
  const [boundary, setBoundary] = useState(4);

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  useEffect(() => {
    if (!settings) return;
    setIntervals(settings.interval_days.join(', '));
    setNewLimit(settings.daily_new_limit);
    setReviewLimit(settings.daily_review_limit);
    setBoundary(settings.day_boundary_hour);
  }, [settings]);

  if (!settings) return null;

  async function doExport() {
    try {
      const data = await exportAll();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJson(data, `aktivnaya-rech-${stamp}.json`);
      await saveSettings({ last_export_at: new Date().toISOString() });
      toast(`Экспортировано понятий: ${data.concepts.length}`);
    } catch (e) {
      toast(`Экспорт не удался: ${errorText(e)}`, { kind: 'error' });
    }
  }

  async function doImport(file: File) {
    try {
      const data: unknown = JSON.parse(await file.text());
      const err = validateBackup(data);
      if (err) return toast(err, { kind: 'error' });
      const b = data as Backup;
      const ok = confirm(
        `Заменить все текущие данные (${count ?? 0} понятий) данными из файла (${b.concepts.length} понятий)?\n\n` +
          'Текущие карточки и история будут удалены. Если не уверены — сначала сделайте экспорт.',
      );
      if (!ok) return;
      await importReplace(b);
      toast(`Импортировано понятий: ${b.concepts.length}`);
    } catch (e) {
      toast(`Импорт не удался: ${e instanceof SyntaxError ? 'файл не является JSON.' : errorText(e)}`, { kind: 'error' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function saveSchedule() {
    const list = intervals.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const sorted = list.every((n, i) => i === 0 || n > list[i - 1]);
    if (list.length < 2 || !sorted) {
      return toast('Интервалы: минимум два числа дней по возрастанию, например 1, 3, 7, 14, 30.', { kind: 'error' });
    }
    if (boundary < 0 || boundary > 23) return toast('Час начала дня — от 0 до 23.', { kind: 'error' });
    try {
      await saveSettings({
        interval_days: list.map(Math.round),
        daily_new_limit: Math.max(1, Math.round(newLimit)),
        daily_review_limit: Math.max(1, Math.round(reviewLimit)),
        day_boundary_hour: Math.round(boundary),
      });
      toast('Настройки сохранены');
    } catch (e) {
      toast(errorText(e), { kind: 'error' });
    }
  }

  return (
    <div className="stack">
      <PageHeader title="Настройки" />

      <section className="card stack-sm">
        <h2>Резервная копия</h2>
        <p className="muted">
          Все данные хранятся только в этом браузере на этом устройстве. Экспорт сохраняет карточки, расписание и
          историю в JSON-файл — его можно перенести на другое устройство через импорт.
        </p>
        <p className="small">
          Последний экспорт:{' '}
          <strong>{settings.last_export_at ? new Date(settings.last_export_at).toLocaleString('ru-RU') : 'ещё не было'}</strong>
        </p>
        <div className="actions">
          <button className="btn btn-primary" onClick={doExport}>
            Экспортировать
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Импортировать…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])}
          />
        </div>
      </section>

      <section className="card stack-sm">
        <h2>Повторения</h2>
        <label className="field">
          <span className="label">Интервалы, дней</span>
          <input value={intervals} onChange={(e) => setIntervals(e.target.value)} inputMode="numeric" />
          <span className="muted small">
            После успешной проверки на последнем интервале понятие считается закреплённым, дальше интервал удваивается.
          </span>
        </label>
        <div className="grid-3">
          <label className="field">
            <span className="label">Новых в день</span>
            <input type="number" min={1} value={newLimit} onChange={(e) => setNewLimit(Number(e.target.value))} />
          </label>
          <label className="field">
            <span className="label">Повторений в день</span>
            <input type="number" min={1} value={reviewLimit} onChange={(e) => setReviewLimit(Number(e.target.value))} />
          </label>
          <label className="field">
            <span className="label">Новый день с, ч</span>
            <input type="number" min={0} max={23} value={boundary} onChange={(e) => setBoundary(Number(e.target.value))} />
          </label>
        </div>
        <button className="btn btn-primary" onClick={saveSchedule}>
          Сохранить
        </button>
      </section>

      <section className="card stack-sm">
        <h2>Хранилище</h2>
        <p className="muted">
          {persisted
            ? 'Браузер обещал не удалять данные приложения автоматически.'
            : 'Браузер может удалить данные при нехватке места или долгом неиспользовании. На iPhone добавьте приложение на экран «Домой» — так данные защищены надёжнее.'}
        </p>
        {!persisted && (
          <button
            className="btn"
            onClick={async () => {
              const r = await requestPersistentStorage();
              setPersisted(r);
              toast(r ? 'Хранилище защищено' : 'Браузер не разрешил — делайте экспорт регулярно');
            }}
          >
            Попросить постоянное хранение
          </button>
        )}
      </section>

      <p className="muted small center">Активная речь · версия {__APP_VERSION__}</p>
    </div>
  );
}
