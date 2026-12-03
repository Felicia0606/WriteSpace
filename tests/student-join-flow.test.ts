import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  user: null as { uid: string; isAnonymous: boolean; displayName: string | null } | null,
  authUserCount: 0,
  groups: [{
    id: 'group-1',
    classId: 'class-1',
    name: 'Blue Group',
    members: [],
    status: 'WRITING',
    locked: false,
    maxMembers: 4,
  }],
  loginStudent: vi.fn(),
  logout: vi.fn(),
  getClassByCode: vi.fn(),
  getClassById: vi.fn(),
  getStudentByUid: vi.fn(),
  registerStudent: vi.fn(),
  joinGroupAtomic: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: mock.user,
    loading: false,
    loginStudent: mock.loginStudent,
    logout: mock.logout,
  }),
}));

vi.mock('@/hooks/useGroup', () => ({
  useGroups: () => ({ groups: mock.groups, loading: false }),
}));

vi.mock('@/services', () => ({
  getClassByCode: mock.getClassByCode,
  getClassById: mock.getClassById,
  getStudentByUid: mock.getStudentByUid,
  registerStudent: mock.registerStudent,
  joinGroupAtomic: mock.joinGroupAtomic,
}));

import { StudentJoin } from '@/pages/student/StudentJoin';

const classOne = { id: 'class-1', title: 'Class One', status: 'ACTIVE', peercheckEnabled: false };
const classTwo = { id: 'class-2', title: 'Class Two', status: 'ACTIVE' };

function renderJoin() {
  return render(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/join'] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, { path: '/join', element: React.createElement(StudentJoin) }),
        React.createElement(
          Route,
          {
            path: '/student/workspace/:groupId',
            element: React.createElement('div', null, 'Student workspace'),
          }
        )
      )
    )
  );
}

async function submitClassCode(code: string, name = 'Student One') {
  fireEvent.change(screen.getByPlaceholderText('e.g. WRIT26'), { target: { value: code } });
  fireEvent.change(screen.getByPlaceholderText('e.g. Nguyen Van An'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Group Selection' }));
}

describe('student class joining and session restoration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mock.user = null;
    mock.authUserCount = 0;
    mock.groups = [{
      ...mock.groups[0],
      classId: 'class-1',
      members: [],
      status: 'WRITING',
      locked: false,
      maxMembers: 4,
    }];
    mock.loginStudent.mockImplementation(async () => {
      mock.authUserCount += 1;
      mock.user = { uid: `student-${mock.authUserCount}`, isAnonymous: true, displayName: null };
      return { user: mock.user };
    });
    mock.logout.mockImplementation(async () => {
      mock.user = null;
    });
    mock.getClassByCode.mockImplementation(async (code: string) => {
      if (code === 'ABC123') return classOne;
      if (code === 'DEF456') return classTwo;
      return null;
    });
    mock.getClassById.mockImplementation(async (id: string) => id === 'class-2' ? classTwo : classOne);
    mock.getStudentByUid.mockResolvedValue(null);
    mock.registerStudent.mockResolvedValue(undefined);
    mock.joinGroupAtomic.mockResolvedValue(undefined);
  });

  it('does not resume a classroom from legacy localStorage values alone', () => {
    mock.user = { uid: 'old-student', isAnonymous: true, displayName: null };
    localStorage.setItem('studentClassId', 'class-1');
    localStorage.setItem('studentName', 'Old Student');

    renderJoin();

    expect(screen.getByPlaceholderText('e.g. WRIT26')).toHaveValue('');
    expect(screen.getByPlaceholderText('e.g. Nguyen Van An')).toHaveValue('');
    expect(mock.getClassById).not.toHaveBeenCalled();
    expect(screen.queryByText('Student workspace')).not.toBeInTheDocument();
  });

  it('clears and does not restore a session bound to a different Firebase UID', async () => {
    mock.user = { uid: 'new-auth-uid', isAnonymous: true, displayName: null };
    sessionStorage.setItem('writespace.authRole', 'student');
    sessionStorage.setItem('writespace.studentSession', JSON.stringify({
      uid: 'expired-auth-uid',
      classId: 'class-1',
      groupId: 'group-1',
    }));

    renderJoin();

    expect(await screen.findByPlaceholderText('e.g. WRIT26')).toHaveValue('');
    expect(mock.getClassById).not.toHaveBeenCalled();
    expect(mock.logout).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('writespace.studentSession')).toBeNull();
  });

  it('validates the entered code before registering or granting a student session', async () => {
    renderJoin();
    await submitClassCode('BAD123');

    expect(await screen.findByText('Class not found or no longer active. Please verify the code with your teacher.')).toBeInTheDocument();
    expect(mock.registerStudent).not.toHaveBeenCalled();
    expect(mock.logout).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('writespace.studentSession')).toBeNull();
  });

  it('requires code and name, then lets the student leave and explicitly join a different class', async () => {
    renderJoin();
    await submitClassCode('ABC123');

    expect(await screen.findByText(/You are in Class One/)).toBeInTheDocument();
    expect(mock.registerStudent).toHaveBeenCalledWith({
      uid: 'student-1',
      classId: 'class-1',
      groupId: '',
      name: 'Student One',
    });
    expect(JSON.parse(sessionStorage.getItem('writespace.studentSession') || '{}')).toMatchObject({
      uid: 'student-1',
      classId: 'class-1',
      groupId: null,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Leave class and enter another code' }));
    await screen.findByPlaceholderText('e.g. WRIT26');
    expect(sessionStorage.getItem('writespace.studentSession')).toBeNull();

    await submitClassCode('DEF456');
    expect(await screen.findByText(/You are in Class Two/)).toBeInTheDocument();
    expect(mock.registerStudent).toHaveBeenLastCalledWith({
      uid: 'student-1',
      classId: 'class-2',
      groupId: '',
      name: 'Student One',
    });
    expect(mock.getClassByCode).toHaveBeenNthCalledWith(1, 'ABC123');
    expect(mock.getClassByCode).toHaveBeenNthCalledWith(2, 'DEF456');
    expect(mock.loginStudent).toHaveBeenCalledOnce();
    expect(mock.logout).not.toHaveBeenCalled();
  });

  it('reopens the existing submitted group for the same Firebase student with an updated name', async () => {
    mock.getStudentByUid.mockResolvedValue({
      uid: 'student-1',
      name: 'Original Name',
      groupId: 'group-1',
    });
    mock.groups = [{ ...mock.groups[0], status: 'SUBMITTED', locked: true }];

    renderJoin();
    await submitClassCode('ABC123', 'New Session Name');

    expect(await screen.findByText('Student workspace')).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem('writespace.studentSession') || '{}')).toMatchObject({
      uid: 'student-1',
      classId: 'class-1',
      groupId: 'group-1',
    });
    expect(localStorage.getItem('studentName')).toBe('New Session Name');
    expect(mock.registerStudent).toHaveBeenCalledWith({
      uid: 'student-1',
      classId: 'class-1',
      groupId: '',
      name: 'New Session Name',
    });
    expect(mock.logout).not.toHaveBeenCalled();
  });

  it('lets a new student join a full submitted group for peercheck', async () => {
    mock.getClassByCode.mockResolvedValue({ ...classOne, peercheckEnabled: true });
    mock.groups = [{
      ...mock.groups[0],
      members: [
        { uid: 'old-1', name: 'Student One' },
        { uid: 'old-2', name: 'Student Two' },
        { uid: 'old-3', name: 'Student Three' },
        { uid: 'old-4', name: 'Student Four' },
      ],
      status: 'SUBMITTED',
      locked: false,
      maxMembers: 4,
    }];

    renderJoin();
    await submitClassCode('ABC123');

    const submittedGroup = await screen.findByRole('button', { name: /Blue Group/ });
    expect(submittedGroup).toBeEnabled();
    expect(screen.getByText('Peercheck only · Read-only')).toBeInTheDocument();
    fireEvent.click(submittedGroup);

    await waitFor(() => {
      expect(mock.joinGroupAtomic).toHaveBeenCalledWith(
        'class-1',
        'group-1',
        'student-1',
        'Student One'
      );
    });
    expect(await screen.findByText('Student workspace')).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem('writespace.studentSession') || '{}')).toMatchObject({
      uid: 'student-1',
      classId: 'class-1',
      groupId: 'group-1',
    });
  });

  it('keeps the existing capacity limit for a writing group when peercheck is enabled', async () => {
    mock.getClassByCode.mockResolvedValue({ ...classOne, peercheckEnabled: true });
    mock.groups = [{
      ...mock.groups[0],
      members: [{ uid: 'member-1', name: 'Existing Member' }],
      status: 'WRITING',
      locked: false,
      maxMembers: 1,
    }];

    renderJoin();
    await submitClassCode('ABC123');

    expect(await screen.findByRole('button', { name: /Blue Group/ })).toBeDisabled();
    expect(mock.joinGroupAtomic).not.toHaveBeenCalled();
  });

  it('joins a selected group and navigates to its workspace without signing out', async () => {
    renderJoin();
    await submitClassCode('ABC123');
    await screen.findByText(/You are in Class One/);

    fireEvent.click(screen.getByRole('button', { name: /Blue Group/ }));

    await waitFor(() => {
      expect(mock.joinGroupAtomic).toHaveBeenCalledWith(
        'class-1',
        'group-1',
        'student-1',
        'Student One'
      );
    });
    expect(await screen.findByText('Student workspace')).toBeInTheDocument();
    expect(mock.logout).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem('writespace.studentSession') || '{}')).toMatchObject({
      uid: 'student-1',
      classId: 'class-1',
      groupId: 'group-1',
    });
  });

  it('logs out the Firebase student account and clears local class information', async () => {
    mock.user = { uid: 'student-uid', isAnonymous: true, displayName: null };
    localStorage.setItem('studentClassId', 'class-1');
    localStorage.setItem('studentName', 'Student One');

    renderJoin();
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    await waitFor(() => {
      expect(mock.logout).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem('writespace.studentSession')).toBeNull();
      expect(localStorage.getItem('studentClassId')).toBeNull();
      expect(localStorage.getItem('studentName')).toBeNull();
    });
  });

  it('restores a valid active session after a refresh, but only for the matching authenticated UID', async () => {
    mock.user = { uid: 'student-uid', isAnonymous: true, displayName: null };
    sessionStorage.setItem('writespace.authRole', 'student');
    sessionStorage.setItem('writespace.studentSession', JSON.stringify({
      uid: 'student-uid',
      classId: 'class-1',
      groupId: 'group-1',
    }));
    mock.getStudentByUid.mockResolvedValue({
      uid: 'student-uid',
      name: 'Student One',
      groupId: 'group-1',
    });

    renderJoin();

    await screen.findByText('Student workspace');
    expect(mock.getClassById).toHaveBeenCalledWith('class-1');
    expect(mock.getStudentByUid).toHaveBeenCalledWith('class-1', 'student-uid');
  });

  it('requires a valid six-character code and a name before creating student auth', async () => {
    renderJoin();
    fireEvent.change(screen.getByPlaceholderText('e.g. WRIT26'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. Nguyen Van An'), { target: { value: 'Student One' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Group Selection' }));

    await waitFor(() => {
      expect(screen.getByText('Please enter a valid 6-character class code')).toBeInTheDocument();
    });
    expect(mock.loginStudent).not.toHaveBeenCalled();
  });
});
