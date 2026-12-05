import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  Firestore,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getDocFromServer } from './firestoreReadAudit';
import { initClientAppCheck } from './appCheck';
import { getFunctions } from 'firebase/functions';
import { getStorage } from 'firebase/storage';
import firebaseConfigJson from '../../firebase-applet-config.json';

const firebaseConfig = firebaseConfigJson as typeof firebaseConfigJson & {
  firestoreDatabaseId?: string;
};

const app = initializeApp(firebaseConfig);
initClientAppCheck(app);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId || '(default)');
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);
storage.maxUploadRetryTime = 180000;
storage.maxOperationRetryTime = 60000;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function testConnection(): Promise<{ ok: boolean; offline: boolean; projectId: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, offline: false, projectId: firebaseConfig.projectId };
  } catch (error) {
    const isOffline =
      error instanceof Error && error.message.toLowerCase().includes('the client is offline');
    if (isOffline) {
      console.error('Please check your Firebase configuration: Firestore client is offline.');
    }
    return { ok: !isOffline, offline: isOffline, projectId: firebaseConfig.projectId };
  }
}

void testConnection();

export { app, firebaseConfig };
