import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  user: null as { uid: string; isAnonymous: boolean; displayName: string | null } | null,
  loginTeacherGuest: vi.fn(),
  loginTeacher: vi.fn(),
  loginGoogle: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: mock.user,
    loading: false,
    loginTeacherGuest: mock.loginTeacherGuest,
    loginTeacher: mock.loginTeacher,
    loginGoogle: mock.loginGoogle,
    logout: mock.logout,
  }),
}));

import { TeacherLogin } from '@/pages/auth/TeacherLogin';

describe('Teacher name login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mock.user = null;
    mock.loginTeacherGuest.mockResolvedValue({ user: { uid: 'teacher-guest' } });
    mock.loginTeacher.mockResolvedValue({ user: { uid: 'email-teacher', isAnonymous: false } });
    mock.loginGoogle.mockResolvedValue({ user: { uid: 'google-teacher', isAnonymous: false } });
    mock.logout.mockResolvedValue(undefined);
  });

  const renderLogin = () =>
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/teacher/login'] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, { path: '/teacher/login', element: React.createElement(TeacherLogin) }),
          React.createElement(Route, { path: '/teacher/dashboard', element: React.createElement('div', null, 'Teacher dashboard') })
        )
      )
    );

  it('does not reuse a student anonymous account when the names match', async () => {
    mock.user = { uid: 'student-uid', isAnonymous: true, displayName: null };
    localStorage.setItem('studentName', 'Student One');
    renderLogin();

    fireEvent.change(screen.getByPlaceholderText('Enter your name (e.g. Teacher Sarah)'), {
      target: { value: '  student   one ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Name' }));

    await screen.findByText('Teacher dashboard');
    expect(mock.logout).toHaveBeenCalledOnce();
    expect(mock.loginTeacherGuest).toHaveBeenCalledWith('student   one');
    expect(localStorage.getItem('studentName')).toBeNull();
    expect(localStorage.getItem('teacherAuthUid')).toBe('teacher-guest');
  });

  it('reuses the current anonymous account only when it is marked as a teacher account', async () => {
    mock.user = { uid: 'teacher-uid', isAnonymous: true, displayName: 'Teacher One' };
    localStorage.setItem('teacherAuthUid', 'teacher-uid');
    renderLogin();

    fireEvent.change(screen.getByPlaceholderText('Enter your name (e.g. Teacher Sarah)'), {
      target: { value: 'Teacher One' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Name' }));

    await screen.findByText('Teacher dashboard');
    expect(mock.logout).not.toHaveBeenCalled();
    expect(mock.loginTeacherGuest).toHaveBeenCalledWith('Teacher One');
    expect(sessionStorage.getItem('writespace.authRole')).toBe('teacher');
  });

  it('preserves Google teacher authentication and routes to the teacher dashboard', async () => {
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

    await screen.findByText('Teacher dashboard');
    expect(mock.loginGoogle).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('writespace.authRole')).toBe('teacher');
  });

  it('preserves email teacher authentication and routes to the teacher dashboard', async () => {
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Or continue with email' }));
    fireEvent.change(screen.getByPlaceholderText('teacher@school.edu'), {
      target: { value: 'teacher@example.test' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'secret-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In with Email' }));

    await screen.findByText('Teacher dashboard');
    expect(mock.loginTeacher).toHaveBeenCalledWith('teacher@example.test', 'secret-password');
    expect(sessionStorage.getItem('writespace.authRole')).toBe('teacher');
  });
});
