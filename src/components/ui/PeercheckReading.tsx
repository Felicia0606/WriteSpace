import { useMemo, useRef } from 'react';
import { WritingComment, WRITESPACE_HIGHLIGHT_COLORS } from '@/types';
import { cn } from '@/utils';

export interface ReviewSelection { text: string; start: number; end: number }
interface Props {
  content: string;
  comments: WritingComment[];
  activeCommentId?: string;
  onSelect: (selection: ReviewSelection) => void;
  onCommentClick: (id: string) => void;
}

export function PeercheckReading({ content, comments, activeCommentId, onSelect, onCommentClick }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => {
    const ranges = comments.flatMap((comment) => {
      if (comment.parentId || comment.isDeleted || !comment.selectedText) return [];
      const quote = comment.selectedText;
      let start = comment.anchorStart ?? -1;
      if (start < 0 || content.slice(start, start + quote.length) !== quote) {
        // Older comments only stored a quote. Only anchor unambiguous matches.
        start = content.indexOf(quote);
        if (start < 0 || content.indexOf(quote, start + 1) !== -1) return [];
      }
      return [{ start, end: start + quote.length, comment }];
    });
    const boundaries = [...new Set([0, content.length, ...ranges.flatMap((r) => [r.start, r.end])])].sort((a, b) => a - b);
    return boundaries.slice(0, -1).map((start, i) => ({
      start,
      text: content.slice(start, boundaries[i + 1]),
      comments: ranges.filter((r) => r.start <= start && r.end >= boundaries[i + 1]).map((r) => r.comment),
    }));
  }, [content, comments]);

  const captureSelection = () => {
    const selection = window.getSelection();
    if (!root.current || !selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!root.current.contains(range.startContainer) || !root.current.contains(range.endContainer)) return;
    const raw = range.toString();
    const text = raw.trim();
    if (!text) return;
    const before = range.cloneRange();
    before.selectNodeContents(root.current);
    before.setEnd(range.startContainer, range.startOffset);
    const start = before.toString().length + raw.length - raw.trimStart().length;
    onSelect({ text, start, end: start + text.length });
  };

  return (
    <div ref={root} onMouseUp={captureSelection} onKeyUp={captureSelection} onTouchEnd={captureSelection}
      aria-label="Peercheck essay" className="whitespace-pre-wrap break-words select-text">
      {segments.map((segment) => {
        if (!segment.comments.length) return <span key={segment.start}>{segment.text}</span>;
        const selected = segment.comments.find((c) => c.id === activeCommentId) || segment.comments[0];
        const openComment = () => {
          if (!window.getSelection()?.isCollapsed) return;
          const index = segment.comments.findIndex((c) => c.id === activeCommentId);
          onCommentClick(segment.comments[(index + 1) % segment.comments.length].id);
        };
        return <mark key={segment.start} role="button" tabIndex={0}
          aria-label={`Show comment by ${selected.authorName}: ${segment.text}`}
          title={segment.comments.length > 1 ? 'Click to cycle through comments on this text' : 'Click to read comment'}
          onClick={openComment}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onCommentClick(selected.id); } }}
          style={{ backgroundColor: WRITESPACE_HIGHLIGHT_COLORS[selected.highlightColor || 'orange'].bg }}
          className={cn('cursor-pointer rounded-sm text-inherit focus:outline-none focus:ring-2 focus:ring-orange-500',
            segment.comments.some((c) => c.id === activeCommentId) ? 'ring-2 ring-orange-500' : undefined)}>
          {segment.text}
        </mark>;
      })}
    </div>
  );
}
