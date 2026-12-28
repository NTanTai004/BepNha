import {DietaryPicker,DietaryResult,type DietaryGroup} from "./dietary";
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
} from "lucide-react";
import type { PageProps } from "./main";
import { ScheduleDialog } from "./meals";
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
    [viewShare, setViewShare] = useState<Row | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const intervalRef = useRef<string | null>(null);
  const requestSeq = useRef(0);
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
      const d = await api(path + "/chat/messages");
      if (seq !== requestSeq.current) return;
      const changed = intervalRef.current !== d.joined_at;
      intervalRef.current = d.joined_at;
      if (changed) {
        setReply(null);
        setViewShare(null);
        setHasMore(d.messages.length >= 50);
      }
      setMessages((prev) => {
        const merged = new Map((changed ? [] : prev).map((m) => [m.id, m]));
        for (const m of d.messages) merged.set(m.id, m);
        return [...merged.values()].sort(
          (x, y) =>
            x.sent_at.localeCompare(y.sent_at) || x.id.localeCompare(y.id),
        );
      });
      setPins(d.pins);
      setUnread(Number(d.unread));
      setError("");
      if (d.messages.length < 50) setHasMore(false);
    } catch (e: any) {
      if (seq !== requestSeq.current) return;
      intervalRef.current = null;
      setReply(null);
      setViewShare(null);
      setMessages([]);
      setPins([]);
      setError(e.message);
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
    socket.on("connect", () => socket.emit("chat:subscribe", space.id));
    socket.on("chat:refresh", () => {
      if (active) void request();
    });
    socket.on("chat:access-revoked", () => {
      requestSeq.current++;
      intervalRef.current = null;
      setReply(null);
      setViewShare(null);
      setMessages([]);
      setPins([]);
      setError("Bạn không còn quyền truy cập nhóm chat.");
      p.refresh();
    });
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
      const d = await api(
        path +
          "/chat/messages?before_time=" +
          encodeURIComponent(first.sent_at) +
          "&before_id=" +
          first.id,
      );
      if (d.joined_at !== intervalRef.current) {
        await request();
        return;
      }
      setMessages((prev) => [
        ...d.messages
          .reverse()
          .filter((m: Row) => !prev.some((x) => x.id === m.id)),
        ...prev,
      ]);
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
                        {m.reply_to_id && (
                          <div className="quoted">
                            Trả lời:{" "}
                            {quoted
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
                      </div>
                      {writable && (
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
      <Result error={a.error} success={a.success} />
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
export function AIChat(p: PageProps & { onClose: () => void }) {
  const { api, space, me, config } = p;
  const path = `/spaces/${space.id}`;
  const convs = useResource<Row[]>(
    () => api(path + "/ai-conversations"),
    [path],
  );
  const [conv, setConv] = useState(""),
    [text, setText] = useState(""),
    [goal, setGoal] = useState(me.preferences?.goal ?? "use_soon"),
    [servings, setServings] = useState(2),
    [allow, setAllow] = useState(false),
    [turnGroups,setTurnGroups]=useState<DietaryGroup[]>([]),
    [turnFoods,setTurnFoods]=useState<string[]>([]),
    [memberIds,setMemberIds]=useState<string[]>([]),
    [maxMinutes, setMaxMinutes] = useState(
      String(me.preferences?.max_cook_minutes ?? ""),
    ),
    [schedule, setSchedule] = useState<Row | null>(null);
  const dietCatalog=useResource<Row>(()=>api(path+"/catalog"),[path]);
  const diners=useResource<Row[]>(()=>api(path+"/members"),[path]);
  const a = useAction();
  const key = useRef(crypto.randomUUID());
  // A retry of the same turn is idempotent; editing any input makes a new turn.
  const sentSignature = useRef("");
  const messages = useResource<Row[]>(
    () =>
      conv
        ? api(path + "/ai-conversations/" + conv + "/messages")
        : Promise.resolve([]),
    [path, conv],
  );
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(()=>{if(dietCatalog.value&&text) setTurnFoods(parseExactFoodRestrictions(text,dietCatalog.value.foods??[]));},[dietCatalog.value]);
  useEffect(() => {
    if (!conv && convs.value?.length) setConv(convs.value[0].id);
  }, [convs.value]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.value?.length]);
  const create = async () => {
    const r = await api(path + "/ai-conversations", {
      method: "POST",
      body: { title: "Trợ lý Bếp Nhà" },
    });
    setConv(r.id);
    convs.refresh();
    return r.id;
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const consent = Boolean(config.geminiEnabled && allow);
    // Explicit checkbox applies to only this submission, not all future turns.
    setAllow(false);
    await a.run(async () => {
      const cid = conv || (await create());
      const body = {
        content: text.trim(),
        goal,
        servings,
        maxMinutes: maxMinutes ? Number(maxMinutes) : undefined,
        allow_provider: consent,
        synthetic_data: consent,
        dietaryGroups:turnGroups,memberIds,
        ...(dietCatalog.value?{temporaryFoodIds:turnFoods}:{}),
      };
      const signature = JSON.stringify([cid,body]);
      if (sentSignature.current!==signature) key.current=crypto.randomUUID();
      sentSignature.current=signature;
      await api(path + "/ai-conversations/" + cid + "/messages", {
        method: "POST",
        key: key.current,
        body,
      });
      setText("");
      setTurnGroups([]);
      setTurnFoods([]);
      key.current = crypto.randomUUID();
      sentSignature.current="";
      messages.refresh();
    }, "Đã nhận câu trả lời.");
  };
  if (schedule)
    return (
      <ScheduleDialog
        {...p}
        recipe={schedule}
        initialServings={schedule.servings ?? servings}
        initialDiners={schedule.dinerIds?.length?[me.id,...schedule.dinerIds]:undefined}
        onClose={() => setSchedule(null)}
        onDone={() => {
          p.onGo("meals");
          p.onClose();
        }}
      />
    );
  return (
    <Modal
      title="Trợ lý Bếp Nhà"
      subtitle="Cuộc trò chuyện riêng tư, không tự động chia sẻ vào nhóm gia đình."
      onClose={p.onClose}
      wide
    >
      <div className="stack ai-chat">
        <div className="notice">
          <Sparkles size={20} />
          <div>
            <b>
              {config.geminiEnabled
                ? "AI Gemini · thử nghiệm sinh văn bản"
                : "Trợ lý dựa trên thuật toán kho"}
            </b>
            <p>
              {config.geminiEnabled
                ? "Hỏi tự do về nguyên liệu, hạn dùng, món ăn, thực đơn và mua sắm. Gemini trả lời trực tiếp dựa trên kho đã kiểm tra. Chỉ bật cho kiểm thử học tập/phát triển 18+, dùng kho và câu hỏi giả lập không chứa dữ liệu cá nhân."
                : "Gemini chưa được bật cho môi trường kiểm thử. Trợ lý vẫn trả kết quả xếp hạng, hạn dùng và đủ/thiếu từ dữ liệu kho, nhưng đây không phải mô hình hội thoại sinh văn bản tự do."}
            </p>
          </div>
        </div>
        <div className="row">
          <select
            aria-label="Cuộc trò chuyện riêng"
            value={conv}
            onChange={(e) => setConv(e.target.value)}
          >
            <option value="">Cuộc trò chuyện mới</option>
            {convs.value?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} · {new Date(c.created_at).toLocaleDateString("vi-VN")}
              </option>
            ))}
          </select>
          <button
            className="btn small secondary"
            disabled={a.busy}
            onClick={() => void a.run(create)}
          >
            <Plus size={17} /> Mới
          </button>
        </div>
        <div className="form-grid">
          <Field label="Mục tiêu của bạn">
            <select value={goal} onChange={(e) => setGoal(e.target.value)}>
              {goals.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Số phần">
            <input
              min="1"
              max="100"
              type="number"
              value={servings}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n > 0 && n <= 100) setServings(n);
              }}
            />
          </Field>
        </div>
        <Field label="Thời gian tối đa (phút)">
          <input
            type="number"
            min="1"
            max="1200"
            placeholder="Không giới hạn"
            value={maxMinutes}
            onChange={(e) => setMaxMinutes(e.target.value)}
          />
        </Field>
        {space.kind==="household"&&diners.value&&<details><summary>Người cùng ăn (khẩu vị đã lưu)</summary>
          {diners.value.filter(m=>m.user_id!==me.id).map(m=><label className="check-label" key={m.user_id}><input type="checkbox" checked={memberIds.includes(m.user_id)} onChange={e=>setMemberIds(v=>e.target.checked?[...v,m.user_id]:v.filter(id=>id!==m.user_id))}/>{m.display_name}</label>)}
        </details>}
        <DietaryPicker value={turnGroups} onChange={setTurnGroups} title="Điều kiện kiêng của lượt hỏi này" hint="Các điều kiện nhận diện từ câu hỏi được hiển thị ở đây; kiểm tra hoặc sửa trước khi gửi. Không lưu vào hồ sơ."/>
        {turnFoods.length>0&&<div className="pills">{turnFoods.map(id=><button type="button" className="chip on" key={id} onClick={()=>setTurnFoods(v=>v.filter(x=>x!==id))}>Tránh {dietCatalog.value?.foods?.find((f:Row)=>f.id===id)?.name??"nguyên liệu"} ×</button>)}</div>}
        {config.geminiEnabled && (
          <label className="check-label">
            <input
              type="checkbox"
              checked={allow}
              disabled={a.busy}
              onChange={(e) => setAllow(e.target.checked)}
            />{" "}
            Tôi đủ 18 tuổi, đang kiểm thử phát triển và xác nhận câu hỏi, kho
            cùng sở thích dùng thử đều là dữ liệu giả lập/phi cá nhân.
            Cho phép gửi câu hỏi này, ngữ cảnh kho tối thiểu và tối đa 4 lượt
            đã đồng ý trước trong cuộc trò chuyện riêng đến Gemini. Không gửi
            chat nhóm, thông tin tài khoản hay API key. Gói miễn phí có thể dùng
            dữ liệu để cải thiện dịch vụ. Đồng ý chỉ cho lần gửi này.
          </label>
        )}
        <div className="ai-messages" aria-label="Tin nhắn trợ lý">
          {messages.loading ? (
            <Loading />
          ) : messages.error ? (
            <ErrorBox error={messages.error} />
          ) : !messages.value?.length ? (
            <div className="bubble assistant-intro">
              <b>Chào bạn, hôm nay mình ăn gì nhé?</b>
              <p>Hỏi bất kỳ câu hỏi nào về căn bếp và thực phẩm đang có.</p>
              <div className="pills">
                <button
                  className="chip"
                  onClick={() => {
                    setGoal("no_purchase");
                    setText("Gợi ý món đủ nguyên liệu trong kho");setTurnGroups([]);setTurnFoods([]);
                  }}
                >
                  Nấu gì không cần mua thêm?
                </button>
                <button
                  className="chip"
                  onClick={() => {
                    setGoal("use_soon");
                    setText("Tìm tất cả nguyên liệu sắp hết hạn và đề xuất món ăn phù hợp để dùng chúng trước khi hết hạn.");setTurnGroups([]);setTurnFoods([]);
                  }}
                >
                  Sắp hết hạn, nấu gì?
                </button>
                <button className="chip" onClick={()=>{setText("Thực đơn tuần này cần mua thêm những nguyên liệu nào?");setTurnGroups([]);setTurnFoods([])}}>
                  Còn thiếu gì cho thực đơn?
                </button>
              </div>
            </div>
          ) : (
            [...messages.value].reverse().map((m) => (
              <div
                className={"message-row " + (m.role === "user" ? "own" : "")}
                key={m.id}
              >
                <div className="message-wrap">
                  <span className="message-meta">
                    {m.role === "user"
                      ? "Bạn"
                      : m.structured_result?.provider === "gemini"
                        ? "Gemini · gợi ý tham khảo"
                        : "Thuật toán kho · không phải Gemini"}
                  </span>
                  <div className="bubble">
                    <p style={{ whiteSpace: "pre-wrap",overflowWrap:"anywhere" }}>{m.content}</p>
                    {m.role==="assistant" && m.structured_result?.provider==="gemini" && (
                      <small>Gemini có thể trả lời sai; kiểm tra số liệu và nhãn thực tế. Gợi ý chưa thay đổi dữ liệu kho.</small>
                    )}
                    {m.role==="assistant" && m.structured_result && <DietaryResult data={m.structured_result}/>}
                    {m.role==="assistant" && m.structured_result?.snapshot_date && (
                      <AssistantStockFacts data={m.structured_result}/>
                    )}
                    {m.role === "assistant" &&
                      space.role !== "viewer" &&
                      m.structured_result?.ranked?.length > 0 && (
                        <div style={{marginTop:10}}>
                          <small>Công thức đã kiểm tra theo kho (chọn để lên món):</small>
                          <div className="pills" style={{ marginTop: 5 }}>
                          {m.structured_result.ranked
                            .slice(0, 3)
                            .map((r: Row) => (
                              <button
                                className="chip"
                                key={r.id}
                                onClick={() =>
                                  setSchedule({
                                    ...r,
                                    servings: m.structured_result.servings,
                                    dinerIds:m.structured_result.diner_ids,
                                  })
                                }
                              >
                                + Lên món {r.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                </div>
              </div>
            ))
          )}
          <div ref={bottom} />
        </div>
        <form onSubmit={send} className="row">
          <textarea
            aria-label="Hỏi trợ lý"
            rows={2}
            style={{flex:1,resize:"vertical",minWidth:0}}
            placeholder="Ví dụ: các nguyên liệu nào sắp hết hạn? Nấu món gì?"
            value={text}
            maxLength={2000}
            onChange={(e) => {
              setText(e.target.value);
              setTurnGroups(parseDietaryRestrictions(e.target.value));
              setTurnFoods(parseExactFoodRestrictions(e.target.value,dietCatalog.value?.foods??[]));
              const intent = parseChatIntent(e.target.value);
              if (intent.goal) setGoal(intent.goal);
              if (intent.servings) setServings(intent.servings);
              if (intent.maxMinutes) setMaxMinutes(String(intent.maxMinutes));
            }}
          />
          <button
            className="btn primary"
            disabled={a.busy || !text.trim()}
            aria-label="Gửi câu hỏi"
          >
            <Send size={20} />
          </button>
        </form>
        <Result error={a.error} success={a.success} />
      </div>
    </Modal>
  );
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
