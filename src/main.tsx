import React, { useEffect, useMemo, useState } from "react";
import { authErrorMessage } from "./auth-messages";
import { createRoot } from "react-dom/client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  Home,
  Refrigerator,
  ChefHat,
  CalendarDays,
  ShoppingBag,
  MessageCircle,
  ChartNoAxesColumn,
  Settings,
  Plus,
  Menu,
  Bell,
  Sparkles,
  LogOut,
  ChevronDown,
  WifiOff,
  House,
  UserRound,
} from "lucide-react";
import {
  createApi,
  today,
  plusDays,
  number,
  type Config,
  type Api,
  type Row,
} from "./api";
import {
  Brand,
  Loading,
  ErrorBox,
  Modal,
  Field,
  Result,
  useAction,
  useResource,
  Cover,
  Empty,
  LinkButton,
  SectionTitle,
  Expiry,
  Qty,
} from "./ui";
import { Pantry, IntakeMenu, FoodCover } from "./pantry";
import { Recipes, MealPlan, Shopping } from "./meals";
import { Chat, AIChat } from "./chat";
import { SettingsPage, Stats, Notifications } from "./settings";
import "./style.css";
const nav = [
  { id: "home", name: "Trang chủ", icon: Home },
  { id: "pantry", name: "Tủ thực phẩm", icon: Refrigerator },
  { id: "recipes", name: "Gợi ý món", icon: ChefHat },
  { id: "meals", name: "Thực đơn", icon: CalendarDays },
  { id: "shopping", name: "Mua sắm", icon: ShoppingBag },
  { id: "chat", name: "Chat gia đình", icon: MessageCircle },
  { id: "stats", name: "Thống kê", icon: ChartNoAxesColumn },
  { id: "settings", name: "Cài đặt", icon: Settings },
];
export type PageProps = {
  api: Api;
  space: Row;
  me: Row;
  config: Config;
  refresh: () => void;
  onGo: (page: string) => void;
  onIntake: () => void;
  token: string;
};
function Auth({
  config,
  supabase,
  onToken,
  recovery,
  onRecoveryDone,
}: {
  config: Config;
  supabase: SupabaseClient | null;
  onToken: (token: string) => void;
  recovery: boolean;
  onRecoveryDone: () => void;
}) {
  const [mode, setMode] = useState(recovery ? "recovery" : "login");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState("");
  const a = useAction();
  useEffect(() => {
    if (recovery) setMode("recovery");
  }, [recovery]);
  const action = async (e: React.FormEvent) => {
    e.preventDefault();
    await a.run(
      async () => {
        if (!supabase) throw Error("Dịch vụ đăng nhập chưa sẵn sàng. Hãy tải lại trang.");
        if (mode === "login") {
          const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password,
          });
          if (error) throw Error(authErrorMessage(error));
          if (data.session) onToken(data.session.access_token);
          else throw Error("Chưa nhận được phiên đăng nhập; hãy kiểm tra email xác minh rồi thử lại.");
        } else if (mode === "signup") {
          const { error } = await supabase.auth.signUp({
            email,
            password,
            options: {
              data: { display_name: name },
              emailRedirectTo: window.location.origin,
            },
          });
          if (error) throw Error(authErrorMessage(error));
          setMode("login");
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
  return (
    <div className="auth-layout">
      <aside className="auth-art">
        <Brand />
        <div className="auth-copy">
          <span className="eyebrow">Căn bếp của gia đình</span>
          <h1>
            Mỗi bữa cơm,
            <br /> một chút yêu thương.
          </h1>
          <p>
            Quản lý thực phẩm dễ dàng, lên thực đơn từ chính căn bếp và cùng
            nhau vun vén tổ ấm.
          </p>
        </div>
        <img src="/foods/meal.webp" alt="Bữa cơm gia đình" />
      </aside>
      <main className="auth-content">
        <div className="auth-card">
          <Brand />
          <h1>
            {config.demo
              ? "Chào mừng đến Bếp Nhà"
              : mode === "login"
                ? "Chào mừng trở lại"
                : mode === "signup"
                  ? "Tạo tài khoản"
                  : mode === "forgot"
                    ? "Quên mật khẩu?"
                    : "Mật khẩu mới"}
          </h1>
          <p>
            {config.demo
              ? "Môi trường thử nghiệm cục bộ. Dữ liệu được ghi vào PostgreSQL WASM và sẽ mất khi khởi động lại. Không dùng tài khoản thật."
              : "Tổ chức căn bếp của bạn, theo cách nhẹ nhàng hơn."}
          </p>
          {config.demo ? (
            <div className="stack">
              {config.demoUsers?.map((u) => (
                <button
                  key={u.token}
                  className="btn primary"
                  onClick={() => onToken(u.token)}
                >
                  <UserRound size={18} />
                  {u.name} · {u.email}
                </button>
              ))}
            </div>
          ) : (
            <form className="stack" onSubmit={action}>
              {mode === "signup" && (
                <Field label="Tên của bạn">
                  <input
                    autoComplete="name"
                    required
                    value={name}
                    maxLength={120}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
              )}
              {mode !== "recovery" && (
                <Field label="Email">
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
              )}
              {mode !== "forgot" && (
                <Field
                  label="Mật khẩu"
                  hint="Tối thiểu 8 ký tự khi tạo mới hoặc đặt lại."
                >
                  <input
                    type="password"
                    minLength={mode === "login" ? 1 : 8}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
              )}
              <Result error={a.error} success={a.success} />
              {(mode === "signup" || mode === "forgot" || a.success) &&
                ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname) && (
                <small>
                  Khi chạy trên máy tính, mở liên kết xác minh hoặc đặt lại mật khẩu trên cùng máy.
                  Địa chỉ cục bộ không thể mở ứng dụng trên điện thoại; nếu email đã
                  xác minh thì quay lại máy tính để đăng nhập.
                </small>
              )}
              <button className="btn primary" disabled={a.busy}>
                {a.busy
                  ? "Đang xử lý..."
                  : mode === "login"
                    ? "Đăng nhập"
                    : mode === "signup"
                      ? "Đăng ký"
                      : mode === "forgot"
                        ? "Gửi liên kết đặt lại"
                        : "Lưu mật khẩu"}
              </button>
              {mode === "login" ? (
                <>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => {
                      a.clear();
                      setMode("forgot");
                    }}
                  >
                    Quên mật khẩu?
                  </button>
                  <p className="center">
                    Chưa có tài khoản?{" "}
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        a.clear();
                        setMode("signup");
                      }}
                    >
                      Đăng ký ngay
                    </button>
                  </p>
                </>
              ) : (
                mode !== "recovery" && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => {
                      a.clear();
                      setMode("login");
                    }}
                  >
                    Quay lại đăng nhập
                  </button>
                )
              )}
            </form>
          )}
          <small>
            Quản lý dữ liệu bằng tài khoản riêng. Bếp Nhà không lưu mật khẩu
            trong cơ sở dữ liệu nghiệp vụ.
          </small>
        </div>
      </main>
    </div>
  );
}
function App() {
  const [config, setConfig] = useState<Config | null>(null),
    [configError, setConfigError] = useState(""),
    [supabase, setSupabase] = useState<SupabaseClient | null>(null),
    [token, setToken] = useState(""),
    [recovery, setRecovery] = useState(false),
    [checking, setChecking] = useState(true);
  useEffect(() => {
    let active = true;
    let unsubscribe: () => void = () => {};
    fetch("/api/config", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error("Không thể kết nối máy chủ Bếp Nhà.");
        return r.json();
      })
      .then(async (c: Config) => {
        if (!active) return;
        setConfig(c);
        if (!c.demo && c.supabaseUrl && c.anonKey) {
          const client = createClient(c.supabaseUrl, c.anonKey, {
            auth: {
              storage: sessionStorage,
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: true,
            },
          });
          setSupabase(client);
          const { data } = client.auth.onAuthStateChange((event, session) => {
            setToken(session?.access_token ?? "");
            if (event === "PASSWORD_RECOVERY") setRecovery(true);
          });
          unsubscribe = () => data.subscription.unsubscribe();
          const {
            data: { session },
          } = await client.auth.getSession();
          if (active) setToken(session?.access_token ?? "");
        }
        setChecking(false);
      })
      .catch((e) => {
        setConfigError(e.message);
        setChecking(false);
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  if (checking)
    return (
      <div className="full-center">
        <Brand />
        <Loading />
      </div>
    );
  if (!config)
    return (
      <div className="full-center">
        <Brand />
        <ErrorBox error={configError} />
        <button className="btn" onClick={() => location.reload()}>
          Thử lại
        </button>
      </div>
    );
  if (!token || recovery)
    return (
      <Auth
        config={config}
        supabase={supabase}
        onToken={setToken}
        recovery={recovery}
        onRecoveryDone={() => setRecovery(false)}
      />
    );
  return (
    <Workspace
      config={config}
      token={token}
      logout={async () => {
        setToken("");
        await supabase?.auth.signOut();
      }}
    />
  );
}
function Workspace({
  config,
  token,
  logout,
}: {
  config: Config;
  token: string;
  logout: () => void;
}) {
  const api = useMemo(() => createApi(token), [token]);
  const me = useResource<Row>(() => api("/me"), [api]),
    spaces = useResource<Row[]>(() => api("/spaces"), [api]);
  const [spaceId, setSpaceId] = useState(""),
    [page, setPage] = useState("home"),
    [intake, setIntake] = useState(false),
    [ai, setAI] = useState(false),
    [more, setMore] = useState(false),
    [notice, setNotice] = useState(false),
    [change, setChange] = useState(0),
    [online, setOnline] = useState(navigator.onLine);
  const notifs = useResource<Row[]>(() => api("/notifications"), [api, change]);
  useEffect(() => {
    if (spaces.value?.length && !spaces.value.some((x) => x.id === spaceId))
      setSpaceId(spaces.value[0].id);
  }, [spaces.value, spaceId]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const selected = spaces.value?.find((x) => x.id === spaceId);
  const go = (p: string) => {
    setPage(p);
    setMore(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const refresh = () => {
    setChange((c) => c + 1);
    spaces.refresh();
    me.refresh();
  };
  if ((me.loading && !me.value) || (spaces.loading && !spaces.value))
    return (
      <div className="full-center">
        <Brand />
        <Loading />
      </div>
    );
  if (me.error || spaces.error || !me.value || !selected)
    return (
      <div className="full-center">
        <Brand />
        <ErrorBox error={me.error || spaces.error || "Chưa tìm thấy kho."} />
        <button className="btn" onClick={refresh}>
          Thử lại
        </button>
        <button className="btn" onClick={logout}>
          Đăng xuất
        </button>
      </div>
    );
  const props: PageProps = {
    api,
    space: selected,
    me: me.value,
    config,
    refresh,
    onGo: go,
    onIntake: () => setIntake(true),
    token,
  };
  const unread = notifs.value?.filter((n) => !n.read_at).length ?? 0;
  const current = nav.find((n) => n.id === page)!;
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <div className="space-switch">
          <span className="eyebrow">Không gian của bạn</span>
          <select
            aria-label="Chọn kho"
            value={spaceId}
            onChange={(e) => {
              setSpaceId(e.target.value);
              setAI(false);
              setIntake(false);
            }}
          >
            {spaces.value?.map((s) => (
              <option value={s.id} key={s.id}>
                {s.kind === "household" ? "🏡" : "🌿"} {s.name}
              </option>
            ))}
          </select>
        </div>
        <nav>
          {nav.map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              onClick={() => go(id)}
              className={id === page ? "active" : ""}
            >
              <Icon size={20} strokeWidth={1.9} />
              {name}
            </button>
          ))}
        </nav>
        <div className="side-note">
          <img src="/foods/greens.webp" alt="Rau xanh" />
          <p>
            <b>Nhỏ thôi, nhưng đủ.</b>
            <br />
            Tận dụng thực phẩm, bớt lãng phí mỗi ngày.
          </p>
        </div>
        <button className="logout" onClick={logout}>
          <LogOut size={18} /> Đăng xuất
        </button>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="mobile-brand">
            <Brand small />
          </div>
          <div className="breadcrumb">
            <span>Bếp Nhà</span>
            <span>/</span>
            <b>{current.name}</b>
          </div>
          <div className="top-actions">
            <select
              className="mobile-space"
              aria-label="Chọn kho trên điện thoại"
              value={spaceId}
              onChange={(e) => {
                setSpaceId(e.target.value);
                setAI(false);
                setIntake(false);
              }}
            >
              {spaces.value?.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {selected.role !== "viewer" && (
              <button
                className="btn primary desktop-add"
                onClick={() => setIntake(true)}
              >
                <Plus size={18} /> Nhập thực phẩm
              </button>
            )}
            <button
              className="icon-btn notification-btn"
              aria-label="Thông báo"
              onClick={() => {
                notifs.refresh();
                setNotice(true);
              }}
            >
              <Bell size={22} />
              {unread > 0 && (
                <span className="badge-dot">{Math.min(unread, 99)}</span>
              )}
            </button>
            <button
              className="avatar"
              aria-label="Cài đặt tài khoản"
              onClick={() => go("settings")}
            >
              {me.value.display_name.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>
        {config.demo && (
          <div className="demo-banner">
            MÔI TRƯỜNG THỬ NGHIỆM · PostgreSQL cục bộ, không phải dữ liệu
            Supabase Cloud
          </div>
        )}
        {!online && (
          <div className="demo-banner">
            <WifiOff size={16} /> Ngoại tuyến — không lưu dữ liệu nhạy cảm vào
            bộ đệm.
          </div>
        )}
        <main className="content" key={`${spaceId}:${selected.kind}:${page}:${change}`}>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {selected.kind === "household"
                  ? "GIAN BẾP GIA ĐÌNH"
                  : "GIAN BẾP CỦA RIÊNG BẠN"}{" "}
                ·{" "}
                {selected.role === "viewer"
                  ? "CHỈ XEM"
                  : selected.role === "owner"
                    ? "CHỦ KHO"
                    : "THÀNH VIÊN"}
              </div>
              <h1>
                {page === "home"
                  ? `Chào ${me.value.display_name}!`
                  : current.name}
              </h1>
              <p>{descriptions[page]}</p>
            </div>
            {page === "home" && (
              <span className="today-label">
                <CalendarDays size={17} />{" "}
                {new Intl.DateTimeFormat("vi-VN", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  timeZone: selected.timezone,
                }).format(new Date())}
              </span>
            )}
          </div>
          {page === "home" ? (
            <Dashboard {...props} />
          ) : page === "pantry" ? (
            <Pantry {...props} />
          ) : page === "recipes" ? (
            <Recipes {...props} />
          ) : page === "meals" ? (
            <MealPlan {...props} />
          ) : page === "shopping" ? (
            <Shopping {...props} />
          ) : page === "chat" ? (
            <Chat {...props} />
          ) : page === "stats" ? (
            <Stats {...props} />
          ) : (
            <SettingsPage {...props} logout={logout} />
          )}
        </main>
      </div>
      <nav className="mobile-nav">
        {nav
          .filter((n) => ["home", "pantry", "recipes", "meals"].includes(n.id))
          .map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              className={id === page ? "active" : ""}
              onClick={() => go(id)}
            >
              <Icon size={22} />
              <span>
                {id === "pantry"
                  ? "Tủ đồ"
                  : id === "recipes"
                    ? "Món ngon"
                    : name}
              </span>
            </button>
          ))}
        <button
          className={
            ["shopping", "chat", "stats", "settings"].includes(page)
              ? "active"
              : ""
          }
          onClick={() => setMore(true)}
        >
          <Menu size={22} />
          <span>Thêm</span>
        </button>
      </nav>
      {selected.role !== "viewer" && (
        <button
          className="fab-add"
          onClick={() => setIntake(true)}
          aria-label="Nhập thực phẩm"
        >
          <Plus size={27} />
        </button>
      )}
      <button
        className="fab-ai"
        onClick={() => setAI(true)}
        aria-label="Trợ lý Bếp Nhà"
      >
        <Sparkles size={25} />
        <span>Trợ lý Bếp</span>
      </button>
      {intake && selected.role !== "viewer" && <IntakeMenu key={spaceId} {...props} onClose={() => setIntake(false)} />}
      {ai && <AIChat key={spaceId} {...props} onClose={() => setAI(false)} />}
      {more && (
        <Modal title="Tất cả chức năng" onClose={() => setMore(false)}>
          <div className="menu-grid">
            {nav.map(({ id, name, icon: Icon }) => (
              <button className="menu-tile" key={id} onClick={() => go(id)}>
                <Icon size={25} />
                {name}
              </button>
            ))}
          </div>
          <button className="btn" onClick={logout}>
            <LogOut size={19} /> Đăng xuất
          </button>
        </Modal>
      )}
      {notice && (
        <Notifications
          {...props}
          onClose={() => {
            setNotice(false);
            notifs.refresh();
          }}
        />
      )}
    </div>
  );
}
const descriptions: Record<string, string> = {
  home: "Hôm nay mình cùng nấu gì ngon nhé?",
  pantry: "Một chiếc tủ gọn gàng, thực phẩm được dùng đúng lúc.",
  recipes: "Biến những nguyên liệu đang có thành bữa cơm ngon.",
  meals: "Lập thực đơn dễ dàng và theo dõi phần nguyên liệu thực tế.",
  shopping: "Mua vừa đủ những gì căn bếp cần.",
  chat: "Một góc nhỏ cho những câu chuyện trong gia đình.",
  stats: "Hiểu căn bếp của mình, từng chút một.",
  settings: "Tùy chỉnh không gian, mục tiêu và cách bạn nhận thông báo.",
};
function Dashboard(p: PageProps) {
  const { api, space, me, onGo, onIntake } = p;
  const path = `/spaces/${space.id}`;
  const feed = useResource(async () => {
    const [inventory, meal, shopping] = await Promise.all([
      api(path + "/inventory"),
      api(path + "/meal-plans"),
      api(path + "/shopping-lists"),
    ]);
    return { inventory, meal, shopping };
  }, [path, api]);
  if (feed.loading) return <Loading />;
  if (feed.error || !feed.value) return <ErrorBox error={feed.error} />;
  const { inventory, meal, shopping } = feed.value;
  const lots: Row[] = inventory.lots;
  const near = lots.filter((l) => {
    const d = l.expiry_date || l.reference_date;
    return d && d <= plusDays(today(), 3);
  });
  const meals = meal.entries.filter(
    (e: Row) => e.meal_on === today() && e.status === "planned",
  );
  const items = shopping.items.filter((i: Row) => !i.imported_at);
  const codes = ["today", "expiring", "pantry", "shopping", "stats", "family"];
  const chosen = me.widgets?.length
    ? me.widgets.filter((w: Row) => w.visible).map((w: Row) => w.widget_code)
    : codes;
  const widgets: Record<string, React.ReactNode> = {
    today: (
      <>
        <SectionTitle
          title="Bữa ăn hôm nay"
          action={
            <LinkButton onClick={() => onGo("meals")}>Xem thực đơn</LinkButton>
          }
        />
        {meals.length ? (
          meals.map((m: Row) => (
            <div className="mini-row" key={m.id}>
              <Cover name={m.title_snapshot} />
              <div>
                <b>{m.title_snapshot}</b>
                <p>{m.servings} phần ăn</p>
              </div>
            </div>
          ))
        ) : (
          <Empty
            title="Hôm nay ăn gì?"
            description="Thêm món vào thực đơn để chuẩn bị bữa ăn."
            action={
              <button className="btn secondary" onClick={() => onGo("recipes")}>
                Tìm món ngon
              </button>
            }
          />
        )}
      </>
    ),
    expiring: (
      <>
        <SectionTitle
          title="Ưu tiên dùng trước"
          description="Hạn trên nhãn và mốc tham khảo được tách riêng."
          action={
            <LinkButton onClick={() => onGo("pantry")}>Xem kho</LinkButton>
          }
        />
        {near.length ? (
          near.slice(0, 4).map((l) => (
            <div className="mini-row" key={l.id}>
              <FoodCover
                food={{
                  ...(inventory.summary.find((food: Row) => food.food_id === l.food_id) ?? {}),
                  food_id: l.food_id,
                  food_name: l.food_name,
                }}
                api={api}
                path={path}
              />
              <div>
                <b>{l.food_name}</b>
                <p>
                  <Qty
                    qty={l.remaining_qty}
                    unit={l.unit_symbol}
                    estimated={l.is_estimated}
                  />
                </p>
              </div>
              <Expiry lot={l} />
            </div>
          ))
        ) : (
          <Empty
            title="Chưa có cảnh báo gần mốc"
            description="Kiểm tra thông tin hạn dùng khi nhập thực phẩm."
          />
        )}
      </>
    ),
    pantry: (
      <>
        <SectionTitle
          title="Tủ thực phẩm"
          action={<LinkButton onClick={() => onGo("pantry")}>Mở tủ</LinkButton>}
        />
        <div className="kpis">
          <div>
            <strong>{inventory.summary.length}</strong>
            <span>loại thực phẩm</span>
          </div>
          <div>
            <strong>{lots.length}</strong>
            <span>lô còn trong kho</span>
          </div>
          <div>
            <strong>{inventory.low.length}</strong>
            <span>dưới ngưỡng</span>
          </div>
        </div>
      </>
    ),
    shopping: (
      <>
        <SectionTitle
          title="Danh sách mua sắm"
          action={
            <LinkButton onClick={() => onGo("shopping")}>
              Xem danh sách
            </LinkButton>
          }
        />
        <div className="kpis">
          <div>
            <strong>{items.length}</strong>
            <span>mục cần kiểm tra</span>
          </div>
          <div>
            <strong>{items.filter((i: Row) => i.checked_at).length}</strong>
            <span>đã đánh dấu</span>
          </div>
        </div>
        <p className="muted">Đánh dấu đã mua chưa làm thay đổi tồn kho.</p>
      </>
    ),
    stats: (
      <>
        <SectionTitle
          title="Góc tiết kiệm"
          action={
            <LinkButton onClick={() => onGo("stats")}>Xem thống kê</LinkButton>
          }
        />
        <div className="mini-row">
          <span className="large-emoji">🌱</span>
          <div>
            <b>Bắt đầu từ việc nhỏ</b>
            <p>Ghi lại món sử dụng và bỏ đi để hiểu lịch sử tiêu thụ.</p>
          </div>
        </div>
      </>
    ),
    family: (
      <>
        <SectionTitle
          title="Căn bếp cùng nhau"
          action={
            <LinkButton
              onClick={() =>
                onGo(space.kind === "household" ? "chat" : "settings")
              }
            >
              {space.kind === "household" ? "Mở nhóm chat" : "Tạo gia đình"}
            </LinkButton>
          }
        />
        <div className="mini-row">
          <span className="large-emoji">🏡</span>
          <div>
            <b>Chia sẻ yêu thương</b>
            <p>
              {space.kind === "household"
                ? "Cùng lên món, mua sắm và trò chuyện."
                : "Tạo một không gian chung cho gia đình."}
            </p>
          </div>
        </div>
      </>
    ),
  };
  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">HƯƠNG VỊ TỪ CĂN BẾP</span>
          <h2>Bữa cơm ngon bắt đầu từ những gì mình có.</h2>
          <p>Cất gọn từng món, dùng đúng lúc và nấu cùng nhau.</p>
          <div className="button-row">
            <button className="btn hero-btn" onClick={() => onGo("recipes")}>
              <ChefHat size={18} /> Gợi ý món hôm nay
            </button>
            {space.role !== "viewer" && (
              <button className="btn hero-outline" onClick={onIntake}>
                <Plus size={18} /> Nhập nhanh
              </button>
            )}
          </div>
        </div>
        <img src="/foods/meal.webp" alt="Bữa cơm nhà đầy màu sắc" />
      </section>
      <div className="widgets">
        {chosen.map((code: string) => (
          <section
            className={
              "card widget " +
              (code === "today" || code === "expiring" ? "widget-large" : "")
            }
            key={code}
          >
            {widgets[code]}
          </section>
        ))}
      </div>
      <p className="muted center">
        <button className="text-btn" onClick={() => onGo("settings")}>
          Tùy chỉnh các widget trên trang chủ
        </button>
      </p>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
