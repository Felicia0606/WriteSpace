import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ getDocs: vi.fn(), get: vi.fn(), update: vi.fn() }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...await original<typeof import('firebase/firestore')>(),
  collection: (_db: unknown, path: string) => path,
  doc: (_db: unknown, collection: string, id: string) => collection + '/' + id,
  getDocs: mock.getDocs,
  runTransaction: (_db: unknown, callback: (t: unknown) => Promise<void>) => callback({ get: mock.get, update: mock.update }),
  serverTimestamp: () => 123,
}));
import { setPeercheckEnabled } from '@/services';
describe('Teacher Peercheck activation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.getDocs.mockResolvedValue({ empty: false, docs: [{ ref: 'group' }] });
    mock.get.mockImplementation(async (ref: string) => ({ exists: () => true, data: () => ref === 'group' ? { status: 'SUBMITTED' } : { teacherId: 'teacher' } }));
  });
  it('allows the teacher to open after submission', async () => {
    await setPeercheckEnabled('class', true, 'teacher');
    expect(mock.update).toHaveBeenCalledWith('classes/class', { peercheckEnabled: true, updatedAt: 123 });
  });
  it('rejects non-teachers', async () => {
    await expect(setPeercheckEnabled('class', true, 'student')).rejects.toThrow('Only the class teacher');
    expect(mock.update).not.toHaveBeenCalled();
  });
  it('rejects empty classrooms', async () => {
    mock.getDocs.mockResolvedValue({ empty: true, docs: [] });
    await expect(setPeercheckEnabled('class', true, 'teacher')).rejects.toThrow('Create groups');
  });
  it.each(['WRITING', 'LOCKED'])('rejects an unsubmitted %s group', async (status) => {
    mock.get.mockImplementation(async (ref: string) => ({ exists: () => true, data: () => ref === 'group' ? { status } : { teacherId: 'teacher' } }));
    await expect(setPeercheckEnabled('class', true, 'teacher')).rejects.toThrow('All groups must submit');
    expect(mock.update).not.toHaveBeenCalled();
  });
  it('allows the teacher to close even with no groups', async () => {
    mock.getDocs.mockResolvedValue({ empty: true, docs: [] });
    await setPeercheckEnabled('class', false, 'teacher');
    expect(mock.update).toHaveBeenCalledWith('classes/class', { peercheckEnabled: false, updatedAt: 123 });
  });
});
