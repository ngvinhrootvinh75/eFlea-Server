import { getUser } from "../lib/auth.js";
import { db } from "../lib/firebase.js";
import { callGemini } from "../lib/gemini.js";

export const config = { maxDuration: 60 };

const CONDITIONS = ["Mới", "Như mới", "Tốt", "Đã qua sử dụng", "Cũ nhiều"];

const CATEGORY_HINTS = `  + Điện thoại di động, máy tính bảng nhỏ → dien-thoai
  + Máy tính xách tay → laptop
  + Thiết bị điện tử khác (tai nghe, loa, máy ảnh, đồng hồ thông minh, chuột, bàn phím, màn hình...) → do-dien-tu
  + Đồ dùng trong bếp, quạt, nồi cơm, máy xay... → do-gia-dung
  + Bàn, ghế, tủ, kệ, giường → noi-that`;

function cleanKeywords(arr) {
  if (!Array.isArray(arr)) return [];
  const set = new Set();
  for (const k of arr) {
    const s = String(k || "").toLowerCase().trim();
    if (s.length >= 2 && s.length <= 40) set.add(s);
  }
  return [...set].slice(0, 8);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Chỉ hỗ trợ POST" });

  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: "Chưa đăng nhập" });

  const { query, image } = req.body || {};
  const text = String(query || "").trim().slice(0, 200);
  const hasImage = typeof image === "string" && image.length > 0 && image.length < 2_000_000;
  if (!hasImage && text.length < 2) return res.status(400).json({ error: "Thiếu nội dung tìm kiếm" });

  try {
    const snap = await db.collection("categories").get();
    const cats = snap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
    const catIds = cats.map((c) => c.id);

    const common = `Danh mục (id: tên):
${cats.map((c) => `- ${c.id}: ${c.name}`).join("\n")}
Gợi ý chọn danh mục:
${CATEGORY_HINTS}

- keywords: 3-6 từ khóa viết thường để tìm trong tin đăng: loại sản phẩm, thương hiệu/model nếu có, từ đồng nghĩa phổ biến (cả tiếng Việt và tên tiếng Anh hay dùng, ví dụ "tai nghe", "headphone").
- label: mô tả ngắn gọn (dưới 40 ký tự) thứ người dùng đang tìm.`;

    let systemText, parts, properties, required;

    if (hasImage) {
      // ---- Tìm bằng ảnh ----
      systemText = `Bạn giúp người dùng tìm sản phẩm tương tự trên một chợ đồ cũ ở Việt Nam bằng ảnh.
Nhận diện món đồ trong ảnh và trả về thông tin để tìm kiếm.
${common}
- categoryId: danh mục phù hợp nhất.
- isProduct: false nếu ảnh không chứa đồ vật có thể mua bán.`;
      parts = [
        { inlineData: { mimeType: "image/jpeg", data: image } },
        { text: "Tìm sản phẩm giống món đồ này" },
      ];
      properties = {
        isProduct: { type: "BOOLEAN" },
        label: { type: "STRING" },
        categoryId: { type: "STRING", enum: catIds },
        keywords: { type: "ARRAY", items: { type: "STRING" } },
      };
      required = ["isProduct", "label", "categoryId", "keywords"];
    } else {
      // ---- Tìm bằng câu tự nhiên ----
      systemText = `Bạn chuyển câu tìm kiếm tự nhiên của người dùng trên một chợ đồ cũ ở Việt Nam thành bộ lọc.
${common}
- categoryId: id danh mục nếu câu nói rõ loại sản phẩm, "none" nếu không rõ.
- minPrice, maxPrice: số nguyên VNĐ, 0 nếu không nêu. Ví dụ: "dưới 5 triệu" → maxPrice 5000000; "từ 2 đến 3 triệu" → 2000000 và 3000000; "khoảng 3 triệu" → 2500000 và 3500000; "500k" = 500000.
- conditions: tình trạng người dùng yêu cầu, chọn trong: ${CONDITIONS.join(", ")}. Ví dụ "còn mới" → ["Mới", "Như mới"]. Mảng rỗng nếu không nêu.`;
      parts = [{ text }];
      properties = {
        label: { type: "STRING" },
        categoryId: { type: "STRING", enum: ["none", ...catIds] },
        minPrice: { type: "INTEGER" },
        maxPrice: { type: "INTEGER" },
        conditions: { type: "ARRAY", items: { type: "STRING", enum: CONDITIONS } },
        keywords: { type: "ARRAY", items: { type: "STRING" } },
      };
      required = ["label", "categoryId", "minPrice", "maxPrice", "conditions", "keywords"];
    }

    const { text: out } = await callGemini({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: { type: "OBJECT", properties, required },
      },
    });

    let r;
    try {
      r = JSON.parse(out);
    } catch {
      throw new Error("Không hiểu được kết quả, vui lòng thử lại");
    }
    if (hasImage && !r.isProduct) {
      return res.status(422).json({ error: "Không nhận ra sản phẩm trong ảnh, hãy thử ảnh rõ hơn" });
    }

    let min = Math.max(0, Math.round(Number(r.minPrice) || 0));
    let max = Math.max(0, Math.round(Number(r.maxPrice) || 0));
    if (min && max && min > max) [min, max] = [max, min];

    return res.status(200).json({
      label: String(r.label || "").slice(0, 60),
      categoryId: catIds.includes(r.categoryId) ? r.categoryId : null,
      minPrice: min || null,
      maxPrice: max || null,
      conditions: Array.isArray(r.conditions) ? r.conditions.filter((c) => CONDITIONS.includes(c)) : [],
      keywords: cleanKeywords(r.keywords),
    });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: e.message || "Không tìm kiếm được, thử lại sau" });
  }
}