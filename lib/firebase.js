import admin from "firebase-admin";

const raw =
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;

if (!raw) {
  throw new Error("Thiếu biến môi trường FIREBASE_SERVICE_ACCOUNT_JSON trên Vercel");
}

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(raw);
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

export const db = admin.firestore();
export const auth = admin.auth();
export const FieldValue = admin.firestore.FieldValue;