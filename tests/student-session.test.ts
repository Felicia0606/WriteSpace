import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...await original<typeof import('firebase/firestore')>(),
  doc: (_db: unknown, collection: string, id: string) => `${collection}/${id}`,
  runTransaction: (_db: unknown, callback: (tx: unknown) => Promise<void>) =>
    callback({ get: mock.get, set: mock.set }),
  serverTimestamp: () => 123,
}));

import { castVoteAtomic, registerStudent } from '@/services';

describe('Student class persistence and voting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('preserves the assigned group when registering an existing student again', async () => {
    mock.get.mockResolvedValue({
      exists: () => true,
      data: () => ({ groupId: 'group-1', joinedAt: 50 }),
    });

    await registerStudent({
      uid: 'student-1',
      classId: 'class-1',
      groupId: '',
      name: 'Student One',
    });

    expect(mock.set).toHaveBeenCalledWith('classes/class-1/students/student-1', {
      uid: 'student-1',
      classId: 'class-1',
      groupId: 'group-1',
      name: 'Student One',
      joinedAt: 50,
      lastSeenAt: 123,
    });
  });

  it('allows voting for another group when old membership data still lists the voter', async () => {
    const records: Record<string, Record<string, unknown>> = {
      'classes/class-1': { votesPerStudent: 2 },
      'classes/class-1/groups/group-2': {
        status: 'SUBMITTED',
        members: [{ uid: 'student-1', name: 'Student One' }],
        memberIds: ['student-1'],
      },
      'classes/class-1/groups/group-1': { status: 'SUBMITTED', members: [], memberIds: [] },
      'classes/class-1/students/student-1': { groupId: 'group-1' },
    };
    mock.get.mockImplementation(async (ref: string) => ({
      id: ref.split('/').pop(),
      exists: () => ref in records,
      data: () => records[ref],
    }));

    await expect(castVoteAtomic({
      classId: 'class-1',
      groupId: 'group-2',
      voterUid: 'student-1',
      voterName: 'Student One',
    })).resolves.toBeUndefined();
    expect(mock.set).toHaveBeenCalledTimes(2);
  });
});
