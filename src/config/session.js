export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/",
};
export const cookieName =
  process.env.NODE_ENV === "production"
    ? "__Host-kemisto_session"
    : "kemisto_session";
export const platformCookieName =
  process.env.NODE_ENV === "production"
    ? "__Host-kemisto_platform"
    : "kemisto_platform";
