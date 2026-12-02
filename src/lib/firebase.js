import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

// True when the NEXT_PUBLIC_FIREBASE_* env vars weren't provided at build time
// (e.g. they were never added in Netlify). We use a placeholder key so the
// build can still finish; the login page and the app shell then show a clear
// "configuration missing" notice instead of a blank screen.
// The repository and Firestore rules are maintained for this Firebase project.
// If the hosting provider omits PROJECT_ID, keep the app pointed at the intended
// project rather than silently creating a "missing-project-id" configuration.
export const EXPECTED_FIREBASE_PROJECT_ID = "factory-7faaa";
const configuredProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || EXPECTED_FIREBASE_PROJECT_ID;
export const firebaseProjectMismatch = configuredProjectId !== EXPECTED_FIREBASE_PROJECT_ID;
export const firebaseProjectId = configuredProjectId;

const firebaseConfigMissing = !process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "missing-api-key",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: configuredProjectId,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Firestore setup, tuned for reliability on real-world connections:
//  - persistent local cache: pages open instantly from the device cache, and
//    entries typed while offline are queued and synced when the connection returns
//  - auto-detected long polling: keeps working behind proxies/ISPs that break
//    the default streaming connection (a common cause of "saving forever")
function createFirestore() {
  try {
    if (typeof window === "undefined") {
      return initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true });
    }
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    // Already initialised (hot reload) or IndexedDB unavailable (private mode).
    try {
      return getFirestore(app);
    } catch {
      return initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true });
    }
  }
}
const db = createFirestore();

export { firebaseConfigMissing, app, auth, db };
