import { useEffect, useMemo, useRef } from 'react';
import { WritingComment, WRITESPACE_HIGHLIGHT_COLORS } from '@/types';
import { cn } from '@/utils';
import { sanitizeRichHtml } from '@/utils';

export interface ReviewSelection { text: string; start: number; end: number }
interface Props {
  content: string;
  richHtml?: string;
  comments: WritingComment[];
  activeCommentId?: string;
  onSelect: (selection: ReviewSelection) => void;
  onCommentClick: (id: string) => void;
}

export function PeercheckReading({ content, richHtml, comments, activeCommentId, onSelect, onCommentClick }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const richContent = richHtml ? sanitizeRichHtml(richHtml) : '';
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

  useEffect(() => {
    if (!richContent || !root.current) return;
    const currentRoot = root.current;
    const richRoot = currentRoot.firstElementChild;
    if (richRoot) richRoot.innerHTML = richContent;
    const plainText = currentRoot.textContent || '';
    const ranges = comments.flatMap((comment) => {
      if (comment.parentId || comment.isDeleted || !comment.selectedText) return [];
      const quote = comment.selectedText;
      let start = plainText.indexOf(quote);
      if (start < 0) return [];
      if (plainText.indexOf(quote, start + 1) !== -1 && comment.anchorStart != null) {
        const anchorText = content.slice(comment.anchorStart, comment.anchorEnd ?? comment.anchorStart + quote.length);
        if (anchorText === quote) {
          const richOffset = plainText.indexOf(quote, Math.max(0, comment.anchorStart));
          if (richOffset >= 0) start = richOffset;
        }
      }
      return [{ start, end: start + quote.length, comment }];
    });

    if (!ranges.length) return;

    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(currentRoot, NodeFilter.SHOW_TEXT);
    let textNode = walker.nextNode();
    while (textNode) {
      textNodes.push(textNode as Text);
      textNode = walker.nextNode();
    }

    let absoluteOffset = 0;
    textNodes.forEach((node) => {
      if (!node.parentNode) return;
      const nodeStart = absoluteOffset;
      const nodeText = node.data;
      const nodeEnd = nodeStart + nodeText.length;
      const boundaries = [...new Set([
        nodeStart,
        nodeEnd,
        ...ranges.flatMap((range) => [
          Math.max(nodeStart, range.start),
          Math.min(nodeEnd, range.end),
        ]),
      ])].filter((boundary) => boundary >= nodeStart && boundary <= nodeEnd).sort((a, b) => a - b);
      absoluteOffset = nodeEnd;
      if (boundaries.length <= 2) return;

      const fragment = document.createDocumentFragment();
      for (let i = 0; i < boundaries.length - 1; i++) {
        const start = boundaries[i];
        const end = boundaries[i + 1];
        if (end <= start) continue;
        const text = nodeText.slice(start - nodeStart, end - nodeStart);
        const matching = ranges.filter((range) => range.start < end && range.end > start);
        if (!matching.length) {
          fragment.appendChild(document.createTextNode(text));
          continue;
        }
        const selected = matching.find((range) => range.comment.id === activeCommentId)?.comment
          || matching[0].comment;
        const mark = document.createElement('mark');
        mark.textContent = text;
        mark.setAttribute('role', 'button');
        mark.setAttribute('tabindex', '0');
        mark.setAttribute('aria-label', `Show comment by ${selected.authorName}: ${text}`);
        mark.style.backgroundColor = WRITESPACE_HIGHLIGHT_COLORS[selected.highlightColor || 'orange'].bg;
        mark.className = cn(
          'cursor-pointer rounded-sm text-inherit focus:outline-none focus:ring-2 focus:ring-orange-500',
          matching.some((range) => range.comment.id === activeCommentId) ? 'ring-2 ring-orange-500' : undefined,
        );
        mark.addEventListener('click', (event) => {
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed) return;
          event.stopPropagation();
          const index = matching.findIndex((range) => range.comment.id === activeCommentId);
          onCommentClick(matching[(index + 1) % matching.length].comment.id);
        });
        mark.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onCommentClick(selected.id);
          }
        });
        fragment.appendChild(mark);
      }
      node.parentNode.replaceChild(fragment, node);
    });
  }, [richContent, comments, activeCommentId, content, onCommentClick]);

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
      aria-label="Peercheck essay"
      className={richContent
        ? 'break-words select-text [&_p]:mb-4 [&_p:last-child]:mb-0 [&_h1]:mb-4 [&_h1]:text-3xl [&_h1]:font-bold [&_h2]:mb-3 [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:mb-2 [&_h3]:text-xl [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mb-1'
        : 'whitespace-pre-wrap break-words select-text'}>
      {richContent ? <div dangerouslySetInnerHTML={{ __html: richContent }} /> : segments.map((segment) => {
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
