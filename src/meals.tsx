import { useState, useRef, useEffect } from "react";
import {
  ChefHat,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  Users,
  Check,
  ShoppingBag,
  Sparkles,
  Trash2,
  Pencil,
  Info,
  CheckCircle2,
} from "lucide-react";
import type { PageProps } from "./main";
import {
  today,
  plusDays,
  dayLabel,
  number,
  money,
  goals,
  slotNames,
  type Row,
} from "./api";
import {
  Cover,
  SectionTitle,
  Loading,
  ErrorBox,
  Empty,
  Field,
  Modal,
  Result,
  useAction,
  useResource,
} from "./ui";
import {
  LineEditor,
  blankLine,
  serializeLine,
  type Line,
  type Catalog,
} from "./pantry";
const availability: Record<string, [string, string]> = {
  covered: ["Đủ theo kho", "green"],
  estimated: ["Cần kiểm tra lượng", "warning"],
  shortage: ["Thiếu nguyên liệu", "danger"],
};
export function Recipes(p: PageProps) {
  const { api, space, me } = p;
  const path = `/spaces/${space.id}`;
  const [goal, setGoal] = useState(me.preferences?.goal ?? "use_soon"),
    [servings, setServings] = useState(2),
    [minutes, setMinutes] = useState(
      String(me.preferences?.max_cook_minutes ?? ""),
    ),
    [memberIds, setMemberIds] = useState<string[]>([]),
    [details, setDetails] = useState<Row | null>(null),
    [schedule, setSchedule] = useState<Row | null>(null),
    [custom, setCustom] = useState(false);
  const result = useResource(
    () =>
      api(path + "/recommendations", {
        method: "POST",
        body: {
          goal,
          servings,
          maxMinutes: minutes ? Number(minutes) : undefined,
          memberIds,
        },
      }),
    [path, api, goal, servings, minutes, memberIds.join(",")],
  );
  const members = useResource<Row[]>(() => api(path + "/members"), [path, api]);
  const recipeCards = (recipes: Row[]) =>
    recipes.map((r) => (
      <article className="card recipe-card" key={r.id}>
        <Cover name={r.name} />
        <div className="recipe-body">
          <div className="row between">
            <span className={"pill " + availability[r.availability][1]}>
              {availability[r.availability][0]}
            </span>
            <span className="muted">{r.score}% phù hợp</span>
          </div>
          <h3>{r.name}</h3>
          <div className="row muted">
            <Clock size={16} /> {r.cook_minutes ?? "—"} phút <Users size={16} />{" "}
            {servings} phần
          </div>
          <div className="meter">
            <span style={{ width: r.score + "%" }} />
          </div>
          {goal === "budget" && (
            <p className="muted">
              {r.priceKnown
                ? "Giá vốn nguyên liệu bắt buộc: " + money(r.estimatedCostVnd)
                : "Chưa đủ dữ liệu giá vốn"}
            </p>
          )}
          <div className="recipe-shortage">
            {r.ingredients
              .filter(
                (i: Row) => !i.optional && (i.shortage > 0 || i.estimated),
              )
              .slice(0, 3)
              .map((i: Row) => (
                <small key={i.food_id}>
                  {i.food_name}:{" "}
                  {i.shortage > 0
                    ? `thiếu ${number(i.shortage)} ${i.unit_symbol}`
                    : "kiểm tra lượng ước tính"}
                </small>
              ))}
          </div>
          <div className="button-row">
            <button className="btn secondary" onClick={() => setDetails(r)}>
              Xem công thức
            </button>
            {space.role !== "viewer" && (
              <button className="btn primary" onClick={() => setSchedule(r)}>
                <CalendarDays size={17} /> Lên món
              </button>
            )}
          </div>
        </div>
      </article>
    ));
  return (
    <>
      <section className="card recommendation-filter">
        <div className="row between">
          <div>
            <span className="eyebrow">Gợi ý từ kho thực phẩm</span>
            <h2>Hôm nay bạn ưu tiên điều gì?</h2>
          </div>
          <span className="pill green">
            <Sparkles size={16} /> Xếp hạng thông minh
          </span>
        </div>
        <div className="pills">
          {goals.map(([k, label]) => (
            <button
              key={k}
              className={"chip " + (goal === k ? "on" : "")}
              onClick={() => setGoal(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Số phần ăn">
            <input
              type="number"
              min="1"
              max="100"
              value={servings}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n > 0 && n <= 100) setServings(n);
              }}
            />
          </Field>
          <Field label="Thời gian tối đa (phút)">
            <input
              type="number"
              placeholder="Không giới hạn"
              min="1"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </Field>
        </div>
        {space.kind === "household" && members.value && (
          <details>
            <summary>Ai sẽ dùng bữa? (theo sở thích cá nhân)</summary>
            <div className="pills">
              {members.value
                .filter((m) => m.user_id !== me.id)
                .map((m) => (
                  <label className="check-label" key={m.user_id}>
                    <input
                      type="checkbox"
                      checked={memberIds.includes(m.user_id)}
                      onChange={(e) =>
                        setMemberIds((arr) =>
                          e.target.checked
                            ? [...arr, m.user_id]
                            : arr.filter((x) => x !== m.user_id),
                        )
                      }
                    />
                    {m.display_name}
                  </label>
                ))}
            </div>
          </details>
        )}
        <p className="muted">
          Loại món có nguyên liệu tránh/dị ứng đã khai báo. Lượng ước tính và
          mốc tham khảo không phải chứng nhận an toàn.
        </p>
      </section>
      {result.loading ? (
        <Loading />
      ) : result.error ? (
        <ErrorBox error={result.error} />
      ) : (
        result.value && (
          <>
            {result.value.priceNotice && (
              <div className="notice">
                <Info size={18} />
                {result.value.priceNotice}
              </div>
            )}
            <SectionTitle
              title={
                goal === "no_purchase"
                  ? "Món đủ nguyên liệu theo kho"
                  : "Món ngon dành cho bạn"
              }
              action={
                space.role !== "viewer" ? (
                  <button
                    className="btn secondary"
                    onClick={() => setCustom(true)}
                  >
                    <Plus size={18} /> Công thức riêng
                  </button>
                ) : undefined
              }
            />
            {result.value.ranked.length ? (
              <div className="recipe-grid">
                {recipeCards(result.value.ranked)}
              </div>
            ) : (
              <div className="card">
                <Empty
                  title="Chưa có món đáp ứng mục tiêu"
                  description="Thử đổi số phần, mục tiêu hoặc kiểm tra tủ thực phẩm."
                />
              </div>
            )}
            {result.value.nearMatches.length > 0 && (
              <>
                <SectionTitle
                  title="Món gần phù hợp"
                  description="Chưa đủ hoặc cần kiểm tra lượng ước tính; không thuộc nhóm nấu ngay."
                />
                <div className="recipe-grid">
                  {recipeCards(result.value.nearMatches)}
                </div>
              </>
            )}
          </>
        )
      )}
      {details && (
        <RecipeDetails
          {...p}
          recipe={details}
          onClose={() => setDetails(null)}
        />
      )}
      {schedule && (
        <ScheduleDialog
          {...p}
          recipe={schedule}
          initialServings={servings}
          initialDiners={memberIds.length ? [me.id, ...memberIds] : undefined}
          onClose={() => setSchedule(null)}
        />
      )}
      {custom && (
        <RecipeForm
          {...p}
          initialGoal={goal}
          initialServings={servings}
          selectedMembers={memberIds}
          onClose={() => setCustom(false)}
          onDone={() => {
            result.refresh();
            setCustom(false);
          }}
        />
      )}
    </>
  );
}
function RecipeDetails({
  api,
  space,
  recipe,
  onClose,
}: {
  api: PageProps["api"];
  space: Row;
  recipe: Row;
  onClose: () => void;
}) {
  const detail = useResource(
    () => api(`/spaces/${space.id}/recipes/${recipe.id}`),
    [space.id, recipe.id, api],
  );
  return (
    <Modal title={recipe.name} onClose={onClose} wide>
      <Cover name={recipe.name} className="detail-cover" />
      {detail.loading ? (
        <Loading />
      ) : !detail.value ? (
        <ErrorBox error={detail.error} />
      ) : (
        <>
          <div className="row muted">
            <Users size={17} /> {detail.value.recipe.base_servings} phần công
            thức gốc <Clock size={17} /> {detail.value.recipe.cook_minutes} phút
          </div>
          <h3>
            Nguyên liệu {recipe.servings ? `(${recipe.servings} phần)` : "gốc"}
          </h3>
          {detail.value.ingredients.map((i: Row) => {
            const adjusted = recipe.ingredients?.find(
              (r: Row) => r.food_id === i.food_id,
            );
            return (
              <div className="row between simple-row" key={i.food_id}>
                <span>
                  {i.food_name}
                  {i.optional ? " (tùy chọn)" : ""}
                </span>
                <b>
                  {number(adjusted?.required ?? i.quantity_base)}{" "}
                  {i.unit_symbol}
                </b>
              </div>
            );
          })}
          <h3>Cách thực hiện</h3>
          <ol className="steps">
            {detail.value.steps.map((s: Row) => (
              <li key={s.step_no}>{s.instruction}</li>
            ))}
          </ol>
          <div className="notice">
            <Info size={19} /> Kiểm tra kỹ nhãn, dị ứng và tình trạng nguyên
            liệu. Không coi công thức hoặc thời gian bảo quản là xác nhận an
            toàn.
          </div>
        </>
      )}
    </Modal>
  );
}
function RecipeForm(
  p: PageProps & {
    onClose: () => void;
    onDone: () => void;
    initialGoal?: string;
    initialServings?: number;
    selectedMembers?: string[];
  },
) {
  const path = `/spaces/${p.space.id}`;
  const cat = useResource<Catalog>(() => p.api(path + "/catalog"), [path]);
  const [name, setName] = useState(""),
    [servings, setServings] = useState(String(p.initialServings ?? 2)),
    [minutes, setMinutes] = useState("20"),
    [visibility, setVisibility] = useState("space"),
    [ings, setIngs] = useState([
      { food_id: "", quantity_base: "", optional: false },
    ]),
    [steps, setSteps] = useState(""),
    [prompt, setPrompt] = useState(""),
    [consent, setConsent] = useState(false),
    [source, setSource] = useState("user"),
    [draftNotice, setDraftNotice] = useState("");
  const proposal = useAction();
  const a = useAction(p.onDone);
  const c = cat.value;
  return (
    <Modal title="Tạo công thức của bạn" onClose={p.onClose} wide>
      {!c ? (
        <Loading />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(() =>
              p.api(path + "/recipes", {
                method: "POST",
                body: {
                  name,
                  base_servings: Number(servings),
                  cook_minutes: Number(minutes),
                  visibility,
                  source,
                  ingredients: ings.map((i) => ({
                    ...i,
                    quantity_base: Number(i.quantity_base),
                  })),
                  steps: steps
                    .split("\n")
                    .map((s) => s.trim())
                    .filter(Boolean),
                },
              }),
            );
          }}
        >
          {p.config.geminiEnabled && (
            <section className="line-editor">
              <b>
                <Sparkles size={17} /> Bản nháp công thức từ AI
              </b>
              <p className="muted">
                Dữ liệu gửi đi: câu hỏi, tên/đơn vị thực phẩm và lượng chắc chắn
                cần thiết. Không gửi tin nhắn nhóm. Kết quả chưa lưu, phải kiểm
                tra định lượng và các bước.
              </p>
              <Field label="Bạn muốn nấu món gì?">
                <textarea
                  rows={2}
                  maxLength={600}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Món rau củ đơn giản cho bữa tối"
                />
              </Field>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />{" "}
                Tôi đồng ý gửi thông tin tối thiểu cho nhà cung cấp AI.
              </label>
              <button
                type="button"
                className="btn secondary"
                disabled={
                  proposal.busy ||
                  !consent ||
                  !prompt.trim() ||
                  Number(servings) <= 0
                }
                onClick={() =>
                  void proposal.run(async () => {
                    const d = await p.api(path + "/recipe-draft", {
                      method: "POST",
                      body: {
                        prompt,
                        goal:
                          p.initialGoal ?? p.me.preferences?.goal ?? "use_soon",
                        servings: Number(servings),
                        memberIds: p.selectedMembers ?? [],
                        allow_provider: true,
                      },
                    });
                    setName(d.name);
                    setServings(String(d.base_servings));
                    setMinutes(String(d.cook_minutes));
                    setIngs(
                      d.ingredients.map((i: Row) => ({
                        food_id: i.food_id,
                        quantity_base: String(i.quantity_base),
                        optional: i.optional,
                      })),
                    );
                    setSteps(d.steps.join("\n"));
                    setSource("ai");
                    setDraftNotice(d.notice);
                  }, "Đã tạo bản nháp để xem lại. Chưa ghi vào kho hay công thức.")
                }
              >
                <Sparkles size={17} /> Tạo bản nháp AI
              </button>
              <Result error={proposal.error} success={proposal.success} />
              {draftNotice && (
                <div className="notice">
                  <Info size={18} />
                  {draftNotice}
                </div>
              )}
            </section>
          )}
          <Field label="Tên món">
            <input
              required
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="form-grid">
            <Field label="Khẩu phần gốc">
              <input
                type="number"
                min="1"
                step="0.1"
                required
                value={servings}
                onChange={(e) => setServings(e.target.value)}
              />
            </Field>
            <Field label="Thời gian (phút)">
              <input
                required
                type="number"
                min="1"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Chia sẻ công thức">
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="space">Cùng kho</option>
              <option value="private">Riêng tư</option>
            </select>
          </Field>
          {ings.map((i, j) => (
            <div className="line-editor" key={j}>
              <Field label="Thực phẩm">
                <select
                  required
                  value={i.food_id}
                  onChange={(e) =>
                    setIngs((a) =>
                      a.map((v, k) =>
                        k === j ? { ...v, food_id: e.target.value } : v,
                      ),
                    )
                  }
                >
                  <option value="">Chọn thực phẩm</option>
                  {c.foods.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.unit_symbol})
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={
                  "Lượng theo đơn vị cơ sở " +
                  (c.foods.find((f) => f.id === i.food_id)?.unit_symbol ?? "")
                }
              >
                <input
                  type="number"
                  min="0.000001"
                  step="0.000001"
                  required
                  value={i.quantity_base}
                  onChange={(e) =>
                    setIngs((a) =>
                      a.map((v, k) =>
                        k === j ? { ...v, quantity_base: e.target.value } : v,
                      ),
                    )
                  }
                />
              </Field>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={i.optional}
                  onChange={(e) =>
                    setIngs((a) =>
                      a.map((v, k) =>
                        k === j ? { ...v, optional: e.target.checked } : v,
                      ),
                    )
                  }
                />{" "}
                Tùy chọn
              </label>
              {ings.length > 1 && (
                <button
                  className="text-btn danger-text"
                  type="button"
                  onClick={() => setIngs((a) => a.filter((_, k) => k !== j))}
                >
                  Xóa nguyên liệu
                </button>
              )}
            </div>
          ))}
          <button
            className="btn secondary"
            type="button"
            onClick={() =>
              setIngs((a) => [
                ...a,
                { food_id: "", quantity_base: "", optional: false },
              ])
            }
          >
            Thêm nguyên liệu
          </button>
          <Field label="Mỗi bước nấu trên một dòng">
            <textarea
              rows={5}
              required
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
            />
          </Field>
          <Result error={a.error} success={a.success} />
          <button className="btn primary" disabled={a.busy}>
            Lưu công thức
          </button>
        </form>
      )}
    </Modal>
  );
}
export function ScheduleDialog(
  p: PageProps & {
    recipe: Row;
    initialServings: number;
    onClose: () => void;
    initialDate?: string;
    onDone?: () => void;
    entry?: Row;
    initialDiners?: string[];
  },
) {
  const path = `/spaces/${p.space.id}`;
  const feed = useResource(() => p.api(path + "/meal-plans"), [path]);
  const [mealDate, setMealDate] = useState(
      p.entry?.meal_on ?? p.initialDate ?? today(),
    ),
    [slot, setSlot] = useState(p.entry?.slot ?? "dinner"),
    [servings, setServings] = useState(
      String(p.entry?.servings ?? p.initialServings),
    ),
    [period, setPeriod] = useState("day");
  const [planId, setPlanId] = useState(p.entry?.plan_id ?? "");
  const members = useResource<Row[]>(() => p.api(path + "/members"), [path]);
  const [diners, setDiners] = useState<Row[]>(
    (p.initialDiners ?? []).map((user_id) => ({ user_id, serving_factor: 1 })),
  );
  useEffect(() => {
    if (p.entry && feed.value)
      setDiners(
        feed.value.diners
          ?.filter((d: Row) => d.meal_entry_id === p.entry?.id)
          .map((d: Row) => ({
            user_id: d.user_id,
            serving_factor: Number(d.serving_factor),
          })) ?? [],
      );
  }, [feed.value, p.entry?.id]);

  const a = useAction();
  const form = async (e: React.FormEvent) => {
    e.preventDefault();
    await a.run(async () => {
      let id = planId;
      if (!id) {
        const plan = await p.api(path + "/meal-plans", {
          method: "POST",
          body: {
            name:
              period === "day"
                ? "Thực đơn " + dayLabel(mealDate)
                : "Thực đơn tuần " + dayLabel(mealDate),
            period_type: period,
            start_on: mealDate,
            status: "active",
          },
        });
        id = plan.id;
      }
      const body = {
        plan_id: id,
        recipe_id: p.recipe.id,
        meal_on: mealDate,
        slot,
        servings: Number(servings),
        diners: diners.map((d) => ({
          user_id: d.user_id,
          serving_factor: Number(d.serving_factor),
        })),
        ...(p.entry ? { revision: p.entry.revision } : {}),
      };
      await p.api(path + "/meal-entries" + (p.entry ? "/" + p.entry.id : ""), {
        method: p.entry ? "PATCH" : "POST",
        body,
      });
      p.onDone?.();
      p.onClose();
    }, "Đã lên món. Tồn kho chưa thay đổi.");
  };
  return (
    <Modal
      title={p.entry ? "Chỉnh sửa bữa ăn" : "Lên món: " + p.recipe.name}
      onClose={p.onClose}
    >
      <form className="stack" onSubmit={form}>
        <Field label="Ngày nấu">
          <input
            type="date"
            required
            value={mealDate}
            onChange={(e) => {
              setMealDate(e.target.value);
              if (!p.entry) setPlanId("");
            }}
          />
        </Field>
        <Field label="Bữa">
          <select value={slot} onChange={(e) => setSlot(e.target.value)}>
            {Object.entries(slotNames).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Số phần">
          <input
            type="number"
            required
            min="0.1"
            step="0.1"
            max="100"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
          />
        </Field>
        {p.space.kind === "household" && members.value && (
          <details>
            <summary>Thành viên dùng bữa</summary>
            <div className="stack small-stack">
              {members.value.map((m) => (
                <div className="row" key={m.user_id}>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={diners.some((d) => d.user_id === m.user_id)}
                      onChange={(e) =>
                        setDiners((ds) =>
                          e.target.checked
                            ? [...ds, { user_id: m.user_id, serving_factor: 1 }]
                            : ds.filter((d) => d.user_id !== m.user_id),
                        )
                      }
                    />
                    {m.display_name}
                  </label>
                  {diners.some((d) => d.user_id === m.user_id) && (
                    <input
                      aria-label={"Phần ăn của " + m.display_name}
                      type="number"
                      min="0.1"
                      step="0.1"
                      max="20"
                      value={
                        diners.find((d) => d.user_id === m.user_id)
                          ?.serving_factor
                      }
                      onChange={(e) =>
                        setDiners((ds) =>
                          ds.map((d) =>
                            d.user_id === m.user_id
                              ? { ...d, serving_factor: e.target.value }
                              : d,
                          ),
                        )
                      }
                    />
                  )}
                </div>
              ))}
              {diners.length > 0 && (
                <button
                  type="button"
                  className="btn small secondary"
                  onClick={() =>
                    setServings(
                      String(
                        diners.reduce(
                          (n, d) => n + Number(d.serving_factor || 0),
                          0,
                        ),
                      ),
                    )
                  }
                >
                  Tính số phần từ thành viên đã chọn
                </button>
              )}
            </div>
          </details>
        )}
        {!p.entry && (
          <>
            <Field label="Kế hoạch">
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
              >
                <option value="">Tạo kế hoạch mới</option>
                {feed.value?.plans
                  .filter(
                    (pl: Row) =>
                      pl.status === "active" &&
                      pl.start_on <= mealDate &&
                      pl.end_on >= mealDate,
                  )
                  .map((pl: Row) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
              </select>
            </Field>
            {!planId && (
              <Field label="Loại kế hoạch">
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                >
                  <option value="day">Ngày</option>
                  <option value="week">Tuần bắt đầu từ ngày đã chọn</option>
                </select>
              </Field>
            )}
          </>
        )}
        <Result error={a.error} success={a.success} />
        <button className="btn primary" disabled={a.busy}>
          Lưu bữa ăn
        </button>
      </form>
    </Modal>
  );
}
export function MealPlan(p: PageProps) {
  const { api, space } = p;
  const path = `/spaces/${space.id}`;
  const feed = useResource(() => api(path + "/meal-plans"), [path, api]);
  const recipes = useResource<Row[]>(() => api(path + "/recipes"), [path, api]);
  const [date, setDate] = useState(today()),
    [week, setWeek] = useState(false),
    [candidate, setCandidate] = useState<Row | null>(null),
    [edit, setEdit] = useState<Row | null>(null),
    [pick, setPick] = useState(false),
    [cooking, setCooking] = useState<Row | null>(null),
    [assist, setAssist] = useState(false);
  const a = useAction(feed.refresh);
  const data = feed.value;
  const from = week ? date : date,
    to = week ? plusDays(date, 6) : date;
  const entries =
    data?.entries.filter((e: Row) => e.meal_on >= from && e.meal_on <= to) ??
    [];
  const days = Array.from({ length: week ? 7 : 1 }, (_, i) =>
    plusDays(date, i),
  );
  const planMap = new Map<string, Row>(data?.plans.map((p: Row) => [p.id, p]));
  const writable = space.role !== "viewer";
  return (
    <>
      <section className="card calendar-controls">
        <div className="row between">
          <div className="pills">
            <button
              className={"chip " + (!week ? "on" : "")}
              onClick={() => setWeek(false)}
            >
              Ngày
            </button>
            <button
              className={"chip " + (week ? "on" : "")}
              onClick={() => setWeek(true)}
            >
              Tuần
            </button>
          </div>
          {writable && (
            <div className="button-row">
              <button className="btn secondary" onClick={() => setAssist(true)}>
                <Sparkles size={18} /> Gợi ý kế hoạch
              </button>
              <button className="btn primary" onClick={() => setPick(true)}>
                <Plus size={18} /> Thêm món
              </button>
            </div>
          )}
        </div>
        <div className="row calendar-date">
          <button
            className="icon-btn"
            aria-label="Ngày trước"
            onClick={() => setDate((d) => plusDays(d, week ? -7 : -1))}
          >
            <ChevronLeft />
          </button>
          <input
            type="date"
            aria-label="Ngày bắt đầu"
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
          <button
            className="icon-btn"
            aria-label="Ngày sau"
            onClick={() => setDate((d) => plusDays(d, week ? 7 : 1))}
          >
            <ChevronRight />
          </button>
          <button className="text-btn" onClick={() => setDate(today())}>
            Hôm nay
          </button>
        </div>
      </section>
      {feed.loading ? (
        <Loading />
      ) : !data ? (
        <ErrorBox error={feed.error} />
      ) : (
        <div className={week ? "week-grid" : "day-grid"}>
          {days.map((day) => (
            <section className="card day-card" key={day}>
              <div className="day-heading">
                <span className="eyebrow">
                  {new Intl.DateTimeFormat("vi-VN", {
                    weekday: "long",
                    timeZone: "UTC",
                  }).format(new Date(day + "T12:00:00Z"))}
                </span>
                <h3>{dayLabel(day)}</h3>
              </div>
              {Object.entries(slotNames).map(([slot, label]) => (
                <div className="meal-slot" key={slot}>
                  <h4>{label}</h4>
                  {entries
                    .filter((e: Row) => e.meal_on === day && e.slot === slot)
                    .map((e: Row) => (
                      <div className="meal-item" key={e.id}>
                        <Cover name={e.title_snapshot} />
                        <div>
                          <b>{e.title_snapshot}</b>
                          <p>
                            {number(e.servings)} phần ·{" "}
                            {e.status === "cooked"
                              ? "Đã nấu"
                              : planMap.get(e.plan_id)?.status === "draft"
                                ? "Nháp"
                                : "Dự kiến"}
                          </p>
                          <small>
                            {data.diners
                              ?.filter((d: Row) => d.meal_entry_id === e.id)
                              .map((d: Row) => d.display_name)
                              .join(", ")}
                          </small>
                        </div>
                        {writable && e.status === "planned" && (
                          <div className="meal-actions">
                            <button
                              className="icon-btn"
                              aria-label="Chỉnh sửa bữa"
                              onClick={() => {
                                setEdit(e);
                                setCandidate({
                                  id: e.recipe_id,
                                  name: e.title_snapshot,
                                });
                              }}
                            >
                              <Pencil size={17} />
                            </button>
                            <button
                              className="icon-btn danger-text"
                              aria-label="Hủy bữa"
                              onClick={() => {
                                if (window.confirm("Hủy bữa ăn này?"))
                                  void a.run(() =>
                                    api(
                                      path +
                                        "/meal-entries/" +
                                        e.id +
                                        "?revision=" +
                                        e.revision,
                                      { method: "DELETE" },
                                    ),
                                  );
                              }}
                            >
                              <Trash2 size={17} />
                            </button>
                            {planMap.get(e.plan_id)?.status === "active" && (
                              <button
                                className="btn small primary"
                                onClick={() => setCooking(e)}
                              >
                                <Check size={17} /> Đã nấu
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  {!entries.some(
                    (e: Row) => e.meal_on === day && e.slot === slot,
                  ) && <p className="muted empty-slot">Chưa có món</p>}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <Result error={a.error} success={a.success} />
      {data?.plans.filter((pl: Row) => pl.status === "draft").length > 0 && (
        <section className="card inset">
          <SectionTitle
            title="Kế hoạch nháp"
            description="Kích hoạt sau khi chỉnh sửa, để tính phần thiếu vào danh sách mua."
          />
          {data.plans
            .filter((pl: Row) => pl.status === "draft")
            .map((pl: Row) => (
              <div className="row between" key={pl.id}>
                <b>{pl.name}</b>
                {writable && (
                  <button
                    className="btn small"
                    onClick={() =>
                      void a.run(() =>
                        api(path + "/meal-plans/" + pl.id, {
                          method: "PATCH",
                          body: { status: "active", name: pl.name },
                        }),
                      )
                    }
                  >
                    Kích hoạt
                  </button>
                )}
              </div>
            ))}
        </section>
      )}
      {pick && (
        <Modal title="Chọn món cho thực đơn" onClose={() => setPick(false)}>
          {recipes.loading ? (
            <Loading />
          ) : (
            recipes.value?.map((r) => (
              <button
                className="recipe-pick row"
                key={r.id}
                onClick={() => {
                  setPick(false);
                  setCandidate(r);
                  setEdit(null);
                }}
              >
                <Cover name={r.name} />
                <div>
                  <strong>{r.name}</strong>
                  <p>{r.cook_minutes} phút</p>
                </div>
                <Plus size={18} />
              </button>
            ))
          )}
        </Modal>
      )}
      {candidate && (
        <ScheduleDialog
          {...p}
          recipe={candidate}
          initialDate={date}
          initialServings={2}
          entry={edit ?? undefined}
          onClose={() => {
            setCandidate(null);
            setEdit(null);
          }}
          onDone={feed.refresh}
        />
      )}
      {cooking && (
        <CookingDialog
          {...p}
          entry={cooking}
          onClose={() => setCooking(null)}
          onDone={feed.refresh}
        />
      )}
      {assist && (
        <PlanAssist
          {...p}
          date={date}
          week={week}
          onClose={() => setAssist(false)}
          onDone={feed.refresh}
        />
      )}
    </>
  );
}
function PlanAssist(
  p: PageProps & {
    date: string;
    week: boolean;
    onClose: () => void;
    onDone: () => void;
  },
) {
  const path = `/spaces/${p.space.id}`;
  const [goal, setGoal] = useState(p.me.preferences?.goal ?? "use_soon"),
    [servings, setServings] = useState("2"),
    [suggested, setSuggested] = useState<Row[]>([]);
  const a = useAction();
  const generate = () =>
    a.run(async () => {
      const r = await p.api(path + "/recommendations", {
        method: "POST",
        body: { goal, servings: Number(servings) },
      });
      const candidates = r.ranked.slice(0, 7);
      setSuggested(
        candidates.map((x: Row, i: number) => ({
          recipe_id: x.id,
          name: x.name,
          availability: x.availability,
          meal_on: plusDays(p.date, p.week ? i : 0),
          slot: p.week ? "dinner" : ["breakfast", "lunch", "dinner"][i % 3],
          servings: Number(servings),
        })),
      );
    }, "Đã tạo gợi ý để chỉnh sửa. Chưa lưu và chưa trừ kho.");
  return (
    <Modal
      title="Gợi ý kế hoạch nấu ăn"
      subtitle="Xếp hạng theo kho. Các bữa được chỉnh sửa trong kế hoạch nháp; không bảo đảm đủ nguyên liệu cho mọi bữa cùng lúc."
      wide
      onClose={p.onClose}
    >
      <div className="stack">
        <Field label="Mục tiêu">
          <select
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value);
              setSuggested([]);
            }}
          >
            {goals.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Số phần">
          <input
            type="number"
            min="1"
            max="100"
            value={servings}
            onChange={(e) => {
              setServings(e.target.value);
              setSuggested([]);
            }}
          />
        </Field>
        <button
          className="btn secondary"
          disabled={a.busy || Number(servings) <= 0}
          onClick={generate}
        >
          <Sparkles size={18} /> Tạo gợi ý
        </button>
        {suggested.map((s, i) => (
          <section className="line-editor" key={i}>
            <div className="row between">
              <b>{s.name}</b>
              <button
                className="icon-btn danger-text"
                onClick={() => setSuggested((a) => a.filter((_, j) => i !== j))}
              >
                <Trash2 size={18} />
              </button>
            </div>
            <span className={"pill " + availability[s.availability][1]}>
              {availability[s.availability][0]}
            </span>
            <div className="form-grid">
              <Field label="Ngày">
                <input
                  type="date"
                  min={p.date}
                  max={plusDays(p.date, p.week ? 6 : 0)}
                  value={s.meal_on}
                  onChange={(e) =>
                    setSuggested((a) =>
                      a.map((x, j) =>
                        i === j ? { ...x, meal_on: e.target.value } : x,
                      ),
                    )
                  }
                />
              </Field>
              <Field label="Bữa">
                <select
                  value={s.slot}
                  onChange={(e) =>
                    setSuggested((a) =>
                      a.map((x, j) =>
                        i === j ? { ...x, slot: e.target.value } : x,
                      ),
                    )
                  }
                >
                  {Object.entries(slotNames).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </section>
        ))}
        <Result error={a.error} success={a.success} />
        {suggested.length > 0 && (
          <button
            className="btn primary"
            disabled={a.busy}
            onClick={() =>
              void a.run(async () => {
                const plan = await p.api(path + "/meal-plans", {
                  method: "POST",
                  body: {
                    name: "Gợi ý " + dayLabel(p.date),
                    period_type: p.week ? "week" : "day",
                    start_on: p.date,
                    status: "draft",
                    source: "manual",
                  },
                });
                for (const s of suggested)
                  await p.api(path + "/meal-entries", {
                    method: "POST",
                    body: { ...s, plan_id: plan.id },
                  });
                p.onDone();
                p.onClose();
              }, "Đã lưu kế hoạch nháp.")
            }
          >
            Lưu kế hoạch nháp
          </button>
        )}
      </div>
    </Modal>
  );
}
function CookingDialog(
  p: PageProps & { entry: Row; onClose: () => void; onDone: () => void },
) {
  const path = `/spaces/${p.space.id}`;
  const feed = useResource<Row[]>(
    () => p.api(path + "/meal-entries/" + p.entry.id + "/ingredients"),
    [path, p.entry.id],
  );
  const [actual, setActual] = useState<Row[]>([]),
    [allow, setAllow] = useState(false);
  const a = useAction();
  const key = useRef(crypto.randomUUID());
  useEffect(() => {
    if (feed.value)
      setActual(
        feed.value.map((i) => ({
          ...i,
          used_qty_base: i.optional ? "0" : String(i.planned_qty_base),
          is_estimated: false,
        })),
      );
  }, [feed.value]);
  return (
    <Modal
      title="Xác nhận đã nấu"
      subtitle={
        p.entry.title_snapshot + " · " + number(p.entry.servings) + " phần ăn"
      }
      onClose={p.onClose}
      wide
    >
      {feed.loading ? (
        <Loading />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              !window.confirm("Xác nhận số lượng thực tế và trừ kho theo FEFO?")
            )
              return;
            void a.run(async () => {
              await p.api(
                path + "/meal-entries/" + p.entry.id + "/confirm-cooked",
                {
                  method: "POST",
                  key: key.current,
                  body: {
                    revision: p.entry.revision,
                    actual_lines: actual.map((i) => ({
                      food_id: i.food_id,
                      used_qty_base: Number(i.used_qty_base),
                      is_estimated: i.is_estimated,
                    })),
                    allow_reference_past: allow,
                  },
                },
              );
              p.onDone();
              p.onClose();
            }, "Đã nấu và trừ kho thành công.");
          }}
        >
          <div className="notice">
            <Info size={19} /> Điều chỉnh lượng đã thực sự dùng trước khi trừ.
            Không đủ nguyên liệu sẽ không trừ bất kỳ lô nào; lô hết hạn thật bị
            loại.
          </div>
          {actual.map((i, j) => (
            <section className="line-editor" key={i.food_id}>
              <b>
                {i.food_name} {i.optional ? "(tùy chọn)" : ""}
              </b>
              <span className="muted">
                {" "}
                Dự kiến {number(i.planned_qty_base)} {i.unit_symbol}
              </span>
              <Field label={`Lượng dùng (${i.unit_symbol})`}>
                <input
                  type="number"
                  step="0.000001"
                  min="0"
                  required
                  value={i.used_qty_base}
                  onChange={(e) =>
                    setActual((a) =>
                      a.map((x, k) =>
                        j === k ? { ...x, used_qty_base: e.target.value } : x,
                      ),
                    )
                  }
                />
              </Field>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={i.is_estimated}
                  onChange={(e) =>
                    setActual((a) =>
                      a.map((x, k) =>
                        j === k ? { ...x, is_estimated: e.target.checked } : x,
                      ),
                    )
                  }
                />{" "}
                Ước tính
              </label>
            </section>
          ))}
          <label className="check-label">
            <input
              type="checkbox"
              checked={allow}
              onChange={(e) => setAllow(e.target.checked)}
            />{" "}
            Tôi đã kiểm tra tình trạng thực tế và cho phép sử dụng lô qua mốc
            tham khảo, không bao gồm lô hết hạn thật.
          </label>
          <Result error={a.error} success={a.success} />
          <button className="btn primary" disabled={a.busy || !actual.length}>
            <Check size={18} /> Xác nhận & trừ kho
          </button>
        </form>
      )}
    </Modal>
  );
}
export function Shopping(p: PageProps) {
  const { api, space } = p;
  const path = `/spaces/${space.id}`;
  const feed = useResource(() => api(path + "/shopping-lists"), [path]);
  const catalog = useResource<Catalog>(() => api(path + "/catalog"), [path]);
  const [listId, setListId] = useState(""),
    [name, setName] = useState(""),
    [food, setFood] = useState(""),
    [amount, setAmount] = useState(""),
    [create, setCreate] = useState(false),
    [newItem, setNewItem] = useState(false),
    [editItem, setEditItem] = useState<Row | null>(null),
    [editAmount, setEditAmount] = useState(""),
    [editEstimated, setEditEstimated] = useState(false),
    [purchase, setPurchase] = useState(false),
    [projection, setProjection] = useState(false),
    [from, setFrom] = useState(today()),
    [to, setTo] = useState(plusDays(today(), 6));
  const [shortages, setShortages] = useState<Row[] | null>(null);
  const a = useAction(feed.refresh);
  const data = feed.value,
    c = catalog.value;
  useEffect(() => {
    if (data?.lists.length && !data.lists.some((l: Row) => l.id === listId))
      setListId(data.lists[0].id);
  }, [data, listId]);
  if ((feed.loading && !data) || (catalog.loading && !c)) return <Loading />;
  if (!data || !c) return <ErrorBox error={feed.error || catalog.error} />;
  const selected = data.lists.find((l: Row) => l.id === listId);
  const items: Row[] = data.items.filter((i: Row) => i.list_id === listId);
  const checked = items.filter((i) => i.checked_at && !i.imported_at),
    open = items.filter((i) => !i.imported_at);
  const groups = [...new Set(items.map((i) => i.category))];
  const writable = space.role !== "viewer";
  return (
    <>
      <div className="toolbar">
        <select
          aria-label="Chọn danh sách"
          value={listId}
          onChange={(e) => setListId(e.target.value)}
        >
          <option value="">Chọn danh sách</option>
          {data.lists.map((l: Row) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        {writable && (
          <>
            <button className="btn secondary" onClick={() => setCreate(true)}>
              <Plus size={18} /> Danh sách mới
            </button>
            {selected && (
              <button className="btn primary" onClick={() => setNewItem(true)}>
                <Plus size={18} /> Thêm mục
              </button>
            )}
          </>
        )}
      </div>
      {!selected ? (
        <div className="card">
          <Empty
            title="Chưa có danh sách mua sắm"
            description="Tạo checklist theo nhóm thực phẩm."
            action={
              writable ? (
                <button className="btn primary" onClick={() => setCreate(true)}>
                  Tạo danh sách
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <section className="card inset shopping-summary">
            <SectionTitle
              title={selected.name}
              description={`${checked.length} / ${open.length} mục chưa nhập kho đã được đánh dấu`}
            />
            <div className="meter">
              <span
                style={{
                  width:
                    (open.length ? (checked.length / open.length) * 100 : 0) +
                    "%",
                }}
              />
            </div>
            <div className="button-row">
              {writable && (
                <>
                  <button
                    className="btn secondary"
                    onClick={() => {
                      setProjection(true);
                      setShortages(null);
                    }}
                  >
                    <Sparkles size={18} /> Từ thực đơn
                  </button>
                  <button
                    className="btn primary"
                    disabled={!checked.length}
                    onClick={() => setPurchase(true)}
                  >
                    <ShoppingBag size={18} /> Xác nhận hàng đã mua
                  </button>
                </>
              )}
            </div>
          </section>
          {groups.length ? (
            groups.map((g) => (
              <section className="card shopping-group" key={g}>
                <h3>{g}</h3>
                {items
                  .filter((i) => i.category === g)
                  .map((i) => (
                    <div
                      className={
                        "shopping-row " + (i.imported_at ? "purchased" : "")
                      }
                      key={i.id}
                    >
                      <label className="check-label">
                        <input
                          type="checkbox"
                          disabled={!writable || !!i.imported_at || a.busy}
                          checked={!!i.checked_at || !!i.imported_at}
                          onChange={(e) =>
                            void a.run(
                              () =>
                                api(path + "/shopping-items/" + i.id, {
                                  method: "PATCH",
                                  body: { checked: e.target.checked },
                                }),
                              "Đã cập nhật checklist; kho chưa thay đổi.",
                            )
                          }
                        />
                        <span>
                          <b>{i.food_name}</b>
                          <small>
                            {i.is_estimated ? "≈ " : ""}
                            {number(i.needed_qty_base)} {i.unit_symbol} ·{" "}
                            {i.origin === "plan" ? "Từ thực đơn" : "Thêm tay"}
                          </small>
                        </span>
                      </label>
                      {i.imported_at ? (
                        <span className="pill green">Đã nhập kho</span>
                      ) : writable ? (
                        <div className="row">
                          <button
                            className="icon-btn"
                            aria-label={`Sửa lượng ${i.food_name}`}
                            onClick={() => {
                              setEditItem(i);
                              setEditAmount(String(i.needed_qty_base));
                              setEditEstimated(i.is_estimated);
                            }}
                          >
                            <Pencil size={17} />
                          </button>
                          <button
                            className="icon-btn danger-text"
                            aria-label={`Xóa ${i.food_name}`}
                            onClick={() =>
                              void a.run(() =>
                                api(path + "/shopping-items/" + i.id, {
                                  method: "DELETE",
                                }),
                              )
                            }
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
              </section>
            ))
          ) : (
            <div className="card">
              <Empty
                title="Danh sách đang trống"
                description="Thêm từ thực đơn hoặc thêm từng loại thực phẩm."
              />
            </div>
          )}
        </>
      )}
      <Result error={a.error} success={a.success} />
      {create && (
        <Modal title="Danh sách mua sắm mới" onClose={() => setCreate(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                const d = await api(path + "/shopping-lists", {
                  method: "POST",
                  body: { name },
                });
                setListId(d.id);
                setName("");
                setCreate(false);
              });
            }}
          >
            <Field label="Tên danh sách">
              <input
                required
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mua sắm cuối tuần"
              />
            </Field>
            <Result error={a.error} success={a.success} />
            <button className="btn primary" disabled={a.busy}>
              Tạo danh sách
            </button>
          </form>
        </Modal>
      )}
      {editItem && (
        <Modal
          title={"Sửa lượng mua: " + editItem.food_name}
          onClose={() => setEditItem(null)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await api(path + "/shopping-items/" + editItem.id, {
                  method: "PATCH",
                  body: {
                    needed_qty_base: Number(editAmount),
                    is_estimated: editEstimated,
                  },
                });
                setEditItem(null);
              }, "Đã cập nhật lượng cần mua.");
            }}
          >
            <Field label={"Lượng (" + editItem.unit_symbol + ")"}>
              <input
                type="number"
                required
                min="0.000001"
                step="0.000001"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
              />
            </Field>
            <label className="check-label">
              <input
                type="checkbox"
                checked={editEstimated}
                onChange={(e) => setEditEstimated(e.target.checked)}
              />{" "}
              Lượng ước tính
            </label>
            <Result error={a.error} success={a.success} />
            <button className="btn primary" disabled={a.busy}>
              Lưu lượng cần mua
            </button>
          </form>
        </Modal>
      )}
      {newItem && (
        <Modal title="Thêm thực phẩm cần mua" onClose={() => setNewItem(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await api(path + "/shopping-lists/" + listId + "/items", {
                  method: "POST",
                  body: { food_id: food, needed_qty_base: Number(amount) },
                });
                setNewItem(false);
                setAmount("");
              });
            }}
          >
            <Field label="Thực phẩm">
              <select
                required
                value={food}
                onChange={(e) => setFood(e.target.value)}
              >
                <option value="">Chọn thực phẩm</option>
                {c.foods.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={`Lượng cần mua (${c.foods.find((f) => f.id === food)?.unit_symbol ?? "đơn vị cơ sở"})`}
            >
              <input
                type="number"
                step="0.000001"
                min="0.000001"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Result error={a.error} success={a.success} />
            <button className="btn primary" disabled={a.busy}>
              Thêm mục
            </button>
          </form>
        </Modal>
      )}
      {purchase && (
        <PurchaseDialog
          {...p}
          listId={listId}
          items={checked}
          catalog={c}
          onClose={() => setPurchase(false)}
          onDone={feed.refresh}
        />
      )}
      {projection && (
        <Modal
          title="Tính lượng thiếu từ thực đơn"
          subtitle="Phân bổ FEFO theo bữa, không đếm trùng tồn kho và không tự nhập hàng."
          onClose={() => setProjection(false)}
        >
          <div className="stack">
            <div className="form-grid">
              <Field label="Từ ngày">
                <input
                  type="date"
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setShortages(null);
                  }}
                />
              </Field>
              <Field label="Đến ngày">
                <input
                  type="date"
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setShortages(null);
                  }}
                />
              </Field>
            </div>
            <button
              className="btn secondary"
              onClick={() =>
                void a.run(
                  async () =>
                    setShortages(
                      await api(path + "/shortages?from=" + from + "&to=" + to),
                    ),
                  "Đã tính phần thiếu.",
                )
              }
            >
              Tính thiếu nguyên liệu
            </button>
            {shortages?.map((s) => (
              <div className="simple-row" key={s.food_id}>
                <strong>{s.food_name}</strong>
                <p>
                  Cần {number(s.required_qty)} {s.unit_symbol} · Thiếu{" "}
                  {number(s.shortage_qty)} {s.unit_symbol}
                  {Number(s.estimated_allocated_qty) > 0
                    ? " · Có lượng ước tính"
                    : ""}
                </p>
              </div>
            ))}
            {shortages?.length === 0 && <Empty title="Chưa có bữa cần tính" />}
            <Result error={a.error} success={a.success} />
            {shortages?.some((s) => Number(s.shortage_qty) > 0) && (
              <button
                className="btn primary"
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    await api(
                      path + "/shopping-lists/" + listId + "/from-plan",
                      { method: "POST", body: { from, to } },
                    );
                    setProjection(false);
                  }, "Đã thêm phần thiếu vào checklist.")
                }
              >
                Thêm phần thiếu vào danh sách
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
function PurchaseDialog(
  p: PageProps & {
    listId: string;
    items: Row[];
    catalog: Catalog;
    onClose: () => void;
    onDone: () => void;
  },
) {
  const path = `/spaces/${p.space.id}`;
  const [lines, setLines] = useState<Line[]>(
    p.items.map((item) => {
      const f = p.catalog.foods.find((f) => f.id === item.food_id);
      return {
        ...blankLine(p.catalog, f),
        quantity_input: String(item.needed_qty_base),
        is_estimated: item.is_estimated,
        shopping_item_id: item.id,
      };
    }),
  );
  const a = useAction(),
    key = useRef(crypto.randomUUID());
  return (
    <Modal
      title="Xác nhận thực phẩm thực nhận"
      subtitle="Đánh dấu checklist chưa làm thay đổi kho. Xác nhận từng lượng mua thật, hạn và vị trí dưới đây."
      onClose={p.onClose}
      wide
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await p.api(
              path + "/shopping-lists/" + p.listId + "/confirm-purchase",
              {
                method: "POST",
                key: key.current,
                body: { lines: lines.map(serializeLine) },
              },
            );
            p.onDone();
            p.onClose();
          }, "Đã nhập lượng mua thành công.");
        }}
      >
        {lines.map((l, i) => (
          <LineEditor
            key={l.shopping_item_id}
            line={l}
            lIndex={i}
            catalog={p.catalog}
            api={p.api}
            path={path}
            showFood={false}
            onChange={(l) =>
              setLines((a) => a.map((v, j) => (j === i ? l : v)))
            }
            onRemove={
              lines.length > 1
                ? () => setLines((a) => a.filter((_, j) => i !== j))
                : undefined
            }
          />
        ))}
        <Result error={a.error} success={a.success} />
        <button className="btn primary" disabled={a.busy}>
          Nhập kho hàng đã mua
        </button>
      </form>
    </Modal>
  );
}
