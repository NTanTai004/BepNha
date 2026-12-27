import { useEffect, useRef, useState } from "react";
import {
  Search,
  Plus,
  ScanBarcode,
  Camera,
  ReceiptText,
  PencilLine,
  Trash2,
  ImagePlus,
  ChevronLeft,
  ArrowRight,
  Check,
  Info,
  Box,
  Filter,
  History,
  SlidersHorizontal,
} from "lucide-react";
import type { PageProps } from "./main";
import { today, plusDays, dayLabel, number, type Row, type Api } from "./api";
import {
  Cover,
  Empty,
  Field,
  Loading,
  ErrorBox,
  Modal,
  SectionTitle,
  Result,
  useAction,
  useResource,
  Expiry,
  Qty,
} from "./ui";
import { recognizeFoodPhoto } from "./photo-recognition";
import { parseReceipt } from "./receipt-parser";
import { parseLabelExpiry } from "./label-parser";
export type Catalog = {
  foods: (Row & { id: string; name: string })[];
  units: (Row & { id: string; symbol: string; dimension: string })[];
  categories: Row[];
  locations: Row[];
};
export type Line = {
  food_id: string;
  quantity_input: string;
  input_unit_id: string;
  location_id: string;
  acquired_on: string;
  is_estimated: boolean;
  actual_expiry_on: string;
  reference_use_by_on: string;
  reference_note: string;
  reference_guideline_id: string;
  total_price: string;
  shopping_item_id?: string;
  raw_name?: string;
};
export const blankLine = (c: Catalog, food?: Row): Line => ({
  food_id: food?.id ?? "",
  quantity_input: "",
  input_unit_id: food?.base_unit_id ?? "",
  location_id: c.locations[0]?.id ?? "",
  acquired_on: today(),
  is_estimated: false,
  actual_expiry_on: "",
  reference_use_by_on: "",
  reference_note: "",
  reference_guideline_id: "",
  total_price: "",
});
export const serializeLine = (l: Line) => ({
  ...l,
  quantity_input: Number(l.quantity_input),
  actual_expiry_on: l.actual_expiry_on || null,
  reference_use_by_on: l.reference_use_by_on || null,
  reference_note: l.reference_use_by_on ? l.reference_note || null : null,
  reference_guideline_id: l.reference_use_by_on
    ? l.reference_guideline_id || null
    : null,
  total_price: l.total_price === "" ? null : Number(l.total_price),
});
export function LineEditor({
  line,
  lIndex,
  catalog,
  api,
  path,
  onChange,
  onRemove,
  showFood = true,
  shoppingItems,
}: {
  line: Line;
  lIndex: number;
  catalog: Catalog;
  api: Api;
  path: string;
  onChange: (line: Line) => void;
  onRemove?: () => void;
  showFood?: boolean;
  shoppingItems?: Row[];
}) {
  const [guides, setGuides] = useState<Row[]>([]),
    [guidesLoaded, setGuidesLoaded] = useState(false);
  const food = catalog.foods.find((f) => f.id === line.food_id);
  const location = catalog.locations.find((l) => l.id === line.location_id);
  const patch = (b: Partial<Line>) => onChange({ ...line, ...b });
  useEffect(() => {
    setGuides([]);
    setGuidesLoaded(false);
    if (line.food_id)
      api(path + "/guidelines/" + line.food_id)
        .then(setGuides)
        .catch(() => {})
        .finally(() => setGuidesLoaded(true));
  }, [line.food_id, path, api]);
  const applicable = guides.filter(
    (g) => g.storage_type === location?.storage_type,
  );
  return (
    <section className="line-editor">
      <div className="row between">
        <strong>Thực phẩm {lIndex + 1}</strong>
        {onRemove && (
          <button
            type="button"
            className="icon-btn danger-text"
            onClick={onRemove}
            aria-label={`Xóa dòng ${lIndex + 1}`}
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>
      {showFood ? (
        <Field label="Tên thực phẩm">
          <select
            value={line.food_id}
            required
            onChange={(e) => {
              const f = catalog.foods.find((f) => f.id === e.target.value);
              patch({
                food_id: e.target.value,
                shopping_item_id: undefined,
                input_unit_id: f?.base_unit_id ?? "",
                reference_guideline_id: "",
                reference_use_by_on: "",
                reference_note: "",
              });
            }}
          >
            <option value="">Chọn thực phẩm</option>
            {catalog.foods.map((f) => (
              <option value={f.id} key={f.id}>
                {f.name} ({f.unit_symbol})
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p className="strong">{food?.name}</p>
      )}
      <div className="form-grid">
        <Field label="Số lượng">
          <input
            type="number"
            step="0.000001"
            min="0.000001"
            required
            value={line.quantity_input}
            onChange={(e) => patch({ quantity_input: e.target.value })}
          />
        </Field>
        <Field label="Đơn vị">
          <select
            required
            value={line.input_unit_id}
            onChange={(e) => patch({ input_unit_id: e.target.value })}
          >
            <option value="">Chọn đơn vị</option>
            {catalog.units
              .filter((u) => !food || u.dimension === food.dimension)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.symbol}
                </option>
              ))}
          </select>
        </Field>
      </div>
      <label className="check-label">
        <input
          type="checkbox"
          checked={line.is_estimated}
          onChange={(e) => patch({ is_estimated: e.target.checked })}
        />{" "}
        Đây là lượng ước tính (không chắc chắn)
      </label>
      <div className="form-grid">
        <Field label="Vị trí bảo quản">
          <select
            required
            value={line.location_id}
            onChange={(e) =>
              patch({
                location_id: e.target.value,
                reference_guideline_id: "",
                reference_use_by_on: "",
                reference_note: "",
              })
            }
          >
            {catalog.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ngày mua/nhập">
          <input
            type="date"
            value={line.acquired_on}
            max={today()}
            required
            onChange={(e) =>
              patch({
                acquired_on: e.target.value,
                reference_guideline_id: "",
                reference_use_by_on: "",
                reference_note: "",
              })
            }
          />
        </Field>
        <Field
          label="Hạn thật trên nhãn"
          hint="Bỏ trống nếu không có thông tin."
        >
          <input
            type="date"
            value={line.actual_expiry_on}
            onChange={(e) => patch({ actual_expiry_on: e.target.value })}
          />
        </Field>
        <Field label="Tổng giá (VNĐ, nếu biết)">
          <input
            type="number"
            min="0"
            step="1"
            value={line.total_price}
            placeholder="Không bắt buộc"
            onChange={(e) => patch({ total_price: e.target.value })}
          />
        </Field>
      </div>
      {shoppingItems && (
        <Field
          label="Đối chiếu với danh sách mua (tùy chọn)"
          hint="Chỉ liên kết nếu bạn xác nhận đây là cùng lần mua; mục đã nhập kho không được nhập lại."
        >
          <select
            value={line.shopping_item_id ?? ""}
            onChange={(e) =>
              patch({ shopping_item_id: e.target.value || undefined })
            }
          >
            <option value="">Không liên kết</option>
            {shoppingItems
              .filter((i) => i.food_id === line.food_id && !i.imported_at)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.food_name} · {number(i.needed_qty_base)} {i.unit_symbol}{" "}
                  {i.checked_at ? "(đã đánh dấu)" : "(chưa đánh dấu)"}
                </option>
              ))}
          </select>
        </Field>
      )}
      <details open={!!line.reference_use_by_on}>
        <summary>Mốc bảo quản tham khảo (không phải hạn thật)</summary>
        <div className="stack small-stack">
          <p className="muted">
            Không dùng mốc ước tính để khẳng định thực phẩm an toàn. Kiểm tra
            tình trạng bảo quản thực tế.
          </p>
          {applicable.map((g) => (
            <div className="notice" key={g.id}>
              <Info size={19} />
              <div>
                <b>
                  {g.duration_days} ngày · {g.preparation_state}
                </b>
                <p>{g.notes}</p>
                <p>
                  Nguồn:{" "}
                  <a href={g.source_url} target="_blank" rel="noreferrer">
                    {g.source_title}
                  </a>
                </p>
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Bạn xác nhận thực phẩm và điều kiện bảo quản phù hợp chính xác với hướng dẫn này?",
                      )
                    )
                      patch({
                        reference_use_by_on: plusDays(
                          line.acquired_on,
                          g.duration_days,
                        ),
                        reference_guideline_id: g.id,
                        reference_note: "",
                      });
                  }}
                >
                  Áp dụng tham khảo
                </button>
              </div>
            </div>
          ))}
          {guidesLoaded && food && !applicable.length && (
            <small className="muted">
              Chưa có hướng dẫn nguồn đã xác minh cho vị trí này.
            </small>
          )}
          <Field label="Mốc do bạn xác nhận">
            <input
              type="date"
              value={line.reference_use_by_on}
              onChange={(e) =>
                patch({
                  reference_use_by_on: e.target.value,
                  reference_guideline_id: "",
                })
              }
            />
          </Field>
          {line.reference_use_by_on && !line.reference_guideline_id && (
            <Field label="Nguồn/ghi chú tham khảo">
              <input
                required
                maxLength={500}
                value={line.reference_note}
                onChange={(e) => patch({ reference_note: e.target.value })}
              />
            </Field>
          )}
        </div>
      </details>
    </section>
  );
}
function FoodForm({
  catalog,
  api,
  path,
  onDone,
}: {
  catalog: Catalog;
  api: Api;
  path: string;
  onDone: (f: Row) => void;
}) {
  const [name, setName] = useState(""),
    [category, setCategory] = useState(catalog.categories[0]?.id ?? ""),
    [unit, setUnit] = useState(
      catalog.units.find((u) => u.symbol === "g")?.id ?? "",
    );
  const a = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const f = await api(path + "/foods", {
            method: "POST",
            body: { name, category_id: category, base_unit_id: unit },
          });
          onDone(f);
        });
      }}
    >
      <Field label="Tên thực phẩm mới">
        <input
          required
          maxLength={150}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Nhóm thực phẩm">
        <select
          required
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {catalog.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Đơn vị cơ sở">
        <select required value={unit} onChange={(e) => setUnit(e.target.value)}>
          {catalog.units
            .filter((u) => Number(u.factor_to_base) === 1)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.symbol}
              </option>
            ))}
        </select>
      </Field>
      <Result error={a.error} success={a.success} />
      <button className="btn primary" disabled={a.busy}>
        Thêm vào danh mục
      </button>
    </form>
  );
}
const methods = [
  {
    id: "manual",
    title: "Nhập thủ công",
    description: "Thêm nhanh món trong kho",
    Icon: PencilLine,
  },
  {
    id: "receipt",
    title: "Chụp hóa đơn",
    description: "OCR đọc chữ và kiểm tra lại",
    Icon: ReceiptText,
  },
  {
    id: "barcode",
    title: "Quét mã vạch / nhãn",
    description: "Tìm sản phẩm theo mã vạch",
    Icon: ScanBarcode,
  },
  {
    id: "photo",
    title: "Chụp thực phẩm",
    description: "Nhận diện một số loại đồ ăn trên thiết bị",
    Icon: Camera,
  },
];
export function IntakeMenu(p: PageProps & { onClose: () => void }) {
  const { api, space, onClose, refresh } = p;
  const path = `/spaces/${space.id}`;
  const resource = useResource<Catalog>(
    () => api(path + "/catalog"),
    [path, api],
  );
  const [method, setMethod] = useState(""),
    [lines, setLines] = useState<Line[]>([]),
    [draft, setDraft] = useState<Row | null>(null),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(""),
    [ocr, setOcr] = useState(""),
    [status, setStatus] = useState(""),
    [code, setCode] = useState(""),
    [lookup, setLookup] = useState<Row | null>(null),
    [photoMatches, setPhotoMatches] = useState<
      { label: string; confidence: number }[]
    >([]),
    [createFood, setCreateFood] = useState(false),
    [ack, setAck] = useState(false),
    [history, setHistory] = useState(false),
    [labelDate, setLabelDate] = useState<string | null>(null),
    [labelText, setLabelText] = useState("");
  const shopping = useResource(
    () =>
      method === "receipt"
        ? api(path + "/shopping-lists")
        : Promise.resolve({ items: [] }),
    [path, method],
  );
  const key = useRef(crypto.randomUUID());
  const a = useAction();
  const c = resource.value;
  const duplicate = new Set(lines.map((l) => l.food_id));
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const selectMethod = (m: string) => {
    if (!c) return;
    setMethod(m);
    setLines([blankLine(c)]);
    setDraft(null);
    setAck(false);
    key.current = crypto.randomUUID();
    setStatus("");
    setFile(null);
    setOcr("");
    setCode("");
    setLookup(null);
    setPhotoMatches([]);
    setLabelDate(null);
    setLabelText("");
  };
  async function scanBarcode(f: File) {
    setFile(f);
    setStatus("Đang đọc mã vạch từ ảnh...");
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const url = URL.createObjectURL(f);
      try {
        const r = await new BrowserMultiFormatReader().decodeFromImageUrl(url);
        const value = r.getText();
        if (!/^\d{8,14}$/.test(value)) {
          setStatus("Mã không phải GTIN dạng số; vui lòng đọc nhãn trực tiếp.");
          return;
        }
        setCode(value);
        await getBarcode(value);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      setStatus("Chưa đọc được mã; nhập dãy số dưới mã vạch bằng tay.");
    }
  }
  async function getBarcode(value = code) {
    await a.run(async () => {
      const b = await api(
        path + "/barcode/" + encodeURIComponent(value.trim()),
      );
      setLookup(b);
      setStatus(b.message ?? "Đã tìm trong danh mục. Chưa có hạn trên nhãn.");
      if (b.food_id && c) {
        const food = c.foods.find((f) => f.id === b.food_id);
        if (food) {
          setLines([
            {
              ...blankLine(c, food),
              quantity_input: b.package_quantity
                ? String(b.package_quantity)
                : "",
              input_unit_id: b.package_unit_id ?? food.base_unit_id,
            },
          ]);
        }
      }
    }, "Đã tra cứu mã vạch.");
  }
  async function scanReceipt(f: File) {
    setFile(f);
    setStatus("Đang tải bộ OCR miễn phí và đọc chữ...");
    let worker: any;
    try {
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("vie+eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/core",
        langPath: "/ocr/lang",
        workerBlobURL: false,
        logger: (m) => {
          if (m.status === "recognizing text")
            setStatus(`Đang đọc hóa đơn ${Math.round(m.progress * 100)}%`);
        },
      });
      const out = await worker.recognize(f);
      setOcr(out.data.text);
      setStatus(
        "Đã đọc chữ. Kiểm tra lại tên, lượng, hạn và từng dòng trước khi lưu.",
      );
      if (c) {
        const matches = parseReceipt(out.data.text, c);
        if (matches.length)
          setLines(
            matches.map((m) => ({
              ...blankLine(
                c,
                c.foods.find((f) => f.id === m.food_id),
              ),
              ...m,
            })),
          );
      }
    } catch {
      setStatus(
        "OCR không đọc được ảnh hoặc tải bộ ngôn ngữ thất bại. Bạn vẫn có thể nhập tay.",
      );
    } finally {
      await worker?.terminate();
    }
  }
  async function scanLabel(f: File) {
    setFile(f);
    setLabelDate(null);
    setLabelText("");
    setStatus("Đang đọc ngày trên nhãn bằng OCR...");
    let worker: any;
    try {
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("vie+eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/core",
        langPath: "/ocr/lang",
        workerBlobURL: false,
      });
      const result = await worker.recognize(f);
      setLabelText(result.data.text);
      const candidate = parseLabelExpiry(result.data.text);
      setLabelDate(candidate);
      setStatus(
        candidate
          ? "Đọc được ngày ghi cạnh HSD/EXP. So sánh với nhãn thật trước khi áp dụng."
          : "Chưa thấy hạn dùng đầy đủ và rõ ràng. Nhập tay nếu đọc được nhãn; không dùng NSX hoặc best before thay hạn thật.",
      );
    } catch {
      setStatus("Không đọc được nhãn; nhập hạn thực tế bằng tay nếu biết.");
    } finally {
      await worker?.terminate();
    }
  }
  async function scanPhoto(f: File) {
    setFile(f);
    setStatus(
      "Đang tải mô hình miễn phí và phân tích ảnh trên thiết bị (hỗ trợ một số nhóm như chuối, táo, cam, cà rốt...).",
    );
    try {
      const detected = await recognizeFoodPhoto(f);
      setPhotoMatches(detected);
      setStatus(
        detected.length
          ? "Gợi ý từ mô hình. Kiểm tra lại thực phẩm; không có dự đoán số lượng hay hạn dùng."
          : "Chưa nhận diện được loại thực phẩm phù hợp. Chọn hoặc thêm tên thủ công.",
      );
      if (c) {
        const foods = c.foods.filter((x) =>
          detected.some((d) => d.label.toLowerCase() === x.name.toLowerCase()),
        );
        if (foods.length) setLines(foods.map((food) => blankLine(c, food)));
      }
    } catch {
      setStatus(
        "Không tải được mô hình hoặc ảnh không hỗ trợ. Bạn có thể chọn tên thực phẩm bằng tay.",
      );
    }
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c) return;
    await a.run(async () => {
      const body = {
        method,
        lines: lines.map(serializeLine),
        ...(draft ? { revision: draft.revision } : {}),
      };
      const next = draft
        ? await api(path + "/intake-batches/" + draft.id, {
            method: "PUT",
            body,
          })
        : await api(path + "/intake-batches", {
            method: "POST",
            body,
            key: key.current,
          });
      setDraft(next);
    }, "Bản nháp đã được lưu. Kho chưa thay đổi.");
  };
  const confirm = async () => {
    if (!draft) return;
    await a.run(async () => {
      await api(path + "/intake-batches/" + draft.id + "/confirm", {
        method: "POST",
        body: { revision: draft.revision, acknowledge_duplicate_source: ack },
      });
      refresh();
      onClose();
    }, "Đã nhập thực phẩm vào kho.");
  };
  const pending = useResource<Row[]>(
    () => api(path + "/intake-batches"),
    [path, history],
  );
  const resume = async (d: Row) => {
    await a.run(async () => {
      const { batch, lines: raw } = await api(path + "/intake-batches/" + d.id);
      setMethod(batch.method);
      setLines(
        raw.map((l: Row) => ({
          food_id: l.food_id ?? "",
          location_id: l.location_id ?? "",
          quantity_input: String(l.quantity_input ?? ""),
          input_unit_id: l.input_unit_id ?? "",
          is_estimated: l.is_estimated,
          acquired_on: l.acquired_date,
          actual_expiry_on: l.expiry_date ?? "",
          reference_use_by_on: l.reference_date ?? "",
          reference_note: l.reference_note ?? "",
          reference_guideline_id: l.reference_guideline_id ?? "",
          total_price: l.total_price == null ? "" : String(l.total_price),
          shopping_item_id: l.shopping_item_id ?? undefined,
        })),
      );
      setDraft(batch);
      setHistory(false);
    }, "Đã mở bản nháp.");
  };
  return (
    <Modal
      title={
        method
          ? (methods.find((m) => m.id === method)?.title ??
            "Xác nhận nhập thực phẩm")
          : "Nhập thực phẩm"
      }
      subtitle={
        method
          ? "Kiểm tra thông tin trước khi đưa vào tủ thực phẩm."
          : "Chọn cách nhập phù hợp với bạn."
      }
      wide={!!method}
      onClose={onClose}
    >
      {resource.loading ? (
        <Loading />
      ) : !c ? (
        <ErrorBox error={resource.error} />
      ) : !method ? (
        <>
          <div className="menu-grid intake-options">
            {methods.map(({ id, title, description, Icon }) => (
              <button
                className="menu-tile"
                key={id}
                onClick={() => selectMethod(id)}
              >
                <span className="tile-icon">
                  <Icon size={26} />
                </span>
                <b>{title}</b>
                <small>{description}</small>
                <ArrowRight size={17} />
              </button>
            ))}
          </div>
          <button
            className="btn secondary"
            onClick={() => setHistory(!history)}
          >
            <History size={18} /> Bản nháp và lịch sử
          </button>
          {history && (
            <div className="stack">
              {pending.value?.map((d) => (
                <div className="row between" key={d.id}>
                  <div>
                    {methods.find((m) => m.id === d.method)?.title ?? d.method}
                    <small className="muted">
                      {" "}
                      · {new Date(d.created_at).toLocaleString("vi-VN")} ·{" "}
                      {d.status === "draft"
                        ? "Nháp"
                        : d.status === "confirmed"
                          ? "Đã nhập"
                          : "Đã hủy"}
                    </small>
                  </div>
                  {d.status === "draft" && (
                    <button className="btn small" onClick={() => resume(d)}>
                      Mở lại
                    </button>
                  )}
                </div>
              ))}
              {!pending.value?.length && <Empty />}
            </div>
          )}
        </>
      ) : (
        <>
          <button
            className="text-btn row"
            onClick={() => {
              setMethod("");
              setDraft(null);
              a.clear();
            }}
          >
            <ChevronLeft size={18} /> Đổi phương thức
          </button>
          {["receipt", "photo", "barcode"].includes(method) && (
            <section className="scan-card">
              <label className="upload">
                <ImagePlus size={29} />
                <b>
                  {method === "receipt"
                    ? "Chọn ảnh hóa đơn"
                    : method === "barcode"
                      ? "Chụp mã vạch"
                      : "Chọn ảnh thực phẩm"}
                </b>
                <span>Ảnh từ máy hoặc camera điện thoại</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 12 * 1024 * 1024) {
                        setStatus("Ảnh tối đa 12 MB.");
                        return;
                      }
                      void (method === "receipt"
                        ? scanReceipt(f)
                        : method === "photo"
                          ? scanPhoto(f)
                          : scanBarcode(f));
                    }
                  }}
                />
              </label>
              {preview && (
                <img
                  className="scan-preview"
                  src={preview}
                  alt="Ảnh vừa chọn"
                />
              )}
              {status && (
                <p className="muted" role="status">
                  {status}
                </p>
              )}
              {method === "receipt" && ocr && (
                <Field label="Văn bản OCR (có thể sai)">
                  <textarea
                    rows={4}
                    value={ocr}
                    onChange={(e) => setOcr(e.target.value)}
                  />
                </Field>
              )}
              {method === "barcode" && (
                <>
                  <div className="row">
                    <input
                      aria-label="Mã vạch"
                      placeholder="Nhập 8–14 chữ số"
                      inputMode="numeric"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                    <button
                      className="btn primary"
                      type="button"
                      disabled={!/^\d{8,14}$/.test(code) || a.busy}
                      onClick={() => getBarcode()}
                    >
                      Tra mã
                    </button>
                  </div>
                  <label className="upload label-upload">
                    <ReceiptText size={21} />
                    <b>Chụp hạn in trên nhãn</b>
                    <span>Chỉ gợi ý ngày đầy đủ có ghi HSD/EXP.</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f && f.size <= 12 * 1024 * 1024) void scanLabel(f);
                      }}
                    />
                  </label>
                  {labelText && (
                    <Field label="OCR nhãn (có thể sai)">
                      <textarea readOnly rows={3} value={labelText} />
                    </Field>
                  )}
                  {labelDate && (
                    <div className="notice">
                      <Info size={18} />
                      <div>
                        <b>HSD gợi ý: {dayLabel(labelDate)}</b>
                        <p>Kiểm tra đúng ngày và lô trên bao bì.</p>
                        <button
                          className="btn secondary small"
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                "Bạn xác nhận hạn trên nhãn thật của dòng đầu tiên đúng là " +
                                  dayLabel(labelDate) +
                                  "?",
                              )
                            ) {
                              setLines((ls) =>
                                ls.map((l, i) =>
                                  i === 0
                                    ? { ...l, actual_expiry_on: labelDate }
                                    : l,
                                ),
                              );
                              if (draft)
                                setDraft((d) =>
                                  d ? { ...d, dirty: true } : d,
                                );
                              setLabelDate(null);
                            }
                          }}
                        >
                          Áp dụng cho dòng đầu tiên
                        </button>
                      </div>
                    </div>
                  )}
                  {lookup?.found && (
                    <div className="notice">
                      <div>
                        <b>{lookup.product_name}</b>
                        <p>
                          {lookup.brand} {lookup.package_label}
                        </p>
                        <small>
                          Nguồn: {lookup.source_name}. Không xác định hạn trên
                          nhãn; hãy chọn đúng thực phẩm trong danh mục.
                        </small>
                      </div>
                    </div>
                  )}
                </>
              )}
              {photoMatches.length > 0 && (
                <div className="pills">
                  {photoMatches.map((m) => (
                    <span className="pill green" key={m.label}>
                      {m.label} · {Math.round(m.confidence * 100)}%
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}
          {createFood ? (
            <section className="card inset">
              <h3>Thêm thực phẩm chưa có trong danh mục</h3>
              <FoodForm
                catalog={c}
                api={api}
                path={path}
                onDone={() => {
                  resource.refresh();
                  setCreateFood(false);
                }}
              />
            </section>
          ) : (
            <button
              type="button"
              className="text-btn"
              onClick={() => setCreateFood(true)}
            >
              <Plus size={17} /> Thêm tên thực phẩm mới
            </button>
          )}
          <form onSubmit={submit} className="stack">
            {lines.map((line, i) => (
              <LineEditor
                key={i}
                catalog={c}
                line={line}
                lIndex={i}
                path={path}
                api={api}
                shoppingItems={
                  method === "receipt" ? shopping.value?.items : undefined
                }
                onChange={(line) => {
                  setLines((ls) => ls.map((l, j) => (j === i ? line : l)));
                  if (draft) setDraft((d) => (d ? { ...d, dirty: true } : d));
                }}
                onRemove={
                  lines.length > 1
                    ? () => {
                        setLines((ls) => ls.filter((_, j) => i !== j));
                        if (draft)
                          setDraft((d) => (d ? { ...d, dirty: true } : d));
                      }
                    : undefined
                }
              />
            ))}
            <button
              className="btn secondary"
              type="button"
              onClick={() => {
                setLines((l) => [...l, blankLine(c)]);
                if (draft) setDraft((d) => (d ? { ...d, dirty: true } : d));
              }}
            >
              <Plus size={18} /> Thêm dòng thực phẩm
            </button>
            <Result error={a.error} success={a.success} />
            <div className="notice">
              <Info size={20} />
              <div>
                Ảnh và mã vạch chỉ hỗ trợ nhận diện. Khi chưa xác nhận, thực
                phẩm chưa vào kho.{" "}
                {duplicate.size < lines.length
                  ? "Có nhiều dòng cùng loại: mỗi dòng là một lô riêng."
                  : ""}
              </div>
            </div>
            <button className="btn primary" disabled={a.busy}>
              {draft ? "Cập nhật bản nháp" : "Lưu bản nháp"}
            </button>
          </form>
          {draft && !draft.dirty && (
            <div className="confirm-area">
              <p>
                Bản nháp đã sẵn sàng. Xác nhận sẽ tạo lô thực phẩm và giao dịch
                nhập.
              </p>
              {["receipt", "photo"].includes(method) && (
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(e) => setAck(e.target.checked)}
                  />{" "}
                  Nếu hệ thống báo bản nhập tương tự, tôi xác nhận đây là lần
                  mua khác.
                </label>
              )}
              <button className="btn dark" disabled={a.busy} onClick={confirm}>
                <Check size={20} /> Xác nhận nhập kho
              </button>
              <button
                className="text-btn danger-text"
                onClick={() =>
                  void a.run(async () => {
                    await api(path + "/intake-batches/" + draft.id, {
                      method: "DELETE",
                    });
                    setDraft(null);
                    setMethod("");
                  }, "Đã hủy bản nháp.")
                }
              >
                Hủy bản nháp
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
export function Pantry(p: PageProps) {
  const { api, space, onIntake } = p;
  const path = `/spaces/${space.id}`;
  const inventory = useResource(() => api(path + "/inventory"), [path, api]);
  const catalog = useResource<Catalog>(
    () => api(path + "/catalog"),
    [path, api],
  );
  const [search, setSearch] = useState(""),
    [cat, setCat] = useState("Tất cả"),
    [filter, setFilter] = useState("all"),
    [selected, setSelected] = useState<string | null>(null),
    [newFood, setNewFood] = useState(false),
    [ledger, setLedger] = useState(false);
  const data = inventory.value,
    c = catalog.value;
  if (inventory.loading || catalog.loading) return <Loading />;
  if (!data || !c) return <ErrorBox error={inventory.error || catalog.error} />;
  const summary: Row[] = data.summary;
  const lots: Row[] = data.lots;
  const filtered = summary.filter(
    (f) =>
      f.food_name.toLowerCase().includes(search.toLowerCase()) &&
      (cat === "Tất cả" || f.category === cat) &&
      (filter === "all" ||
        (filter === "near" &&
          lots.some(
            (l) =>
              l.food_id === f.food_id &&
              (l.expiry_date || l.reference_date) &&
              (l.expiry_date || l.reference_date) <= plusDays(today(), 3),
          )) ||
        (filter === "low" &&
          data.low.some((l: Row) => l.food_id === f.food_id))),
  );
  const selectedFood = summary.find((f) => f.food_id === selected);
  return (
    <>
      <div className="toolbar">
        <div className="searchbox">
          <Search size={19} />
          <input
            aria-label="Tìm thực phẩm"
            placeholder="Tìm trong tủ thực phẩm..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Lọc trạng thái"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="near">Gần/đã qua hạn hoặc mốc</option>
          <option value="low">Dưới ngưỡng</option>
        </select>
        {space.role !== "viewer" && (
          <button className="btn primary" onClick={onIntake}>
            <Plus size={18} /> Thêm thực phẩm
          </button>
        )}
      </div>
      <div className="button-row" style={{ marginBottom: 12 }}>
        <button className="btn secondary small" onClick={() => setLedger(true)}>
          <History size={17} /> Lịch sử nhập/xuất
        </button>
      </div>
      <div className="pills filter-pills">
        {["Tất cả", ...c.categories.map((x) => x.name)].map((name) => (
          <button
            key={name}
            className={"chip " + (cat === name ? "on" : "")}
            onClick={() => setCat(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {filtered.length ? (
        <div className="food-grid">
          {filtered.map((f) => {
            const fl = lots.filter((l) => l.food_id === f.food_id);
            return (
              <button
                className="card food-card"
                key={f.food_id}
                onClick={() => setSelected(f.food_id)}
              >
                <Cover name={f.food_name} />
                <div className="food-content">
                  <span className="eyebrow">{f.category}</span>
                  <h3>{f.food_name}</h3>
                  <strong>
                    <Qty
                      qty={f.total_qty}
                      unit={f.unit_symbol}
                      estimated={Number(f.estimated_total_qty) > 0}
                    />
                  </strong>
                  <small>
                    {fl.length} lô · có thể dùng theo dữ liệu:{" "}
                    {number(f.available_qty)} {f.unit_symbol}
                  </small>
                  <div className="pills">{fl[0] && <Expiry lot={fl[0]} />}</div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <Empty
            title={
              summary.length
                ? "Không có thực phẩm phù hợp"
                : "Tủ thực phẩm còn trống"
            }
            description={
              summary.length
                ? "Thử đổi bộ lọc hoặc từ khóa."
                : "Bắt đầu bằng cách nhập vài món đang có ở nhà."
            }
            action={
              space.role !== "viewer" ? (
                <button className="btn primary" onClick={onIntake}>
                  <Plus size={18} /> Nhập thực phẩm
                </button>
              ) : undefined
            }
          />
        </div>
      )}
      {space.role !== "viewer" && (
        <p>
          <button className="text-btn" onClick={() => setNewFood(true)}>
            + Quản lý tên thực phẩm mới
          </button>
        </p>
      )}
      {ledger && (
        <LedgerDialog api={api} path={path} onClose={() => setLedger(false)} />
      )}
      {newFood && (
        <Modal title="Thêm tên thực phẩm" onClose={() => setNewFood(false)}>
          <FoodForm
            catalog={c}
            api={api}
            path={path}
            onDone={() => {
              catalog.refresh();
              setNewFood(false);
            }}
          />
        </Modal>
      )}
      {selectedFood && (
        <LotDialog
          food={selectedFood}
          lots={lots.filter((l) => l.food_id === selectedFood.food_id)}
          catalog={c}
          api={api}
          path={path}
          canWrite={space.role !== "viewer"}
          threshold={data.thresholds.find(
            (t: Row) => t.food_id === selectedFood.food_id,
          )}
          onClose={() => setSelected(null)}
          refresh={inventory.refresh}
        />
      )}
    </>
  );
}
function LotDialog({
  food,
  lots,
  catalog,
  api,
  path,
  canWrite,
  threshold,
  onClose,
  refresh,
}: {
  food: Row;
  lots: Row[];
  catalog: Catalog;
  api: Api;
  path: string;
  canWrite: boolean;
  threshold?: Row;
  onClose: () => void;
  refresh: () => void;
}) {
  const [selected, setSelected] = useState<Row | null>(null),
    [mode, setMode] = useState("consume"),
    [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [estimate, setEstimate] = useState(false),
    [allow, setAllow] = useState(false),
    [low, setLow] = useState(String(threshold?.min_qty_base ?? "")),
    [loc, setLoc] = useState(""),
    [expiry, setExpiry] = useState(""),
    [reference, setReference] = useState(""),
    [note, setNote] = useState("");
  const action = useAction(refresh);
  const key = useRef(crypto.randomUUID());
  const choose = (l: Row) => {
    setSelected(l);
    setLoc(l.location_id);
    setExpiry(l.expiry_date ?? "");
    setReference(l.reference_date ?? "");
    setNote(l.reference_note ?? "");
    setMode("consume");
    setAmount("");
    setReason("");
    setAllow(false);
    key.current = crypto.randomUUID();
  };
  return (
    <Modal
      title={food.food_name}
      subtitle={`${number(food.total_qty)} ${food.unit_symbol} · ${lots.length} lô trong kho`}
      onClose={onClose}
      wide
    >
      <div className="stack">
        {lots.map((l) => (
          <div className="lot-row" key={l.id}>
            <div>
              <b>
                {number(l.remaining_qty)} {l.unit_symbol}
                {l.is_estimated ? " (ước tính)" : ""}
              </b>
              <p>
                {l.location} · Ngày nhập {dayLabel(l.acquired_date)}
              </p>
              <Expiry lot={l} />
              {l.expiry_date && (
                <small> Hạn nhãn: {dayLabel(l.expiry_date)}</small>
              )}
              {l.reference_date && (
                <small> Mốc tham khảo: {dayLabel(l.reference_date)}</small>
              )}
            </div>
            {canWrite && (
              <button className="btn small secondary" onClick={() => choose(l)}>
                Cập nhật lô
              </button>
            )}
          </div>
        ))}
        {canWrite && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(
                () =>
                  api(path + "/thresholds/" + food.food_id, {
                    method: "PUT",
                    body: { min_qty_base: Number(low) },
                  }),
                "Đã lưu ngưỡng cảnh báo.",
              );
            }}
          >
            <Field label={`Ngưỡng sắp hết (${food.unit_symbol})`}>
              <input
                type="number"
                min="0"
                step="0.000001"
                value={low}
                required
                onChange={(e) => setLow(e.target.value)}
              />
            </Field>
            <button className="btn secondary" disabled={action.busy}>
              Lưu ngưỡng
            </button>
          </form>
        )}
        {selected && (
          <section className="card inset">
            <h3>Thay đổi lô đã chọn</h3>
            <div className="pills">
              {["consume", "discard", "adjust", "increase", "details"].map(
                (m) => (
                  <button
                    className={"chip " + (mode === m ? "on" : "")}
                    key={m}
                    onClick={() => setMode(m)}
                  >
                    {
                      (
                        {
                          consume: "Sử dụng",
                          discard: "Loại bỏ",
                          adjust: "Giảm lượng",
                          increase: "Bổ sung",
                          details: "Hạn & vị trí",
                        } as Row
                      )[m]
                    }
                  </button>
                ),
              )}
            </div>
            {mode === "details" ? (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void action.run(async () => {
                    await api(path + "/lots/" + selected.id, {
                      method: "PATCH",
                      body: {
                        location_id: loc,
                        actual_expiry_on: expiry || null,
                        reference_use_by_on: reference || null,
                        reference_note: reference ? note || null : null,
                        reference_guideline_id:
                          reference === selected.reference_date
                            ? selected.reference_guideline_id
                            : null,
                      },
                    });
                    setSelected(null);
                  }, "Đã cập nhật thông tin lô.");
                }}
              >
                <Field label="Vị trí">
                  <select value={loc} onChange={(e) => setLoc(e.target.value)}>
                    {catalog.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Hạn trên nhãn">
                  <input
                    type="date"
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value)}
                  />
                </Field>
                <Field label="Mốc tham khảo">
                  <input
                    type="date"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </Field>
                {reference && (
                  <Field label="Ghi chú nguồn">
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </Field>
                )}
                <button className="btn primary" disabled={action.busy}>
                  Lưu thông tin
                </button>
              </form>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!window.confirm("Xác nhận thay đổi số lượng của lô này?"))
                    return;
                  void action.run(async () => {
                    await api(path + "/stock-adjustments", {
                      method: "POST",
                      key: key.current,
                      body: {
                        lot_id: selected.id,
                        delta: Number(amount) * (mode === "increase" ? 1 : -1),
                        kind: mode === "increase" ? "adjust" : mode,
                        reason,
                        is_estimated: estimate,
                        allow_reference_past: allow,
                      },
                    });
                    setSelected(null);
                  }, "Đã lưu giao dịch kho.");
                }}
              >
                <Field label={`Lượng (${food.unit_symbol})`}>
                  <input
                    required
                    type="number"
                    min="0.000001"
                    step="0.000001"
                    max={
                      mode === "increase"
                        ? undefined
                        : Number(selected.remaining_qty)
                    }
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
                <Field label="Lý do thay đổi">
                  <input
                    required
                    maxLength={400}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={estimate}
                    onChange={(e) => setEstimate(e.target.checked)}
                  />{" "}
                  Lượng ước tính
                </label>
                {mode === "consume" &&
                  selected.reference_date &&
                  selected.reference_date < today() &&
                  !selected.expiry_date && (
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={allow}
                        onChange={(e) => setAllow(e.target.checked)}
                      />{" "}
                      Tôi đã kiểm tra tình trạng; cho phép lô qua mốc tham khảo
                      (không áp dụng hạn thật).
                    </label>
                  )}
                <button className="btn primary" disabled={action.busy}>
                  Ghi nhận thay đổi
                </button>
              </form>
            )}
          </section>
        )}
        <Result error={action.error} success={action.success} />
      </div>
    </Modal>
  );
}

function LedgerDialog({
  api,
  path,
  onClose,
}: {
  api: Api;
  path: string;
  onClose: () => void;
}) {
  const feed = useResource<Row[]>(() => api(path + "/movements"), [path]);
  const names: Record<string, string> = {
    intake: "Nhập",
    purchase: "Mua hàng",
    cook: "Nấu",
    adjust: "Điều chỉnh",
    discard: "Bỏ đi",
    consume: "Sử dụng",
  };
  return (
    <Modal
      title="Lịch sử nhập và xuất kho"
      subtitle="Giao dịch đã ghi nhận bất biến. Hiển thị tối đa 100 biến động gần nhất."
      onClose={onClose}
      wide
    >
      {feed.loading ? (
        <Loading />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : !feed.value?.length ? (
        <Empty title="Chưa có giao dịch" />
      ) : (
        feed.value.map((m) => (
          <div className="row between simple-row" key={m.id}>
            <div>
              <b>
                {m.food_name} · {names[m.kind] ?? m.kind}
              </b>
              <p>
                {m.actor_name} ·{" "}
                {new Date(m.created_at).toLocaleString("vi-VN")}
              </p>
              {m.reason && <small>Lý do: {m.reason}</small>}
            </div>
            <div>
              <strong>
                {Number(m.delta_qty) > 0 ? "+" : ""}
                {number(m.delta_qty)} {m.unit_symbol}
              </strong>
              <p>
                Còn {number(m.quantity_after)} {m.unit_symbol}
                {m.is_estimated ? " (ước tính)" : ""}
              </p>
            </div>
          </div>
        ))
      )}
    </Modal>
  );
}
