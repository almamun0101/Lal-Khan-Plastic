import { collection, doc, getDocsFromServer, limit, query, setDoc } from "firebase/firestore";
import { auth, db, firebaseProjectId, firebaseProjectMismatch, EXPECTED_FIREBASE_PROJECT_ID } from "./firebase";
import { explainFirebaseError } from "./firebase-error-hints";

/**
 * Live checks against the current Firebase project, with plain-English results.
 * Reads go to the SERVER (not the device cache), so a "working" result really
 * means the database is reachable. The write test only runs when asked
 * (`testWrite`), not on every page load.
 */
export async function runDiagnostics({ testWrite = false, collections = ["facilities", "facility_bills", "facility_payments"] } = {}) {
  const results = {
    auth: null,
    read: null,
    write: null,
    project: {
      ok: !firebaseProjectMismatch,
      message: firebaseProjectMismatch
        ? `This deployment is connected to ${firebaseProjectId}, but this app's rules are configured for ${EXPECTED_FIREBASE_PROJECT_ID}. Set NEXT_PUBLIC_FIREBASE_PROJECT_ID=${EXPECTED_FIREBASE_PROJECT_ID} and redeploy.`
        : `Connected to Firebase project ${firebaseProjectId}.`,
    },
    collectionReads: {},
  };

  if (auth.currentUser) {
    results.auth = { ok: true, message: `Signed in as ${auth.currentUser.email}` };
  } else {
    results.auth = { ok: false, message: "Not signed in. Try logging out and back in." };
    results.read = { ok: false, message: "Skipped — not signed in." };
    results.write = { ok: false, message: "Skipped — not signed in." };
    for (const name of collections) results.collectionReads[name] = { ok: false, message: "Skipped — not signed in." };
    return results;
  }

  const testRef = doc(db, "_diagnostics", "connectivity_test");
  // Check the exact collections that failed instead of using activity_log as a
  // proxy. Rules can differ by collection, so a proxy check gives false comfort.
  await Promise.all(collections.map(async (name) => {
    try {
      await getDocsFromServer(query(collection(db, name), limit(1)));
      results.collectionReads[name] = { ok: true, message: `${name} reads are working.` };
    } catch (err) {
      results.collectionReads[name] = {
        ok: false,
        message: `Cannot read ${name}: ${explainFirebaseError(err)}`,
        code: err.code,
      };
    }
  }));
  const failed = Object.entries(results.collectionReads).filter(([, result]) => !result.ok);
  results.read = failed.length
    ? { ok: false, message: failed.map(([name, result]) => `${name}: ${result.message}`).join(" ") }
    : { ok: true, message: `Firestore reads are working for ${collections.join(", ")}.` };

  if (testWrite) {
    try {
      await Promise.race([
        setDoc(testRef, { lastCheckedBy: auth.currentUser.uid, lastCheckedAt: Date.now() }),
        new Promise((_, reject) => setTimeout(() => reject({ code: "unavailable" }), 10000)),
      ]);
      results.write = { ok: true, message: "Firestore writes are working." };
    } catch (err) {
      results.write = { ok: false, message: explainFirebaseError(err), code: err.code };
    }
  }
  return results;
}
