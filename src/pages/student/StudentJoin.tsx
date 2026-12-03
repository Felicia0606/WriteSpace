import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, StatusBadge, Toast } from '@/components/common';
import { AuthShell } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { useGroups } from '@/hooks/useGroup';
import { getClassByCode, getClassById, getStudentByUid, joinGroupAtomic, registerStudent } from '@/services';
import { Group } from '@/types';
import { Users, ArrowRight, CheckCircle2 } from 'lucide-react';
import {
  clearStudentSession,
  clearTeacherSession,
  endStudentSession,
  getAuthRole,
  getStudentSession,
  setStudentSessionGroup,
  startStudentSession,
} from '@/utils/studentSession';

export function StudentJoin() {
  const [classCode, setClassCode] = useState('');
  const [name, setName] = useState('');
  const [step, setStep] = useState(1);
  const [classId, setClassId] = useState<string | null>(null);
  const [classNameTitle, setClassNameTitle] = useState('');
  const [peercheckEnabled, setPeercheckEnabled] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [joiningGroup, setJoiningGroup] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const { loginStudent, logout, user, loading: authLoading } = useAuth();
  const logoutRef = useRef(logout);
  const navigate = useNavigate();
  const { groups } = useGroups(classId);

  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.isAnonymous || getAuthRole() !== 'student') {
      const hadStudentRole = getAuthRole() === 'student';
      clearStudentSession();
      if (hadStudentRole) {
        void logoutRef.current().catch((err: unknown) => {
          setError(err instanceof Error ? `Could not end the expired session: ${err.message}` : 'Could not end the expired session.');
        });
      }
      return;
    }

    const activeSession = getStudentSession(user.uid);
    if (!activeSession) {
      clearStudentSession();
      void logoutRef.current().catch((err: unknown) => {
        setError(err instanceof Error ? `Could not end the expired session: ${err.message}` : 'Could not end the expired session.');
      });
      return;
    }

    let active = true;
    setResumeLoading(true);
    Promise.all([
      getClassById(activeSession.classId),
      getStudentByUid(activeSession.classId, user.uid),
    ])
      .then(async ([savedClass, savedStudent]) => {
        if (!active) return;
        if (!savedClass) {
          clearStudentSession();
          await logoutRef.current();
          setError('Your saved class is no longer available. Enter the class code to join another class.');
          return;
        }

        if (!savedStudent) {
          clearStudentSession();
          await logoutRef.current();
          setError('Your saved class membership was not found. Enter the class code to join again.');
          return;
        }
        if (activeSession.groupId && savedStudent.groupId !== activeSession.groupId) {
          clearStudentSession();
          await logoutRef.current();
          setError('Your saved group session is no longer valid. Enter the class code to join again.');
          return;
        }

        const savedName = savedStudent.name || '';
        if (!savedName) {
          clearStudentSession();
          await logoutRef.current();
          setError('Please enter your name to restore your class.');
          return;
        }
        if (!active) return;
        startStudentSession(user.uid, savedClass.id, savedName, savedStudent.groupId || null);
        setName(savedName);
        setClassId(savedClass.id);
        setClassNameTitle(savedClass.title || 'Writing Classroom');
        setPeercheckEnabled(savedClass.peercheckEnabled === true);
        if (savedStudent.groupId) {
          navigate(`/student/workspace/${savedStudent.groupId}`, { replace: true });
        } else {
          setStep(2);
        }
      })
      .catch(async (err: unknown) => {
        if (!active) return;
        clearStudentSession();
        try {
          await logoutRef.current();
        } catch (logoutError) {
          if (active) {
            setError(logoutError instanceof Error ? `Could not end the expired session: ${logoutError.message}` : 'Could not end the expired session.');
          }
          return;
        }
        if (active) {
          setError(err instanceof Error ? `Could not restore your saved class: ${err.message}` : 'Could not restore your saved class.');
        }
      })
      .finally(() => {
        if (active) setResumeLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, navigate]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedCode = classCode.trim().toUpperCase();
    const studentName = name.trim();
    if (!/^[A-Z0-9]{6}$/.test(normalizedCode)) {
      setError('Please enter a valid 6-character class code');
      return;
    }
    if (studentName.length < 2) {
      setError('Please enter your name (at least 2 characters)');
      return;
    }

    setError('');
    setLoading(true);
    let createdAnonymousUser = false;
    try {
      let studentUser = user;
      if (!user) {
        studentUser = (await loginStudent()).user;
        createdAnonymousUser = true;
      }

      const cls = await getClassByCode(normalizedCode);
      if (!cls || cls.status !== 'ACTIVE') {
        if (createdAnonymousUser) {
          await logout();
          createdAnonymousUser = false;
        }
        setError('Class not found or no longer active. Please verify the code with your teacher.');
        return;
      }

      setPeercheckEnabled(cls.peercheckEnabled === true);
      const isTeacherAccount = !!studentUser && (
        !studentUser.isAnonymous ||
        getAuthRole() === 'teacher' ||
        localStorage.getItem('teacherAuthUid') === studentUser.uid ||
        !!studentUser.displayName
      );
      if (isTeacherAccount) {
        await logout();
        createdAnonymousUser = false;
        clearTeacherSession();
        studentUser = (await loginStudent()).user;
        createdAnonymousUser = true;
      }

      if (!studentUser) throw new Error('Authentication failed');
      clearStudentSession();

      await registerStudent({
        uid: studentUser.uid,
        classId: cls.id,
        groupId: '',
        name: studentName,
      });
      const registeredStudent = await getStudentByUid(cls.id, studentUser.uid);

      startStudentSession(
        studentUser.uid,
        cls.id,
        studentName,
        registeredStudent?.groupId || null
      );
      createdAnonymousUser = false;
      if (registeredStudent?.groupId) {
        navigate(`/student/workspace/${registeredStudent.groupId}`, { replace: true });
        return;
      }
      setClassId(cls.id);
      setClassNameTitle(cls.title || 'Writing Classroom');
      setStep(2);
    } catch (err: any) {
      if (createdAnonymousUser) {
        clearStudentSession();
        try {
          await logout();
        } catch (logoutError) {
          setError(logoutError instanceof Error
            ? `Join failed and sign out could not complete: ${logoutError.message}`
            : 'Join failed and sign out could not complete.');
          return;
        }
      }
      setError(err.message || 'Failed to join class. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectGroup = async (group: Group) => {
    if (!user || !classId) return;
    setJoiningGroup(group.id);
    try {
      await joinGroupAtomic(classId, group.id, user.uid, name.trim());
      setStudentSessionGroup(user.uid, classId, group.id);
      setToast({
        message: group.status === 'WRITING'
          ? `Joined ${group.name}! Redirecting to workspace...`
          : `Joined ${group.name} for Peercheck. The submitted essay is read-only.`,
        type: 'success',
      });
      setTimeout(() => {
        navigate(`/student/workspace/${group.id}`);
      }, 800);
    } catch (err: any) {
      setToast({ message: err.message || 'Failed to join group', type: 'error' });
      setJoiningGroup(null);
    }
  };

  const handleLeaveClass = () => {
    clearStudentSession();
    setClassId(null);
    setClassNameTitle('');
    setPeercheckEnabled(false);
    setName('');
    setClassCode('');
    setStep(1);
    setError('');
  };

  const handleStudentLogout = async () => {
    try {
      await endStudentSession(logout);
      setClassId(null);
      setClassNameTitle('');
      setPeercheckEnabled(false);
      setName('');
      setClassCode('');
      setStep(1);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? `Sign out failed: ${err.message}` : 'Sign out failed.');
    }
  };

  if (resumeLoading) {
    return (
      <div className="min-h-screen bg-[#fbfaf7] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-green-600 border-t-transparent" />
          <p className="text-sm font-bold text-slate-500">Restoring your class...</p>
        </div>
      </div>
    );
  }

  return (
    <AuthShell
      title={step === 1 ? 'Join Your Class' : 'Choose Your Group'}
      subtitle={
        step === 1
          ? 'Enter your class code and name to jump into your collaborative writing session.'
          : peercheckEnabled
            ? `You are in ${classNameTitle}. Choose an open group to write, or a submitted group to peercheck.`
            : `You are in ${classNameTitle}. Select an available writing group to begin.`
      }
      quote="“Write with confidence. Collaborate with care. Your voice matters in every word.”"
      quoteAuthor="Student Collaborative Space"
    >
      <div className="space-y-6">
        {/* Step Indicator */}
        <div className="flex items-center gap-2 pb-2">
          <div
            className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
              step >= 1 ? 'bg-green-600 text-white' : 'bg-slate-200 text-slate-500'
            }`}
          >
            1
          </div>
          <div className={`h-1 flex-1 rounded-full ${step === 2 ? 'bg-green-600' : 'bg-slate-200'}`} />
          <div
            className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
              step === 2 ? 'bg-green-600 text-white' : 'bg-slate-200 text-slate-500'
            }`}
          >
            2
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* STEP 1: Class Code + Student Name */}
        {step === 1 ? (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <Input
                label="Class Code"
                placeholder="e.g. WRIT26"
                value={classCode}
                onChange={(e) => setClassCode(e.target.value.toUpperCase())}
                maxLength={6}
                required
                disabled={loading || authLoading}
                className="font-mono uppercase tracking-widest text-lg font-bold"
              />
              <p className="mt-1 text-xs text-slate-400">Ask your teacher for the 6-character code.</p>
            </div>

            <Input
              label="Your Full Name"
              placeholder="e.g. Nguyen Van An"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              disabled={loading || authLoading}
            />
            <p className="-mt-2 text-xs text-slate-400">
              Returning students can use the same browser account and class code to reopen their group, even after submission. You can update your name.
            </p>

            <Button
              type="submit"
              variant="ws-green"
              loading={loading}
              disabled={authLoading}
              className="w-full py-3.5 mt-2"
            >
              Continue to Group Selection
            </Button>
          </form>
        ) : (
          /* STEP 2: Group Selection */
          <div className="space-y-4">
            <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
              {groups.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-slate-400">
                  <Users className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                  <p className="text-sm font-semibold">No groups created yet.</p>
                  <p className="text-xs mt-1">Please ask your teacher to set up writing groups.</p>
                </div>
              ) : (
                groups.map((group) => {
                  const isSelected = joiningGroup === group.id;
                  const canJoinForPeercheck = peercheckEnabled &&
                    group.locked &&
                    ['SUBMITTED', 'REVIEWING', 'REVIEWED'].includes(group.status);
                  const isUnavailable = !canJoinForPeercheck && (
                    group.status !== 'WRITING' ||
                    group.locked ||
                    group.members.length >= (group.maxMembers ?? 4)
                  );
                  return (
                    <button
                      key={group.id}
                      type="button"
                      disabled={joiningGroup !== null || isUnavailable}
                      onClick={() => handleSelectGroup(group)}
                      className={`group w-full flex items-center justify-between p-4 rounded-2xl border-2 transition text-left focus:outline-none ${
                        isSelected
                          ? 'border-green-600 bg-green-50/60 shadow-sm'
                          : isUnavailable
                          ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                          : 'border-slate-200 bg-white hover:border-green-500 hover:bg-green-50/30'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-100 text-green-700 font-bold text-sm">
                          {group.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 group-hover:text-green-800 transition">
                            {group.name}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                            <span>{group.members.length} member(s)</span>
                            {canJoinForPeercheck && <span>Peercheck only · Read-only</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <StatusBadge status={group.status} />
                        {isSelected ? (
                          <CheckCircle2 className="h-5 w-5 text-green-600 animate-pulse" />
                        ) : (
                          <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-1 group-hover:text-green-600" />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <Button
              type="button"
              variant="secondary"
              className="w-full mt-2"
              onClick={handleLeaveClass}
              disabled={joiningGroup !== null}
            >
              Leave class and enter another code
            </Button>
          </div>
        )}

        {step === 1 && user?.isAnonymous && getAuthRole() !== 'teacher' &&
          localStorage.getItem('teacherAuthUid') !== user.uid && !user.displayName && (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={handleStudentLogout}
            disabled={loading || authLoading}
          >
            Log out
          </Button>
        )}

        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
      </div>
    </AuthShell>
  );
}
