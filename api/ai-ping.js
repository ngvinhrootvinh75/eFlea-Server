import { callGemini } from "../lib/gemini.js";

export default async function handler(req, res) {
  try {
    const { text, model } = await callGemini({
      contents: [{ parts: [{ text: "Trả lời đúng 1 câu: Xin chào từ eFlea!" }] }],
    });
    res.status(200).json({ ok: true, model, reply: text });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
}