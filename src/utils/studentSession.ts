type AuthRole = 'student' | 'teacher';

type StudentSession = {
  uid: string;
  classId: string;
  groupId: string | null;
};

const authRoleKey = 'writespace.authRole';
const studentSessionKey = 'writespace.studentSession';

export function getAuthRole(): AuthRole | null {
  const role = sessionStorage.getItem(authRoleKey);
  return role === 'student' || role === 'teacher' ? role : null;
}

export function getStudentSession(uid: string): StudentSession | null {
  if (getAuthRole() !== 'student') return null;

  const saved = sessionStorage.getItem(studentSessionKey);
  if (!saved) return null;

  try {
    const session = JSON.parse(saved) as StudentSession;
    if (
      session.uid !== uid ||
      typeof session.classId !== 'string' ||
      !session.classId ||
      !(typeof session.groupId === 'string' || session.groupId === null)
    ) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function startStudentSession(
  uid: string,
  classId: string,
  name: string,
  groupId: string | null = null
): void {
  sessionStorage.setItem(authRoleKey, 'student');
  sessionStorage.setItem(studentSessionKey, JSON.stringify({ uid, classId, groupId }));
  localStorage.setItem('studentClassId', classId);
  localStorage.setItem('studentName', name);
}

export function setStudentSessionGroup(uid: string, classId: string, groupId: string): void {
  const session = getStudentSession(uid);
  if (!session || session.classId !== classId) {
    throw new Error('The active student session is no longer valid.');
  }
  sessionStorage.setItem(studentSessionKey, JSON.stringify({ ...session, groupId }));
}

export function clearStudentSession(): void {
  sessionStorage.removeItem(studentSessionKey);
  if (getAuthRole() === 'student') sessionStorage.removeItem(authRoleKey);
  localStorage.removeItem('studentClassId');
  localStorage.removeItem('studentName');
}

export async function endStudentSession(logout: () => Promise<unknown>): Promise<void> {
  clearStudentSession();
  await logout();
}

export function startTeacherSession(uid: string, name?: string): void {
  clearStudentSession();
  sessionStorage.setItem(authRoleKey, 'teacher');
  if (uid) localStorage.setItem('teacherAuthUid', uid);
  if (name) localStorage.setItem('teacherName', name);
}

export function clearTeacherSession(): void {
  if (getAuthRole() === 'teacher') sessionStorage.removeItem(authRoleKey);
  localStorage.removeItem('teacherAuthUid');
}
