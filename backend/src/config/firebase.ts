import { createHash } from 'node:crypto';
import { cert, deleteApp, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type BatchResponse, type TokenMessage } from 'firebase-admin/messaging';

export interface PushMessagingClient {
  sendEach(messages: TokenMessage[]): Promise<BatchResponse>;
}

interface ParsedServiceAccountCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

const FIREBASE_APP_NAME = 'workforce-fcm';

let cachedSignature: string | null = null;
let cachedClient: PushMessagingClient | null = null;

function parseFirebaseCredentials(rawEnv: NodeJS.ProcessEnv = process.env): ParsedServiceAccountCredentials | null {
  const jsonRaw = rawEnv.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (jsonRaw) {
    try {
      const parsed = JSON.parse(jsonRaw) as Record<string, unknown>;
      const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const privateKeyRaw = typeof parsed.private_key === 'string' ? parsed.private_key : '';
      const privateKey = privateKeyRaw.replace(/\\n/g, '\n').trim();

      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
      return null;
    } catch {
      // Never log JSON or credential strings
      console.warn('[Firebase] Invalid FIREBASE_SERVICE_ACCOUNT_JSON format; push dispatch will be skipped.');
      return null;
    }
  }

  const projectId = rawEnv.FIREBASE_PROJECT_ID?.trim() ?? '';
  const clientEmail = rawEnv.FIREBASE_CLIENT_EMAIL?.trim() ?? '';
  const privateKey = (rawEnv.FIREBASE_PRIVATE_KEY ?? '').replace(/\\n/g, '\n').trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

function buildConfigSignature(creds: ParsedServiceAccountCredentials | null): string {
  if (!creds) {
    return 'none';
  }
  return createHash('sha256')
    .update(`${creds.projectId}\0${creds.clientEmail}\0${creds.privateKey}`)
    .digest('hex');
}

export function isFirebaseConfigured(rawEnv: NodeJS.ProcessEnv = process.env): boolean {
  return parseFirebaseCredentials(rawEnv) !== null;
}

export function getFirebaseMessaging(rawEnv: NodeJS.ProcessEnv = process.env): PushMessagingClient | null {
  const creds = parseFirebaseCredentials(rawEnv);
  const signature = buildConfigSignature(creds);

  if (cachedSignature === signature) {
    return cachedClient;
  }

  if (!creds) {
    cachedSignature = 'none';
    cachedClient = null;
    return null;
  }

  try {
    const existingApp: App | undefined = getApps().find((app) => app.name === FIREBASE_APP_NAME);
    const serviceAccount: ServiceAccount = {
      projectId: creds.projectId,
      clientEmail: creds.clientEmail,
      privateKey: creds.privateKey,
    };

    const app =
      existingApp ??
      initializeApp(
        {
          credential: cert(serviceAccount),
          projectId: creds.projectId,
        },
        FIREBASE_APP_NAME
      );

    const messaging = getMessaging(app);
    cachedSignature = signature;
    cachedClient = {
      sendEach: (messages: TokenMessage[]) => messaging.sendEach(messages),
    };
    return cachedClient;
  } catch {
    // Never log credential fields or raw SDK initialization errors that could echo secrets
    console.warn('[Firebase] Unable to initialize Firebase Admin Messaging; push dispatch will be skipped.');
    cachedSignature = signature;
    cachedClient = null;
    return null;
  }
}

export async function resetFirebaseClientForTests(): Promise<void> {
  cachedSignature = null;
  cachedClient = null;
  const existingApp = getApps().find((app) => app.name === FIREBASE_APP_NAME);
  if (existingApp) {
    await deleteApp(existingApp).catch(() => undefined);
  }
}
