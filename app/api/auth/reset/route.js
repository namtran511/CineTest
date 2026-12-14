import { api, jsonBody, stringField } from "@/lib/server/http";
import { getDb, getEnv } from "@/lib/server/db";
import { resetPassword } from "@/lib/server/email-verification";
export const POST = api(async (request) => {
  const b = await jsonBody(request);
  const email = stringField(b.email, "Email", 3, 254).toLowerCase();
  const input =
    b.code === undefined
      ? { email }
      : {
          email,
          code: stringField(b.code, "Mã", 6, 6),
          password: stringField(b.password, "Mật khẩu", 8, 128),
        };
  return Response.json(
    await resetPassword(await getDb(), getEnv(), input, {
      ip: request.headers.get("cf-connecting-ip") || "local",
    }),
  );
});
