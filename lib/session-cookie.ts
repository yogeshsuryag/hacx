export function cookie(req: Request, value: string, maxAge: number) {
  const secure = import.meta.env?.DEV !== true || new URL(req.url).protocol === "https:";
  return `hacx_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
