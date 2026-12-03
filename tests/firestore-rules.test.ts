/// <reference types="vitest" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, test } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

const shouldRun = process.env.RUN_RULES_EMULATOR === '1';
const describeRules = shouldRun ? describe : describe.skip;

describeRules('Firestore Peer Review Rules', () => {
  let env: RulesTestEnvironment;
  const projectId = 'demo-writespace';

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId,
      firestore: {
        rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'),
        host: '127.0.0.1',
        port: 8080,
      },
    });

    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'classes', 'class-1'), {
        id: 'class-1',
        teacherId: 'teacher-1',
        peercheckEnabled: true,
        votesPerStudent: 3,
      });
      await setDoc(doc(db, 'classes/class-1/groups/reviewer-1'), {
        classId: 'class-1',
        memberIds: ['student-a', 'student-b'],
        members: [
          { uid: 'student-a', name: 'Student A', joinedAt: 1 },
          { uid: 'student-b', name: 'Student B', joinedAt: 1 },
        ],
        status: 'SUBMITTED',
        locked: true,
      });
      await setDoc(doc(db, 'classes/class-1/groups/target-1'), {
        classId: 'class-1',
        memberIds: ['student-c'],
        members: [{ uid: 'student-c', name: 'Student C', joinedAt: 1 }],
        status: 'SUBMITTED',
        locked: true,
      });
      await setDoc(doc(db, 'classes/class-1/students/student-a'), {
        uid: 'student-a',
        classId: 'class-1',
        groupId: 'reviewer-1',
      });
      await setDoc(doc(db, 'classes/class-1/students/student-b'), {
        uid: 'student-b',
        classId: 'class-1',
        groupId: 'reviewer-1',
      });
      await setDoc(doc(db, 'classes/class-1/students/student-c'), {
        uid: 'student-c',
        classId: 'class-1',
        groupId: 'target-1',
      });
      await setDoc(doc(db, 'classes/class-1/checklistVersions/version-1'), {
        id: 'version-1',
        classId: 'class-1',
        versionNumber: 1,
        criteria: [{ criterionId: 'criterion-1', text: 'Clear introduction', order: 0 }],
        criterionIds: ['criterion-1'],
        createdBy: 'teacher-1',
      });
      await setDoc(doc(db, 'classes/class-1/peerReviewChecklist/active'), {
        classId: 'class-1',
        activeVersionId: 'version-1',
        versionNumber: 1,
        updatedBy: 'teacher-1',
      });
      await setDoc(doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1'), {
        id: 'reviewer-1__target-1',
        classId: 'class-1',
        reviewerGroupId: 'reviewer-1',
        targetGroupId: 'target-1',
        checklistVersionId: 'version-1',
        overallFeedback: '',
        status: 'draft',
        createdBy: 'student-a',
        createdAt: 1,
        updatedBy: 'student-a',
        updatedAt: 1,
        submittedBy: null,
        submittedAt: null,
        revision: 1,
      });
      await setDoc(doc(db, 'classes/class-1/peerReviews/reviewer-1__target-1'), {
        id: 'reviewer-1__target-1',
        classId: 'class-1',
        reviewerGroupId: 'reviewer-1',
        targetGroupId: 'target-1',
        checklistVersionId: 'version-1',
        overallFeedback: 'Clear writing',
        status: 'submitted',
        createdBy: 'student-a',
        createdAt: 1,
        updatedBy: 'student-a',
        updatedAt: 2,
        submittedBy: 'student-a',
        submittedAt: 2,
        revision: 2,
      });
    });
  });

  afterAll(async () => {
    await env.cleanup();
  });

  async function seedVoteStudent(uid: string, count?: number, lastVotedGroupId?: string) {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, `classes/class-1/students/${uid}`), {
        uid,
        classId: 'class-1',
        groupId: 'reviewer-1',
      });
      if (count !== undefined) {
        await setDoc(doc(db, `classes/class-1/voterQuotas/${uid}`), {
          uid,
          classId: 'class-1',
          count,
          updatedAt: new Date(1),
          ...(lastVotedGroupId ? { lastVotedGroupId } : {}),
        });
      }
    });
  }

  function voteData(voterUid: string, groupId: string) {
    return {
      classId: 'class-1',
      groupId,
      voterUid,
      voterName: 'Test Student',
      createdAt: serverTimestamp(),
    };
  }

  test('student can cast a vote while atomically creating the matching quota', async () => {
    await seedVoteStudent('vote-caster');
    const db = env.authenticatedContext('vote-caster').firestore();

    await assertSucceeds(runTransaction(db, async (tx) => {
      tx.set(doc(db, 'classes/class-1/votes/vote-caster_target-1'), voteData('vote-caster', 'target-1'));
      tx.set(doc(db, 'classes/class-1/voterQuotas/vote-caster'), {
        uid: 'vote-caster',
        classId: 'class-1',
        count: 1,
        updatedAt: serverTimestamp(),
        lastVotedGroupId: 'target-1',
      });
    }));
  });

  test('vote creation without the atomic quota update is denied', async () => {
    await seedVoteStudent('vote-without-quota');
    const db = env.authenticatedContext('vote-without-quota').firestore();

    await assertFails(setDoc(
      doc(db, 'classes/class-1/votes/vote-without-quota_target-1'),
      voteData('vote-without-quota', 'target-1')
    ));
  });

  test('student can join a legacy writing group without an explicit capacity field', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'classes/class-1/groups/legacy-writing-group'), {
        classId: 'class-1',
        name: 'Legacy Group',
        members: [],
        status: 'WRITING',
        locked: false,
      });
      await setDoc(doc(db, 'classes/class-1/students/legacy-joiner'), {
        uid: 'legacy-joiner',
        classId: 'class-1',
        groupId: '',
        name: 'Legacy Joiner',
      });
    });

    const db = env.authenticatedContext('legacy-joiner').firestore();
    await assertSucceeds(runTransaction(db, async (tx) => {
      tx.update(doc(db, 'classes/class-1/groups/legacy-writing-group'), {
        members: [{ uid: 'legacy-joiner', name: 'Legacy Joiner', normalizedName: 'legacy joiner', joinedAt: 1 }],
        memberIds: ['legacy-joiner'],
        updatedAt: serverTimestamp(),
      });
      tx.update(doc(db, 'classes/class-1/students/legacy-joiner'), {
        groupId: 'legacy-writing-group',
        joinedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    }));
  });

  test('students cannot create or change quota counts without a matching vote', async () => {
    await seedVoteStudent('quota-without-vote', 1, 'target-1');
    await seedVoteStudent('quota-create-without-vote');
    const db = env.authenticatedContext('quota-without-vote').firestore();
    const createDb = env.authenticatedContext('quota-create-without-vote').firestore();

    await assertFails(setDoc(doc(createDb, 'classes/class-1/voterQuotas/quota-create-without-vote'), {
      uid: 'quota-create-without-vote',
      classId: 'class-1',
      count: 1,
      updatedAt: serverTimestamp(),
      lastVotedGroupId: 'target-1',
    }));
    await assertFails(setDoc(
      doc(db, 'classes/class-1/voterQuotas/quota-without-vote'),
      {
        uid: 'quota-without-vote',
        classId: 'class-1',
        count: 2,
        updatedAt: serverTimestamp(),
        lastVotedGroupId: 'target-2',
      },
      { merge: true }
    ));
  });

  test('existing quota can increase only with a new vote and stays within the class limit', async () => {
    await seedVoteStudent('vote-caster-existing', 1, 'target-1');
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'classes/class-1/groups/target-2'), {
        classId: 'class-1',
        memberIds: ['student-d'],
        members: [{ uid: 'student-d', name: 'Student D', joinedAt: 1 }],
        status: 'SUBMITTED',
        locked: true,
      });
      await setDoc(doc(db, 'classes/class-1/votes/vote-caster-existing_target-1'), {
        classId: 'class-1',
        groupId: 'target-1',
        voterUid: 'vote-caster-existing',
        voterName: 'Test Student',
        createdAt: new Date(1),
      });
    });
    const db = env.authenticatedContext('vote-caster-existing').firestore();

    await assertSucceeds(runTransaction(db, async (tx) => {
      tx.set(
        doc(db, 'classes/class-1/votes/vote-caster-existing_target-2'),
        voteData('vote-caster-existing', 'target-2')
      );
      tx.update(doc(db, 'classes/class-1/voterQuotas/vote-caster-existing'), {
        count: 2,
        updatedAt: serverTimestamp(),
        lastVotedGroupId: 'target-2',
      });
    }));

    await seedVoteStudent('vote-over-limit', 3, 'target-1');
    const limitedDb = env.authenticatedContext('vote-over-limit').firestore();
    await assertFails(runTransaction(limitedDb, async (tx) => {
      tx.set(
        doc(limitedDb, 'classes/class-1/votes/vote-over-limit_target-2'),
        voteData('vote-over-limit', 'target-2')
      );
      tx.update(doc(limitedDb, 'classes/class-1/voterQuotas/vote-over-limit'), {
        count: 4,
        updatedAt: serverTimestamp(),
        lastVotedGroupId: 'target-2',
      });
    }));
  });

  test('student can only cancel their own vote while restoring quota atomically', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'classes/class-1/votes/student-a_target-1'), {
        classId: 'class-1',
        groupId: 'target-1',
        voterUid: 'student-a',
        voterName: 'Student A',
      });
      await setDoc(doc(db, 'classes/class-1/voterQuotas/student-a'), {
        uid: 'student-a',
        classId: 'class-1',
        count: 1,
      });
    });

    const voterDb = env.authenticatedContext('student-a').firestore();
    const voterVoteRef = doc(voterDb, 'classes/class-1/votes/student-a_target-1');
    const voterQuotaRef = doc(voterDb, 'classes/class-1/voterQuotas/student-a');
    const outsiderDb = env.authenticatedContext('student-b').firestore();

    await assertFails(deleteDoc(voterVoteRef));
    await assertFails(runTransaction(
      outsiderDb,
      async (tx) => {
        tx.delete(doc(outsiderDb, 'classes/class-1/votes/student-a_target-1'));
        tx.update(doc(outsiderDb, 'classes/class-1/voterQuotas/student-a'), {
          count: 0,
          updatedAt: serverTimestamp(),
          lastCancelledGroupId: 'target-1',
        });
      }
    ));
    await assertSucceeds(runTransaction(voterDb, async (tx) => {
      tx.delete(voterVoteRef);
      tx.update(voterQuotaRef, {
        count: 0,
        updatedAt: serverTimestamp(),
        lastCancelledGroupId: 'target-1',
      });
    }));
  });

  test('quota cannot be restored unless its matching vote is canceled atomically', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'classes/class-1/votes/student-a_target-1'), {
        classId: 'class-1',
        groupId: 'target-1',
        voterUid: 'student-a',
        voterName: 'Student A',
      });
      await setDoc(doc(db, 'classes/class-1/voterQuotas/student-a'), {
        uid: 'student-a',
        classId: 'class-1',
        count: 1,
        updatedAt: new Date(1),
        lastVotedGroupId: 'target-1',
      });
    });
    const db = env.authenticatedContext('student-a').firestore();

    await assertFails(setDoc(
      doc(db, 'classes/class-1/voterQuotas/student-a'),
      {
        count: 0,
        updatedAt: serverTimestamp(),
        lastCancelledGroupId: 'target-1',
      },
      { merge: true }
    ));
  });

  test('reviewer member can read private draft', async () => {
    const db = env.authenticatedContext('student-b').firestore();
    await assertSucceeds(
      getDoc(doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1'))
    );
  });

  test('target member cannot read private draft', async () => {
    const db = env.authenticatedContext('student-c').firestore();
    await assertFails(
      getDoc(doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1'))
    );
  });

  test('outsider cannot read private draft', async () => {
    const db = env.authenticatedContext('student-x').firestore();
    await assertFails(
      getDoc(doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1'))
    );
  });

  test('target member can read published result', async () => {
    const db = env.authenticatedContext('student-c').firestore();
    await assertSucceeds(
      getDoc(doc(db, 'classes/class-1/peerReviews/reviewer-1__target-1'))
    );
  });

  test('valid Boolean criterion response is allowed for reviewer', async () => {
    const db = env.authenticatedContext('student-b').firestore();
    await assertSucceeds(setDoc(
      doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1/responses/criterion-1'),
      {
        criterionId: 'criterion-1',
        checked: true,
        updatedBy: 'student-b',
      }
    ));
  });

  test('invalid criterion ID is denied', async () => {
    const db = env.authenticatedContext('student-b').firestore();
    await assertFails(setDoc(
      doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1/responses/invalid'),
      {
        criterionId: 'invalid',
        checked: true,
        updatedBy: 'student-b',
      }
    ));
  });

  test('non-Boolean criterion response is denied', async () => {
    const db = env.authenticatedContext('student-b').firestore();
    await assertFails(setDoc(
      doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1/responses/criterion-1'),
      {
        criterionId: 'criterion-1',
        checked: 'yes',
        updatedBy: 'student-b',
      }
    ));
  });

  test('removed reviewer member cannot write draft', async () => {
    const db = env.authenticatedContext('student-x').firestore();
    await assertFails(setDoc(
      doc(db, 'classes/class-1/peerReviewDrafts/reviewer-1__target-1/responses/criterion-1'),
      {
        criterionId: 'criterion-1',
        checked: true,
        updatedBy: 'student-x',
      }
    ));
  });
});
