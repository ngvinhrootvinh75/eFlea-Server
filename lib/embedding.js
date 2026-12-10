const MODEL = "gemini-embedding-001";
const DIM = 768;
const TIMEOUT_MS = 15000;

function normalizeVec(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

async function request(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      }
    );
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function embedText(text, taskType) {
  if (!process.env.GEMINI_API_KEY) throw new Error("Thiếu GEMINI_API_KEY");
  const content = { parts: [{ text: String(text || "").slice(0, 2000) }] };

  let res = await request({ content, embedContentConfig: { taskType, outputDimensionality: DIM } });
  if (!res.ok && res.status === 400) {
    res = await request({ content, taskType, outputDimensionality: DIM });
  }
  if (!res.ok) throw new Error(res.data?.error?.message || `Embedding lỗi ${res.status}`);

  const values = res.data?.embedding?.values;
  if (!Array.isArray(values) || !values.length) throw new Error("Embedding rỗng");
    return normalizeVec(values.slice(0, DIM));
}

export function productText(p, categoryName) {
  return [
    p.title,
    categoryName ? `Danh mục: ${categoryName}` : "",
    p.condition ? `Tình trạng: ${p.condition}` : "",
    p.description,
    Array.isArray(p.keywords) && p.keywords.length ? `Từ khóa: ${p.keywords.join(", ")}` : "",
  ].filter(Boolean).join(". ");
}

export function toVector(v) {
  if (!v) return null;
  if (typeof v.toArray === "function") return v.toArray();
  if (Array.isArray(v)) return v;
  return null;
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}