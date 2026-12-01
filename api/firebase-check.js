import { db } from "../lib/firebase.js";

export default async function handler(req, res) {
  try {
    const snap = await db.collection("categories").limit(5).get();
    res.status(200).json({ ok: true, categoriesRead: snap.size });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: "Không kết nối được Firestore" });
  }
}