import {DietaryPicker,type DietaryGroup} from "./dietary";
import { useEffect, useState } from "react";
import {
  UserRound,
  Home,
  Users,
  Bell,
  ChartNoAxesColumn,
  ArrowUp,
  ArrowDown,
  GripVertical,
  LogOut,
  Copy,
  Plus,
  Settings,
  Info,
  Check,
  Trash2,
} from "lucide-react";
import type { PageProps } from "./main";
import { CreatePersonalSpace } from "./space-management";
import { today, plusDays, goals, number, money, ApiError, type Row } from "./api";
import {
  SectionTitle,
  Field,
  Modal,
  Loading,
  ErrorBox,
  Result,
  useResource,
  useAction,
  Empty,
} from "./ui";
const widgetNames: Record<string, string> = {
  today: "Bữa ăn hôm nay",
  expiring: "Ưu tiên dùng trước",
  pantry: "Tủ thực phẩm",
  shopping: "Danh sách mua sắm",
  stats: "Góc tiết kiệm",
  family: "Căn bếp cùng nhau",
};
const alertNames: Record<string, string> = {
  expiry: "Hạn ghi trên nhãn",
  reference_date: "Mốc bảo quản tham khảo",
  low_stock: "Thực phẩm dưới ngưỡng",
  meal_reminder: "Nhắc thực đơn",
  chat: "Tin nhắn gia đình",
};
const roleNames: Record<string, string> = {
  owner: "Chủ hộ",
  member: "Thành viên",
  viewer: "Chỉ xem",
};
export function SettingsPage(p: PageProps & { logout: () => void; spaces:Row[]; onSpaceArchived:(id:string)=>void }) {
  const { api, space, me, config, refresh } = p;
  const path = `/spaces/${space.id}`;
  const [display, setDisplay] = useState(me.display_name),
    [goal, setGoal] = useState(me.preferences?.goal ?? "use_soon"),
    [minutes, setMinutes] = useState(
      String(me.preferences?.max_cook_minutes ?? ""),
    ),
    [timezone, setTimezone] = useState(
      me.preferences?.timezone ?? "Asia/Ho_Chi_Minh",
    ),
    [widgets, setWidgets] = useState<Row[]>(
      me.widgets?.length
        ? me.widgets
        : Object.keys(widgetNames).map((widget_code) => ({
            widget_code,
            visible: true,
          })),
    ),
    [drag, setDrag] = useState<number | null>(null),
    [newSpace, setNewSpace] = useState(false),
    [deletingSpace,setDeletingSpace]=useState<Row|null>(null),
    [deleteConfirmed,setDeleteConfirmed]=useState(false),
    [name, setName] = useState(""),
    [shareConfirmed, setShareConfirmed] = useState(false),
    [joinToken, setJoinToken] = useState(""),
    [inviteEmail, setInviteEmail] = useState(""),
    [inviteRole, setInviteRole] = useState("member"),
    [invitation, setInvitation] = useState(""),
    [foodIds, setFoodIds] = useState<string[]>([]),
    [foodSearch, setFoodSearch] = useState(""),
    [foodPref, setFoodPref] = useState("like"),
    [dietGroups,setDietGroups]=useState<DietaryGroup[]>(me.preferences?.dietary_groups??[]),
    [notifKind, setNotifKind] = useState("expiry"),
    [inapp, setInapp] = useState(true),
    [push, setPush] = useState(false),
    [quietFrom, setQuietFrom] = useState(""),
    [quietUntil, setQuietUntil] = useState("");
  const members = useResource<Row[]>(() => api(path + "/members"), [path]);
  const catalog = useResource(() => api(path + "/catalog"), [path]);
  const preferences = useResource<Row[]>(
    () => api("/me/food-preferences"),
    [path],
  );
  const notification = useResource<Row[]>(
    () => api("/me/notification-preferences"),
    [api],
  );
  const a = useAction();
  const ownedSpaces=p.spaces.filter(s=>s.role==="owner");
  const currentPref = notification.value?.find((n) => n.kind === notifKind);
  useEffect(() => {
    setInapp(currentPref?.in_app_enabled ?? true);
    setPush(currentPref?.push_enabled ?? false);
    setQuietFrom(currentPref?.quiet_from?.slice(0, 5) ?? "");
    setQuietUntil(currentPref?.quiet_until?.slice(0, 5) ?? "");
  }, [notifKind, notification.value]);
  function reorder(i: number, j: number) {
    if (j < 0 || j >= widgets.length) return;
    setWidgets((arr) => {
      const next = [...arr];
      const [moved] = next.splice(i, 1);
      next.splice(j, 0, moved);
      return next;
    });
  }
  const saveWidgets = () =>
    a.run(async () => {
      await api("/me/widgets", {
        method: "PUT",
        body: {
          widgets: widgets.map(({ widget_code, visible }) => ({
            widget_code,
            visible,
          })),
        },
      });
      refresh();
    }, "Đã lưu bố cục trang chủ.");
  // Device registration survives reload/new tab and is isolated by account.
  // Store only the opaque registration ID, never a push endpoint or auth key.
  const registrationKey = "bepnha-push-subscription:" + me.id;
  const storedRegistration = () => {
    try { return localStorage.getItem(registrationKey) || undefined; }
    catch { return undefined; }
  };
  const rememberRegistration = (id?: string) => {
    try {
      if (id) localStorage.setItem(registrationKey, id);
      else localStorage.removeItem(registrationKey);
    } catch { /* Browser storage may be unavailable. New API registrations are idempotent. */ }
  };
  const subscribe = async () => {
    if (!config.vapidPublicKey || !config.pushEnabled)
      throw Error("Chưa có cấu hình dịch vụ đẩy. Thông báo trong ứng dụng vẫn khả dụng khi worker chạy.");
    if (!("serviceWorker" in navigator) || !("PushManager" in window))
      throw Error("Thiết bị không hỗ trợ Web Push. Trên iPhone, cài PWA vào màn hình chính nếu cần.");
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => setTimeout(() => reject(Error("Service worker chưa sẵn sàng. Tải lại trang rồi thử lại.")), 10000)),
    ]);
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw Error("Chưa cấp quyền nhận thông báo.");
    const urlsafe = config.vapidPublicKey.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(
      atob(urlsafe.padEnd(Math.ceil(urlsafe.length / 4) * 4, "=")),
      (c) => c.charCodeAt(0),
    );
    const createSubscription = () => registration.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: bytes,
    });
    const existing = await registration.pushManager.getSubscription();
    let sub = existing ?? await createSubscription();
    const register = (id?: string) => api("/push-subscriptions", {
      method: "POST", body: { ...sub.toJSON(), ...(id ? { id } : {}) },
    });
    let result;
    try {
      // First prefer a previous opaque ID only for an existing browser subscription.
      result = await register(existing ? storedRegistration() : undefined);
    } catch (e) {
      if (!(e instanceof ApiError) || ![404,409].includes(e.status)) throw e;
      // Stale ID or a subscription created before account-scoped registration.
      // The explicit enable action authorizes renewing this browser's endpoint;
      // never transfer a subscription row owned by another account.
      rememberRegistration();
      try { result = await register(); }
      catch (retry) {
        if (!(retry instanceof ApiError) || retry.status !== 409) throw retry;
        await sub.unsubscribe();
        sub = await createSubscription();
        result = await register();
      }
    }
    rememberRegistration(result.id);
    // Device registration is distinct from the per-kind preference below.
    // Do not silently edit the user's notification preference.
  };
  const unsubscribe = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window))
      throw Error("Thiết bị không hỗ trợ Web Push.");
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => setTimeout(() => reject(Error("Service worker chưa sẵn sàng. Tải lại trang rồi thử lại.")), 10000)),
    ]);
    const sub = await registration.pushManager.getSubscription();
    const id = storedRegistration();
    // Stop the browser device first, even if the server cannot be reached.
    await sub?.unsubscribe();
    if (id) await api("/push-subscriptions/" + id, { method: "DELETE" });
    rememberRegistration();
  };
  return (
    <div className="settings-grid">
      <section className="card settings-section">
        <SectionTitle
          title="Tài khoản cá nhân"
          description="Tên hiển thị và mục tiêu bạn muốn ưu tiên."
        />
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await api("/me", {
                method: "PATCH",
                body: { display_name: display },
              });
              await api("/me/preferences", {
                method: "PUT",
                body: {
                  goal,
                  max_cook_minutes: minutes ? Number(minutes) : null,
                  timezone,
                },
              });
              refresh();
            }, "Đã lưu hồ sơ.");
          }}
        >
          <Field label="Tên hiển thị">
            <input
              required
              maxLength={120}
              value={display}
              onChange={(e) => setDisplay(e.target.value)}
            />
          </Field>
          <Field label="Email xác minh">
            <input value={me.email ?? ""} disabled />
          </Field>
          <Field label="Mục tiêu mặc định">
            <select value={goal} onChange={(e) => setGoal(e.target.value)}>
              {goals.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Thời gian nấu tối đa (phút)">
            <input
              type="number"
              min="1"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder="Không giới hạn"
            />
          </Field>
          <Field label="Múi giờ">
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              <option>Asia/Ho_Chi_Minh</option>
              <option>Asia/Singapore</option>
              <option>UTC</option>
            </select>
          </Field>
          <button className="btn primary" disabled={a.busy}>
            Lưu thông tin
          </button>
        </form>
      </section>
      <section className="card settings-section">
        <SectionTitle
          title="Không gian gia đình"
          description="Mỗi tài khoản chỉ sở hữu một không gian hoạt động. Có thể tham gia không gian khác bằng mã mời."
        />
        <p>
          <b>{space.name}</b> · {roleNames[space.role]}
        </p>
        <div className="stack">
          <h3>Không gian bạn sở hữu ({ownedSpaces.length})</h3>
          {ownedSpaces.length>1 && <div className="notice"><Info size={18}/><span>Tài khoản này có nhiều không gian từ phiên bản cũ. Dữ liệu vẫn được giữ nguyên; hãy chọn không gian cần giữ và xóa các không gian không còn sử dụng. Bạn chưa thể tạo thêm.</span></div>}
          {ownedSpaces.map(owned=><div className="member-row" key={owned.id}>
            <div className="chat-avatar"><Home size={18}/></div>
            <div style={{minWidth:0,flex:1}}><b className="break-word">{owned.name}</b><p>{owned.kind==="personal"?"Kho cá nhân":"Kho gia đình"}</p></div>
            <button type="button" className="btn secondary danger-text" style={{minHeight:44}}
              aria-label={"Xóa không gian "+owned.name} disabled={a.busy}
              onClick={()=>{a.clear();setDeleteConfirmed(false);setDeletingSpace(owned);}}>
              <Trash2 size={18}/> Xóa
            </button>
          </div>)}
          {!ownedSpaces.length && <CreatePersonalSpace api={api} refresh={refresh}/>}
        </div>
        {space.kind === "personal" && space.role === "owner" && (
          <button className="btn secondary" onClick={() => {
            setName("");
            setShareConfirmed(false);
            setNewSpace(true);
          }}>
            <Plus size={18} /> Tạo gia đình mới
          </button>
        )}
        <div className="stack">
          <h3>Tham gia bằng mã mời</h3>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await api("/invitations/accept", {
                  method: "POST",
                  body: { token: joinToken.trim() },
                });
                setJoinToken("");
                refresh();
              }, "Đã tham gia gia đình. Chọn kho mới từ menu.");
            }}
          >
            <Field label="Mã mời">
              <input
                required
                value={joinToken}
                onChange={(e) => setJoinToken(e.target.value)}
                placeholder="Mã do chủ hộ gửi"
              />
            </Field>
            <button className="btn primary" disabled={a.busy}>
              Tham gia
            </button>
          </form>
        </div>
        {space.kind === "household" && (
          <>
            <h3>Thành viên</h3>
            {members.value?.map((m) => (
              <div className="member-row" key={m.user_id}>
                <div className="chat-avatar">{m.display_name[0]}</div>
                <div>
                  <b>{m.display_name}</b>
                  <p>
                    {roleNames[m.role]}
                    {m.user_id === me.id ? " · Bạn" : ""}
                  </p>
                </div>
                {space.role === "owner" && m.role !== "owner" && (
                  <>
                    <select
                      aria-label={"Vai trò " + m.display_name}
                      value={m.role}
                      disabled={a.busy}
                      onChange={(e) =>
                        void a.run(async () => {
                          await api(path + "/members/" + m.user_id, {
                            method: "PATCH",
                            body: { role: e.target.value },
                          });
                          members.refresh();
                        })
                      }
                    >
                      <option value="member">Thành viên</option>
                      <option value="viewer">Chỉ xem</option>
                    </select>
                    <button
                      className="icon-btn danger-text"
                      aria-label={"Thu hồi " + m.display_name}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Thu hồi quyền truy cập của thành viên này?",
                          )
                        )
                          void a.run(async () => {
                            await api(path + "/members/" + m.user_id, {
                              method: "DELETE",
                            });
                            members.refresh();
                          });
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </>
                )}
              </div>
            ))}
            {space.role === "owner" && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void a.run(async () => {
                    const d = await api(path + "/invitations", {
                      method: "POST",
                      body: { email: inviteEmail, role: inviteRole },
                    });
                    setInvitation(d.token);
                  }, "Đã tạo mã mời có hiệu lực 7 ngày.");
                }}
              >
                <Field label="Email người được mời">
                  <input
                    required
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </Field>
                <Field label="Quyền người được mời">
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                  >
                    <option value="member">Thành viên</option>
                    <option value="viewer">Chỉ xem</option>
                  </select>
                </Field>
                <button className="btn primary" disabled={a.busy}>
                  Tạo mã mời
                </button>
                {invitation && (
                  <div className="notice">
                    <div>
                      <b>Mã dành cho email đã nhập:</b>
                      <p className="break-word">{invitation}</p>
                      <small>
                        Gửi riêng cho đúng người. Mời không tự động gửi email.
                      </small>
                      <button
                        type="button"
                        className="btn small secondary"
                        onClick={() =>
                          navigator.clipboard
                            .writeText(invitation)
                            .catch(() => {})
                        }
                      >
                        <Copy size={16} /> Sao chép
                      </button>
                    </div>
                  </div>
                )}
              </form>
            )}
          </>
        )}
      </section>
      <section className="card settings-section">
        <SectionTitle
          title="Khẩu vị của riêng bạn"
          description="Chọn nhóm kiêng hoặc nhiều thực phẩm riêng. Thích/không thích điều chỉnh điểm; cần tránh/dị ứng loại khỏi gợi ý."
        />
        <div className="stack">
          <DietaryPicker value={dietGroups} onChange={setDietGroups} title="Nhóm cần tránh đã lưu" hint="Áp dụng cả cho gợi ý món, chatbot và kế hoạch. Không phải chứng nhận an toàn dị ứng."/>
          <button className="btn secondary" disabled={a.busy} onClick={()=>void a.run(async()=>{
            await api("/me/dietary-groups",{method:"PUT",body:{groups:dietGroups}});refresh();
          },"Đã lưu nhóm cần tránh.")}>Lưu nhóm cần tránh</button>
          <small className="muted">Nếu đánh dấu “Cá” hoặc “Ớt” chung là cần tránh/dị ứng, hệ thống cũng hiểu theo nhóm tương ứng. Chọn cá hồi riêng nếu chỉ muốn tránh đúng loại đó.</small>
        </div>
        {preferences.value?.filter((f) => catalog.value?.foods.some((food: Row) => food.id === f.food_id)).map((f) => (
          <div className="row between simple-row" key={f.food_id}>
            <b>{f.name}</b>
            <span className="pill neutral">
              {
                (
                  {
                    like: "Thích",
                    dislike: "Không thích",
                    avoid: "Tránh",
                    allergy: "Dị ứng",
                  } as Row
                )[f.preference]
              }
            </span>
            <button
              className="icon-btn danger-text"
              aria-label={"Bỏ " + f.name}
              onClick={() =>
                void a.run(async () => {
                  await api(path + "/preferences/foods", {
                    method: "PUT",
                    body: { food_id: f.food_id, preference: "none" },
                  });
                  preferences.refresh();
                })
              }
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await api(path + "/preferences/foods", {
                method: "PUT",
                body: { food_ids: foodIds, preference: foodPref },
              });
              setFoodIds([]);
              setFoodSearch("");
              preferences.refresh();
            }, "Đã lưu khẩu vị.");
          }}
        >
          <Field label="Tìm thực phẩm cho khẩu vị">
            <input
              type="search"
              value={foodSearch}
              onChange={(e) => setFoodSearch(e.target.value)}
              placeholder="Tìm tên nguyên liệu"
            />
          </Field>
          <fieldset style={{ margin: 0, minWidth: 0, border: "1px solid var(--line)", borderRadius: 12, padding: 12 }}>
            <legend>Thực phẩm ({foodIds.length} đã chọn)</legend>
            <div className="stack" style={{ maxHeight: 220, overflowY: "auto" }}>
              {catalog.value?.foods.filter((f: Row) =>
                f.name.toLocaleLowerCase("vi-VN").includes(foodSearch.trim().toLocaleLowerCase("vi-VN"))
              ).map((f: Row) => (
                <label className="row" key={f.id} style={{ gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={foodIds.includes(f.id)}
                    disabled={!foodIds.includes(f.id) && foodIds.length >= 100}
                    onChange={(e) => setFoodIds((prev) => e.target.checked
                      ? [...prev, f.id]
                      : prev.filter((id) => id !== f.id))}
                  />
                  <span>{f.name}</span>
                </label>
              ))}
            </div>
            <small>Chọn nhiều thực phẩm, sau đó lưu một lần. Tìm kiếm không làm mất các mục đã chọn.</small>
            {foodIds.length > 0 && (
              <button type="button" className="text-btn" onClick={() => setFoodIds([])}>Bỏ tất cả mục đã chọn</button>
            )}
          </fieldset>
          <Field label="Sở thích">
            <select
              value={foodPref}
              onChange={(e) => setFoodPref(e.target.value)}
            >
              <option value="like">Thích</option>
              <option value="dislike">Không thích</option>
              <option value="avoid">Cần tránh</option>
              <option value="allergy">Dị ứng</option>
            </select>
          </Field>
          <button className="btn primary" disabled={a.busy || !foodIds.length}>
            Lưu khẩu vị
          </button>
        </form>
      </section>
      <section className="card settings-section">
        <SectionTitle
          title="Sắp xếp trang chủ"
          description="Kéo để sắp xếp hoặc dùng nút lên/xuống. Ẩn widget không cần."
        />
        {widgets.map((w, i) => (
          <div
            className="widget-row"
            key={w.widget_code}
            draggable
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (drag !== null) reorder(drag, i);
              setDrag(null);
            }}
          >
            <GripVertical size={18} />
            <label className="check-label">
              <input
                type="checkbox"
                checked={w.visible}
                onChange={(e) =>
                  setWidgets((a) =>
                    a.map((x, j) =>
                      j === i ? { ...x, visible: e.target.checked } : x,
                    ),
                  )
                }
              />
              {widgetNames[w.widget_code]}
            </label>
            <button
              className="icon-btn"
              disabled={i === 0}
              aria-label="Di chuyển lên"
              onClick={() => reorder(i, i - 1)}
            >
              <ArrowUp size={16} />
            </button>
            <button
              className="icon-btn"
              disabled={i === widgets.length - 1}
              aria-label="Di chuyển xuống"
              onClick={() => reorder(i, i + 1)}
            >
              <ArrowDown size={16} />
            </button>
          </div>
        ))}
        <div className="button-row">
          <button
            className="btn secondary"
            onClick={() =>
              setWidgets(
                Object.keys(widgetNames).map((widget_code) => ({
                  widget_code,
                  visible: true,
                })),
              )
            }
          >
            Khôi phục
          </button>
          <button
            className="btn primary"
            disabled={a.busy}
            onClick={saveWidgets}
          >
            Lưu bố cục
          </button>
        </div>
      </section>
      <section className="card settings-section">
        <SectionTitle
          title="Thông báo"
          description="Tùy chỉnh từng loại thông báo và giờ yên lặng. Đăng ký thiết bị riêng; bật thông báo đẩy cho loại mong muốn rồi lưu."
        />
        {!config.pushEnabled && (
          <div className="notice">
            <Info size={18} /> Web Push chưa được cấu hình trên máy chủ này.
            Không hứa gửi thông báo khi thiết bị không hỗ trợ hoặc chưa cấp
            quyền.
          </div>
        )}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await api("/me/notification-preferences", {
                method: "PUT",
                body: {
                  kind: notifKind,
                  in_app_enabled: inapp,
                  push_enabled: push,
                  quiet_from: quietFrom || null,
                  quiet_until: quietUntil || null,
                },
              });
              notification.refresh();
            }, "Đã lưu tùy chọn thông báo.");
          }}
        >
          <Field label="Loại thông báo">
            <select
              value={notifKind}
              onChange={(e) => setNotifKind(e.target.value)}
            >
              {Object.entries(alertNames).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <label className="check-label">
            <input
              type="checkbox"
              checked={inapp}
              onChange={(e) => setInapp(e.target.checked)}
            />{" "}
            Hiện trong ứng dụng
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              disabled={!config.pushEnabled}
              checked={push}
              onChange={(e) => setPush(e.target.checked)}
            />{" "}
            Thông báo đẩy
          </label>
          <div className="form-grid">
            <Field label="Yên lặng từ">
              <input
                type="time"
                value={quietFrom}
                onChange={(e) => setQuietFrom(e.target.value)}
              />
            </Field>
            <Field label="Đến">
              <input
                type="time"
                value={quietUntil}
                onChange={(e) => setQuietUntil(e.target.value)}
              />
            </Field>
          </div>
          <button className="btn primary" disabled={a.busy}>
            Lưu tùy chọn
          </button>
        </form>
        {config.pushEnabled && (
          <div className="button-row">
            <button
              className="btn secondary"
              disabled={a.busy}
              onClick={() =>
                void a.run(subscribe, "Đã đăng ký thiết bị. Bật và lưu tùy chọn push cho loại thông báo bạn muốn.")
              }
            >
              Bật push trên thiết bị
            </button>
            <button
              className="btn secondary"
              disabled={a.busy}
              onClick={() =>
                void a.run(unsubscribe, "Đã ngừng push trên thiết bị.")
              }
            >
              Tắt thiết bị
            </button>
          </div>
        )}
      </section>
      <section className="card settings-section">
        <SectionTitle
          title="Phiên đăng nhập"
          description={
            config.demo
              ? "PostgreSQL mô phỏng xác thực, dữ liệu thử nghiệm tạm thời."
              : "Dữ liệu được xử lý qua máy chủ riêng; mật khẩu thuộc Supabase Auth."
          }
        />
        <button className="btn secondary" onClick={p.logout}>
          <LogOut size={18} /> Đăng xuất
        </button>
      </section>
      <div className="full-span">
        <Result error={a.error} success={a.success} />
      </div>
      {deletingSpace && (
        <Modal title="Xóa khỏi không gian hoạt động" onClose={()=>{if(!a.busy){setDeletingSpace(null);setDeleteConfirmed(false);}}}>
          <form className="stack" onSubmit={e=>{
            e.preventDefault();
            const target=deletingSpace;
            if(!deleteConfirmed)return;
            void a.run(async()=>{
              await api("/spaces/"+target.id,{method:"DELETE",body:{confirm_delete:true}});
              setDeletingSpace(null);setDeleteConfirmed(false);
              p.onSpaceArchived(target.id);
            },"Đã xóa khỏi không gian hoạt động.");
          }}>
            <div className="notice error"><Trash2 size={20}/><div>
              <b className="break-word">{deletingSpace.name}</b>
              <p>Kho, lịch sử nhập/xuất, công thức, thực đơn, danh sách mua sắm, chat và lịch sử AI thuộc không gian này sẽ không còn truy cập được. Tất cả thành viên mất quyền truy cập; mã mời chưa dùng bị thu hồi. Không ảnh hưởng các không gian khác, tài khoản và thiết lập cá nhân.</p>
              <p>Dữ liệu lịch sử được giữ trong cơ sở dữ liệu, không phải xóa vĩnh viễn. Bạn không thể tự khôi phục trong ứng dụng.</p>
            </div></div>
            <label className="row" style={{alignItems:"flex-start",gap:8}}>
              <input type="checkbox" checked={deleteConfirmed} onChange={e=>setDeleteConfirmed(e.target.checked)}/>
              <span>Tôi hiểu và đồng ý xóa không gian này khỏi danh sách hoạt động.</span>
            </label>
            <Result error={a.error} success={a.success}/>
            <div className="button-row">
              <button type="button" className="btn secondary" style={{minHeight:44}} disabled={a.busy} onClick={()=>{setDeletingSpace(null);setDeleteConfirmed(false);}}>Hủy</button>
              <button className="btn primary" style={{minHeight:44}} disabled={a.busy||!deleteConfirmed}>Xác nhận xóa không gian</button>
            </div>
          </form>
        </Modal>
      )}
      {newSpace && (
        <Modal
          title="Chuyển kho cá nhân thành kho gia đình"
          onClose={() => { setNewSpace(false); setShareConfirmed(false); }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                if (!shareConfirmed) throw Error("Hãy xác nhận chia sẻ kho hiện tại.");
                await api("/spaces", {
                  method: "POST",
                  body: { kind: "household", name, convert_space_id: space.id, confirm_share: true },
                });
                setName("");
                setNewSpace(false);
                setShareConfirmed(false);
                refresh();
                p.onGo("chat");
              }, "Kho hiện tại đã trở thành kho gia đình.");
            }}
          >
            <Field label="Tên gia đình">
              <input
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Gian bếp nhà mình"
              />
            </Field>
            <div className="notice">
              <Info size={18} />
              <div>Kho, lịch sử nhập/xuất, thực đơn (kể cả tên món và lượng nguyên liệu của các bữa đã lên lịch từ công thức riêng), danh sách mua sắm và công thức chia sẻ của kho hiện tại được giữ nguyên và sẽ trở thành dữ liệu chung. Nội dung công thức riêng và các bước nấu gốc, AI riêng và khẩu vị vẫn thuộc tài khoản của bạn. Các thành viên mới giữ kho riêng của họ.</div>
            </div>
            <label className="row" style={{ alignItems: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={shareConfirmed} onChange={(e) => setShareConfirmed(e.target.checked)} />
              <span>Tôi đồng ý chuyển kho hiện tại thành kho chung cho gia đình.</span>
            </label>
            <Result error={a.error} success={a.success} />
            <button className="btn primary" disabled={a.busy || !shareConfirmed}>
              Tạo gia đình
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
const exactQty=(v:unknown)=>Number(v).toLocaleString("vi-VN",{maximumFractionDigits:6});
const discardCost=(v:unknown,currency:string)=>currency==="VND"?Number(v).toLocaleString("vi-VN",{style:"currency",currency:"VND",maximumFractionDigits:2}):`${Number(v).toLocaleString("vi-VN",{maximumFractionDigits:2})} ${currency}`;
export function Stats(p: PageProps) {
  const localDay=today(p.space.timezone??"Asia/Ho_Chi_Minh");
  const [from, setFrom] = useState(plusDays(localDay, -6)),
    [to, setTo] = useState(localDay),
    [detail, setDetail] = useState(false),
    [discardOffset,setDiscardOffset]=useState(0);
  const feed = useResource(
    () => p.api(`/spaces/${p.space.id}/stats?from=${from}&to=${to}&discard_offset=${discardOffset}`),
    [p.space.id, from, to, discardOffset],
  );
  const data = feed.value;
  const names: Record<string, string> = {
    intake: "Nhập kho",
    purchase: "Mua thực phẩm",
    cook: "Đã nấu",
    consume: "Sử dụng",
    discard: "Loại bỏ",
    adjust: "Điều chỉnh",
  };
  const units = [
    ...new Set<string>(data?.by_unit.map((r: Row) => r.unit_symbol) ?? []),
  ];
  return (
    <>
      <section className="card inset">
        <div className="pills">
          {[1, 7, 30].map((n) => (
            <button
              key={n}
              className={"chip " + (from === plusDays(to, 1 - n) ? "on" : "")}
              onClick={() => {
                setTo(localDay);
                setFrom(plusDays(localDay, 1 - n));
                setDiscardOffset(0);
              }}
            >
              {n === 1 ? "Hôm nay" : n === 7 ? "7 ngày" : "30 ngày"}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Từ ngày">
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => {setFrom(e.target.value);setDiscardOffset(0);}}
            />
          </Field>
          <Field label="Đến ngày">
            <input
              type="date"
              min={from}
              value={to}
              onChange={(e) => {setTo(e.target.value);setDiscardOffset(0);}}
            />
          </Field>
        </div>
      </section>
      {feed.loading ? (
        <Loading />
      ) : !data ? (
        <ErrorBox error={feed.error} />
      ) : (
        <>
          <SectionTitle
            title="Tổng quan theo đơn vị"
            description="Không cộng g, ml và số quả thành một chỉ số."
          />
          {units.length ? (
            <div className="stats-grid">
              {units.map((unit) => {
                const rows = data.by_unit.filter(
                  (r: Row) => r.unit_symbol === unit,
                );
                const sum = (field: string) =>
                  rows.reduce((a: number, r: Row) => a + Number(r[field]), 0);
                const outgoingOf=(kinds:string[])=>rows.filter((r:Row)=>kinds.includes(r.kind)).reduce((a:number,r:Row)=>a+Number(r.quantity_out),0);
                const incoming = sum("quantity_in"),
                  consumed=outgoingOf(["cook","consume"]),
                  discard=outgoingOf(["discard"]),
                  adjusted=outgoingOf(["adjust"]),
                  max = Math.max(incoming,consumed,discard,adjusted,1);
                return (
                  <section className="card inset" key={unit}>
                    <span className="eyebrow">ĐƠN VỊ {unit}</span>
                    <h3>
                      Nhập {number(incoming)} {unit}
                    </h3>
                    <div className="bar-track">
                      <i style={{ width: (incoming / max) * 100 + "%" }} />
                    </div>
                    <h3>Đã nấu / sử dụng {number(consumed)} {unit}</h3>
                    <div className="bar-track">
                      <i style={{ width: (consumed / max) * 100 + "%" }} />
                    </div>
                    <h3>Đã loại bỏ {exactQty(discard)} {unit}</h3>
                    <div className="bar-track terra">
                      <i style={{ width: (discard / max) * 100 + "%" }} />
                    </div>
                    {adjusted>0&&<p className="muted">Điều chỉnh giảm khi kiểm kê {number(adjusted)} {unit} (không tính là sử dụng hay loại bỏ).</p>}
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="card">
              <Empty
                title="Chưa có giao dịch trong khoảng ngày"
                description="Khi nhập hoặc sử dụng thực phẩm, thống kê sẽ xuất hiện."
              />
            </div>
          )}
          <section className="card inset">
            <SectionTitle
              title="Chi phí đã ghi nhận"
              description="Chỉ tính giao dịch có giá; không ước tính khoản không biết."
            />
            {data.costs.length ? (
              data.costs.map((r: Row, i: number) => (
                <div className="row between simple-row" key={i}>
                  <div>
                    <b>{names[r.kind] ?? r.kind}</b>
                    <p>{r.unknown_cost_movements} dòng không có giá</p>
                  </div>
                  <strong>
                    {r.known_cost_amount == null
                      ? "Chưa có giá"
                      : r.currency === "VND"
                        ? money(r.known_cost_amount)
                        : `${number(r.known_cost_amount)} ${r.currency}`}
                  </strong>
                </div>
              ))
            ) : (
              <p className="muted">Chưa có chi phí.</p>
            )}
          </section>
          <section className="card inset stack">
            <SectionTitle title="Thực phẩm đã loại bỏ" description="Giao dịch loại bỏ được xác nhận, tách với lượng đã nấu, sử dụng và điều chỉnh kho."/>
            {data.costs.filter((r:Row)=>r.kind==="discard").map((r:Row,i:number)=><div className="notice" key={i}>
              <Trash2 size={18}/><div>
                <b>{r.currency ? `Giá trị lãng phí đã biết (${r.currency})`:"Chưa ghi nhận giá"}</b>
                <p>{r.known_cost_amount==null?"Không xác định được":discardCost(r.known_cost_amount,r.currency)}</p>
                {Number(r.unknown_cost_movements)>0&&<small>{r.unknown_cost_movements} giao dịch chưa có giá, không tính là 0 đồng.</small>}
              </div>
            </div>)}
            {data.discarded?.length?data.discarded.map((r:Row)=><article key={r.id} className="simple-row stack small-stack" style={{overflowWrap:"anywhere"}}>
              <div className="row between" style={{flexWrap:"wrap"}}>
                <strong>{r.food_name}</strong><b>{r.is_estimated?"≈ ":""}{exactQty(r.quantity)} {r.unit_symbol}</b>
              </div>
              <p>Lý do: {r.reason}</p>
              <small>{r.local_timestamp ? r.local_timestamp.slice(0,10).split("-").reverse().join("/")+" "+r.local_timestamp.slice(11,16):new Date(r.created_at).toLocaleString("vi-VN",{timeZone:p.space.timezone??"Asia/Ho_Chi_Minh"})} · {r.cost_amount==null?"Chưa có giá":discardCost(r.cost_amount,r.currency)}</small>
            </article>):<Empty title="Chưa có thực phẩm bị loại bỏ trong khoảng ngày này."/>}
            {(discardOffset>0||data.discarded_has_more)&&<div className="button-row">
              <button type="button" className="btn secondary small" disabled={discardOffset===0} onClick={()=>setDiscardOffset(Math.max(0,discardOffset-100))}>Trang trước</button>
              <span className="muted">Trang {discardOffset/100+1}</span>
              <button type="button" className="btn secondary small" disabled={!data.discarded_has_more} onClick={()=>setDiscardOffset(discardOffset+100)}>Trang sau</button>
            </div>}
          </section>
          <button className="btn secondary" onClick={() => setDetail(!detail)}>
            {detail ? "Thu gọn" : "Xem chi tiết lịch sử"}
          </button>
          {detail && (
            <section className="card inset table-wrap">
              <SectionTitle title="Theo nhóm thực phẩm và đơn vị" />
              <table>
                <thead>
                  <tr>
                    <th>Nhóm</th>
                    <th>Giao dịch</th>
                    <th>Nhập</th>
                    <th>Ra</th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_category?.map((r: Row, i: number) => (
                    <tr key={i}>
                      <td>{r.category}</td>
                      <td>{names[r.kind] ?? r.kind}</td>
                      <td>
                        {number(r.quantity_in)} {r.unit_symbol}
                      </td>
                      <td>
                        {number(r.quantity_out)} {r.unit_symbol}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {detail && (
            <section className="card inset table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Giao dịch</th>
                    <th>Nhập</th>
                    <th>Ra</th>
                  </tr>
                </thead>
                <tbody>
                  {data.daily.map((r: Row, i: number) => (
                    <tr key={i}>
                      <td>{r.day}</td>
                      <td>{names[r.kind] ?? r.kind}</td>
                      <td>
                        {number(r.quantity_in)} {r.unit_symbol}
                      </td>
                      <td>
                        {number(r.quantity_out)} {r.unit_symbol}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </>
  );
}
export function Notifications(p: PageProps & { onClose: () => void }) {
  const feed = useResource<Row[]>(() => p.api("/notifications"), [p.api]);
  const stock=useResource(()=>p.api(`/spaces/${p.space.id}/inventory`),[p.api,p.space.id]);
  const currentExpired=stock.value?.lots.filter((l:Row)=>l.expiry_date&&l.expiry_date<(l.local_today??today()))??[];
  const a = useAction(feed.refresh);
  return (
    <Modal
      title="Thông báo của bạn"
      subtitle="Các cảnh báo và lời nhắc theo quyền của tài khoản."
      onClose={p.onClose}
    >
      {!!currentExpired.length&&<section className="notice error" role="status">
        <Bell size={20}/><div className="stack small-stack" style={{minWidth:0}}>
          <b>Cảnh báo kho hiện tại: {currentExpired.length} lô đã hết hạn trên nhãn</b>
          <span>Kiểm tra và xác nhận loại bỏ trong kho. Không tự động trừ số lượng.</span>
          <button type="button" className="btn secondary small" onClick={()=>{p.onGo("pantry");p.onClose();}}>Mở kho xử lý</button>
        </div>
      </section>}
      {stock.error&&<small className="muted">Chưa đọc được trạng thái hạn dùng mới nhất.</small>}
      {feed.loading ? (
        <Loading />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : !feed.value?.length ? (
        <Empty title={currentExpired.length?"Chưa có lời nhắc đã lưu":"Bạn chưa có thông báo"} />
      ) : (
        feed.value.map((n) => (
          <div
            className={"notification-row " + (!n.read_at ? "unread" : "")}
            key={n.id}
          >
            <Bell size={22} />
            <div>
              <b>{n.title}</b>
              <p>{n.body}</p>
              <small>{new Date(n.created_at).toLocaleString("vi-VN")}</small>
              {n.lot_id&&n.lot_remaining_qty!=null&&Number(n.lot_remaining_qty)===0&&<small className="muted">Lô đã được xử lý hết số lượng.</small>}
              {n.lot_id&&n.space_id===p.space.id&&Number(n.lot_remaining_qty)>0&&<button type="button" className="text-btn" onClick={()=>{p.onGo("pantry");p.onClose();}}>Mở kho kiểm tra</button>}
            </div>
            {!n.read_at && (
              <button
                className="icon-btn"
                title="Đã đọc"
                onClick={() =>
                  void a.run(() =>
                    p.api("/notifications/" + n.id, {
                      method: "PATCH",
                      body: {},
                    }),
                  )
                }
              >
                <Check size={18} />
              </button>
            )}
          </div>
        ))
      )}
      <Result error={a.error} success={a.success} />
    </Modal>
  );
}
