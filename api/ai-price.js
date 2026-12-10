import { getUser } from "../lib/auth.js";
import { callGemini } from "../lib/gemini.js";

export const config = { maxDuration: 60 };

const SEARCH_ENABLED = process.env.GEMINI_SEARCH === "on";

const SCHEMA = {
  type: "OBJECT",
  properties: {
    found: { type: "BOOLEAN" },
    priceMin: { type: "INTEGER" },
    priceMax: { type: "INTEGER" },
    note: { type: "STRING" },
  },
  required: ["found", "priceMin", "priceMax", "note"],
};

function buildPrompt(title, condition, useSearch) {
  const how = useSearch
    ? "Tìm giá rao bán ĐỒ CŨ hiện tại ở Việt Nam (Chợ Tốt, Facebook Marketplace, các trang rao vặt...)"
    : "Dựa trên hiểu biết của bạn về thị trường đồ cũ ở Việt Nam, ước lượng giá bán lại";
  return `${how} cho sản phẩm:
- Tên: ${title}
- Tình trạng: ${condition || "Đã qua sử dụng"}

Ước lượng khoảng giá bán lại hợp lý cho đúng tình trạng trên.
Nếu tên chung chung, không rõ model hay đời máy, hãy ước lượng theo các mẫu phổ biến nhất đang được rao bán đồ cũ và nói rõ điều đó trong note.
Khoảng giá không quá rộng (giá cao nhất không quá 2 lần giá thấp nhất).
- priceMin, priceMax: số nguyên, đơn vị VNĐ.
- note: 1 câu ngắn giải thích.
- found = false CHỈ KHI tên không phải là một món đồ có thể đem bán.${useSearch ? `
Chỉ trả về đúng 1 đối tượng JSON, không thêm chữ nào khác:
{"found": true, "priceMin": 0, "priceMax": 0, "note": ""}` : ""}`;
}

async function askPrice(title, condition, useSearch) {
  const body = { contents: [{ role: "user", parts: [{ text: buildPrompt(title, condition, useSearch) }] }] };
  if (useSearch) body.tools = [{ google_search: {} }];
  else body.generationConfig = { responseMimeType: "application/json", responseSchema: SCHEMA };

  const { text, data } = await callGemini(body, { thinkingLevel: "minimal" });
  const match = text.match(/\{[\s\S]*\}/);
  let result;
  try {
    result = JSON.parse(match ? match[0] : "");
  } catch {
    throw new Error("AI trả về sai định dạng, thử lại nhé");
  }

  const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sources = chunks
    .filter((c) => c.web?.uri)
    .slice(0, 3)
    .map((c) => ({ title: c.web.title || "", url: c.web.uri }));
  return { result, sources };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Chỉ hỗ trợ POST" });

  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: "Chưa đăng nhập" });

  const title = String(req.body?.title || "").trim().slice(0, 100);
  const condition = String(req.body?.condition || "").trim().slice(0, 30);
  if (title.length < 3) return res.status(400).json({ error: "Hãy nhập tên sản phẩm trước" });

  try {
    let estimated = !SEARCH_ENABLED;
    let out;

    if (SEARCH_ENABLED) {
      try {
        out = await askPrice(title, condition, true);
        if (!out.result.found || !(Number(out.result.priceMax) > 0)) {
          out = null;
          estimated = true;
        }
      } catch (e) {
        if (e.status !== 429) throw e;
        console.warn("Hết lượt Google Search, chuyển sang AI ước lượng");
        estimated = true;
      }
    }
    if (!out) out = await askPrice(title, condition, false);

    const { result, sources } = out;
    let min = Math.round(Number(result.priceMin) || 0);
    let max = Math.round(Number(result.priceMax) || 0);
    if (min > max) [min, max] = [max, min];
    if (min <= 0 && max > 0) min = Math.round(max / 2);
    if (!result.found || max <= 0) {
      console.warn(`Không định giá được "${title}": ${JSON.stringify(result)}`);
      return res.status(404).json({ error: "Chưa tìm được giá tham khảo, hãy ghi rõ tên hoặc model sản phẩm" });
    }

    return res.status(200).json({
      priceMin: min,
      priceMax: max,
      note: String(result.note || "").slice(0, 200),
      estimated,
      sources: estimated ? [] : sources,
    });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: e.message || "Không định giá được, thử lại sau" });
  }
}
