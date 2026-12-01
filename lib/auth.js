import { auth } from "./firebase.js";

/**
 * App gửi header:  Authorization: Bearer <Firebase ID token>
 * Trả về user (có .uid, .email) nếu hợp lệ, ngược lại trả null.
 */
export async function getUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  try {
    return await auth.verifyIdToken(header.slice(7));
  } catch {
    return null;
  }
}