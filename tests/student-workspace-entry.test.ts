import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  document: null as { classId: string; status: string; locked: boolean } | null,
  documentLoading: true,
  groups: [] as never[],
  annotations: [] as never[],
  studentResponses: [] as Array<{
    student: { uid: string; groupId: string } | null;
    loading: boolean;
  }>,
  logout: vi.fn(),
  subscribeToVotes: vi.fn(),
}));

vi.mock('@/hooks/useDocument', () => ({
  useDocument: () => ({ document: mock.document, loading: mock.documentLoading }),
  useAnnotations: () => ({ annotations: mock.annotations, loading: false }),
}));

vi.mock('@/hooks/useGroup', () => ({
  useGroups: () => ({ groups: mock.groups, loading: false }),
  useStudent: (classId: string | null) => {
    if (!classId) return { student: null, loading: false };
    return mock.studentResponses.shift() ?? { student: null, loading: true };
  },
}));

vi.mock('@/hooks/useClass', () => ({ useClass: () => ({ cls: null }) }));
vi.mock('@/hooks/usePresence', () => ({ usePresence: () => ({}) }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'student-1', isAnonymous: true, displayName: null },
    logout: mock.logout,
  }),
}));
vi.mock('@/services', () => ({
  updateDocument: vi.fn(),
  submitDocument: vi.fn(),
  subscribeToVotes: mock.subscribeToVotes,
  castVoteAtomic: vi.fn(),
  cancelVoteAtomic: vi.fn(),
  subscribeToWritingComments: vi.fn(),
  createWritingComment: vi.fn(),
  getDocument: vi.fn(),
  submitExpiredGroup: vi.fn(),
  updateWritingTitle: vi.fn(),
  updateWritingComment: vi.fn(),
  deleteWritingReply: vi.fn(),
  softDeleteWritingComment: vi.fn(),
}));
vi.mock('@/hooks/useDocuments', () => ({ fetchDocuments: vi.fn() }));

import { StudentWorkspace } from '@/pages/student/StudentWorkspace';

describe('student workspace entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    sessionStorage.setItem('writespace.authRole', 'student');
    sessionStorage.setItem('writespace.studentSession', JSON.stringify({
      uid: 'student-1',
      classId: 'class-1',
      groupId: 'group-1',
    }));
    mock.document = null;
    mock.documentLoading = true;
    mock.studentResponses = [];
    mock.subscribeToVotes.mockReturnValue(() => {});
  });

  it('waits for the new class membership request instead of signing out on its stale loading state', () => {
    const view = render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/student/workspace/group-1'] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, {
            path: '/student/workspace/:groupId',
            element: React.createElement(StudentWorkspace),
          }),
          React.createElement(Route, {
            path: '/join',
            element: React.createElement('div', null, 'Join page'),
          })
        )
      )
    );

    mock.document = { classId: 'class-1', status: 'WRITING', locked: false };
    mock.documentLoading = false;
    mock.studentResponses = [
      { student: null, loading: false },
      { student: null, loading: true },
    ];

    act(() => view.rerender(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/student/workspace/group-1'] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, {
            path: '/student/workspace/:groupId',
            element: React.createElement(StudentWorkspace),
          }),
          React.createElement(Route, {
            path: '/join',
            element: React.createElement('div', null, 'Join page'),
          })
        )
      )
    ));

    expect(mock.logout).not.toHaveBeenCalled();
    expect(screen.queryByText('Join page')).not.toBeInTheDocument();
    expect(screen.getByText('Connecting to student writing workspace...')).toBeInTheDocument();
  });
});
