import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  createWritingComment: vi.fn(),
  subscribeToWritingComments: vi.fn(),
  commentListener: null as null | ((comments: any[]) => void),
  annotations: [] as never[],
  groups: [] as never[],
}));

vi.mock('@/hooks/useDocument', () => ({
  useDocument: () => ({
    document: {
      classId: 'class-1',
      status: 'SUBMITTED',
      htmlContent: '<p>A submitted student essay.</p>',
      textContent: 'A submitted student essay.',
      version: 3,
      wordCount: 4,
      locked: true,
    },
    loading: false,
  }),
  useAnnotations: () => ({ annotations: mock.annotations, setAnnotations: vi.fn() }),
}));

vi.mock('@/hooks/useClass', () => ({ useClass: () => ({ cls: null }) }));
vi.mock('@/hooks/useGroup', () => ({ useGroups: () => ({ groups: mock.groups }) }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    teacherName: 'Teacher One',
    logout: vi.fn(),
  }),
}));

vi.mock('@/services', () => ({
  updateDocument: vi.fn(),
  lockDocumentState: vi.fn(),
  unlockDocumentState: vi.fn(),
  startReview: vi.fn(),
  completeReview: vi.fn(),
  createAnnotation: vi.fn(),
  resolveAnnotation: vi.fn(),
  deleteAnnotation: vi.fn(),
  subscribeToWritingComments: (groupId: string, callback: (comments: any[]) => void) => {
    mock.commentListener = callback;
    mock.subscribeToWritingComments(groupId, callback);
    callback([]);
    return () => {};
  },
  createWritingComment: mock.createWritingComment,
  returnToStudents: vi.fn(),
  updateWritingComment: vi.fn(),
  deleteWritingReply: vi.fn(),
  softDeleteWritingComment: vi.fn(),
  resolveWritingComment: vi.fn(),
  reopenWritingComment: vi.fn(),
}));

vi.mock('@/components/common', () => ({
  Button: ({ children, onClick, type = 'button', disabled }: any) =>
    React.createElement('button', { type, onClick, disabled }, children),
  StatusBadge: () => null,
  Modal: ({ open, children }: any) => open ? React.createElement('div', null, children) : null,
  Toast: () => null,
}));

vi.mock('@/components/ui', () => ({
  AppHeader: () => null,
  CommentsSidebar: ({ selectedQuote, focusedComment, onAddComment }: any) =>
    React.createElement(
      'div',
      null,
      React.createElement('output', { 'data-testid': 'selected-quote' }, selectedQuote || ''),
      React.createElement('output', { 'data-testid': 'focused-comment' }, focusedComment?.id || ''),
      React.createElement('button', {
        type: 'button',
        onClick: () => onAddComment('Feedback on this passage'),
      }, 'Post comment')
    ),
}));

vi.mock('@/components/editor/WordCounter', () => ({ WordCounter: () => null }));

import { ReviewMode } from '@/pages/teacher/ReviewMode';

describe('teacher text comments on submitted work', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.commentListener = null;
    mock.subscribeToWritingComments.mockReturnValue(() => {});
    mock.createWritingComment.mockResolvedValue('comment-1');
  });

  it('lets a teacher select text, save its anchor, highlight it, and open its comment', async () => {
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/teacher/classes/class-1/groups/group-1/review'] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, {
            path: '/teacher/classes/:classId/groups/:groupId/review',
            element: React.createElement(ReviewMode),
          })
        )
      )
    );

    const essay = screen.getByLabelText('Peercheck essay');
    const range = document.createRange();
    const paragraphText = essay.querySelector('p')?.firstChild;
    expect(paragraphText).toBeTruthy();
    range.setStart(paragraphText!, 2);
    range.setEnd(paragraphText!, 11);
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(essay);

    expect(screen.getByTestId('selected-quote')).toHaveTextContent('submitted');
    fireEvent.click(screen.getByRole('button', { name: 'Post comment' }));

    await waitFor(() => {
      expect(mock.createWritingComment).toHaveBeenCalledWith(expect.objectContaining({
        classId: 'class-1',
        groupId: 'group-1',
        authorId: 'teacher-1',
        authorRole: 'teacher',
        body: 'Feedback on this passage',
        selectedText: 'submitted',
        anchorStart: 2,
        anchorEnd: 11,
      }));
    });

    act(() => mock.commentListener?.([{
      id: 'comment-1',
      classId: 'class-1',
      groupId: 'group-1',
      authorId: 'teacher-1',
      authorName: 'Teacher One',
      authorRole: 'teacher',
      body: 'Feedback on this passage',
      selectedText: 'submitted',
      anchorStart: 2,
      anchorEnd: 11,
      createdAt: 1,
    }]));
    fireEvent.click(screen.getByRole('button', { name: /Show comment by Teacher One/ }));
    expect(screen.getByTestId('focused-comment')).toHaveTextContent('comment-1');
  });
});
