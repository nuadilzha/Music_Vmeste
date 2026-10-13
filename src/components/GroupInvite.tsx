import { useState, type FormEvent } from 'react';
import { api } from '@/shared/api';
import { useApp } from '@/app/AppProvider';
import { useCatalog } from '@/shared/hooks';
import type { Profile } from '@/shared/types';
export function GroupInvite({ groupId }: { groupId: string }) {
  const { data, notice } = useApp();
  const [q, setQ] = useState(''),
    [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false);
  const result = useCatalog<Profile>(
    'profiles',
    new URLSearchParams({ q, real: '1', limit: '12' }).toString(),
  );
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/groups/${groupId}/invite`, 'POST', { receiver: selected });
      notice('Приглашение отправлено');
      setSelected('');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel-card section-block" onSubmit={submit}>
      <h2>Пригласить в группу</h2>
      <p className="muted">
        Участник получит приглашение и сам решит, присоединиться ли к команде.
      </p>
      <label>
        Найти участника
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Имя музыканта" />
      </label>
      <label>
        Участник
        <select required value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Выберите участника</option>
          {result.items
            .filter((p) => p.id !== data.user?.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.role}
              </option>
            ))}
        </select>
      </label>
      {result.error && <p role="alert">{result.error}</p>}
      <button className="primary-btn" disabled={busy || !selected}>
        Отправить приглашение
      </button>
    </form>
  );
}
