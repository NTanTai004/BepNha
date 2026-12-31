import React, { useEffect, useMemo, useState } from "react";
import { Auth } from "./auth-v14";
import { localAuthFetch } from "./auth-transport";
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
  Leaf,
  HeartHandshake,
  Clock3,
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
  useResource,
  Cover,
  Empty,
  LinkButton,
  SectionTitle,
  Expiry,
  Qty,
} from "./ui";
import { Pantry, IntakeMenu, FoodCover } from "./pantry";
import { EmptySpaceState } from "./space-management";
// Defer secondary screens and Socket.IO chat until first use on mobile.
const Recipes=React.lazy(()=>import("./meals").then(m=>({default:m.Recipes})));
const MealPlan=React.lazy(()=>import("./meals").then(m=>({default:m.MealPlan})));
const Shopping=React.lazy(()=>import("./meals").then(m=>({default:m.Shopping})));
const Chat=React.lazy(()=>import("./chat").then(m=>({default:m.Chat})));
const AIChat=React.lazy(()=>import("./chat").then(m=>({default:m.AIChat})));
const SettingsPage=React.lazy(()=>import("./settings").then(m=>({default:m.SettingsPage})));
const Stats=React.lazy(()=>import("./settings").then(m=>({default:m.Stats})));
const Notifications=React.lazy(()=>import("./settings").then(m=>({default:m.Notifications})));
import "./style.css";
import "./interior-v14.css";
import "./mobile-v14.css";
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
  refreshStockAlerts?: () => void;
  token: string;
};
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
            ...(c.authLocalRelay ? { global: { fetch: localAuthFetch(c.supabaseUrl) } } : {}),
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
    [online, setOnline] = useState(navigator.onLine),
    [archivedSpaceIds,setArchivedSpaceIds]=useState<string[]>([]);
  const notifs = useResource<Row[]>(() => api("/notifications"), [api, change]);
  const stockAlert=useResource<Row>(()=>spaceId?api(`/spaces/${spaceId}/expiry-count`):Promise.resolve({space_id:"",expired_count:0}),[api,spaceId,change]);
  const refreshStockAlerts=()=>{notifs.refresh();stockAlert.refresh();};
  const availableSpaces=useMemo(()=>spaces.value?.filter(x=>!archivedSpaceIds.includes(x.id))??[],[spaces.value,archivedSpaceIds]);
  useEffect(() => {
    if (spaces.value && !availableSpaces.some(x=>x.id===spaceId)) {
      setSpaceId(availableSpaces[0]?.id??"");
      setAI(false);setIntake(false);setNotice(false);
      setPage("home");
    }
  }, [availableSpaces, spaces.value, spaceId]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const selected = availableSpaces.find(x=>x.id===spaceId);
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
  if (me.error || spaces.error || !me.value || !spaces.value)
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
  if (!availableSpaces.length)
    return <EmptySpaceState api={api} refresh={refresh} logout={logout}/>;
  if (!selected)
    return <div className="full-center"><Brand/><Loading/></div>;
  const archived = (id:string) => {
    setArchivedSpaceIds(ids=>[...ids,id]);
    if (id===spaceId) {setAI(false);setIntake(false);setNotice(false);}
    refresh();
  };
  const props: PageProps = {
    api,
    space: selected,
    me: me.value,
    config,
    refresh,
    onGo: go,
    onIntake: () => setIntake(true),
    refreshStockAlerts,
    token,
  };
  const unread = notifs.value?.filter((n) => !n.read_at&&(!n.lot_id||n.lot_remaining_qty==null||Number(n.lot_remaining_qty)>0)).length ?? 0;
  const expiryWarnings=stockAlert.value?.space_id===spaceId?Number(stockAlert.value.expired_count):0;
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
            {availableSpaces.map((s) => (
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
              aria-current={id===page?"page":undefined}
            >
              <Icon size={20} strokeWidth={1.9} />
              {name}
            </button>
          ))}
        </nav>
        <div className="side-note">
          <img src="/foods/greens.webp" alt="" loading="lazy" decoding="async" />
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
              {availableSpaces.map((s) => (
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
              title={expiryWarnings>0?`${expiryWarnings} lô hết hạn trong kho hiện tại`:"Thông báo"}
              onClick={() => {
                refreshStockAlerts();
                setNotice(true);
              }}
            >
              <Bell size={22} />
              {unread > 0 ? (
                <span className="badge-dot">{Math.min(unread, 99)}</span>
              ) : expiryWarnings>0 ? <span className="badge-dot">!</span>:null}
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
        <main className="content" data-view={page} key={`${spaceId}:${selected.kind}:${page}:${change}`}>
          <div className="page-heading">
            <div className="heading-main">
              <div className="heading-symbol" aria-hidden="true"><current.icon size={25} strokeWidth={1.8}/></div>
              <div className="heading-copy">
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
          <React.Suspense fallback={<Loading/>}>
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
            <SettingsPage {...props} logout={logout} spaces={availableSpaces} onSpaceArchived={archived} />
          )}
          </React.Suspense>
        </main>
      </div>
      <nav className="mobile-nav">
        {nav
          .filter((n) => ["home", "pantry", "recipes", "meals"].includes(n.id))
          .map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              className={id === page ? "active" : ""}
              aria-current={id===page?"page":undefined}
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
      {ai && <React.Suspense fallback={<Modal title="Trợ lý Bếp Nhà" onClose={()=>setAI(false)}><Loading/></Modal>}><AIChat key={`${me.value.id}:${spaceId}`} {...props} onClose={() => setAI(false)} /></React.Suspense>}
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
        <React.Suspense fallback={<Modal title="Thông báo" onClose={()=>setNotice(false)}><Loading/></Modal>}>
        <Notifications
          {...props}
          onClose={() => {
            setNotice(false);
            notifs.refresh();
          }}
        />
        </React.Suspense>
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
  const expired=lots.filter(l=>l.expiry_date&&l.expiry_date<(l.local_today??today()));
  const near = lots.filter((l) => {
    const d = l.expiry_date || l.reference_date;
    return !expired.includes(l)&&d && d <= plusDays(l.local_today??today(), 3);
  });
  const meals = meal.entries.filter(
    (e: Row) => e.meal_on === today() && e.status === "planned",
  );
  const items = shopping.items.filter((i: Row) => !i.imported_at);
  const codes = ["today", "expiring", "pantry", "shopping", "stats", "family"];
  const widgetVisuals:Record<string,{icon:React.ComponentType<any>;label:string}>={
    today:{icon:ChefHat,label:"THỰC ĐƠN"},expiring:{icon:Clock3,label:"NHẮC VIỆC"},pantry:{icon:Refrigerator,label:"TỦ THỰC PHẨM"},
    shopping:{icon:ShoppingBag,label:"MUA SẮM"},stats:{icon:Leaf,label:"TIẾT KIỆM"},family:{icon:HeartHandshake,label:"GIA ĐÌNH"},
  };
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
        <div className="hero-copy">
          <span className="hero-kicker"><Leaf size={15}/> BỮA CƠM NHÀ, MỖI NGÀY</span>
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
        <div className="hero-photo"><img src="/foods/family-table-v14.webp" srcSet="/foods/family-table-mobile-v14.webp 640w, /foods/family-table-v14.webp 1100w" sizes="(max-width: 599px) 100vw, (max-width: 900px) 50vw, 55vw" alt="Mâm cơm Việt với gà, rau củ và cơm trắng" fetchPriority="high" decoding="async" width={1100} height={619} /><span className="hero-photo-label"><HeartHandshake size={15}/> Hương vị của nhà</span></div>
      </section>
      {!!expired.length&&<div className="notice error" role="status">
        <Clock3 size={20}/><div className="stack small-stack" style={{minWidth:0}}>
          <b>{expired.length} lô thực phẩm đã hết hạn trên nhãn</b>
          <span>Không dùng để nấu. Mở kho và xác nhận loại bỏ; kho chưa bị trừ tự động.</span>
          <button type="button" className="btn secondary small" onClick={()=>onGo("pantry")}>Kiểm tra kho</button>
        </div>
      </div>}
      <div className="widgets">
        {chosen.filter((code:string)=>widgetVisuals[code]).map((code: string) => {
          const visual=widgetVisuals[code];
          return <section
            className={
              "card widget widget-"+code+" " +
              (code === "today" || code === "expiring" ? "widget-large" : "")
            }
            key={code}
          >
            <div className="widget-kicker"><span><visual.icon size={17}/></span>{visual.label}</div>
            {widgets[code]}
          </section>;
        })}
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
