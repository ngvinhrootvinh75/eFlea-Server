// Gọi Gemini dùng chung cho mọi chức năng AI.
// - Bật chế độ suy nghĩ "thấp" cho nhanh
// - Mỗi lần gọi tối đa 25s, tổng tối đa 50s (Vercel giới hạn 60s)
// - Quá tải thì thử lại 1 lần rồi chuyển model dự phòng
const MODELS = ["gemini-flash-latest", "gemini-4-hydrogen"];
const RETRY_STATUS = [429, 500, 503];
const CALL_TIMEOUT_MS = 25000;
const TOTAL_BUDGET_MS = 50000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withLowThinking(body) {
  return {
    ...body,
    generationConfig: { ...(body.generationConfig || {}), thinkingConfig: { thinkingLevel: "low" } },
  };
}

export async function callGemini(body) {
  if (!process.env.GEMINI_API_KEY) throw new Error("Thiếu GEMINI_API_KEY");

  const start = Date.now();
  let lastError = "AI tạm thời không phản hồi";

  for (const model of MODELS) {
    let lowThinking = true;

    for (let attempt = 0; attempt < 2; attempt++) {
      const left = TOTAL_BUDGET_MS - (Date.now() - start);
      if (left < 5000) throw new Error("AI phản hồi quá chậm, vui lòng thử lại");

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.min(CALL_TIMEOUT_MS, left));
      const t0 = Date.now();
      let r, data;

      try {
        r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": process.env.GEMINI_API_KEY,
            },
            body: JSON.stringify(lowThinking ? withLowThinking(body) : body),
            signal: ctrl.signal,
          }
        );
        data = await r.json().catch(() => ({}));
      } catch (e) {
        lastError = "AI phản hồi quá chậm, vui lòng thử lại";
        console.error(`Gemini ${model} quá thời gian sau ${Date.now() - t0}ms`);
        break; // chuyển sang model dự phòng
      } finally {
        clearTimeout(timer);
      }

      if (r.ok) {
        console.log(`Gemini ${model} OK sau ${Date.now() - t0}ms`);
        const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
        return { text, model, data };
      }

      lastError = data.error?.message || `Lỗi ${r.status}`;
      console.error(`Gemini ${model} lỗi ${r.status}: ${lastError}`);

      // Model không hỗ trợ cấu hình thinking -> gọi lại không kèm cấu hình đó
      if (r.status === 400 && lowThinking && /thinking/i.test(lastError)) {
        lowThinking = false;
        attempt--;
        continue;
      }
      if (!RETRY_STATUS.includes(r.status)) break;
      await sleep(1000);
    }
  }
  throw new Error(lastError);
}