import { getUser } from "../lib/auth.js";
import { callGemini } from "../lib/gemini.js";

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Chỉ hỗ trợ POST" });

  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: "Chưa đăng nhập" });

  const title = String(req.body?.title || "").trim().slice(0, 100);
  const condition = String(req.body?.condition || "").trim().slice(0, 30);
  if (title.length < 3) return res.status(400).json({ error: "Hãy nhập tên sản phẩm trước" });

  const prompt = `Tìm giá rao bán ĐỒ CŨ hiện tại ở Việt Nam (Chợ Tốt, Facebook Marketplace, các trang rao vặt...) cho sản phẩm:
- Tên: ${title}
- Tình trạng: ${condition || "Đã qua sử dụng"}

Dựa trên các tin rao tìm được, ước lượng khoảng giá bán lại hợp lý cho đúng tình trạng trên.
Khoảng giá không quá rộng (giá cao nhất không quá 2 lần giá thấp nhất).
Chỉ trả về đúng 1 đối tượng JSON, không thêm chữ nào khác:
{"found": true, "priceMin": 0, "priceMax": 0, "note": "1 câu ngắn giải thích"}
- priceMin, priceMax: số nguyên, đơn vị VNĐ.
- found = false nếu không tìm được thông tin giá đáng tin cậy.`;

  try {
    const { text, data } = await callGemini({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],   // bật tra cứu Google
    });

    // Lấy phần JSON trong câu trả lời
    const match = text.match(/\{[\s\S]*\}/);
    let result;
    try {
      result = JSON.parse(match ? match[0] : "");
    } catch {
      throw new Error("AI trả về sai định dạng, thử lại nhé");
    }

    let min = Math.round(Number(result.priceMin) || 0);
    let max = Math.round(Number(result.priceMax) || 0);
    if (min > max) [min, max] = [max, min];
    if (!result.found || max <= 0) {
      return res.status(404).json({ error: "Chưa tìm được giá tham khảo cho sản phẩm này" });
    }

    // Nguồn Google mà Gemini đã dùng
    const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources = chunks
      .filter((c) => c.web?.uri)
      .slice(0, 3)
      .map((c) => ({ title: c.web.title || "", url: c.web.uri }));

    return res.status(200).json({
      priceMin: min,
      priceMax: max,
      note: String(result.note || "").slice(0, 200),
      sources,
    });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: e.message || "Không định giá được, thử lại sau" });
  }
}