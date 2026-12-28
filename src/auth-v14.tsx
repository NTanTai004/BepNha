import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft, ArrowRight, ChefHat, Eye, EyeOff, Heart, Leaf, LockKeyhole,
  Mail, Refrigerator, ShieldCheck, Sparkles, UserRound,
} from "lucide-react";
import type { Config } from "./api";
import { authErrorMessage } from "./auth-messages";
import { Brand, Result, useAction } from "./ui";
import "./auth-v14.css";

type Mode = "login" | "signup" | "forgot" | "recovery";

const copy: Record<Mode, { kicker: string; title: string; description: string; button: string }> = {
  login: {
    kicker: "Chào bạn!",
    title: "Chào mừng trở lại",
    description: "Đăng nhập để chăm sóc căn bếp và vun vén những bữa cơm của riêng bạn.",
    button: "Đăng nhập",
  },
  signup: {
    kicker: "Một khởi đầu mới",
    title: "Tạo tài khoản",
    description: "Bắt đầu quản lý thực phẩm, lên thực đơn và chia sẻ căn bếp cùng người thân.",
    button: "Đăng ký",
  },
  forgot: {
    kicker: "Đừng lo nhé",
    title: "Quên mật khẩu?",
    description: "Nhập email đã đăng ký. Bếp Nhà sẽ yêu cầu gửi liên kết giúp bạn đặt lại mật khẩu.",
    button: "Gửi liên kết đặt lại",
  },
  recovery: {
    kicker: "Bảo mật tài khoản",
    title: "Mật khẩu mới",
    description: "Tạo mật khẩu mới để tiếp tục sử dụng tài khoản Bếp Nhà của bạn.",
    button: "Lưu mật khẩu",
  },
};

function AuthField({
  label, icon, hint, children,
}: {
  label: string;
  icon: ReactNode;
  hint?: string;
  children: (id: string, hintId?: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="auth-v14-field">
      <label htmlFor={id}>{label}</label>
      <div className="auth-v14-input">
        <span className="auth-v14-input-icon" aria-hidden="true">{icon}</span>
        {children(id, hint ? id + "-hint" : undefined)}
      </div>
      {hint && <small id={id + "-hint"}>{hint}</small>}
    </div>
  );
}

export function Auth({
  config, supabase, onToken, recovery, onRecoveryDone,
}: {
  config: Config;
  supabase: SupabaseClient | null;
  onToken: (token: string) => void;
  recovery: boolean;
  onRecoveryDone: () => void;
}) {
  const [mode, setMode] = useState<Mode>(recovery ? "recovery" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const a = useAction();
  useEffect(() => {
    if (recovery) {
      setMode("recovery");
      setShowPassword(false);
      setPassword("");
    }
  }, [recovery]);
  const switchMode = (target: Mode) => {
    a.clear();
    setMode(target);
    setPassword("");
    setShowPassword(false);
  };
  const action = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await a.run(
      async () => {
        if (!supabase) throw Error("Dịch vụ đăng nhập chưa sẵn sàng. Hãy tải lại trang.");
        if (mode === "login") {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (error) throw Error(authErrorMessage(error));
          if (data.session) onToken(data.session.access_token);
          else throw Error("Chưa nhận được phiên đăng nhập; hãy kiểm tra email xác minh rồi thử lại.");
        } else if (mode === "signup") {
          const { error } = await supabase.auth.signUp({
            email, password,
            options: {
              data: { display_name: name },
              emailRedirectTo: window.location.origin,
            },
          });
          if (error) throw Error(authErrorMessage(error));
          setMode("login");
          setShowPassword(false);
          setPassword("");
        } else if (mode === "forgot") {
          const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin,
          });
          if (error) throw Error(authErrorMessage(error));
        } else {
          const { error } = await supabase.auth.updateUser({ password });
          if (error) throw Error(authErrorMessage(error));
          onRecoveryDone();
        }
      },
      mode === "signup"
        ? "Hãy kiểm tra email xác minh tài khoản."
        : mode === "forgot"
          ? "Nếu địa chỉ hợp lệ, email đặt lại mật khẩu đã được yêu cầu."
          : mode === "recovery"
            ? "Mật khẩu đã được cập nhật."
            : "Đã đăng nhập.",
    );
  };
  const localCallback =
    (mode === "signup" || mode === "forgot" || a.success) &&
    ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);
  const content = copy[mode];

  return (
    <div className="auth-v14">
      <aside className="auth-v14-art" aria-label="Bếp Nhà, căn bếp của gia đình">
        <picture className="auth-v14-hero-photo">
          <source media="(max-width: 760px)" srcSet="/foods/auth-kitchen-mobile.webp" />
          <img src="/foods/auth-kitchen.webp" alt="" fetchPriority="high" width="960" height="1200" />
        </picture>
        <div className="auth-v14-art-shade" aria-hidden="true" />
        <div className="auth-v14-art-top">
          <Brand />
          <span className="auth-v14-edition"><Heart size={14} /> Căn bếp yêu thương</span>
        </div>
        <div className="auth-v14-art-bottom">
          <div className="auth-v14-art-note"><Leaf size={16} /> Mỗi ngày, một bữa cơm ngon</div>
          <div className="auth-v14-art-title">Nhẹ nhàng hơn,<br /> <em>ấm áp hơn.</em></div>
          <p>Từ thực phẩm đang có đến những bữa ăn trọn vẹn, mọi điều bắt đầu từ căn bếp của bạn.</p>
          <div className="auth-v14-benefits">
            <span><Refrigerator size={17} /> Kho thực phẩm</span>
            <span><ChefHat size={17} /> Gợi ý món ngon</span>
            <span><Sparkles size={17} /> Trợ lý Bếp Nhà</span>
          </div>
        </div>
      </aside>
      <main className="auth-v14-main">
        <div className="auth-v14-card">
          <div className="auth-v14-brand"><Brand /></div>
          <div className="auth-v14-heading">
            <span className="auth-v14-kicker"><span aria-hidden="true" />{config.demo ? "Trải nghiệm Bếp Nhà" : content.kicker}</span>
            <h1>{config.demo ? "Chào mừng đến Bếp Nhà" : content.title}</h1>
            <p>{config.demo ? "Chọn tài khoản mẫu để khám phá một căn bếp thông minh." : content.description}</p>
          </div>
          {config.demo ? (
            <>
              <div className="auth-v14-demo-note" role="note">
                <ShieldCheck size={20} aria-hidden="true" />
                <p><strong>Môi trường thử nghiệm cục bộ.</strong> Dữ liệu dùng PostgreSQL WASM và sẽ mất khi khởi động lại. Không dùng tài khoản thật.</p>
              </div>
              <div className="auth-v14-demo-users">
                {config.demoUsers?.map((u, i) => (
                  <button key={u.token} type="button" className="auth-v14-demo-user" onClick={() => onToken(u.token)}>
                    <span className={"auth-v14-avatar auth-v14-avatar-" + (i % 3)}><UserRound size={23} aria-hidden="true" /></span>
                    <span className="auth-v14-demo-identity"><strong>{u.name}</strong><small>{u.email}</small></span>
                    <ArrowRight className="auth-v14-demo-arrow" size={19} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form className="auth-v14-form" onSubmit={action} aria-busy={a.busy}>
              {(mode === "login" || mode === "signup") && (
                <div className="auth-v14-switch" role="group" aria-label="Phương thức xác thực">
                  <button type="button" className={mode === "login" ? "active" : ""} aria-pressed={mode === "login"} aria-label="Chọn chế độ Đăng nhập"
                    disabled={a.busy} onClick={() => mode !== "login" && switchMode("login")}>Đăng nhập</button>
                  <button type="button" className={mode === "signup" ? "active" : ""} aria-pressed={mode === "signup"} aria-label="Chọn chế độ Tạo tài khoản"
                    disabled={a.busy} onClick={() => mode !== "signup" && switchMode("signup")}>Tạo tài khoản</button>
                </div>
              )}
              {mode === "signup" && (
                <AuthField label="Tên của bạn" icon={<UserRound size={19} />}>
                  {(id) => <input id={id} autoComplete="name" required value={name} maxLength={120}
                    onChange={(e) => setName(e.target.value)} placeholder="Nguyễn Văn A" />}
                </AuthField>
              )}
              {mode !== "recovery" && (
                <AuthField label="Email" icon={<Mail size={19} />}>
                  {(id) => <input id={id} type="email" autoComplete="email" autoCapitalize="none"
                    spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder="email@example.com" />}
                </AuthField>
              )}
              {mode !== "forgot" && (
                <AuthField label="Mật khẩu" icon={<LockKeyhole size={19} />}
                  hint={mode === "login" ? undefined : "Tối thiểu 8 ký tự."}>
                  {(id, hintId) => <>
                    <input id={id} type={showPassword ? "text" : "password"}
                      minLength={mode === "login" ? 1 : 8}
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      required value={password} onChange={(e) => setPassword(e.target.value)}
                      aria-describedby={hintId} placeholder={mode === "login" ? "Nhập mật khẩu" : "Tạo mật khẩu mạnh"} />
                    <button type="button" className="auth-v14-password-toggle"
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      aria-pressed={showPassword} title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      onClick={() => setShowPassword(!showPassword)}>
                      {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                    </button>
                  </>}
                </AuthField>
              )}
              {mode === "login" && (
                <button type="button" className="auth-v14-link auth-v14-forgot" disabled={a.busy}
                  onClick={() => switchMode("forgot")}>Quên mật khẩu?</button>
              )}
              <Result error={a.error} success={a.success} />
              {localCallback && (
                <div className="auth-v14-local-note">
                  <ShieldCheck size={17} aria-hidden="true" />
                  <small>Khi chạy trên máy tính, mở liên kết xác minh hoặc đặt lại mật khẩu trên cùng máy.
                    Địa chỉ cục bộ không mở ứng dụng trên điện thoại; nếu email đã xác minh,
                    quay lại máy tính để đăng nhập.</small>
                </div>
              )}
              <button className="auth-v14-submit" type="submit" disabled={a.busy}>
                <span>{a.busy ? "Đang xử lý..." : content.button}</span>
                {!a.busy && <ArrowRight size={20} aria-hidden="true" />}
              </button>
              {mode === "login" ? (
                <p className="auth-v14-register-prompt">Chưa có tài khoản?{" "}
                  <button type="button" className="auth-v14-link"
                    disabled={a.busy} onClick={() => switchMode("signup")}>Đăng ký ngay</button>
                </p>
              ) : mode !== "recovery" && (
                <button type="button" className="auth-v14-link auth-v14-back" disabled={a.busy}
                  onClick={() => switchMode("login")}><ArrowLeft size={17} aria-hidden="true" /> Quay lại đăng nhập</button>
              )}
            </form>
          )}
          <footer className="auth-v14-security">
            <ShieldCheck size={18} aria-hidden="true" />
            <small>Quản lý dữ liệu bằng tài khoản riêng. Bếp Nhà không lưu mật khẩu trong cơ sở dữ liệu nghiệp vụ.</small>
          </footer>
        </div>
        <div className="auth-v14-footer"><Heart size={13} aria-hidden="true"/> Bếp Nhà · Thêm yêu mỗi bữa</div>
      </main>
    </div>
  );
}
