import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  user: null as { isAnonymous: boolean; displayName: string | null } | null,
  loginTeacherGuest: vi.fn(),
  loginTeacher: vi.fn(),
  loginGoogle: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: mock.user,
    loading: false,
    loginTeacherGuest: mock.loginTeacherGuest,
    loginTeacher: mock.loginTeacher,
    loginGoogle: mock.loginGoogle,
  }),
}));

import { TeacherLogin } from '@/pages/auth/TeacherLogin';

describe('Teacher name login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mock.user = null;
    mock.loginTeacherGuest.mockResolvedValue(undefined);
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

  it('reuses the current anonymous account when the student name matches', async () => {
    mock.user = { isAnonymous: true, displayName: null };
    localStorage.setItem('studentName', 'Student One');
    renderLogin();

    fireEvent.change(screen.getByPlaceholderText('Enter your name (e.g. Teacher Sarah)'), {
      target: { value: '  student   one ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Name' }));

    await screen.findByText('Teacher dashboard');
    expect(mock.loginTeacherGuest).not.toHaveBeenCalled();
    expect(localStorage.getItem('teacherName')).toBe('student   one');
  });

  it('creates a guest account when there is no matching anonymous account', async () => {
    mock.user = { isAnonymous: true, displayName: 'Student One' };
    renderLogin();

    fireEvent.change(screen.getByPlaceholderText('Enter your name (e.g. Teacher Sarah)'), {
      target: { value: 'Teacher Two' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Name' }));

    await waitFor(() => expect(mock.loginTeacherGuest).toHaveBeenCalledWith('Teacher Two'));
  });
});
