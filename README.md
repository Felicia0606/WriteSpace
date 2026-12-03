# Classroom Collaborative Writing Platform

A real-time collaborative writing platform for classrooms, built with React, TypeScript, Firebase, Yjs, and Tiptap.

## Features

- **Real-time collaborative editing** using Yjs CRDT and Firebase RTDB
- **Teacher review mode** with annotations, highlights, and comments
- **Document lifecycle state machine**: Writing → Submitted → Reviewing → Reviewed
- **Student group isolation** with Firestore security rules
- **Quota monitoring** for Firebase free tier limits
- **Live teacher dashboard** with class and student monitoring

## Tech Stack

- **Frontend**: React 18, TypeScript, Tailwind CSS, Vite
- **Editor**: Tiptap (ProseMirror) with Yjs collaboration
- **Backend**: Firebase (Firestore, RTDB, Auth)
- **State Management**: React hooks + custom service layer
- **Testing**: Vitest, React Testing Library, Firebase Rules Unit Testing

## Getting Started

### Prerequisites

- Node.js 18+
- Firebase project with Firestore and RTDB enabled
- Firebase CLI (`npm install -g firebase-tools`)

### Installation

```bash
npm install
```

### Configuration

Copy `.env.example` to `.env` and fill in your Firebase configuration:

```bash
cp .env.example .env
# Edit .env with your Firebase project values
```

### Development

```bash
npm run dev
```

### Build

```bash
npm run build
```

### Testing

```bash
npm test
```

The Firestore rules suite runs against the Firestore emulator separately:

```bash
npm run test:firestore-rules
```

This command downloads the pinned Firebase CLI and emulator when needed. It requires Java 17 or newer.

### Linting

```bash
npm run lint
```

## Project Structure

```
src/
├── config/          # Firebase initialization
├── types/           # TypeScript type definitions
├── utils/           # Utility functions
├── services/        # Firestore/RTDB service layer
├── hooks/           # Custom React hooks
├── components/      # Reusable UI components
│   ├── common/      # Button, Input, Modal, Toast, StatusBadge
│   ├── editor/      # CollaborativeEditor, AnnotationHighlighter, etc.
│   └── teacher/     # ClassForm
└── pages/           # Route components
    ├── auth/        # TeacherLogin, TeacherRegister
    ├── teacher/     # TeacherDashboard, ClassDetail, LiveMonitoring, ReviewMode
    └── student/     # StudentJoin, StudentWorkspace
```

## Security

Firestore security rules enforce:
- Student group isolation (students can only access their own group's documents)
- Teacher authorization (only the class teacher can modify class data)
- Locked document write-denial (students cannot modify locked documents)
- Annotation teacher-only writes (students cannot create annotations)

See `docs/SECURITY_AUDIT.md` for the full security audit.

## Deployment

### Firebase Hosting

```bash
firebase init hosting
firebase deploy --only hosting
```

### CI/CD

GitHub Actions workflow is configured in `.github/workflows/deploy.yml`. It runs typecheck, tests, and build on every push, then deploys to Firebase Hosting on merge to main.

### Approval-gated Firestore rules deployment

`.github/workflows/deploy-firestore-rules.yml` is a separate, manual deployment workflow. It runs the Firestore emulator rules suite, validates its configuration, and deploys **Firestore rules only**. It runs from `main` and uses GitHub OIDC with Google Cloud Workload Identity Federation; it does not use service-account keys or Firebase web configuration. Do not dispatch it until the project owner completes the setup below.

1. In GitHub repository **Settings → Environments**, create `firestore-rules-production`. Require approval from the appropriate project owners/reviewers and limit deployments to the `main` branch.
2. In the existing Firebase project's Google Cloud project, enable the Security Token Service API, IAM Service Account Credentials API, Firebase Rules API, and Firebase Management API.
3. Create a Workload Identity Federation pool and an OIDC provider for `https://token.actions.githubusercontent.com`. Map `google.subject=assertion.sub`, `attribute.repository=assertion.repository`, `attribute.ref=assertion.ref`, and `attribute.event_name=assertion.event_name`. Restrict the provider condition to `assertion.repository == 'Felicia0606/WriteSpace' && assertion.ref == 'refs/heads/main' && assertion.event_name == 'workflow_dispatch'`.
4. Create a dedicated service account for rules deployment. Grant it Firebase Rules Admin (`roles/firebaserules.admin`) and Firebase Viewer (`roles/firebase.viewer`) on the existing project. Allow the federated repository principal to impersonate it with `roles/iam.workloadIdentityUser`; scope the binding to `principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/attribute.repository/Felicia0606/WriteSpace`. Substitute the numeric project number and pool ID in this resource name. Do not create or upload a service-account key.
5. In GitHub **Settings → Environments → firestore-rules-production → Environment variables**, set `FIREBASE_PROJECT_ID` to the existing Firebase project ID, `GCP_WORKLOAD_IDENTITY_PROVIDER` to the provider's full resource name (`projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/providers/PROVIDER_ID`), and `FIREBASE_RULES_DEPLOY_SERVICE_ACCOUNT` to the dedicated service account email. These are identifiers, not secrets.
6. After reviewing the rules change, manually run **Deploy Firestore Rules** from the `main` branch under **Actions** and approve it through the protected environment. The workflow fails closed when any identifier or rules configuration is missing/invalid and invokes `firebase deploy --only firestore:rules`; it does not deploy Realtime Database rules, app code, or data.

## License

MIT