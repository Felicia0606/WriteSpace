import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, StatusBadge, Modal, Toast } from '@/components/common';
import {
  Logo,
  Avatar,
  VoteButton,
  VoteCount,
  WinnerBadge,
  CommentsSidebar,
  ClassPromptImage,
} from '@/components/ui';
import { CollaborativeEditor } from '@/components/editor/CollaborativeEditor';
import { PeercheckReading, ReviewSelection } from '@/components/ui/PeercheckReading';
import { AnnotationHighlighter } from '@/components/editor/AnnotationHighlighter';
import { WordCounter } from '@/components/editor/WordCounter';
import { useDocument, useAnnotations } from '@/hooks/useDocument';
import { fetchDocuments } from '@/hooks/useDocuments';
import { useClass } from '@/hooks/useClass';
import { useGroups, useStudent } from '@/hooks/useGroup';
import { usePresence } from '@/hooks/usePresence';
import { useAuth } from '@/hooks/useAuth';
import {
  updateDocument,
  submitDocument,
  subscribeToVotes,
  castVoteAtomic,
  cancelVoteAtomic,
  subscribeToWritingComments,
  createWritingComment,
  getDocument,
  submitExpiredGroup,
  updateWritingTitle,
  updateWritingComment,
  deleteWritingReply,
  softDeleteWritingComment,
} from '@/services';
import {
  PresenceEntry,
  Vote,
  WritingComment,
  HighlightColor,
  Document as WritingDoc,
} from '@/types';
import { BRANDING } from '@/config/branding';
import { debounce, calculateWinners, clampVotesPerStudent, sanitizeRichHtml } from '@/utils';
import {
  clearStudentSession,
  getAuthRole,
  getStudentSession,
} from '@/utils/studentSession';
import {
  ArrowLeft,
  CheckCircle2,
  Send,
  Check,
  AlertCircle,
  MessageSquare,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Lock,
  Save,
  Clock3,
  BookOpen,
  Users,
  LogOut,
} from 'lucide-react';

export function StudentWorkspace() {
  const { groupId: rawGroupId } = useParams<{ groupId: string }>();
  const groupId = rawGroupId || null;
  const navigate = useNavigate();

  const { document, loading } = useDocument(groupId);
  const { annotations } = useAnnotations(groupId);
  const { user, logout } = useAuth();
  const logoutRef = useRef(logout);
  const invalidSessionHandling = useRef(false);

  // Load class and groups safely to extract group name and writing topic
  const classId = document?.classId ?? null;
  const { cls } = useClass(classId);
  const { groups } = useGroups(classId);
  const { student, loading: studentLoading } = useStudent(classId, user?.uid ?? null);
  const membershipKey = classId && user?.uid ? `${classId}:${user.uid}` : null;
  const [studentLoadedForKey, setStudentLoadedForKey] = useState<string | null>(null);
  const currentGroup = groups.find((g) => g.id === groupId);
  const isEmailWriting = cls?.writingFormat === 'EMAIL';
  const studentSession = user?.uid ? getStudentSession(user.uid) : null;

  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  useEffect(() => {
    if (membershipKey && !studentLoading) {
      setStudentLoadedForKey(membershipKey);
    }
  }, [membershipKey, studentLoading, student]);

  useEffect(() => {
    if (
      loading ||
      studentLoading ||
      !membershipKey ||
      studentLoadedForKey !== membershipKey ||
      invalidSessionHandling.current
    ) return;
    const validSession = !!(
      user?.isAnonymous &&
      getAuthRole() === 'student' &&
      studentSession &&
      studentSession.classId === classId &&
      studentSession.groupId === groupId &&
      student?.groupId === groupId
    );
    if (validSession) return;

    invalidSessionHandling.current = true;
    const shouldSignOut = getAuthRole() === 'student';
    clearStudentSession();
    void (async () => {
      try {
        if (shouldSignOut) await logoutRef.current();
      } catch (error) {
        console.error('Failed to clear an invalid student authentication session:', error);
      } finally {
        navigate('/join', { replace: true });
      }
    })();
  }, [classId, groupId, loading, membershipKey, student, studentLoading, studentLoadedForKey, studentSession, user?.isAnonymous, navigate]);

  const handleLeaveClass = () => {
    if (invalidSessionHandling.current) return;
    invalidSessionHandling.current = true;
    clearStudentSession();
    navigate('/join', { replace: true });
  };

  const [essayTitle, setEssayTitle] = useState('');
  const titleDirty = useRef(false);
  const pendingTitle = useRef('');
  const [emailRecipient, setEmailRecipient] = useState('');
  const emailRecipientDirty = useRef(false);
  const pendingEmailRecipient = useRef('');
  const latestDraft = useRef<Partial<WritingDoc>>({});
  const autoSubmitting = useRef(false);
  const nextAutoSubmitAttempt = useRef(0);
  const [content, setContent] = useState('');
  const [htmlContent, setHtmlContent] = useState('');
  const [wordCount, setWordCount] = useState(0);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [isPromptExpanded, setIsPromptExpanded] = useState(true);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [votes, setVotes] = useState<Vote[]>([]);
  const [votingGroupId, setVotingGroupId] = useState<string | null>(null);
  const [isCancellingVote, setIsCancellingVote] = useState(false);
  const [reviewGroupId, setReviewGroupId] = useState<string | null>(null);
  const [reviewDoc, setReviewDoc] = useState<WritingDoc | null>(null);
  const [reviewComments, setReviewComments] = useState<WritingComment[]>([]);
  const [selectedAnchor, setSelectedAnchor] = useState<ReviewSelection | null>(null);
  const [focusedComment, setFocusedComment] = useState<{ id: string; request: number } | null>(null);
  const [selectedQuote, setSelectedQuote] = useState<string | null>(null);
  const [highlightColor, setHighlightColor] = useState<HighlightColor>('orange');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'warning' | 'info' } | null>(null);

  // Student username & presence tracking in RTDB
  const userName = user?.displayName || localStorage.getItem('studentName') || (user?.isAnonymous ? 'Student' : 'User');
  const userColor = '#16a34a'; // Green accent for student presence
  const peers = usePresence(classId, groupId, user?.uid ?? null, userName);

  // Subscribe to class votes
  useEffect(() => {
    if (!classId) return;
    const unsub = subscribeToVotes(classId, setVotes);
    return () => unsub();
  }, [classId]);

  // Synchronized timer ticker
  useEffect(() => {
    if (!cls?.timerEndsAt || cls.timerPausedAt) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);

    }, 500);
    return () => window.clearInterval(interval);
  }, [classId, cls?.timerEndsAt, cls?.timerPausedAt, cls?.timerFinalizedAt]);

  const allSubmitted = groups.length > 0 && groups.every((g) => ['SUBMITTED', 'REVIEWING', 'REVIEWED'].includes(g.status));
  const canPeercheck = cls?.peercheckEnabled === true && allSubmitted;
  useEffect(() => {
    if (!canPeercheck) { setReviewGroupId(null); setSelectedQuote(null); }
  }, [canPeercheck]);

  useEffect(() => {
    setSelectedQuote(null);
    setSelectedAnchor(null);
    setFocusedComment(null);
  }, [reviewGroupId]);

  // Load peer review document & comments when reviewing another group
  useEffect(() => {
    if (!reviewGroupId) {
      setReviewDoc(null);
      setReviewComments([]);
      return;
    }
    let active = true;
    setReviewDoc(null);
    setReviewComments([]);
    getDocument(reviewGroupId).then((value) => { if (active) setReviewDoc(value); })
      .catch(() => { if (active) setToast({ message: 'Could not load this writing.', type: 'error' }); });
    const unsub = subscribeToWritingComments(reviewGroupId, setReviewComments);
    return () => { active = false; unsub(); };
  }, [reviewGroupId]);

  // Filter online group members
  const peerList = Object.entries(peers || {});
  const onlinePeers = peerList.filter(([, p]: [string, PresenceEntry]) => p?.online === true);
  const onlineCount = onlinePeers.length;
  const maxVisibleAvatars = 4;
  const visibleAvatars = onlinePeers.slice(0, maxVisibleAvatars);
  const remainingCount = onlineCount - maxVisibleAvatars;

  const timerInfo = useMemo(() => {
    if (!cls?.timerStartedAt && !cls?.timerEndsAt) return null;
    if (cls.timerPausedAt) {
      return { status: 'paused' as const, remaining: Math.max(0, cls.timerRemainingSeconds ?? 0) };
    }
    if (cls.timerEndsAt) {
      const rem = Math.max(0, Math.ceil((cls.timerEndsAt - nowTick) / 1000));
      return { status: rem <= 0 ? ('expired' as const) : ('running' as const), remaining: rem };
    }
    return null;
  }, [cls, nowTick]);

  const hasTimerStarted = Boolean(cls?.timerStartedAt);
  const isTimerExpired = timerInfo?.status === 'expired';
  const canSaveDraft = useRef(false);
  canSaveDraft.current = hasTimerStarted && document?.status === 'WRITING' && !document?.locked && !isTimerExpired;

  useEffect(() => {
    if (!isTimerExpired || !classId || !groupId || document?.status !== 'WRITING' || autoSubmitting.current || Date.now() < nextAutoSubmitAttempt.current) return;
    autoSubmitting.current = true;
    nextAutoSubmitAttempt.current = Date.now() + 5000;
    submitExpiredGroup(classId, groupId, {
      ...latestDraft.current,
      updatedBy: user?.uid || '',
    })
      .then(() => setToast({ message: 'Time is up. Your group writing has been submitted.', type: 'success' }))
      .catch((error) => setToast({ message: error.message || 'Auto-submit failed. Reconnecting to retry...', type: 'error' }))
      .finally(() => { autoSubmitting.current = false; });
  }, [isTimerExpired, classId, groupId, document?.status, user?.uid, nowTick]);

  useEffect(() => {
    if (!titleDirty.current) setEssayTitle(document?.title || '');
  }, [document?.title]);

  useEffect(() => {
    if (!emailRecipientDirty.current) setEmailRecipient(document?.emailRecipient || '');
  }, [document?.emailRecipient]);

  const saveTitle = useMemo(() => debounce(async (title: string) => {
    if (!hasTimerStarted || !groupId || !user?.uid) return;
    try {
      await updateWritingTitle(groupId, title, user.uid);
      if (pendingTitle.current === title) {
        titleDirty.current = false;
        setSaveStatus('saved');
      }
    } catch (error) {
      setSaveStatus('error');
      setToast({ message: error instanceof Error ? error.message : 'Could not save title.', type: 'error' });
    }
  }, 450), [groupId, hasTimerStarted, user?.uid]);

  const saveEmailRecipient = useMemo(() => debounce(async (recipient: string) => {
    if (!groupId || !user?.uid || !canSaveDraft.current) return;
    try {
      await updateDocument(groupId, { emailRecipient: recipient, updatedBy: user.uid });
      if (pendingEmailRecipient.current === recipient) {
        emailRecipientDirty.current = false;
        setSaveStatus('saved');
      }
    } catch (error) {
      setSaveStatus('error');
      setToast({
        message: error instanceof Error ? error.message : 'Could not save the email recipient.',
        type: 'error',
      });
    }
  }, 450), [groupId, user?.uid]);

  // Peer review & voting derived state
  const isGroupMember = !!user?.uid && !!currentGroup && (
    currentGroup.members.some((member) => member.uid === user.uid) ||
    currentGroup.memberIds?.includes(user.uid) === true ||
    student?.groupId === currentGroup.id
  );
  const isOwnGroupByRoute = !!user?.uid && !!groupId && (
    student?.groupId === groupId ||
    currentGroup?.members.some((member) => member.uid === user.uid) ||
    currentGroup?.memberIds?.includes(user.uid) === true
  );
  const isJoinedGroupMember = isGroupMember || isOwnGroupByRoute;

  const submittedGroups = useMemo(
    () =>
      groups.filter(
        (g) => g.status === 'SUBMITTED' || g.status === 'REVIEWING' || g.status === 'REVIEWED'
      ),
    [groups]
  );
  const [submittedDocs, setSubmittedDocs] = useState<WritingDoc[]>([]);

  useEffect(() => {
    if (submittedGroups.length === 0) {
      setSubmittedDocs([]);
      return;
    }

    let active = true;
    fetchDocuments(submittedGroups.map((group) => group.id))
      .then((docs) => {
        if (active) setSubmittedDocs(docs);
      })
      .catch(() => {
        if (active) setSubmittedDocs([]);
      });

    return () => {
      active = false;
    };
  }, [submittedGroups]);

  const votesByGroup = useMemo(() => {
    const map: Record<string, { count: number; names: string[]; hasVoted: boolean }> = {};
    for (const v of votes) {
      if (!map[v.groupId]) map[v.groupId] = { count: 0, names: [], hasVoted: false };
      map[v.groupId].count += 1;
      map[v.groupId].names.push(v.voterName);
      if (user?.uid && v.voterUid === user.uid) {
        map[v.groupId].hasVoted = true;
      }
    }
    return map;
  }, [votes, user?.uid]);

  const { winnerIds } = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [gid, info] of Object.entries(votesByGroup)) counts[gid] = info.count;
    return calculateWinners(groups, counts);
  }, [groups, votesByGroup]);

  const votesUsed = useMemo(() => {
    if (!user?.uid) return 0;
    return votes.filter((v) => v.voterUid === user.uid).length;
  }, [votes, user?.uid]);

  const maxVotesAllowed = clampVotesPerStudent(cls?.votesPerStudent ?? 1);
  const remainingVotes = Math.max(0, maxVotesAllowed - votesUsed);

  // Debounced auto-save to Firestore (~450ms WriteSpace target)
  const debouncedSave = useMemo(
    () =>
      debounce(async (text: string, html: string, wc: number) => {
        if (!groupId || !canSaveDraft.current) return;
        setSaveStatus('saving');
        try {
          await updateDocument(groupId, {
            textContent: sanitizeRichHtml(text),
            htmlContent: sanitizeRichHtml(html),
            wordCount: wc,
            updatedAt: Date.now(),
            updatedBy: user?.uid || '',
          });
          setSaveStatus('saved');
        } catch (err) {
          console.error('Failed to save snapshot:', err);
          setSaveStatus('error');
        }
      }, 450),
    [groupId, user?.uid, isTimerExpired]
  );

  const handleContentChange = useCallback(
    (text: string) => {
      setContent(text);
      const wc = text.trim().split(/\s+/).filter(Boolean).length;
      setWordCount(wc);
      setSaveStatus('saving');
    },
    [debouncedSave]
  );

  const handleHtmlChange = useCallback(
    (html: string) => {
      setHtmlContent(html);
      const element = window.document.createElement('div');
      element.innerHTML = html;
      const text = element.textContent || '';
      setContent(text);
      const wc = text.trim().split(/\s+/).filter(Boolean).length;
      setWordCount(wc);
      latestDraft.current = { ...latestDraft.current, textContent: text, htmlContent: sanitizeRichHtml(html), wordCount: wc };
      debouncedSave(text, html, wc);
    },
    [debouncedSave]
  );

  // Sync document content on initial load
  useEffect(() => {
    if (document?.textContent && !content) {
      setContent(document.textContent);
      setHtmlContent(document.htmlContent || document.textContent);
      setWordCount(document.wordCount || 0);
    }
  }, [document, content]);

  // Manual save trigger (Save Draft)
  const handleManualSave = async () => {
    if (!groupId || !hasTimerStarted || document?.status !== 'WRITING' || document.locked || isTimerExpired) return;
    setSaveStatus('saving');
    try {
      await updateDocument(groupId, {
        title: essayTitle,
        ...(isEmailWriting ? { emailRecipient } : {}),
        htmlContent: sanitizeRichHtml(htmlContent),
        textContent: content,
        wordCount,
        updatedAt: Date.now(),
        updatedBy: user?.uid || '',
      });
      setSaveStatus('saved');
      setToast({ message: 'Draft saved to classroom cloud', type: 'success' });
    } catch (err: any) {
      setSaveStatus('error');
      setToast({ message: err.message || 'Failed to save draft', type: 'error' });
    }
  };

  // Submit flow
  const handleConfirmSubmit = async () => {
    if (!groupId || !hasTimerStarted || document?.status !== 'WRITING' || isTimerExpired) return;
    if (isEmailWriting && (!emailRecipient.trim() || !essayTitle.trim())) {
      setToast({ message: 'Enter the email recipient and subject before submitting.', type: 'error' });
      return;
    }
    setSubmitLoading(true);
    try {
      // Save current content first if any changes exist
      await updateDocument(groupId, {
        title: essayTitle,
        ...(isEmailWriting ? { emailRecipient } : {}),
        htmlContent: sanitizeRichHtml(htmlContent),
        textContent: content,
        wordCount,
        updatedAt: Date.now(),
        updatedBy: user?.uid || '',
      });
      await submitDocument(groupId);
      setShowSubmitModal(false);
      setToast({
        message: `${isEmailWriting ? 'Email' : 'Essay'} submitted successfully to your teacher!`,
        type: 'success',
      });
    } catch (err: any) {
      setToast({ message: err.message || 'Failed to submit essay', type: 'error' });
    } finally {
      setSubmitLoading(false);
    }
  };

  // Check editing permission based strictly on document lifecycle status & timer
  const isEditable = hasTimerStarted && document?.status === 'WRITING' && !document?.locked && !isTimerExpired;
  const canSubmit = hasTimerStarted && document?.status === 'WRITING' && !isTimerExpired;
  const ownWritingSubmitted = !!document &&
    ['SUBMITTED', 'REVIEWING', 'REVIEWED'].includes(document.status);
  const canVote = isJoinedGroupMember && ownWritingSubmitted;

  const handleVote = async (targetGroupId: string) => {
    if (!canVote || !classId || !user?.uid || votingGroupId) return;
    setVotingGroupId(targetGroupId);
    setIsCancellingVote(false);
    try {
      await castVoteAtomic({
        classId,
        groupId: targetGroupId,
        voterUid: user.uid,
        voterName: userName,
      });
      setToast({ message: 'Vote recorded!', type: 'success' });
    } catch (err: any) {
      setToast({ message: err.message || 'Could not cast vote', type: 'error' });
    } finally {
      setVotingGroupId(null);
    }
  };

  const handleCancelVote = async (targetGroupId: string) => {
    if (!canVote || !classId || !user?.uid || votingGroupId) return;
    setVotingGroupId(targetGroupId);
    setIsCancellingVote(true);
    try {
      await cancelVoteAtomic({
        classId,
        groupId: targetGroupId,
        voterUid: user.uid,
      });
      setToast({ message: 'Vote canceled. Your vote is available again.', type: 'success' });
    } catch (err: any) {
      setToast({ message: err.message || 'Could not cancel vote', type: 'error' });
    } finally {
      setVotingGroupId(null);
      setIsCancellingVote(false);
    }
  };

  const handleReviewTextSelection = (selection: ReviewSelection) => {
    const sel = selection.text;
    if (!sel) return;
    if (sel.length > 500) {
      setToast({ message: 'Please select 500 characters or fewer to highlight.', type: 'warning' });
      return;
    }
    setSelectedQuote(sel);
    setSelectedAnchor(selection);
  };

  const handleAddReviewComment = async (body: string, parentId?: string | null) => {
    if (!canPeercheck || !classId || !reviewGroupId || !user?.uid) return;
    const commentId = await createWritingComment({
      classId,
      groupId: reviewGroupId,
      authorId: user.uid,
      authorName: userName,
      authorRole: 'student',
      body,
      parentId: parentId ?? null,
      selectedText: parentId ? null : selectedQuote,
      highlightColor: parentId ? null : selectedQuote ? highlightColor : null,
      anchorStart: !parentId && selectedQuote ? selectedAnchor?.start ?? null : null,
      anchorEnd: !parentId && selectedQuote ? selectedAnchor?.end ?? null : null,
      documentRevision: reviewDoc?.version ?? null,
    });
    if (!parentId) {
      setSelectedQuote(null);
      setSelectedAnchor(null);
      setFocusedComment({ id: commentId, request: Date.now() });
    }
  };

  if (loading || studentLoading || !studentSession || studentSession.classId !== classId ||
      studentSession.groupId !== groupId || !student || student.groupId !== groupId) {
    return (
      <div className="min-h-screen bg-[#fbfaf7] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-green-600 border-t-transparent" />
          <p className="text-sm font-bold text-slate-500">Connecting to student writing workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fbfaf7] font-sans flex flex-col justify-between select-text">
      <div>
        {/* Focused Student Header */}
        <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/95 backdrop-blur-sm shadow-2xs">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
            {/* Left Header: Logo + Group Info */}
            <div className="flex items-center gap-3 sm:gap-4">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="group flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-800 transition"
                title="Back to home"
              >
                <ArrowLeft className="h-4 w-4 transition group-hover:-translate-x-0.5" />
              </button>

              <Logo productName={BRANDING.productName} size="sm" />

              <div className="h-4 w-px bg-slate-200 hidden sm:block" />

              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm sm:text-base text-slate-900 truncate max-w-[150px] sm:max-w-[220px]">
                  {currentGroup?.name || 'Writing Group'}
                </span>
                {document && <StatusBadge status={document.status} />}
              </div>
            </div>

            {/* Right Header: Timer, Presence, Save Status, Submit Button */}
            <div className="flex items-center gap-2.5 sm:gap-4">
              {timerInfo && (
                <div
                  className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2 text-xl sm:text-2xl tabular-nums font-mono font-extrabold ${
                    timerInfo.status === 'expired'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : timerInfo.remaining <= 60 && timerInfo.status === 'running'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : timerInfo.status === 'paused'
                      ? 'border-sky-200 bg-sky-50 text-sky-700'
                      : 'border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  <Clock3 size={22} />
                  <span>
                    {String(Math.floor(timerInfo.remaining / 60)).padStart(2, '0')}:
                    {String(timerInfo.remaining % 60).padStart(2, '0')}
                  </span>
                </div>
              )}

              {/* Online Presence Avatars */}
              {onlineCount > 0 && (
                <div className="hidden md:flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50/80 py-1 pl-1.5 pr-3 shadow-2xs">
                  <div className="flex items-center -space-x-1.5">
                    {visibleAvatars.map(([uid, p]: [string, PresenceEntry]) => (
                      <Avatar
                        key={uid}
                        name={p.name}
                        size="sm"
                        variant="green"
                        className="ring-2 ring-white"
                      />
                    ))}
                    {remainingCount > 0 && (
                      <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-200 text-[10px] font-bold text-slate-700">
                        +{remainingCount}
                      </div>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-slate-600">
                    {onlineCount} writing
                  </span>
                </div>
              )}

              {/* Real-time Save Status Pill */}
              <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-slate-400">
                {saveStatus === 'saving' && (
                  <>
                    <span className="h-2 w-2 rounded-full bg-orange-400 animate-pulse" />
                    <span className="text-orange-600 font-bold">Saving...</span>
                  </>
                )}
                {saveStatus === 'saved' && (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span className="text-slate-500">Saved</span>
                  </>
                )}
                {saveStatus === 'error' && (
                  <>
                    <AlertCircle className="h-4 w-4 text-red-500" />
                    <span className="text-red-600 font-bold">Save failed</span>
                  </>
                )}
              </div>

              {/* Save Draft Button (Manual) */}
              {isEditable && (
                <button
                  type="button"
                  onClick={handleManualSave}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                  title="Save current version"
                >
                  <Save className="h-3.5 w-3.5 text-slate-400" />
                  <span>Save Draft</span>
                </button>
              )}

              {/* Submit Essay Button */}
              <Button
                size="sm"
                variant="secondary"
                onClick={handleLeaveClass}
                title="Leave class and require the class code next time"
                className="text-xs font-bold py-2 px-2 sm:px-3"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Leave class</span>
              </Button>
              {canSubmit ? (
                <Button
                  size="sm"
                  variant="ws-green"
                  onClick={() => setShowSubmitModal(true)}
                  className="text-xs font-extrabold py-2 px-3.5 sm:px-4 shadow-xs flex items-center gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Submit {isEmailWriting ? 'Email' : 'Essay'}</span>
                </Button>
              ) : (
                <div className="flex items-center gap-1 text-xs font-bold text-slate-400 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
                  <Lock className="h-3 w-3" />
                  <span>Read Only</span>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Writing Workspace Container */}
        <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          {/* Writing Prompt Banner (Collapsible) */}
          {cls?.topic || cls?.promptImagePath ? (
            <div className="rounded-3xl border border-orange-200/80 bg-gradient-to-r from-orange-50/80 via-amber-50/50 to-orange-50/80 p-5 sm:p-6 shadow-2xs transition">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-700">
                  <Sparkles className="h-4 w-4 text-orange-600" />
                  <span>{isEmailWriting ? 'Email Assignment' : 'Writing Assignment Topic'}</span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsPromptExpanded(!isPromptExpanded)}
                  className="flex items-center gap-1 text-xs font-bold text-orange-700 hover:text-orange-900 transition focus:outline-none"
                >
                  <span>{isPromptExpanded ? 'Hide Prompt' : 'View Prompt'}</span>
                  {isPromptExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
              </div>

              {isPromptExpanded && (
                <div className="mt-3 space-y-4">
                  {cls.topic && (
                    <p className="text-sm sm:text-base font-medium leading-relaxed text-slate-800">
                      {cls.topic}
                    </p>
                  )}
                  {cls.promptImagePath && classId && (
                    <ClassPromptImage
                      classId={classId}
                      imagePath={cls.promptImagePath}
                      alt={`${cls.title} assignment prompt`}
                    />
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white/60 p-4 text-xs text-slate-400 italic">
              No specific class prompt assigned. Write and collaborate freely with your teammates.
            </div>
          )}

          {/* Locked / Submitted Notification Notice if read-only */}
          {!isEditable && document && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-center gap-3 text-xs sm:text-sm text-amber-900">
              <Lock className="h-5 w-5 text-amber-600 shrink-0" />
              <div>
                <p className="font-bold">
                  {!hasTimerStarted && document.status === 'WRITING' && 'Waiting for your teacher to start the timer.'}
                  {isTimerExpired && document.status === 'WRITING' && 'Time is up. Submitting your group writing...'}
                  {document.status === 'SUBMITTED' && 'This essay has been submitted for teacher review.'}
                  {document.status === 'REVIEWING' && 'Your teacher is currently reviewing and grading this essay.'}
                  {document.status === 'REVIEWED' && 'Review complete! See teacher annotations and corrections below.'}
                  {document.status === 'LOCKED' && 'This document is temporarily locked by your teacher.'}
                </p>
                <p className="text-amber-700/90 text-xs mt-0.5">
                  {!hasTimerStarted && document.status === 'WRITING'
                    ? `You can enter a ${isEmailWriting ? 'subject' : 'title'} and start writing after the timer begins.`
                    : 'Editing is currently disabled. You can still read the document and review annotations.'}
                </p>
              </div>
            </div>
          )}

          {/* Primary Distraction-Free Writing Card (#f1f3f4 workspace + 850px white paper) */}
          <div className="rounded-3xl bg-[#f1f3f4] p-4 sm:p-8 border border-slate-200/80">
            <div className="mx-auto max-w-[850px] rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-10 shadow-xs space-y-4">
              {/* Top Editor Bar: Title + Word Counter */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900">
                  Group {isEmailWriting ? 'Email' : 'Essay'} Draft
                </h2>
                <WordCounter count={wordCount} />
              </div>

              {isEmailWriting && (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-3 border-b border-slate-200 pb-3 text-sm">
                    <span className="w-12 shrink-0 text-slate-500">From</span>
                    <span className="font-medium text-slate-800">{currentGroup?.name || 'Writing Group'}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <label htmlFor="email-recipient" className="w-12 shrink-0 text-sm font-medium text-slate-500">To</label>
                    <input
                      id="email-recipient"
                      type="text"
                      maxLength={254}
                      value={emailRecipient}
                      disabled={!isEditable}
                      placeholder="Recipient name or email address"
                      className="ws-field bg-white disabled:bg-slate-100"
                      onChange={(event) => {
                        const recipient = event.target.value;
                        emailRecipientDirty.current = true;
                        pendingEmailRecipient.current = recipient;
                        setEmailRecipient(recipient);
                        latestDraft.current = { ...latestDraft.current, emailRecipient: recipient };
                        setSaveStatus('saving');
                        saveEmailRecipient(recipient);
                      }}
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="writing-title" className="block text-sm font-bold text-slate-700 mb-2">
                  {isEmailWriting ? 'Subject' : 'Essay title'}
                </label>
                <input id="writing-title" type="text" maxLength={200} value={essayTitle}
                  disabled={!isEditable}
                  placeholder={isEmailWriting ? 'Enter the email subject...' : 'Enter your essay title...'}
                  className={`ws-field disabled:bg-slate-50 ${isEmailWriting ? 'text-base font-medium' : 'text-lg font-semibold'}`}
                  onChange={(event) => {
                    const title = event.target.value;
                    titleDirty.current = true;
                    pendingTitle.current = title;
                    setEssayTitle(title);
                    latestDraft.current = { ...latestDraft.current, title };
                    setSaveStatus('saving');
                    saveTitle(title);
                  }} />
              </div>

              {/* Collaborative Editor (CRITICAL: ydoc={null} strictly preserved) */}
              <div className="min-h-[380px] sm:min-h-[460px] text-slate-800 leading-relaxed font-sans">
                <CollaborativeEditor
                  ydoc={null}
                  content={document?.htmlContent || document?.textContent || ''}
                  onChange={handleContentChange}
                  onHtmlChange={handleHtmlChange}
                  className="[&_.ProseMirror]:min-h-[320px] sm:[&_.ProseMirror]:min-h-[400px]"
                  editable={isEditable}
                  user={{ name: userName, color: userColor }}
                />
              </div>

              {/* Teacher Annotations Highlighter (Displayed when feedback is available) */}
              {annotations.length > 0 && (
                <div className="mt-8 pt-6 border-t border-slate-100 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-600">
                    <MessageSquare className="h-4 w-4 text-orange-600" />
                    <span>Teacher Feedback & Annotations ({annotations.length})</span>
                  </div>

                  <div className="rounded-2xl bg-[#faf9f6] p-4 sm:p-5 border border-slate-200/80 leading-relaxed text-sm text-slate-800">
                    <AnnotationHighlighter
                      content={document?.textContent || ''}
                      annotations={annotations}
                      onAnnotationClick={(ann) => {
                        setToast({
                          message: `Teacher Note: "${ann.comment || ann.selectedText}"`,
                          type: 'info',
                        });
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Peer Review & Voting Section */}
          <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <BookOpen size={18} className="text-green-600" />
                  <span>Submitted Writing & Peer Review</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Read classmates' submitted essays, leave feedback, and cast your votes.
                </p>
              </div>
              {isJoinedGroupMember && (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-extrabold text-rose-700">
                  {remainingVotes} / {maxVotesAllowed} votes left
                </span>
              )}
            </div>

            {!canPeercheck && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
                <Lock className="mx-auto h-6 w-6 text-slate-400" />
                <p className="text-sm font-bold text-slate-700">Peer Review Locked</p>
                <p className="text-xs text-slate-500">
                  Reading and comments open when your teacher activates Peercheck. You can already vote for submitted writing below.
                </p>
              </div>
            )}
            {submittedGroups.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No submitted essays in this classroom yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {submittedGroups.map((g) => {
                  const isOwn = g.id === groupId;
                  const voteInfo = votesByGroup[g.id] ?? { count: 0, names: [], hasVoted: false };
                  const isWinner = winnerIds.has(g.id);
                  const submittedTitle = submittedDocs.find((doc) => doc.groupId === g.id)?.title?.trim();

                  return (
                    <div
                      key={g.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-extrabold text-slate-900">{g.name}</h3>
                            <p className="mt-1 line-clamp-2 text-sm font-bold text-slate-700">
                              {submittedTitle || 'Untitled essay'}
                            </p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Users size={12} /> {g.members.map((m) => m.name).join(', ') || 'No members'}
                            </p>
                          </div>
                          {isWinner && <WinnerBadge />}
                        </div>
                        <VoteCount count={voteInfo.count} voterNames={voteInfo.names} />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                        <button
                          type="button"
                          disabled={!canPeercheck}
                          onClick={() => setReviewGroupId(g.id)}
                          className="ws-btn-secondary py-1.5 px-3 text-xs"
                        >
                          <MessageSquare size={13} /> {canPeercheck ? 'Read & Comment' : 'Waiting for Peercheck'}
                        </button>
                        <VoteButton
                          isOwnGroup={isOwn}
                          hasVoted={voteInfo.hasVoted}
                          remainingVotes={remainingVotes}
                          isEligible={canVote}
                          loading={votingGroupId === g.id}
                          isCancelling={isCancellingVote}
                          onVote={() => handleVote(g.id)}
                          onCancelVote={() => handleCancelVote(g.id)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>

      {/* Subtle Bottom Footer */}
      <footer className="w-full border-t border-slate-200/60 bg-white py-4 mt-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 text-xs text-slate-400">
          <span>Writing as <strong className="text-slate-700 font-semibold">{userName}</strong></span>
          <span>Automatic autosave (~450ms) · {BRANDING.productName}</span>
        </div>
      </footer>

      {/* Peer Review Modal (Read-only essay + 360px CommentsSidebar) */}
      <Modal
        open={!!reviewGroupId && canPeercheck}
        onClose={() => {
          setReviewGroupId(null);
          setSelectedQuote(null);
        }}
        title={groups.find((g) => g.id === reviewGroupId)?.name || 'Peer Review'}
        size="xl"
      >
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <div
            className="flex-1 min-w-0 w-full rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 min-h-[45vh] lg:min-h-[65vh] max-h-[72vh] overflow-y-auto text-base text-slate-800 leading-8"
          >
            {reviewDoc?.title && <h2 className="text-2xl font-bold mb-5">{reviewDoc.title}</h2>}
            {reviewDoc?.textContent ? (
              <PeercheckReading content={reviewDoc.textContent} richHtml={reviewDoc.htmlContent}
                comments={reviewComments}
                activeCommentId={focusedComment?.id} onSelect={handleReviewTextSelection}
                onCommentClick={(id) => setFocusedComment({ id, request: Date.now() })} />
            ) : (
              <span className="text-slate-400 italic">This group has not written any content yet.</span>
            )}
          </div>
          <aside className="w-full lg:w-[360px] shrink-0 space-y-3">
            {reviewGroupId && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 space-y-3">
                <p className="text-sm font-bold text-slate-900">Vote for this writing</p>
                <p className="text-xs text-slate-600">Finished commenting? Give this group your vote here.</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <VoteCount count={votesByGroup[reviewGroupId]?.count ?? 0} />
                  <VoteButton
                    isOwnGroup={reviewGroupId === groupId}
                    hasVoted={votesByGroup[reviewGroupId]?.hasVoted ?? false}
                    remainingVotes={remainingVotes}
                    isEligible={canVote}
                    loading={votingGroupId !== null}
                    isCancelling={isCancellingVote}
                    onVote={() => handleVote(reviewGroupId)}
                    onCancelVote={() => handleCancelVote(reviewGroupId)}
                  />
                </div>
              </div>
            )}
              <CommentsSidebar
                key={reviewGroupId}
                comments={reviewComments}
                focusedComment={focusedComment}
                canComment={canPeercheck}
                currentUserId={user?.uid}
                selectedQuote={selectedQuote}
                highlightColor={highlightColor}
                onHighlightColorChange={setHighlightColor}
                onClearSelection={() => { setSelectedQuote(null); setSelectedAnchor(null); }}
                onAddComment={handleAddReviewComment}
                onEditComment={(commentId, body) => updateWritingComment(commentId, body)}
                onDeleteReply={(commentId) => deleteWritingReply(commentId)}
                onSoftDeleteThread={(commentId) => softDeleteWritingComment(commentId, user?.uid || '')}
              />
          </aside>
        </div>
      </Modal>

      {/* Submit Confirmation Modal */}
      <Modal
        open={showSubmitModal}
        onClose={() => !submitLoading && setShowSubmitModal(false)}
        title={`Submit Group ${isEmailWriting ? 'Email' : 'Essay'}`}
        size="md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl bg-green-50 p-4 border border-green-100 text-green-950">
            <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold">Are you ready to submit your work?</p>
              <p className="text-xs text-green-800/90 mt-1 leading-relaxed">
                Submitting will send your {isEmailWriting ? 'email' : 'essay'} to your teacher for review and lock editing for all
                group members.
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-100 text-xs text-slate-600 space-y-1">
            <div className="flex justify-between">
              <span>Word Count:</span>
              <span className="font-bold text-slate-900">{wordCount} words</span>
            </div>
            <div className="flex justify-between">
              <span>Group:</span>
              <span className="font-bold text-slate-900">{currentGroup?.name || 'Writing Group'}</span>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowSubmitModal(false)}
              disabled={submitLoading}
              className="flex-1"
            >
              Keep Editing
            </Button>
            <Button
              type="button"
              variant="ws-green"
              loading={submitLoading}
              onClick={handleConfirmSubmit}
              className="flex-1"
            >
              Confirm & Submit
            </Button>
          </div>
        </div>
      </Modal>

      {/* Toast Notifications */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        </div>
      )}
    </div>
  );
}
