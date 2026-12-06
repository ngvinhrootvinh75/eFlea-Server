export default async function handler(req, res) {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({ ok: false, error: "Thiếu GEMINI_API_KEY" });
  }
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: "Trả lời đúng 1 câu: Xin chào từ eFlea!" }] }],
      }),
    }
  );
  const data = await r.json();
  if (!r.ok) return res.status(r.status).json({ ok: false, error: data.error?.message });
  res.status(200).json({ ok: true, reply: data.candidates?.[0]?.content?.parts?.[0]?.text });
}