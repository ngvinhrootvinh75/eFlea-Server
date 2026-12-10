import { db, FieldValue } from "../lib/firebase.js";
import { embedText, productText } from "../lib/embedding.js";

export const config = { maxDuration: 60 };

const BATCH = 20;

export default async function handler(req, res) {
  const key = String(req.query?.key || "");
  if (!process.env.BACKFILL_KEY || key !== process.env.BACKFILL_KEY) {
    return res.status(403).json({ error: "Sai key" });
  }

  try {
    const [prodSnap, catSnap] = await Promise.all([
      db.collection("products").get(),
      db.collection("categories").get(),
    ]);
    const catName = Object.fromEntries(catSnap.docs.map((d) => [d.id, d.data().name || d.id]));
    const missing = prodSnap.docs.filter((d) => {
      const p = d.data();
      return !p.embedding && p.status !== "hidden";
    });

    let done = 0;
    const errors = [];
    for (const d of missing.slice(0, BATCH)) {
      const p = d.data();
      try {
        const vec = await embedText(productText(p, catName[p.categoryId]), "RETRIEVAL_DOCUMENT");
        await d.ref.update({ embedding: FieldValue.vector(vec) });
        done++;
      } catch (e) {
        errors.push(`${d.id}: ${e.message}`);
      }
    }

    return res.status(200).json({ done, remaining: missing.length - done, errors: errors.slice(0, 5) });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: e.message || "Lỗi" });
  }
}