import {DietaryPicker,DietaryResult,PreferenceFit,type DietaryGroup} from "./dietary";
import {parseDietaryRestrictions,parseExactFoodRestrictions} from "../shared/dietary.mjs";
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  MessageCircle,
  Send,
  Pin,
  Reply,
  ImagePlus,
  Share2,
  Heart,
  UserRound,
  Sparkles,
  Plus,
  ChevronDown,
  Info,
  SlidersHorizontal,
  Copy,
  Check,
  ChefHat,
  ArrowUp,
  Clock,
  ShoppingBasket,
  ShieldCheck,
  History,
  Trash2,
} from "lucide-react";
import type { PageProps } from "./main";
import { ScheduleDialog, RecipeForm } from "./meals";
import { parseChatIntent } from "./chat-intent";
import { fileBase64, goals, number, type Row } from "./api";
import {
  Loading,
  ErrorBox,
  Empty,
  Modal,
  Field,
  Result,
  useAction,
  useResource,
  SectionTitle,
} from "./ui";
function Attachment({
  p,
  message,
  attachment,
}: {
  p: PageProps;
  message: Row;
  attachment: Row;
}) {
  const [url, setUrl] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let disposed = false,
      objectUrl = "";
    const ctrl = new AbortController();
    fetch(
      `/api/v1/spaces/${p.space.id}/chat/messages/${message.id}/attachments/${attachment.id}`,
      {
        headers: { Authorization: `Bearer ${p.token}` },
        cache: "no-store",
        signal: ctrl.signal,
      },
    )
      .then((r) => {
        if (!r.ok) throw Error("Không thể mở ảnh.");
        return r.blob();
      })
      .then((blob) => {
        if (!disposed) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => {
        if (!disposed) setError("Không thể mở ảnh.");
      });
    return () => {
      disposed = true;
      ctrl.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [message.id, attachment.id, p.token, p.space.id]);
  return url ? (
    <img className="chat-photo" src={url} alt="Ảnh đính kèm" />
  ) : (
    <small>{error || "Đang tải ảnh..."}</small>
  );
}
export function Chat(p: PageProps) {
  const { api, space, me, token, config } = p;
  const path = `/spaces/${space.id}`;
  const [messages, setMessages] = useState<Row[]>([]),
    [pins, setPins] = useState<Row[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [text, setText] = useState(""),
    [reply, setReply] = useState<Row | null>(null),
    [image, setImage] = useState<File | null>(null),
    [share, setShare] = useState<Row | null>(null),
    [shareOpen, setShareOpen] = useState(false),
    [unread, setUnread] = useState(0),
    [hasMore, setHasMore] = useState(true),
    [muted, setMuted] = useState<boolean | null>(null),
    [viewShare, setViewShare] = useState<Row | null>(null),
    [recallTarget, setRecallTarget] = useState<Row | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const intervalRef = useRef<string | null>(null);
  const requestSeq = useRef(0);
  const oldestLoadedTime = useRef<string | null>(null);
  const a = useAction();
  const key = useRef(crypto.randomUUID());
  const writable = space.role !== "viewer";
  const request = async () => {
    if (space.kind !== "household") {
      setLoading(false);
      return;
    }
    const seq = ++requestSeq.current;
    try {
      const d = await api(path + "/chat/messages" +
        (oldestLoadedTime.current ? "?recalled_since=" + encodeURIComponent(oldestLoadedTime.current) : ""));
      if (seq !== requestSeq.current) return;
      const changed = intervalRef.current !== d.joined_at;
      intervalRef.current = d.joined_at;
      if (changed) {
        setReply(null);
        setViewShare(null);
        setRecallTarget(null);
        setHasMore(d.messages.length >= 50);
      }
      const recalled = new Map<string, string>(
        (d.recalled ?? []).map((r: Row) => [r.message_id, r.recalled_at]),
      );
      for (const m of d.messages) if (m.recalled_at) recalled.set(m.id, m.recalled_at);
      if (recalled.size) {
        setReply((old) => old && recalled.has(old.id) ? null : old);
        setViewShare((old) => old && recalled.has(old.message_id) ? null : old);
        setRecallTarget((old) => old && recalled.has(old.id) ? null : old);
      }
      setMessages((prev) => {
        const merged = new Map<string, Row>((changed ? [] : prev).map((m) => [m.id, m]));
        for (const m of d.messages) merged.set(m.id, m);
        // A recalled message can be older than the newest 50 fetched rows.
        // Apply authoritative tombstones to all already paged-in messages.
        for (const [mid, m] of merged) {
          if (recalled.has(mid)) merged.set(mid, {
            ...m, recalled_at: recalled.get(mid), body: null, reply_to_id: null,
            reply_to_recalled: false, attachments: [], reactions: [], shares: [],
          });
          else if (m.reply_to_id && recalled.has(m.reply_to_id))
            merged.set(mid, { ...m, reply_to_recalled: true });
        }
        const sorted = [...merged.values()].sort(
          (x, y) => x.sent_at.localeCompare(y.sent_at) || x.id.localeCompare(y.id),
        );
        oldestLoadedTime.current = sorted[0]?.sent_at ?? null;
        return sorted;
      });
      setPins(d.pins);
      setUnread(Number(d.unread));
      setError("");
      if (d.messages.length < 50) setHasMore(false);
    } catch (e: any) {
      if (seq !== requestSeq.current) return;
      intervalRef.current = null;
      oldestLoadedTime.current = null;
      setReply(null);
      setViewShare(null);
      setRecallTarget(null);
      setMessages([]);
      setPins([]);
      setError(e.message);
      // Archive/revocation can happen before a socket subscription is ready.
      // Refresh the workspace list on authoritative authorization failure.
      if(e.status===403||e.status===404)p.refresh();
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  };
  useEffect(() => {
    if (space.kind !== "household") return;
    let active = true;
    void request();
    const timer = setInterval(() => {
      if (active) void request();
    }, 12000);
    const socket = io({
      auth: { token },
      transports: ["websocket", "polling"],
    });
    const revoked=()=>{
      if(!active)return;
      requestSeq.current++;
      intervalRef.current=null;
      oldestLoadedTime.current=null;
      setReply(null);
      setViewShare(null);
      setRecallTarget(null);
      setMessages([]);
      setPins([]);
      setError("Bạn không còn quyền truy cập nhóm chat.");
      setLoading(false);
      p.refresh();
    };
    socket.on("connect", () => socket.emit("chat:subscribe", space.id,(ack:{ok:boolean})=>{
      if(ack?.ok===false)revoked();
    }));
    socket.on("chat:refresh", () => {
      if (active) void request();
    });
    socket.on("chat:access-revoked", revoked);
    return () => {
      active = false;
      clearInterval(timer);
      socket.disconnect();
    };
  }, [space.id, token]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.at(-1)?.id]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !image && !share) return;
    await a.run(async () => {
      if (
        image &&
        (image.size > 4 * 1024 * 1024 ||
          !["image/jpeg", "image/png", "image/webp"].includes(image.type))
      )
        throw Error("Chỉ nhận JPG/PNG/WebP tối đa 4 MB.");
      await api(path + "/chat/messages", {
        method: "POST",
        key: key.current,
        body: {
          body: text.trim() || null,
          reply_to_id: reply?.id ?? null,
          share: share ? share.payload : null,
          image: image
            ? { mime_type: image.type, data: await fileBase64(image) }
            : null,
        },
      });
      setText("");
      setReply(null);
      setImage(null);
      setShare(null);
      key.current = crypto.randomUUID();
      await request();
    }, "Đã gửi.");
  };
  const older = async () => {
    const first = messages[0];
    if (!first) return;
    await a.run(async () => {
      const seq = requestSeq.current;
      const d = await api(
        path +
          "/chat/messages?before_time=" +
          encodeURIComponent(first.sent_at) +
          "&before_id=" +
          first.id,
      );
      // A newer refresh may have received a tombstone while loading an
      // older page. Never merge a possibly stale page over that refresh.
      if (seq !== requestSeq.current || d.joined_at !== intervalRef.current) {
        await request();
        return;
      }
      setMessages((prev) => {
        const loaded = [
          ...d.messages.reverse().filter((m: Row) => !prev.some((x) => x.id === m.id)),
          ...prev,
        ];
        oldestLoadedTime.current = loaded[0]?.sent_at ?? null;
        return loaded;
      });
      if (d.messages.length < 50) setHasMore(false);
    }, "Đã tải tin nhắn cũ hơn.");
  };
  const reaction = async (m: Row) => {
    const enabled = !m.reactions?.some(
      (r: Row) => r.user_id === me.id && r.reaction === "❤️",
    );
    await a.run(async () => {
      await api(path + "/chat/messages/" + m.id + "/reactions", {
        method: "PUT",
        body: { reaction: "❤️", enabled },
      });
      await request();
    });
  };
  const pin = async (m: Row) => {
    await a.run(async () => {
      await api(path + "/chat/messages/" + m.id + "/pin", {
        method: "PUT",
        body: { pinned: !pins.some((p) => p.message_id === m.id) },
      });
      await request();
    });
  };
  const recall = async () => {
    const target = recallTarget;
    if (!target || target.recalled_at || target.sender_id !== me.id) return;
    await a.run(async () => {
      const d = await api(path + "/chat/messages/" + target.id, {
        method: "DELETE",
        body: { confirm_recall: true },
      });
      setRecallTarget(null);
      setReply((old) => old?.id === target.id ? null : old);
      setViewShare((old) => old?.message_id === target.id ? null : old);
      setPins((old) => old.filter((pin) => pin.message_id !== target.id));
      // Immediately remove payload; then synchronize with the server.
      requestSeq.current++;
      setMessages((old) => old.map((m) => m.id === target.id ? {
        ...m, recalled_at: d.recalled_at, body: null, reply_to_id: null,
        reply_to_recalled: false, attachments: [], reactions: [], shares: [],
      } : m.reply_to_id === target.id ? { ...m, reply_to_recalled: true } : m));
      await request();
    }, "Đã thu hồi tin nhắn.");
  };
  return space.kind !== "household" ? (
    <section className="card">
      <Empty
        title="Tạo nhóm gia đình"
        description="Trò chuyện, chia sẻ công thức và danh sách mua sắm trong không gian gia đình."
        action={
          <button className="btn primary" onClick={() => p.onGo("settings")}>
            Tạo không gian chung
          </button>
        }
      />
    </section>
  ) : (
    <>
      <section className="chat-shell card">
        <header className="chat-header">
          <div className="chat-icon">
            <MessageCircle size={23} />
          </div>
          <div>
            <b>{space.name}</b>
            <p>Chỉ xem được tin gửi từ lần tham gia hiện tại.</p>
          </div>
          <button
            className="btn small secondary"
            onClick={() =>
              void a.run(
                async () => {
                  await api(path + "/chat/mute", {
                    method: "PATCH",
                    body: { muted: muted === true ? false : true },
                  });
                  setMuted(muted === true ? false : true);
                },
                muted
                  ? "Đã bật lại thông báo nhóm."
                  : "Đã tắt thông báo đẩy nhóm.",
              )
            }
          >
            {muted ? "Bật tiếng" : "Tắt tiếng"}
          </button>
          {muted === null && (
            <button
              className="btn small secondary"
              onClick={() =>
                void a.run(async () => {
                  await api(path + "/chat/mute", {
                    method: "PATCH",
                    body: { muted: false },
                  });
                  setMuted(false);
                }, "Đã bật tiếng nhóm.")
              }
            >
              Bật tiếng
            </button>
          )}
          {unread > 0 && (
            <button
              className="btn small secondary"
              onClick={() =>
                void a.run(async () => {
                  const latest = messages.at(-1);
                  if (latest)
                    await api(path + "/chat/read-state", {
                      method: "PATCH",
                      body: { message_id: latest.id },
                    });
                  await request();
                })
              }
            >
              {unread} chưa đọc · Đã xem
            </button>
          )}
        </header>
        {pins.length > 0 && (
          <div className="pinned">
            <Pin size={18} />{" "}
            <span>
              {pins.length} tin đã ghim:{" "}
              {pins
                .map(
                  (pin) => messages.find((m) => m.id === pin.message_id)?.body,
                )
                .filter(Boolean)
                .map((s) => s.slice(0, 45))
                .join(" · ") || "Mở lịch sử để xem."}
            </span>
          </div>
        )}
        <div className="chat-messages" role="log" aria-label="Lịch sử tin nhắn">
          {loading ? (
            <Loading />
          ) : error ? (
            <ErrorBox error={error} />
          ) : messages.length === 0 ? (
            <Empty
              title="Hãy gửi lời chào đầu tiên!"
              description="Tin nhắn được lưu trong nhóm của riêng gia đình."
            />
          ) : (
            <>
              {hasMore && (
                <button className="text-btn center" onClick={older}>
                  Xem tin cũ hơn
                </button>
              )}
              {messages.map((m) => {
                const own = m.sender_id === me.id;
                const quoted = messages.find((x) => x.id === m.reply_to_id);
                const likes =
                  m.reactions?.filter((r: Row) => r.reaction === "❤️").length ??
                  0;
                return (
                  <div
                    className={"message-row " + (own ? "own" : "")}
                    key={m.id}
                  >
                    {!own && (
                      <div className="chat-avatar">
                        {m.sender_name?.[0] ?? "?"}
                      </div>
                    )}
                    <div className="message-wrap">
                      <div className="message-meta">
                        {own ? "Bạn" : m.sender_name} ·{" "}
                        {new Date(m.sent_at).toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {pins.some((p) => p.message_id === m.id) && (
                          <Pin size={13} />
                        )}
                      </div>
                      <div className="bubble">
                        {m.recalled_at ? <p className="recalled-message"><em>Tin nhắn đã được thu hồi.</em></p> : <>
                        {m.reply_to_id && (
                          <div className="quoted">
                            Trả lời:{" "}
                            {m.reply_to_recalled || quoted?.recalled_at
                              ? "Tin nhắn đã được thu hồi"
                              : quoted
                                ? quoted.body?.slice(0, 120) || "Tệp đính kèm"
                                : "Tin đang tải"}
                          </div>
                        )}
                        {m.body && <p>{m.body}</p>}
                        {m.attachments?.map((att: Row) => (
                          <Attachment
                            key={att.id}
                            p={p}
                            message={m}
                            attachment={att}
                          />
                        ))}
                        {m.shares?.map((s: Row, i: number) => (
                          <button
                            className="share-card"
                            key={i}
                            onClick={() =>
                              setViewShare({ ...s, message_id: m.id })
                            }
                          >
                            <Share2 size={18} />
                            {s.recipe_id
                              ? "Công thức đã chia sẻ"
                              : s.meal_plan_id
                                ? "Kế hoạch thực đơn"
                                : "Danh sách mua sắm"}{" "}
                            <ChevronDown size={18} />
                          </button>
                        ))}
                        {likes > 0 && <small>❤️ {likes}</small>}
                        </>}
                      </div>
                      {writable && !m.recalled_at && (
                        <div className="message-actions">
                          <button
                            title="Trả lời"
                            aria-label="Trả lời tin nhắn"
                            onClick={() => setReply(m)}
                          >
                            <Reply size={16} />
                          </button>
                          <button
                            title="Thả tim"
                            aria-label="Thả tim tin nhắn"
                            onClick={() => reaction(m)}
                          >
                            <Heart
                              size={16}
                              fill={
                                m.reactions?.some(
                                  (r: Row) =>
                                    r.user_id === me.id && r.reaction === "❤️",
                                )
                                  ? "#d88a60"
                                  : "none"
                              }
                            />
                          </button>
                          <button
                            title="Ghim"
                            aria-label="Ghim tin nhắn"
                            onClick={() => pin(m)}
                          >
                            <Pin size={16} />
                          </button>
                          {own && (
                            <button
                              title="Thu hồi tin nhắn"
                              aria-label="Thu hồi tin nhắn"
                              className="danger-text"
                              disabled={a.busy}
                              onClick={() => { a.clear(); setRecallTarget(m); }}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
          <div ref={bottom} />
        </div>
        {writable && !error && (
          <form className="composer" onSubmit={send}>
            {reply && (
              <div className="quoted row between">
                <span>
                  Trả lời {reply.sender_name}:{" "}
                  {reply.body?.slice(0, 70) || "Tệp đính kèm"}
                </span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setReply(null)}
                >
                  Bỏ
                </button>
              </div>
            )}
            {image && (
              <div className="row between">
                <small>Ảnh: {image.name}</small>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setImage(null)}
                >
                  Bỏ
                </button>
              </div>
            )}
            {share && (
              <div className="row between">
                <small>Chia sẻ: {share.name}</small>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setShare(null)}
                >
                  Bỏ
                </button>
              </div>
            )}
            <div className="row compose-row">
              {config.attachmentEnabled && (
                <label className="icon-btn attach-label" aria-label="Thêm ảnh">
                  <ImagePlus size={20} />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setImage(e.target.files?.[0] ?? null)}
                  />
                </label>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label="Chia sẻ nội dung"
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={20} />
              </button>
              <input
                aria-label="Tin nhắn"
                placeholder="Nhắn gì đó cho gia đình..."
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                className="btn primary send-btn"
                disabled={a.busy || (!text.trim() && !image && !share)}
                aria-label="Gửi tin nhắn"
              >
                <Send size={20} />
              </button>
            </div>
          </form>
        )}
        {!writable && <p className="muted center">Bạn có quyền chỉ xem.</p>}
      </section>
      <Result error={recallTarget ? "" : a.error} success={a.success} />
      {recallTarget && (
        <Modal
          title="Thu hồi tin nhắn?"
          subtitle="Nội dung sẽ bị ẩn với mọi thành viên. Không thể hoàn tác."
          onClose={() => { if (!a.busy) setRecallTarget(null); }}
        >
          <p>Bạn chỉ có thể thu hồi tin nhắn do chính mình gửi. Nếu tin có ảnh hoặc nội dung chia sẻ, phần đó sẽ không còn mở được từ nhóm chat.</p>
          <Result error={a.error} success="" />
          <div className="row between">
            <button className="btn secondary" disabled={a.busy} onClick={() => setRecallTarget(null)}>Hủy</button>
            <button className="btn danger-text" disabled={a.busy} onClick={recall}>Xác nhận thu hồi</button>
          </div>
        </Modal>
      )}
      {viewShare && (
        <ViewShare
          {...p}
          share={viewShare}
          onClose={() => setViewShare(null)}
        />
      )}
      {shareOpen && (
        <ShareDialog
          {...p}
          onClose={() => setShareOpen(false)}
          onPick={(s) => {
            setShare(s);
            setShareOpen(false);
          }}
        />
      )}
    </>
  );
}
function ViewShare(p: PageProps & { share: Row; onClose: () => void }) {
  const path = "/spaces/" + p.space.id;
  const d = useResource<any>(async () => {
    const share = await p.api(
      path + "/chat/messages/" + p.share.message_id + "/share",
    );
    if (!share) throw Error("Nội dung không còn khả dụng.");
    if (share.recipe_id)
      return {
        type: "recipe",
        data: await p.api(path + "/recipes/" + share.recipe_id),
      };
    if (share.meal_plan_id) {
      const feed = await p.api(path + "/meal-plans");
      const item = feed.plans.find((x: Row) => x.id === share.meal_plan_id);
      if (!item) throw Error("Kế hoạch hiện không còn khả dụng.");
      return {
        type: "plan",
        data: item,
        entries: feed.entries.filter((e: Row) => e.plan_id === item.id),
      };
    }
    const feed = await p.api(path + "/shopping-lists");
    const item = feed.lists.find((x: Row) => x.id === share.shopping_list_id);
    if (!item) throw Error("Danh sách hiện không còn khả dụng.");
    return {
      type: "shopping",
      data: item,
      items: feed.items.filter((i: Row) => i.list_id === item.id),
    };
  }, [path, p.share.message_id]);
  const v = d.value;
  return (
    <Modal
      title="Nội dung đã chia sẻ"
      subtitle="Đọc lại dữ liệu hiện tại theo quyền. Không làm thay đổi kho."
      onClose={p.onClose}
    >
      {d.loading ? (
        <Loading />
      ) : d.error ? (
        <ErrorBox error={d.error} />
      ) : v?.type === "recipe" ? (
        <>
          <h3>{v.data.recipe.name}</h3>
          {v.data.ingredients.map((i: Row) => (
            <div className="row between simple-row" key={i.food_id}>
              {i.food_name}
              <b>
                {number(i.quantity_base)} {i.unit_symbol}
              </b>
            </div>
          ))}
          <ol className="steps">
            {v.data.steps.map((s: Row) => (
              <li key={s.step_no}>{s.instruction}</li>
            ))}
          </ol>
          <button className="btn secondary" onClick={() => p.onGo("recipes")}>
            Mở gợi ý món
          </button>
        </>
      ) : v?.type === "plan" ? (
        <>
          <h3>{v.data.name}</h3>
          {v.entries.map((e: Row) => (
            <div className="simple-row" key={e.id}>
              <b>{e.title_snapshot}</b>
              <p>
                {e.meal_on} · {e.servings} phần
              </p>
            </div>
          ))}
          <button className="btn secondary" onClick={() => p.onGo("meals")}>
            Mở thực đơn
          </button>
        </>
      ) : v?.type === "shopping" ? (
        <>
          <h3>{v.data.name}</h3>
          {v.items.map((i: Row) => (
            <div className="row between simple-row" key={i.id}>
              {i.food_name}
              <b>
                {number(i.needed_qty_base)} {i.unit_symbol}
              </b>
            </div>
          ))}
          <button className="btn secondary" onClick={() => p.onGo("shopping")}>
            Mở mua sắm
          </button>
        </>
      ) : null}
    </Modal>
  );
}
function ShareDialog(
  p: PageProps & { onClose: () => void; onPick: (s: Row) => void },
) {
  const path = `/spaces/${p.space.id}`;
  const feed = useResource(async () => {
    const [recipes, meals, shopping] = await Promise.all([
      p.api(path + "/recipes"),
      p.api(path + "/meal-plans"),
      p.api(path + "/shopping-lists"),
    ]);
    return [
      ...recipes
        .filter((r: Row) => r.visibility !== "private")
        .map((r: Row) => ({
          name: r.name,
          type: "Công thức",
          payload: { recipe_id: r.id },
        })),
      ...meals.plans.map((r: Row) => ({
        name: r.name,
        type: "Kế hoạch",
        payload: { meal_plan_id: r.id },
      })),
      ...shopping.lists.map((r: Row) => ({
        name: r.name,
        type: "Mua sắm",
        payload: { shopping_list_id: r.id },
      })),
    ];
  }, [path]);
  return (
    <Modal title="Chia sẻ vào nhóm" onClose={p.onClose}>
      {feed.loading ? (
        <Loading />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : (
        feed.value?.map((s: Row, i: number) => (
          <button
            className="recipe-pick row"
            key={i}
            onClick={() => p.onPick(s)}
          >
            <Share2 size={20} />
            <div>
              <b>{s.name}</b>
              <p>{s.type}</p>
            </div>
          </button>
        ))
      )}
    </Modal>
  );
}
/** A deliberately small, safe text formatter: no raw HTML or external links.
 * Gemini output is untrusted; React escapes text and only these elements render. */
function AssistantText({content}:{content:string}) {
  const inline=(line:string)=>line.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).filter(Boolean).map((part,i)=>
    part.startsWith("**")&&part.endsWith("**")?<strong key={i}>{part.slice(2,-2)}</strong>:
    part.startsWith("*")&&part.endsWith("*")?<em key={i}>{part.slice(1,-1)}</em>:
    part.startsWith("`")&&part.endsWith("`")?<code key={i}>{part.slice(1,-1)}</code>:part);
  const blocks:React.ReactNode[]=[];
  const lines=String(content??"").split(/\r?\n/);
  for(let i=0;i<lines.length;){
    const line=lines[i].trim(), k=i;
    if(!line){i++;continue;}
    const list=line.match(/^([-*•]|\d+[.)])\s+(.+)/);
    if(list){
      const ordered=/^\d/.test(list[1]);const items:React.ReactNode[]=[];
      while(i<lines.length){
        const m=lines[i].trim().match(/^([-*•]|\d+[.)])\s+(.+)/);
        if(!m||/^\d/.test(m[1])!==ordered) break;
        items.push(<li key={i}>{inline(m[2])}</li>); i++;
      }
      blocks.push(ordered?<ol key={k}>{items}</ol>:<ul key={k}>{items}</ul>);continue;
    }
    if(/^#{1,6}\s+/.test(line)) blocks.push(<h4 key={k}>{inline(line.replace(/^#{1,6}\s+/,""))}</h4>);
    else blocks.push(<p key={k}>{inline(line)}</p>);
    i++;
  }
  return <div className="assistant-text">{blocks}</div>;
}
export function AIChat(p: PageProps & { onClose: () => void }) {
  const { api, space, me, config } = p;
  const path = `/spaces/${space.id}`;
  const provider=config.chatProvider??(config.demo&&config.dataSource==="local-test"&&config.geminiEnabled?"gemini":null);
  const available=provider==="ollama"||(provider==="gemini"&&config.demo&&config.dataSource==="local-test"&&config.geminiEnabled);
  const modeKey = `bepnha-ai-mode:${me.id}:${space.id}${provider==="ollama"?":ollama":""}`;
  const [useGemini,setUseGemini]=useState(()=>{try{return available&&sessionStorage.getItem(modeKey)!=="algorithm";}catch{return available;}});
  const auto=available&&useGemini;
  const providerName=provider==="ollama"?"AI cục bộ":"Gemini";
  const providerNote = available
    ? (auto
      ? provider==="ollama"
        ? `Ollama trên máy chủ · ${config.ollamaModel??"Qwen3"} · không gọi Gemini. Lần đầu có thể chậm.`
        : "Gemini tự gọi khi gửi. Chỉ nhập dữ liệu giả lập, phi cá nhân (18+); gói miễn phí có thể dùng dữ liệu cải thiện dịch vụ."
      : "Bạn đã tắt AI cho phiên này. Chọn Bật AI để tự động gọi lại.")
    : config.ollamaStatus==="ollama_cloud_guard"
      ? "AI cục bộ cần bật OLLAMA_NO_CLOUD=1 và khởi động lại Ollama lẫn server."
      : config.ollamaStatus==="ollama_invalid_model"
        ? "Chọn model cục bộ được hỗ trợ: qwen2.5:1.5b, qwen3:4b-instruct hoặc qwen2.5:7b."
        : !config.demo || config.dataSource!=="local-test"
          ? "Kho thật: Gemini miễn phí chỉ chạy với demo. Bật Ollama để sinh văn bản tự động trên máy chủ."
          : config.geminiStatus==="missing_key"
            ? "Demo chưa có GEMINI_API_KEY. Kiểm tra .env rồi khởi động lại server."
            : "Demo chưa bật Gemini. Đặt GEMINI_TEST_MODE=1, HOST=127.0.0.1 và khởi động lại server.";
  const convs = useResource<Row[]>(() => api(path + "/ai-conversations"),[path]);
  const [conv, setConv] = useState(""),
    [text, setText] = useState(""),
    [goal, setGoal] = useState(me.preferences?.goal ?? "use_soon"),
    [servings, setServings] = useState(2),
    [turnGroups,setTurnGroups]=useState<DietaryGroup[]>([]),
    [turnFoods,setTurnFoods]=useState<string[]>([]),
    [memberIds,setMemberIds]=useState<string[]>([]),
    [maxMinutes, setMaxMinutes] = useState(String(me.preferences?.max_cook_minutes ?? "")),
    [schedule, setSchedule] = useState<Row | null>(null),
    [reviewRecipe,setReviewRecipe]=useState<{messageId:string;draft:Row;dinerIds?:string[]}|null>(null),
    [savedDrafts,setSavedDrafts]=useState<Record<string,Row>>({}),
    [recipeSource,setRecipeSource]=useState<"auto"|"pantry"|"web">("auto"),
    [filtersOpen,setFiltersOpen]=useState(false),
    [pending,setPending]=useState<string|null>(null),
    [copied,setCopied]=useState(""),
    [deletingConversation,setDeletingConversation]=useState<Row|null>(null),
    [deletedConversations,setDeletedConversations]=useState<string[]>([]);
  const initialized=useRef(false);
  const dietCatalog=useResource<Row>(()=>api(path+"/catalog"),[path]);
  const diners=useResource<Row[]>(()=>api(path+"/members"),[path]);
  const a = useAction();
  const key = useRef(crypto.randomUUID());
  const sentSignature = useRef("");
  const sending = useRef(false);
  const retryReference=useRef<{question:string;id:string}|null>(null);
  const pendingBaseline=useRef(new Set<string>());
  const pendingKey=useRef("");
  const messages = useResource<{id:string;rows:Row[]}>(
    async()=>({id:conv,rows:conv?await api(path+"/ai-conversations/"+conv+"/messages"):[]}),[path,conv]);
  const visible=messages.value?.id===conv ? messages.value.rows : [];
  const storedPending=Boolean(pending&&visible.some(m=>m.role==="user"&&m.content===pending&&!pendingBaseline.current.has(m.id)));
  const answeredPending=Boolean(pending&&pendingKey.current&&visible.some(m=>m.role==="assistant"&&m.structured_result?.reply_to_request===pendingKey.current));
  const chatScroll=useRef<HTMLDivElement>(null);
  const composer=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(dietCatalog.value&&text) setTurnFoods(parseExactFoodRestrictions(text,dietCatalog.value.foods??[]));},[dietCatalog.value]);
  useEffect(()=>{
    if(!initialized.current&&convs.value){
      initialized.current=true;
      if(convs.value.length) setConv(convs.value[0].id);
    }
  },[convs.value]);
  useEffect(()=>{
    const thread=chatScroll.current;
    if(!thread)return;
    const latest=Array.from(thread.querySelectorAll<HTMLElement>(".assistant-message")).at(-1);
    // Long replies should start at the first line on a phone, not jump to
    // the final recipe cards. Short replies and pending turns keep the bottom.
    if((!pending||answeredPending)&&visible[0]?.role==="assistant"&&latest&&latest.offsetHeight>thread.clientHeight-28){
      thread.scrollTop+=latest.getBoundingClientRect().top-thread.getBoundingClientRect().top-12;
    }else thread.scrollTop=thread.scrollHeight;
  },[conv,visible.length,visible[0]?.id,pending,a.busy,answeredPending]);
  const resetDraft=()=>{retryReference.current=null;setText("");setTurnGroups([]);setTurnFoods([]);setFiltersOpen(false);a.clear();key.current=crypto.randomUUID();sentSignature.current="";setPending(null);};
  const chooseConversation=(id:string)=>{initialized.current=true;setDeletingConversation(null);setConv(id);resetDraft();composer.current?.focus();};
  const askDeleteConversation=()=>{
    if(!conv||a.busy)return;
    a.clear();
    setDeletingConversation(convs.value?.find(c=>c.id===conv)??{id:conv,title:"Cuộc trò chuyện này"});
  };
  const deleteConversation=async()=>{
    const target=deletingConversation;
    if(!target||a.busy)return;
    await a.run(async()=>{
      await api(path+"/ai-conversations/"+target.id,{method:"DELETE",body:{confirm_delete:true}});
      // Filter stale select results immediately while the server list refreshes.
      setDeletedConversations(v=>[...v,target.id]);
      chooseConversation("");
      setSavedDrafts({});
      convs.refresh();
    },"Đã xóa cuộc trò chuyện khỏi lịch sử.");
  };
  const updateText=(value:string)=>{
    retryReference.current=null;
    setText(value);
    const groups=parseDietaryRestrictions(value), foods=parseExactFoodRestrictions(value,dietCatalog.value?.foods??[]);
    setTurnGroups(groups);setTurnFoods(foods);
    const intent=parseChatIntent(value);
    if(intent.goal)setGoal(intent.goal);
    if(intent.servings)setServings(intent.servings);
    if(intent.maxMinutes)setMaxMinutes(String(intent.maxMinutes));
    if(groups.length||foods.length||intent.servings||intent.maxMinutes)setFiltersOpen(true);
  };
  const create=async(question:string)=>{
    initialized.current=true;
    const title=question.replace(/\s+/g," ").trim().slice(0,70)||"Trợ lý Bếp Nhà";
    const r=await api(path+"/ai-conversations",{method:"POST",body:{title}});
    setConv(r.id);convs.refresh();return r.id;
  };
  const sendQuestion=async(question:string,referenceRecipeId?:string)=>{
    question=question.trim();
    if(sending.current||a.busy||deletingConversation||!question)return;
    sending.current=true;
    pendingBaseline.current=new Set(visible.map(m=>m.id));pendingKey.current="";
    setPending(question);setText("");setFiltersOpen(false);
    const sent=await a.run(async()=>{
      const cid=conv||(await create(question));
      const body={
        content:question,goal,servings,maxMinutes:maxMinutes?Number(maxMinutes):undefined,recipe_source:recipeSource,
        ...(referenceRecipeId?{reference_recipe_id:referenceRecipeId}:{}),
        allow_provider:auto,synthetic_data:auto&&provider==="gemini",dietaryGroups:turnGroups,memberIds,
        ...(dietCatalog.value?{temporaryFoodIds:turnFoods}:{}),
      };
      const signature=JSON.stringify([cid,body]);
      if(sentSignature.current!==signature)key.current=crypto.randomUUID();
      sentSignature.current=signature;pendingKey.current=key.current;
      await api(path+"/ai-conversations/"+cid+"/messages",{method:"POST",key:key.current,body});
      setText("");setTurnGroups([]);setTurnFoods([]);
      key.current=crypto.randomUUID();sentSignature.current="";
      messages.refresh();return true;
    },"");
    if(!sent){setText(question);retryReference.current=referenceRecipeId?{question,id:referenceRecipeId}:null;}
    else retryReference.current=null;
    sending.current=false;setPending(null);composer.current?.focus();
  };
  const send=(e:React.FormEvent)=>{e.preventDefault();void sendQuestion(text,retryReference.current?.question===text.trim()?retryReference.current.id:undefined);};
  const toggleMode=()=>{
    const next=!useGemini;setUseGemini(next);
    try{sessionStorage.setItem(modeKey,next?(provider??"algorithm"):"algorithm");}catch{/* private storage may be disabled */}
  };
  const copyText=async(m:Row)=>{
    try{await navigator.clipboard.writeText(m.content);setCopied(m.id);setTimeout(()=>setCopied(v=>v===m.id?"":v),1800);}
    catch{setCopied("");}
  };
  const suggestions=[
    {icon:<ChefHat/>,title:"Hôm nay ăn gì?",detail:"Món ngon phù hợp với căn bếp",prompt:"Hôm nay ăn gì phù hợp với trời lạnh?"},
    {icon:<ShoppingBasket/>,title:"Nấu không cần đi chợ",detail:"Tận dụng thực phẩm sẵn có",prompt:"Gợi ý món đủ nguyên liệu trong kho",goal:"no_purchase"},
    {icon:<Clock/>,title:"Dùng trước khi hết hạn",detail:"Ưu tiên nguyên liệu cần dùng sớm",prompt:"Tìm tất cả nguyên liệu sắp hết hạn và đề xuất món ăn phù hợp để dùng chúng trước khi hết hạn.",goal:"use_soon"},
    {icon:<Sparkles/>,title:"Lập thực đơn",detail:"Chuẩn bị cho những ngày tới",prompt:"Thực đơn tuần này cần mua thêm những nguyên liệu nào?"},
    ...(config.recipeWebEnabled!==false?[{icon:<ChefHat/>,title:"Khám phá trên Internet",detail:"Tìm món mới ngoài kho, kèm nguồn",prompt:"Gợi ý vài công thức mới ngoài kho trên Internet."}]:[]),
    ...(space.role!=="viewer"?[{icon:<ChefHat/>,title:"Tạo công thức mới",detail:"AI tạo bản nháp để bạn kiểm tra và lưu",prompt:"Tạo công thức mới từ nguyên liệu trong kho cho 2 phần."}]:[]),
  ];
  if(reviewRecipe)return <RecipeForm {...p} initialDraft={reviewRecipe.draft}
    onClose={()=>setReviewRecipe(null)}
    onDone={(recipe,apply)=>{
      setSavedDrafts(v=>({...v,[reviewRecipe.messageId]:recipe}));
      p.refresh();
      if(apply)setSchedule({...recipe,servings:Number(recipe.base_servings),dinerIds:reviewRecipe.dinerIds});
      setReviewRecipe(null);
    }}/>;
  if(schedule)return <ScheduleDialog {...p} recipe={schedule}
    initialServings={schedule.servings??servings}
    initialDiners={schedule.dinerIds?.length?[me.id,...schedule.dinerIds]:undefined}
    onClose={()=>setSchedule(null)} onDone={()=>{p.onGo("meals");p.onClose();}}/>;
  return <Modal title="Trợ lý Bếp Nhà" subtitle="Cùng bạn chăm sóc căn bếp mỗi ngày" onClose={p.onClose} wide variant="assistant">
    <div className="assistant-shell">
      <div className="assistant-toolbar">
        <div className="assistant-mode">
          <span className={"assistant-status "+(auto?"online":"")}><i/>{auto?providerName+" tự động":"Thuật toán kho"}</span>
          {available&&<button className="assistant-mode-toggle" type="button" disabled={a.busy} onClick={toggleMode} aria-pressed={auto} aria-label={auto?"Chuyển sang thuật toán kho":"Bật tự động "+providerName}>{auto?"Tắt AI":"Bật AI"}</button>}
        </div>
        <div className="assistant-history">
          <History size={16}/>
          <select aria-label="Cuộc trò chuyện riêng" value={conv} disabled={a.busy||Boolean(deletingConversation)} onChange={e=>chooseConversation(e.target.value)}>
            <option value="">Cuộc trò chuyện mới</option>
            {convs.value?.filter(c=>!deletedConversations.includes(c.id)).map(c=><option key={c.id} value={c.id}>{c.title} · {new Date(c.created_at).toLocaleDateString("vi-VN")}</option>)}
          </select>
          <button className="assistant-new" title="Cuộc trò chuyện mới" aria-label="Cuộc trò chuyện mới" disabled={a.busy||Boolean(deletingConversation)} onClick={()=>chooseConversation("")}><Plus size={18}/><span>Mới</span></button>
          <button type="button" className="assistant-new danger-text" title="Xóa cuộc trò chuyện AI" aria-label="Xóa cuộc trò chuyện AI" style={{minWidth:44,minHeight:44,justifyContent:"center"}} disabled={!conv||a.busy||Boolean(deletingConversation)} onClick={askDeleteConversation}><Trash2 size={18}/></button>
        </div>
      </div>
      <div className="assistant-privacy">
        <ShieldCheck size={15}/>
        <span>Hội thoại riêng từng tài khoản · {providerNote} · Gợi ý cần kiểm tra nguyên liệu thực tế.</span>
      </div>
      {deletingConversation&&<section className="notice stack" aria-label="Xác nhận xóa cuộc trò chuyện AI" style={{margin:"8px 12px",flexShrink:0}}>
        <strong className="break-word">Xóa “{deletingConversation.title || "Cuộc trò chuyện này"}”?</strong>
        <small>Hội thoại riêng này sẽ không còn trong lịch sử AI và không thể tự khôi phục qua ứng dụng. Dữ liệu lịch sử vẫn được lưu trữ trong cơ sở dữ liệu. Kho và công thức đã lưu không thay đổi.</small>
        <div className="button-row">
          <button type="button" className="btn secondary" style={{minHeight:44}} disabled={a.busy} onClick={()=>{setDeletingConversation(null);a.clear();}}>Hủy</button>
          <button type="button" className="btn primary" style={{minHeight:44}} disabled={a.busy} onClick={()=>void deleteConversation()}>Xác nhận xóa hội thoại</button>
        </div>
        {a.error&&<ErrorBox error={a.error}/>}
      </section>}
      <div className="ai-messages assistant-thread" aria-label="Tin nhắn trợ lý" role="log" aria-live="polite" ref={chatScroll}>
        {convs.error&&<ErrorBox error={convs.error}/>}
        {messages.error?<ErrorBox error={messages.error}/>:conv&&messages.loading&&messages.value?.id!==conv&&!pending?<Loading/>:!visible.length&&!pending?(
          <div className="assistant-welcome">
            <div className="assistant-emblem"><ChefHat size={35}/><Sparkles size={18}/></div>
            <span className="assistant-eyebrow">BẾP NHÀ · TRỢ LÝ CỦA BẠN</span>
            <h3>Chào bạn, hôm nay mình ăn gì nhé?</h3>
            <p>Hỏi mình bất cứ điều gì. Mình cũng có thể giúp bạn tìm và lập công thức, kiểm tra kho hoặc lên thực đơn cho cả nhà.</p>
            <div className="assistant-prompts">{suggestions.map(item=><button key={item.title} className="assistant-prompt" onClick={()=>{updateText(item.prompt);if(item.goal)setGoal(item.goal);setRecipeSource(item.title==="Khám phá trên Internet"?"web":"auto");composer.current?.focus();}}><span className="assistant-prompt-icon">{item.icon}</span><span><b>{item.title}</b><small>{item.detail}</small></span><ArrowUp size={15} className="assistant-prompt-arrow"/></button>)}</div>
          </div>
        ):(
          <>{[...visible].reverse().map(m=>{
            const own=m.role==="user", gemini=m.structured_result?.provider==="gemini", local=m.structured_result?.provider==="ollama", guide=m.structured_result?.provider==="guide", web=m.structured_result?.provider==="web"||m.structured_result?.provider==="reference",
              general=m.structured_result?.intent==="general_cooking",recipeWorkflow=m.structured_result?.intent==="recipe_workflow",reference=m.structured_result?.provider==="reference",
              dietary=m.structured_result?.saved_preferences,hasDietary=Boolean(dietary?.excluded?.length||dietary?.liked?.length||dietary?.disliked?.length||m.structured_result?.dietary_groups?.length||m.structured_result?.temporary_food_names?.length||m.structured_result?.dietary_excluded_count||m.structured_result?.dietary_review?.length);
            return <div className={"message-row assistant-message "+(own?"own":"")} key={m.id}>
              {!own&&<div className="assistant-avatar"><Sparkles size={17}/></div>}
              <div className="message-wrap">
                <span className="message-meta">{own?"Bạn":guide?"Hướng dẫn Bếp Nhà":reference?"Công thức từ nguồn đã chọn":recipeWorkflow?(local?"AI cục bộ · công thức mới":m.structured_result?.recipe_drafts?.length?"Công thức mẫu Bếp Nhà · không phải AI":"Chưa có công thức phù hợp"):web?"Nguồn Internet · TheMealDB":general?(local?(m.structured_result?.topic_scope==="general_knowledge"?"AI cục bộ · trò chuyện":"AI cục bộ · kiến thức nấu ăn"):gemini?"Gemini · kiến thức nấu ăn":"Chưa có câu trả lời AI"):m.structured_result?.recipe_requested&&!m.structured_result?.recipe_draft?"Chưa có bản nháp":gemini?"Gemini · gợi ý tham khảo":local?"AI cục bộ · gợi ý tham khảo":m.structured_result?.requested_provider==="ollama"?"Thuật toán kho · không phải AI cục bộ":"Thuật toán kho · không phải Gemini"}</span>
                <div className="bubble">
                  {own?<p>{m.content}</p>:<AssistantText content={m.content}/>}
                  {!own&&(gemini||local)&&!general&&m.structured_result?.expiry_focus&&<small className="assistant-caution">Kiểm tra nguyên liệu và nhãn thực tế.</small>}
                  {!own&&web&&Array.isArray(m.structured_result?.web_recipes)&&m.structured_result.web_recipes.length>0&&<div className="assistant-web-recipes stack" aria-label="Công thức Internet">
                    {m.structured_result.web_recipes.filter((r:Row)=>/^https:\/\/www\.themealdb\.com\/meal\/\d{4,10}$/.test(String(r.source_url))).map((r:Row)=><section className="line-editor stack" key={r.id}>
                      <b>{r.title}</b>
                      <PreferenceFit data={r}/>
                      <small>{[r.area,r.category].filter(Boolean).join(" · ")}</small>
                      <details><summary>Xem nguyên liệu theo nguồn</summary><ul>{(r.ingredients??[]).map((i:Row,index:number)=><li key={index}>{i.name}{i.measure?" — "+i.measure:""}</li>)}</ul></details>
                      {r.instructions&&<details><summary>Cách nấu (nguyên văn)</summary><p style={{whiteSpace:"pre-wrap"}}>{r.instructions}</p></details>}
                      <a className="link" href={r.source_url} target="_blank" rel="noopener noreferrer">Mở công thức gốc tại TheMealDB ↗</a>
                      {space.role!=="viewer"&&<button type="button" className="btn secondary" disabled={a.busy} onClick={()=>void sendQuestion("Soạn công thức cho món "+r.title,String(r.id))}>Soạn công thức này</button>}
                    </section>)}
                  </div>}
                  {!own&&((m.structured_result?.recipe_drafts??(m.structured_result?.recipe_draft?[m.structured_result.recipe_draft]:[])) as Row[]).map((draft:Row,index:number)=>{
                    const draftKey=m.structured_result?.recipe_drafts?m.id+":"+index:m.id;
                    return <section className="line-editor stack" aria-label="Bản nháp công thức AI" key={draftKey}>
                    <b>{draft.name}</b>
                    <small>{draft.source==="web"?"Khẩu phần, thời gian: cần kiểm tra":draft.base_servings+" phần · "+draft.cook_minutes+" phút"}{draft.source==="sample"?" · công thức mẫu":""}</small>
                    <ul>{(draft.ingredients??[]).map((i:Row,j:number)=><li key={j}>{i.raw??(i.food_name+": "+number(i.quantity_base)+" "+i.unit_symbol)}{i.optional?" (tùy chọn)":""}{i.warning&&<small> · {i.warning}</small>}</li>)}</ul>
                    <details><summary>Xem cách làm</summary><ol>{(draft.steps??[]).map((step:string,j:number)=><li key={j}>{step}</li>)}</ol></details>
                    {draft.source_url&&<a className="link" href={draft.source_url} target="_blank" rel="noopener noreferrer">Mở công thức nguồn ↗</a>}
                    <small className="muted">{savedDrafts[draftKey]?"Đã lưu công thức trong thư viện.":"Bản nháp chưa lưu. Kiểm tra thành phần và lượng trước khi nấu."}</small>
                    {space.role!=="viewer"&&(savedDrafts[draftKey]
                      ?<button className="btn secondary" disabled={a.busy} onClick={()=>setSchedule({...savedDrafts[draftKey],servings:Number(savedDrafts[draftKey].base_servings),dinerIds:m.structured_result.diner_ids})}>Lên món từ công thức đã lưu</button>
                      :<button className="btn primary" disabled={a.busy} onClick={()=>setReviewRecipe({messageId:draftKey,draft,dinerIds:m.structured_result.diner_ids})}>Kiểm tra và lưu công thức</button>)}
                  </section>})}
                  {!own&&(hasDietary||m.structured_result?.snapshot_date)&&<details className="assistant-check-details" open={m.structured_result?.expiry_focus?true:undefined}>
                    <summary>Chi tiết kiểm tra{hasDietary?" · khẩu vị":""}{m.structured_result?.snapshot_date?" · kho":""}</summary>
                    {hasDietary&&<DietaryResult data={m.structured_result}/>}
                    {m.structured_result?.snapshot_date&&<AssistantStockFacts data={m.structured_result}/>}
                  </details>}
                  {!own&&space.role!=="viewer"&&m.structured_result?.ranked?.length>0&&<div className="assistant-recipes">
                    <small>Công thức đã kiểm tra theo kho (chọn để lên món):</small>
                    <div className="pills">{m.structured_result.ranked.slice(0,3).map((r:Row)=><button className="chip" key={r.id} disabled={a.busy} onClick={()=>setSchedule({...r,servings:m.structured_result.servings,dinerIds:m.structured_result.diner_ids})}><Plus size={14}/> Lên món {r.name}</button>)}</div>
                  </div>}
                </div>
                {!own&&<button className="assistant-copy" aria-label="Sao chép câu trả lời" onClick={()=>void copyText(m)}>{copied===m.id?<Check size={14}/>:<Copy size={14}/>} {copied===m.id?"Đã sao chép":"Sao chép"}</button>}
              </div>
            </div>;
          })}</>
        )}
        {pending&&!answeredPending&&<>{!storedPending&&<div className="message-row assistant-message own"><div className="message-wrap"><span className="message-meta">Bạn</span><div className="bubble"><p>{pending}</p></div></div></div>}
          <div className="assistant-typing" role="status"><div className="assistant-avatar"><Sparkles size={17}/></div><span className="assistant-dots"><i/><i/><i/></span><span>{auto?providerName+" đang suy nghĩ…":"Đang kiểm tra kho…"}</span></div></>}
      </div>
      <div className="assistant-compose">
        <div className="assistant-context">
          <label className="assistant-source"><span className="assistant-source-label">Nguồn:</span><select aria-label="Nguồn gợi ý" value={recipeSource} disabled={a.busy} onChange={e=>setRecipeSource(e.target.value as "auto"|"pantry"|"web")}><option value="auto">Tự động</option><option value="pantry">Theo kho</option><option value="web" disabled={config.recipeWebEnabled===false}>Internet</option></select></label>
          <button type="button" className={"assistant-filter "+(filtersOpen?"active":"")} aria-expanded={filtersOpen} aria-controls="assistant-filters" onClick={()=>setFiltersOpen(v=>!v)} disabled={a.busy}><SlidersHorizontal size={16}/> Điều kiện nấu <ChevronDown size={15}/></button>
          <span className="assistant-context-summary">{servings} phần {maxMinutes?"· "+maxMinutes+" phút":""}{turnGroups.length+turnFoods.length>0?" · "+(turnGroups.length+turnFoods.length)+" điều kiện kiêng":""}</span>
        </div>
        {recipeSource==="web"&&<small className="assistant-web-note">Tìm công thức Internet theo từ khóa món ăn, không gửi kho hoặc thông tin tài khoản. Chưa kiểm tra lượng tồn.</small>}
        {filtersOpen&&<div className="assistant-filters" id="assistant-filters">
          <div className="assistant-filter-grid">
            <Field label="Mục tiêu của bạn"><select value={goal} onChange={e=>setGoal(e.target.value)}>{goals.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Số phần"><input min="1" max="100" type="number" value={servings} onChange={e=>{const n=Number(e.target.value);if(n>0&&n<=100)setServings(n);}}/></Field>
            <Field label="Thời gian tối đa (phút)"><input type="number" min="1" max="1200" placeholder="Không giới hạn" value={maxMinutes} onChange={e=>setMaxMinutes(e.target.value)}/></Field>
          </div>
          {space.kind==="household"&&diners.value&&<details><summary>Người cùng ăn (khẩu vị đã lưu)</summary>{diners.value.filter(m=>m.user_id!==me.id).map(m=><label className="check-label" key={m.user_id}><input type="checkbox" checked={memberIds.includes(m.user_id)} onChange={e=>setMemberIds(v=>e.target.checked?[...v,m.user_id]:v.filter(id=>id!==m.user_id))}/>{m.display_name}</label>)}</details>}
          <DietaryPicker value={turnGroups} onChange={setTurnGroups} title="Điều kiện kiêng của lượt hỏi này" hint="Điều kiện nhận diện từ câu hỏi; kiểm tra hoặc sửa trước khi gửi. Không lưu vào hồ sơ."/>
          {turnFoods.length>0&&<div className="pills">{turnFoods.map(id=><button type="button" className="chip on" key={id} onClick={()=>setTurnFoods(v=>v.filter(x=>x!==id))}>Tránh {dietCatalog.value?.foods?.find((f:Row)=>f.id===id)?.name??"nguyên liệu"} ×</button>)}</div>}
        </div>}
        <form className="assistant-input" onSubmit={send}>
          <textarea ref={composer} aria-label="Hỏi trợ lý" rows={2} placeholder="Hỏi Bếp Nhà bất cứ điều gì…" value={text} maxLength={2000} readOnly={a.busy} onChange={e=>updateText(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(text.trim()&&!a.busy)e.currentTarget.form?.requestSubmit();}}}/>
          <button className="assistant-send" disabled={a.busy||Boolean(deletingConversation)||!text.trim()} aria-label="Gửi câu hỏi"><ArrowUp size={23}/></button>
        </form>
        {!deletingConversation&&<Result error={a.error} success={a.success}/>}
        <p className="assistant-footer">Enter để gửi · Shift+Enter xuống dòng <span>•</span> Gợi ý không tự thay đổi kho.</p>
      </div>
    </div>
  </Modal>;
}

/** Verified stock facts are separate from free-form provider output so a
 * model error or response length cannot hide/corrupt the actual expiry list. */
function AssistantStockFacts({data}:{data:Row}) {
  const rows:Row[]=Array.isArray(data.expiring_lots)?data.expiring_lots:[];
  const label:Record<string,string>={
    actual_due_soon:"Hạn trên nhãn sắp tới",
    actual_expired:"ĐÃ quá hạn trên nhãn · không đề xuất dùng",
    reference_soon:"Gần mốc tham khảo",
    reference_past:"Qua mốc tham khảo · cần kiểm tra",
  };
  return (
    <details open={Boolean(data.expiry_focus)} style={{marginTop:12}}>
      <summary style={{cursor:"pointer",fontWeight:600}}>
        Kho đã kiểm tra: {rows.length} nhóm lô gần/qua hạn hoặc mốc
      </summary>
      <small>Ngày {data.snapshot_date}, cửa sổ {data.expiry_window_days} ngày. Hạn trên nhãn được ưu tiên; mốc tham khảo không phải hạn chính xác.</small>
      {rows.length===0?<p>Không có lô đã biết ngày trong cửa sổ này.</p>:(
        <ul style={{paddingLeft:20,margin:"8px 0"}}>
          {rows.map((l,i)=><li key={i} style={{marginBottom:6}}>
            <b>{l.food_name}</b>: {l.is_estimated?"~":""}{number(l.quantity)} {l.unit_symbol}
            {" · "}{label[l.status]??l.status}
            {" · "}{l.actual_expiry_on??l.reference_use_by_on??"Chưa rõ"}
            {l.is_estimated?" (ước tính)":""}
          </li>)}
        </ul>
      )}
      <small>{Number(data.expiry_summary?.unknown_date??0)} nhóm lô chưa rõ ngày, chưa thể kết luận an toàn.</small>
    </details>
  );
}
