import { useState } from "react";
export default function Reset({ email, setEmail, done }) {
  const [sent, stage] = useState(false),
    [msg, report] = useState(""),
    [busy, wait] = useState(false);
  async function submit(fields) {
    wait(true);
    try {
      const r = await fetch("/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, ...fields }),
      });
      const data = await r.json();
      report(data.error || data.message);
      if (r.ok) {
        stage(!fields.code);
        setTimeout(() => document.getElementById(fields.code ? "auth-email" : "reset-otp")?.focus(), 0);
      }
    } catch {
      report("Mất kết nối. Kiểm tra email hoặc đăng nhập lại trước khi thử tiếp.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <label>
          Email
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            value={email}
            required
            onChange={(e) => {
              setEmail(e.target.value);
              stage(false);
            }}
          />
        </label>
        {sent && (
          <>
            <label>
              Mã 6 số
              <input
                required
                id="reset-otp"
                autoComplete="one-time-code"
                name="code"
                inputMode="numeric"
                pattern="[0-9]{6}"
              />
            </label>
            <label>
              Mật khẩu mới
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
              />
            </label>
            <button type="button" disabled={busy} onClick={() => submit({})}>
              Gửi lại
            </button>
          </>
        )}
        <button className="primary" disabled={busy}>
          {sent ? "Xác minh và đổi mật khẩu" : "Gửi mã"}
        </button>
        <p role="status">{msg}</p>
      </form>
      <p className="auth-toggle">
        <button disabled={busy} onClick={done}>
          Quay lại đăng nhập
        </button>
      </p>
    </>
  );
}
