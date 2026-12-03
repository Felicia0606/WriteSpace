/// <reference types="vitest" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

const shouldRun = process.env.RUN_RULES_EMULATOR === '1';
const describeRules = shouldRun ? describe : describe.skip;

describeRules('Firebase Storage prompt image rules', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-writespace',
      firestore: {
        rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'),
        host: '127.0.0.1',
        port: 8080,
      },
      storage: {
        rules: readFileSync(resolve(__dirname, '../storage.rules'), 'utf8'),
        host: '127.0.0.1',
        port: 9199,
      },
    });

    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'classes/prompt-image-class'), {
        id: 'prompt-image-class',
        teacherId: 'prompt-image-teacher',
      });
      await setDoc(doc(db, 'classes/prompt-image-class/students/prompt-image-student'), {
        uid: 'prompt-image-student',
        classId: 'prompt-image-class',
        groupId: 'group-1',
      });
    });
  });

  afterAll(async () => {
    await env.cleanup();
  });

  test('teacher can upload a prompt image and enrolled students can view it', async () => {
    const path = 'class-prompts/prompt-image-class/assignment';
    const content = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const teacherStorage = env.authenticatedContext('prompt-image-teacher').storage();
    await assertSucceeds(uploadBytes(ref(teacherStorage, path), content, {
      contentType: 'image/png',
    }));

    const studentStorage = env.authenticatedContext('prompt-image-student').storage();
    await expect(assertSucceeds(getBytes(ref(studentStorage, path)))).resolves.toEqual(content.buffer);

    const unrelatedStorage = env.authenticatedContext('unrelated-student').storage();
    await assertFails(getBytes(ref(unrelatedStorage, path)));
  });

  test('students and other teachers cannot upload prompt images', async () => {
    const path = 'class-prompts/prompt-image-class/assignment';
    const content = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const studentStorage = env.authenticatedContext('prompt-image-student').storage();
    const otherTeacherStorage = env.authenticatedContext('another-teacher').storage();

    await assertFails(uploadBytes(ref(studentStorage, path), content, {
      contentType: 'image/png',
    }));
    await assertFails(uploadBytes(ref(otherTeacherStorage, path), content, {
      contentType: 'image/png',
    }));
  });

  test('teacher cannot upload unsupported content types', async () => {
    const teacherStorage = env.authenticatedContext('prompt-image-teacher').storage();
    await assertFails(uploadBytes(
      ref(teacherStorage, 'class-prompts/prompt-image-class/assignment'),
      new Uint8Array([1, 2, 3]),
      { contentType: 'text/plain' }
    ));
  });
});
