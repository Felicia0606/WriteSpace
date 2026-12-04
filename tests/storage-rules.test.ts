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
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';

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

  test('class members can still view an existing prompt image', async () => {
    const path = 'class-prompts/prompt-image-class/assignment';
    const content = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    await env.withSecurityRulesDisabled(async (context) => {
      await uploadBytes(ref(context.storage(), path), content, { contentType: 'image/png' });
    });

    const teacherStorage = env.authenticatedContext('prompt-image-teacher').storage();
    const studentStorage = env.authenticatedContext('prompt-image-student').storage();
    await expect(assertSucceeds(getBytes(ref(studentStorage, path)))).resolves.toEqual(content.buffer);

    const unrelatedStorage = env.authenticatedContext('unrelated-student').storage();
    await assertFails(getBytes(ref(unrelatedStorage, path)));
    await expect(assertSucceeds(getBytes(ref(teacherStorage, path)))).resolves.toEqual(content.buffer);
  });

  test('no client can upload, replace, or delete prompt images', async () => {
    const path = 'class-prompts/prompt-image-class/assignment';
    const content = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const teacherStorage = env.authenticatedContext('prompt-image-teacher').storage();
    const studentStorage = env.authenticatedContext('prompt-image-student').storage();
    const otherTeacherStorage = env.authenticatedContext('another-teacher').storage();

    await assertFails(uploadBytes(ref(teacherStorage, path), content, {
      contentType: 'image/png',
    }));
    await assertFails(uploadBytes(ref(studentStorage, path), content, {
      contentType: 'image/png',
    }));
    await assertFails(uploadBytes(ref(otherTeacherStorage, path), content, {
      contentType: 'image/png',
    }));
    await assertFails(deleteObject(ref(teacherStorage, path)));
  });
});
