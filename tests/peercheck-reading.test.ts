import { createElement as h } from 'react';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeercheckReading } from '@/components/ui/PeercheckReading';
import { CommentsSidebar } from '@/components/ui/CommentsSidebar';
import { WritingComment } from '@/types';
const comment = (overrides: Partial<WritingComment> = {}): WritingComment => ({
  id: 'c1', classId: 'class', groupId: 'group', authorId: 'student', authorName: 'Alice',
  authorRole: 'student', body: 'Please explain this.', createdAt: 1,
  selectedText: 'word', anchorStart: 5, anchorEnd: 9, ...overrides,
});
afterEach(() => { cleanup(); window.getSelection()?.removeAllRanges(); });
describe('Peercheck text and comment navigation', () => {
  it('renders rich HTML with separate paragraphs in Peercheck', () => {
    const { container } = render(h(PeercheckReading, {
      content: 'First paragraph\nSecond paragraph',
      richHtml: '<p>First paragraph</p><p>Second paragraph</p>',
      comments: [],
      onSelect: vi.fn(),
      onCommentClick: vi.fn(),
    }));
    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(container.textContent).toContain('First paragraph');
    expect(container.textContent).toContain('Second paragraph');
  });
  it('highlights the selected occurrence and opens its comment', () => {
    const open = vi.fn();
    const { container } = render(h(PeercheckReading, { content: 'word word', comments: [comment()], onSelect: vi.fn(), onCommentClick: open }));
    expect(container.querySelector('mark')?.previousSibling?.textContent).toBe('word ');
    fireEvent.click(screen.getByRole('button'));
    expect(open).toHaveBeenCalledWith('c1');
    expect(container.textContent).toBe('word word');
  });
  it('captures exact offsets including selection across highlight boundaries', () => {
    const select = vi.fn();
    render(h(PeercheckReading, { content: 'word word', comments: [comment()], onSelect: select, onCommentClick: vi.fn() }));
    const essay = screen.getByLabelText('Peercheck essay');
    const range = document.createRange();
    range.setStart(essay.firstChild!.firstChild!, 2);
    range.setEnd(essay.lastChild!.firstChild!, 3);
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(essay);
    expect(select).toHaveBeenCalledWith({ text: 'rd wor', start: 2, end: 8 });
  });
  it('does not open a comment while selecting highlighted text', () => {
    const open = vi.fn();
    render(h(PeercheckReading, { content: 'word word', comments: [comment()], onSelect: vi.fn(), onCommentClick: open }));
    const mark = screen.getByRole('button');
    const range = document.createRange(); range.selectNodeContents(mark);
    window.getSelection()!.addRange(range);
    fireEvent.click(mark);
    expect(open).not.toHaveBeenCalled();
  });
  it('preserves overlapping comments and cycles through them', () => {
    const open = vi.fn();
    render(h(PeercheckReading, { content: 'word word', activeCommentId: 'c1', comments: [comment(), comment({ id: 'c2' })], onSelect: vi.fn(), onCommentClick: open }));
    fireEvent.click(screen.getByRole('button'));
    expect(open).toHaveBeenCalledWith('c2');
  });
  it('omits deleted highlights and ambiguous legacy quotes', () => {
    const { container } = render(h(PeercheckReading, { content: 'word word', comments: [comment({ isDeleted: true }), comment({ id: 'old', anchorStart: null })], onSelect: vi.fn(), onCommentClick: vi.fn() }));
    expect(container.querySelector('mark')).toBeNull();
  });
  it('opens a resolved comment even when the sidebar initially filters it out', () => {
    render(h(CommentsSidebar, { comments: [comment({ status: 'resolved' })], focusedComment: { id: 'c1', request: 1 }, canComment: false, selectedQuote: null, highlightColor: 'orange', onHighlightColorChange: vi.fn(), onClearSelection: vi.fn(), onAddComment: vi.fn() }));
    expect(screen.getByText('Please explain this.')).toBeVisible();
    expect(document.activeElement).toContainElement(screen.getByText('Please explain this.'));
  });
});
