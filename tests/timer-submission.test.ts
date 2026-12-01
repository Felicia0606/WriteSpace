import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...await original<typeof import('firebase/firestore')>(),
  doc: (_db: unknown, collection: string, id: string) => collection + '/' + id,
  runTransaction: (_db: unknown, callback: (t: unknown) => Promise<void>) => callback({ get: mock.get, update: mock.update }),
  serverTimestamp: () => 123,
}));
import { submitExpiredGroup } from '@/services';
describe('Timer auto submission', () => {
  let cls: Record<string, unknown>;
  let writing: Record<string, unknown>;
  beforeEach(() => {
    vi.clearAllMocks();
    cls = { timerEndsAt: Date.now() - 1000, timerPausedAt: null };
    writing = { classId: 'class', status: 'WRITING', locked: false, version: 2 };
    mock.get.mockImplementation(async (ref: string) => ({ exists: () => true, data: () => ref === 'classes/class' ? cls : writing }));
  });
  it('saves the last title and content and submits the group atomically', async () => {
    await submitExpiredGroup('class', 'group', { title: 'My title', textContent: 'Last sentence' });
    expect(mock.update).toHaveBeenCalledWith('documents/group', expect.objectContaining({ title: 'My title', textContent: 'Last sentence', status: 'SUBMITTED', locked: true, version: 3 }));
    expect(mock.update).toHaveBeenCalledWith('classes/class/groups/group', expect.objectContaining({ status: 'SUBMITTED', locked: true }));
    expect(mock.update).toHaveBeenCalledTimes(2);
  });
  it.each(['paused', 'running', 'reset'])('does not submit a %s timer', async (state) => {
    if (state === 'paused') cls.timerPausedAt = Date.now();
    if (state === 'running') cls.timerEndsAt = Date.now() + 60000;
    if (state === 'reset') cls.timerEndsAt = null;
    await submitExpiredGroup('class', 'group', {});
    expect(mock.update).not.toHaveBeenCalled();
  });
  it('does not overwrite a group already submitted by another participant', async () => {
    writing.status = 'SUBMITTED';
    await submitExpiredGroup('class', 'group', { textContent: 'stale text' });
    expect(mock.update).not.toHaveBeenCalled();
  });
  it('does not submit a document from another class', async () => {
    writing.classId = 'other';
    await submitExpiredGroup('class', 'group', {});
    expect(mock.update).not.toHaveBeenCalled();
  });
});
