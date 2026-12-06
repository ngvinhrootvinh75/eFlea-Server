// Gọi Gemini dùng chung cho mọi chức năng AI.
// Tự thử lại khi quá tải, và chuyển sang model dự phòng.
const MODELS = ["gemini-flash-latest", "gemini-4-hydrogen"];
const RETRY_STATUS = [429, 500, 503];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function callGemini(body) {
  if (!process.env.GEMINI_API_KEY) throw new Error("Thiếu GEMINI_API_KEY");

  let lastError = "AI tạm thời không phản hồi";
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY,
          },
          body: JSON.stringify(body),
        }
      );
      const data = await r.json().catch(() => ({}));

      if (r.ok) {
        const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
        return { text, model };
      }

      lastError = data.error?.message || `Lỗi ${r.status}`;
      console.error(`Gemini ${model} lỗi ${r.status}: ${lastError}`);
      if (!RETRY_STATUS.includes(r.status)) break;   // lỗi khác (sai key, sai model) -> đổi model luôn
      await sleep(1000 * (attempt + 1));             // chờ 1s, 2s rồi thử lại
    }
  }
  throw new Error(lastError);
}