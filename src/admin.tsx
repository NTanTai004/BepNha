import { useState, useEffect } from "react";
import type { PageProps } from "./main";
import { today, type Row, number } from "./api";
import {
  Field,
  SectionTitle,
  Result,
  useAction,
  useResource,
  Loading,
  ErrorBox,
  Modal,
  Empty,
} from "./ui";
import { Pencil, Plus, ShieldCheck, Info } from "lucide-react";
type Tab = "categories" | "foods" | "recipes" | "guidelines";
const tabs: Record<Tab, string> = {
  categories: "Nhóm thực phẩm",
  foods: "Thực phẩm",
  recipes: "Công thức chung",
  guidelines: "Nguồn bảo quản",
};
export function AdminPanel(p: PageProps) {
  const feed = useResource<Row>(() => p.api("/admin/catalog"), [p.api]);
  const [tab, setTab] = useState<Tab>("categories"),
    [edit, setEdit] = useState<Row | null>(null);
  const a = useAction(feed.refresh);
  const data = feed.value;
  return (
    <section className="card settings-section full-span">
      <SectionTitle
        title="Quản trị danh mục chung"
        description="Chỉ quản trị viên được chỉnh sửa dữ liệu dùng chung; không truy cập kho và chat gia đình."
      />
      <div className="notice">
        <ShieldCheck size={19} />
        Mọi cập nhật danh mục công khai đều được kiểm tra quyền và ghi audit.
        Không gán quyền quản trị cho chính mình trong ứng dụng.
      </div>
      <div className="pills">
        {Object.entries(tabs).map(([k, v]) => (
          <button
            className={"chip " + (tab === k ? "on" : "")}
            key={k}
            onClick={() => {
              setTab(k as Tab);
              setEdit(null);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {feed.loading ? (
        <Loading />
      ) : !data ? (
        <ErrorBox error={feed.error} />
      ) : (
        <>
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={17} /> Thêm {tabs[tab].toLowerCase()}
          </button>
          <div className="admin-list">
            {data[tab]?.map((item: Row) => (
              <div className="simple-row row between" key={item.id}>
                <div>
                  <strong>{item.name ?? item.food_name}</strong>
                  {tab === "foods" && (
                    <p>
                      {
                        data.categories.find(
                          (c: Row) => c.id === item.category_id,
                        )?.name
                      }{" "}
                      ·{" "}
                      {
                        data.units.find((u: Row) => u.id === item.base_unit_id)
                          ?.symbol
                      }
                    </p>
                  )}
                  {tab === "recipes" && (
                    <p>
                      {item.cook_minutes} phút · {item.base_servings} phần ·{" "}
                      {item.validation_status === "validated"
                        ? "Đã công khai"
                        : item.validation_status === "draft"
                          ? "Nháp"
                          : "Ẩn"}
                    </p>
                  )}
                  {tab === "guidelines" && (
                    <p>
                      {item.preparation_state} · {item.duration_days} ngày ·{" "}
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {item.source_title}
                      </a>
                    </p>
                  )}
                </div>
                <div className="button-row">
                  {tab !== "guidelines" && (
                    <button
                      aria-label={"Sửa " + (item.name ?? "")}
                      className="icon-btn"
                      onClick={() => setEdit(item)}
                    >
                      <Pencil size={17} />
                    </button>
                  )}
                  {tab === "guidelines" ? (
                    <button
                      className="btn small secondary"
                      onClick={() =>
                        void a.run(() =>
                          p.api("/admin/storage-guidelines/" + item.id, {
                            method: "PATCH",
                            body: { active: !item.active },
                          }),
                        )
                      }
                    >
                      {item.active ? "Ngừng dùng" : "Khôi phục"}
                    </button>
                  ) : tab === "recipes" ? (
                    <button
                      className="btn small secondary"
                      onClick={() =>
                        void a.run(() =>
                          p.api("/admin/recipes/" + item.id + "/status", {
                            method: "PATCH",
                            body: {
                              validation_status:
                                item.validation_status === "validated"
                                  ? "rejected"
                                  : "validated",
                            },
                          }),
                        )
                      }
                    >
                      {item.validation_status === "validated"
                        ? "Ẩn món"
                        : "Công khai"}
                    </button>
                  ) : (
                    <span
                      className={"pill " + (item.active ? "green" : "neutral")}
                    >
                      {item.active ? "Hiện" : "Ẩn"}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!data[tab]?.length && <Empty title="Chưa có dữ liệu" />}
        </>
      )}
      <Result error={a.error} success={a.success} />
      {edit &&
        data &&
        (tab === "recipes" ? (
          <AdminRecipeForm
            {...p}
            data={data}
            item={edit}
            onClose={() => setEdit(null)}
            onDone={() => {
              feed.refresh();
              setEdit(null);
            }}
          />
        ) : (
          <AdminReferenceForm
            {...p}
            tab={tab}
            data={data}
            item={edit}
            onClose={() => setEdit(null)}
            onDone={() => {
              feed.refresh();
              setEdit(null);
            }}
          />
        ))}
    </section>
  );
}
function AdminReferenceForm(
  p: PageProps & {
    tab: Tab;
    data: Row;
    item: Row;
    onClose: () => void;
    onDone: () => void;
  },
) {
  const { item, tab, data } = p;
  const [name, setName] = useState(item.name ?? ""),
    [category, setCategory] = useState(
      item.category_id ?? data.categories.find((c: Row) => c.active)?.id ?? "",
    ),
    [unit, setUnit] = useState(
      item.base_unit_id ??
        data.units.find((u: Row) => u.symbol === "g")?.id ??
        "",
    ),
    [active, setActive] = useState(item.active ?? true),
    [food, setFood] = useState(""),
    [storage, setStorage] = useState("refrigerated"),
    [prep, setPrep] = useState(""),
    [duration, setDuration] = useState(""),
    [source, setSource] = useState(""),
    [url, setUrl] = useState(""),
    [accessed, setAccessed] = useState(today()),
    [notes, setNotes] = useState("");
  const a = useAction();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await a.run(async () => {
      const path =
        tab === "guidelines" ? "/admin/storage-guidelines" : "/admin/" + tab;
      let body: Row;
      if (tab === "categories") body = { name, ...(item.id ? { active } : {}) };
      else if (tab === "foods")
        body = {
          name,
          category_id: category,
          ...(item.id ? { active } : { base_unit_id: unit }),
        };
      else
        body = {
          food_id: food,
          storage_type: storage,
          preparation_state: prep,
          duration_days: Number(duration),
          source_title: source,
          source_url: url,
          accessed_on: accessed,
          notes,
        };
      await p.api(path + (item.id ? "/" + item.id : ""), {
        method: item.id ? "PATCH" : "POST",
        body,
      });
      p.onDone();
    }, "Đã lưu danh mục và ghi audit.");
  };
  return (
    <Modal
      title={(item.id ? "Chỉnh sửa " : "Thêm ") + tabs[tab].toLowerCase()}
      onClose={p.onClose}
      wide
    >
      <form className="stack" onSubmit={submit}>
        {tab !== "guidelines" ? (
          <>
            <Field label="Tên">
              <input
                required
                maxLength={tab === "foods" ? 150 : 100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            {tab === "foods" && (
              <>
                <Field label="Nhóm thực phẩm">
                  <select
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {data.categories
                      .filter((c: Row) => c.active || c.id === category)
                      .map((c: Row) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field
                  label="Đơn vị cơ sở"
                  hint={
                    item.id
                      ? "Không thể thay đổi chiều đơn vị khi thực phẩm đã tạo."
                      : undefined
                  }
                >
                  <select
                    disabled={!!item.id}
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                  >
                    {data.units
                      .filter((u: Row) => Number(u.factor_to_base) === 1)
                      .map((u: Row) => (
                        <option key={u.id} value={u.id}>
                          {u.symbol}
                        </option>
                      ))}
                  </select>
                </Field>
              </>
            )}
            {item.id && (
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />{" "}
                Đang hoạt động
              </label>
            )}
          </>
        ) : (
          <>
            <div className="notice">
              <Info size={19} />
              Chỉ thêm nguồn đáng tin cậy, có điều kiện nhiệt độ và trạng thái
              rõ. Mốc tham khảo không phải hạn thật và không bảo đảm an toàn.
              Khi cập nhật nguồn, tạo hướng dẫn mới thay vì sửa lại hồ sơ đã
              liên kết.
            </div>
            <Field label="Thực phẩm chung">
              <select
                required
                value={food}
                onChange={(e) => setFood(e.target.value)}
              >
                <option value="">Chọn</option>
                {data.foods
                  .filter((f: Row) => f.active)
                  .map((f: Row) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Cách bảo quản">
              <select
                value={storage}
                onChange={(e) => setStorage(e.target.value)}
              >
                <option value="pantry">Nhiệt độ phòng</option>
                <option value="refrigerated">Ngăn mát</option>
                <option value="frozen">Ngăn đông</option>
                <option value="other">Khác</option>
              </select>
            </Field>
            <Field label="Trạng thái chế biến / điều kiện áp dụng">
              <input
                required
                maxLength={150}
                value={prep}
                onChange={(e) => setPrep(e.target.value)}
              />
            </Field>
            <Field label="Số ngày tham khảo">
              <input
                required
                type="number"
                min="1"
                max="3650"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </Field>
            <Field label="Tiêu đề nguồn">
              <input
                required
                maxLength={300}
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </Field>
            <Field label="Liên kết HTTPS nguồn chính thức">
              <input
                required
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </Field>
            <Field label="Ngày truy cập nguồn">
              <input
                type="date"
                required
                max={today()}
                value={accessed}
                onChange={(e) => setAccessed(e.target.value)}
              />
            </Field>
            <Field label="Ghi chú điều kiện và giới hạn">
              <textarea
                required
                maxLength={1500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </>
        )}
        <Result error={a.error} success={a.success} />
        <button className="btn primary" disabled={a.busy}>
          Lưu dữ liệu chung
        </button>
      </form>
    </Modal>
  );
}
function AdminRecipeForm(
  p: PageProps & {
    data: Row;
    item: Row;
    onClose: () => void;
    onDone: () => void;
  },
) {
  const feed = useResource<Row | null>(
    () =>
      p.item.id ? p.api("/admin/recipes/" + p.item.id) : Promise.resolve(null),
    [p.item.id],
  );
  const [name, setName] = useState(""),
    [servings, setServings] = useState("2"),
    [minutes, setMinutes] = useState("20"),
    [ingredients, setIngredients] = useState<Row[]>([
      { food_id: "", quantity_base: "", optional: false },
    ]),
    [steps, setSteps] = useState("");
  const a = useAction();
  useEffect(() => {
    if (feed.value) {
      const d = feed.value;
      setName(d.recipe.name);
      setServings(String(d.recipe.base_servings));
      setMinutes(String(d.recipe.cook_minutes ?? 20));
      setIngredients(
        d.ingredients.map((i: Row) => ({
          ...i,
          quantity_base: String(i.quantity_base),
        })),
      );
      setSteps(d.steps.map((s: Row) => s.instruction).join("\n"));
    }
  }, [feed.value]);
  return (
    <Modal
      title={p.item.id ? "Sửa công thức công khai" : "Thêm công thức công khai"}
      subtitle="Công thức chỉ xuất hiện sau khi đã có nguyên liệu bắt buộc/định lượng và các bước hợp lệ. Không phải chứng nhận dinh dưỡng."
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
            void a.run(async () => {
              await p.api(
                "/admin/recipes" + (p.item.id ? "/" + p.item.id : ""),
                {
                  method: p.item.id ? "PUT" : "POST",
                  body: {
                    name,
                    base_servings: Number(servings),
                    cook_minutes: Number(minutes),
                    ingredients: ingredients.map((i) => ({
                      food_id: i.food_id,
                      quantity_base: Number(i.quantity_base),
                      optional: i.optional,
                    })),
                    steps: steps
                      .split("\n")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  },
                },
              );
              p.onDone();
            }, "Đã kiểm tra dữ liệu và công khai công thức.");
          }}
        >
          <Field label="Tên món">
            <input
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="form-grid">
            <Field label="Phần ăn">
              <input
                type="number"
                required
                min="0.1"
                step="0.1"
                value={servings}
                onChange={(e) => setServings(e.target.value)}
              />
            </Field>
            <Field label="Thời gian phút">
              <input
                type="number"
                required
                min="1"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
          </div>
          {ingredients.map((i, j) => (
            <section className="line-editor" key={j}>
              <Field label="Nguyên liệu chung">
                <select
                  required
                  value={i.food_id}
                  onChange={(e) =>
                    setIngredients((a) =>
                      a.map((v, k) =>
                        j === k ? { ...v, food_id: e.target.value } : v,
                      ),
                    )
                  }
                >
                  <option value="">Chọn</option>
                  {p.data.foods
                    .filter((f: Row) => f.active)
                    .map((f: Row) => (
                      <option key={f.id} value={f.id}>
                        {f.name} (
                        {
                          p.data.units.find((u: Row) => u.id === f.base_unit_id)
                            ?.symbol
                        }
                        )
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Lượng cơ sở">
                <input
                  type="number"
                  required
                  step="0.000001"
                  min="0.000001"
                  value={i.quantity_base}
                  onChange={(e) =>
                    setIngredients((a) =>
                      a.map((v, k) =>
                        j === k ? { ...v, quantity_base: e.target.value } : v,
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
                    setIngredients((a) =>
                      a.map((v, k) =>
                        j === k ? { ...v, optional: e.target.checked } : v,
                      ),
                    )
                  }
                />{" "}
                Tùy chọn
              </label>
              {ingredients.length > 1 && (
                <button
                  className="text-btn danger-text"
                  type="button"
                  onClick={() =>
                    setIngredients((a) => a.filter((_, k) => j !== k))
                  }
                >
                  Xóa
                </button>
              )}
            </section>
          ))}
          <button
            type="button"
            className="btn secondary"
            onClick={() =>
              setIngredients((a) => [
                ...a,
                { food_id: "", quantity_base: "", optional: false },
              ])
            }
          >
            Thêm nguyên liệu
          </button>
          <Field label="Các bước (mỗi dòng một bước)">
            <textarea
              required
              rows={5}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
            />
          </Field>
          <Result error={a.error} success={a.success} />
          <button className="btn primary" disabled={a.busy}>
            Xác nhận và công khai
          </button>
        </form>
      )}
    </Modal>
  );
}
