import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const raw =
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;

if (!raw) {
  throw new Error("Thiếu biến môi trường FIREBASE_SERVICE_ACCOUNT_JSON trên Vercel");
}

if (getApps().length === 0) {
  initializeApp({ credential: cert(JSON.parse(raw)) });
}

export const db = getFirestore();
export const auth = getAuth();
export { FieldValue };