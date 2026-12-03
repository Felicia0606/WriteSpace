import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  editorOptions: null as any,
  createWritingComment: vi.fn(),
  subscribeToWritingComments: vi.fn(),
  annotations: [] as never[],
  groups: [] as never[],
}));

vi.mock('@tiptap/react', () => ({
  useEditor: (options: any) => {
    mock.editorOptions = options;
    return { setEditable: vi.fn() };
  },
  EditorContent: () => null,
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
  subscribeToWritingComments: mock.subscribeToWritingComments,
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
  CommentsSidebar: ({ selectedQuote, onAddComment }: any) =>
    React.createElement(
      'div',
      null,
      React.createElement('output', { 'data-testid': 'selected-quote' }, selectedQuote || ''),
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
    mock.editorOptions = null;
    mock.subscribeToWritingComments.mockReturnValue(() => {});
    mock.createWritingComment.mockResolvedValue('comment-1');
  });

  it('lets a teacher select text in read-only review and attach a comment to that passage', async () => {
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

    expect(mock.editorOptions.editable).toBe(false);
    act(() => mock.editorOptions.onSelectionUpdate({
      editor: {
        state: {
          selection: { from: 0, to: 8 },
          doc: { textBetween: () => 'submitted' },
        },
      },
    }));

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
      }));
    });
  });
});
