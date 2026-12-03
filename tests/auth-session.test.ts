import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStudentSession,
  endStudentSession,
  getAuthRole,
  getStudentSession,
  setStudentSessionGroup,
  startStudentSession,
  startTeacherSession,
} from '@/utils/studentSession';

describe('role-scoped student sessions', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('does not treat legacy localStorage class data as an active session', () => {
    localStorage.setItem('studentClassId', 'old-class');
    localStorage.setItem('studentName', 'Old Student');

    expect(getStudentSession('current-uid')).toBeNull();
  });

  it('binds a refreshable session to the authenticated student and their selected group', () => {
    startStudentSession('student-uid', 'class-1', 'Student One');
    expect(getStudentSession('student-uid')).toEqual({
      uid: 'student-uid',
      classId: 'class-1',
      groupId: null,
    });
    expect(getStudentSession('different-uid')).toBeNull();

    setStudentSessionGroup('student-uid', 'class-1', 'group-1');
    expect(getStudentSession('student-uid')?.groupId).toBe('group-1');
  });

  it('does not allow a teacher role to restore student data', () => {
    startStudentSession('student-uid', 'class-1', 'Student One', 'group-1');
    startTeacherSession('teacher-uid', 'Teacher One');

    expect(getAuthRole()).toBe('teacher');
    expect(getStudentSession('student-uid')).toBeNull();
    expect(localStorage.getItem('studentClassId')).toBeNull();
    expect(localStorage.getItem('teacherAuthUid')).toBe('teacher-uid');
  });

  it('clears the session and signs out when logging out', async () => {
    startStudentSession('student-uid', 'class-1', 'Student One', 'group-1');
    const logout = vi.fn().mockResolvedValue(undefined);

    await endStudentSession(logout);

    expect(logout).toHaveBeenCalledOnce();
    expect(getAuthRole()).toBeNull();
    expect(getStudentSession('student-uid')).toBeNull();
    expect(localStorage.getItem('studentClassId')).toBeNull();
    expect(localStorage.getItem('studentName')).toBeNull();
  });

  it('clears malformed session data without granting a classroom session', () => {
    sessionStorage.setItem('writespace.authRole', 'student');
    sessionStorage.setItem('writespace.studentSession', '{');

    expect(getStudentSession('student-uid')).toBeNull();
    clearStudentSession();
    expect(sessionStorage.getItem('writespace.studentSession')).toBeNull();
  });
});
