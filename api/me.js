import { getUser } from "../lib/auth.js";

export default async function handler(req, res) {
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: "Chưa đăng nhập" });

  res.status(200).json({ uid: user.uid, email: user.email || null });
}