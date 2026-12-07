import { getUser } from "../lib/auth.js";
import { db } from "../lib/firebase.js";
import { callGemini } from "../lib/gemini.js";

export const config = { maxDuration: 60 };

const CONDITIONS = ["Mới", "Như mới", "Tốt", "Đã qua sử dụng", "Cũ nhiều"];

const RULES = `Quy tắc:
- title: tên ngắn gọn 5-60 ký tự, trung tính, không viết hoa toàn bộ, không dùng từ quảng cáo. Chỉ ghi thương hiệu/model khi thấy rõ logo hoặc chữ trên sản phẩm.
- categoryId: chọn đúng 1 id trong danh sách trên.
  + Điện thoại di động, máy tính bảng nhỏ → dien-thoai
  + Máy tính xách tay → laptop
  + Thiết bị điện tử khác (tai nghe, loa, máy ảnh, đồng hồ thông minh, chuột, bàn phím, màn hình...) → do-dien-tu
  + Đồ dùng trong bếp, quạt, nồi cơm, máy xay... → do-gia-dung
  + Bàn, ghế, tủ, kệ, giường → noi-that
  + Không thuộc nhóm nào → khac
- condition: đánh giá theo hình thức trong ảnh. Thấy trầy xước, phai màu, móp thì chọn "Đã qua sử dụng" hoặc "Cũ nhiều".
- description: 2-4 câu, giọng người bán bình thường, chỉ mô tả những gì NHÌN THẤY (màu sắc, chất liệu, tình trạng bên ngoài). Không đoán cấu hình, dung lượng, năm sản xuất.
- isProduct: false nếu ảnh không phải đồ vật có thể đem bán (người, phong cảnh, ảnh chụp màn hình...).`;

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Chỉ hỗ trợ POST" });

  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: "Chưa đăng nhập" });

  const { images } = req.body || {};
  if (!Array.isArray(images) || images.length === 0) {
    return res.status(400).json({ error: "Cần ít nhất 1 ảnh" });
  }
  // Tối đa 3 ảnh, mỗi ảnh < ~1.5MB (base64)
  const imgs = images.slice(0, 3).filter((s) => typeof s === "string" && s.length < 2_000_000);
  if (imgs.length === 0) return res.status(400).json({ error: "Ảnh không hợp lệ" });

  try {
    // Lấy danh mục thật từ Firestore
    const snap = await db.collection("categories").get();
    const cats = snap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
    const catIds = cats.map((c) => c.id);

    const systemText = `Bạn là trợ lý giúp người dùng đăng bán đồ cũ trên một ứng dụng chợ đồ cũ ở Việt Nam.
Người dùng gửi ảnh món đồ, bạn viết nội dung tin đăng bằng tiếng Việt.

Danh mục được phép (id: tên):
${cats.map((c) => `- ${c.id}: ${c.name}`).join("\n")}

${RULES}`;

    const { text } = await callGemini({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [
        {
          role: "user",
          parts: [
            ...imgs.map((data) => ({ inlineData: { mimeType: "image/jpeg", data } })),
            { text: "Viết tin đăng cho món đồ này" },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            isProduct: { type: "BOOLEAN" },
            title: { type: "STRING" },
            categoryId: { type: "STRING", enum: catIds },
            condition: { type: "STRING", enum: CONDITIONS },
            description: { type: "STRING" },
          },
          required: ["isProduct", "title", "categoryId", "condition", "description"],
        },
      },
    });

    const result = JSON.parse(text);
    if (!result.isProduct) {
      return res.status(422).json({ error: "AI không nhận ra món đồ trong ảnh, hãy thử ảnh rõ hơn" });
    }

    return res.status(200).json({
      title: String(result.title || "").slice(0, 80),
      categoryId: catIds.includes(result.categoryId) ? result.categoryId : null,
      condition: CONDITIONS.includes(result.condition) ? result.condition : null,
      description: String(result.description || "").slice(0, 1000),
    });
  } catch (e) {
    console.error(e);
        return res.status(502).json({ error: e.message || "AI đang bận, vui lòng thử lại sau" });
  }
}