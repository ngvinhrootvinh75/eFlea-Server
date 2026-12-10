// Gọi Gemini dùng chung cho mọi chức năng AI.
// - Suy nghĩ "thấp" cho nhanh
// - Mỗi lần gọi tối đa 25s, tổng tối đa 50s
// - Quá tải (500/503) thì thử lại 1 lần; hết lượt (429) thì chuyển model khác, không thử lại
const MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-4-hydrogen"];
const RETRY_STATUS = [500, 503];
const CALL_TIMEOUT_MS = 25000;
const TOTAL_BUDGET_MS = 50000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withLowThinking(body, level) {
  return {
    ...body,
    generationConfig: { ...(body.generationConfig || {}), thinkingConfig: { thinkingLevel: level || "low" } },
  };
}

function fail(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function callGemini(body, opts = {}) {
  const callTimeout = opts.callTimeoutMs || CALL_TIMEOUT_MS;
  const totalBudget = opts.totalBudgetMs || TOTAL_BUDGET_MS;
  const models = opts.models || MODELS;
  if (!process.env.GEMINI_API_KEY) throw fail("Thiếu GEMINI_API_KEY", 500);

  const start = Date.now();
  let lastError = "AI tạm thời không phản hồi";
  let lastStatus = 502;

  for (const model of models) {
    let lowThinking = true;

    for (let attempt = 0; attempt < 2; attempt++) {
      const left = totalBudget - (Date.now() - start);
      if (left < 5000) throw fail("AI phản hồi quá chậm, vui lòng thử lại", 504);

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.min(callTimeout, left));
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
            body: JSON.stringify(lowThinking ? withLowThinking(body, opts.thinkingLevel) : body),
            signal: ctrl.signal,
          }
        );
        data = await r.json().catch(() => ({}));
      } catch (e) {
        lastError = "AI phản hồi quá chậm, vui lòng thử lại";
        lastStatus = 504;
        console.error(`Gemini ${model} quá thời gian sau ${Date.now() - t0}ms`);
        break;
      } finally {
        clearTimeout(timer);
      }

      if (r.ok) {
        console.log(`Gemini ${model} OK sau ${Date.now() - t0}ms`);
        const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
        return { text, model, data };
      }

      const raw = data.error?.message || `Lỗi ${r.status}`;
      console.error(`Gemini ${model} lỗi ${r.status}: ${raw}`);
      lastStatus = r.status;

      if (r.status === 429) {
        lastError = "AI đã hết lượt dùng miễn phí, vui lòng thử lại sau ít phút";
        break; // không thử lại, chuyển model khác
      }
      if (r.status === 400 && lowThinking && /thinking/i.test(raw)) {
        lowThinking = false;
        attempt--;
        continue;
      }
      lastError = r.status === 503 ? "AI đang quá tải, vui lòng thử lại sau" : "AI tạm thời không phản hồi";
      if (!RETRY_STATUS.includes(r.status)) break;
      await sleep(1000);
    }
  }
  throw fail(lastError, lastStatus);
}
