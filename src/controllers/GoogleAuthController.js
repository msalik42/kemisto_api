import { googleToken } from "../utils/validation.js";
import { googleLogin } from "../services/google-auth.service.js";
import { setSessionCookie } from "../services/session.service.js";

export async function login(req, res) {
  const { idToken } = googleToken.parse(req.body);
  const result = await googleLogin(idToken);
  if (result.registrationRequired) return res.json(result);
  setSessionCookie(res, result.token, "business");
  const user = result.account;
  res.json({
    id: String(user.id),
    email: user.email,
    role: user.role,
    name: user.name || user.email,
  });
}
