import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  CheckCircle2,
  CircleAlert,
  X,
  LoaderCircle,
  Utensils,
  PackageOpen,
  Leaf,
  ChevronRight,
} from "lucide-react";
import { number, imageFor, dayLabel, today, type Row } from "./api";
export function Brand({ small = false }: { small?: boolean }) {
  return (
    <div className="brand">
      <img src="/icon.svg" alt="" />
      <span>
        <b>Bếp Nhà</b>
        {!small && <em>Thêm yêu mỗi bữa</em>}
      </span>
    </div>
  );
}
export function Cover({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  const pic = imageFor(name);
  return (
    <div className={"cover " + className}>
      {pic ? (
        <img src={`/foods/${pic}.webp`} alt={`Ảnh minh họa ${name}`} loading="lazy" decoding="async" />
      ) : (
        <div className="cover-fallback">
          <Leaf size={38} strokeWidth={1.4} />
        </div>
      )}
    </div>
  );
}
export function Empty({
  title = "Chưa có dữ liệu",
  description = "Thêm thông tin để bắt đầu.",
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <PackageOpen size={30} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading">
      <LoaderCircle size={23} className="spin" /> Đang tải dữ liệu...
    </div>
  );
}
export function ErrorBox({ error }: { error: string }) {
  return error ? (
    <div className="notice error" role="alert">
      <CircleAlert size={19} />
      <span>{error}</span>
    </div>
  ) : null;
}
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
  variant,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  variant?: "assistant";
}) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const fields = Array.from(
          box.current?.querySelectorAll<HTMLElement>(
            "button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]",
          ) ?? [],
        );
        if (fields.length) {
          if (e.shiftKey && (document.activeElement === fields[0] || document.activeElement === box.current)) {
            e.preventDefault();
            fields.at(-1)?.focus();
          } else if (!e.shiftKey && document.activeElement === fields.at(-1)) {
            e.preventDefault();
            fields[0].focus();
          }
        }
      }
    };
    document.addEventListener("keydown", handler);
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
      document.removeEventListener("keydown", handler);
      prev?.focus();
    };
  }, []);
  return (
    <div
      className={"modal-overlay" + (variant === "assistant" ? " assistant-overlay" : "")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={"modal " + (wide ? "wide" : "") + (variant === "assistant" ? " assistant-modal" : "")}
      >
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" aria-label="Đóng" onClick={onClose}>
            <X />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
export function useResource<T>(get: () => Promise<T>, deps: any[]) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, bump] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    get()
      .then((v) => {
        if (active) setValue(v);
      })
      .catch((e) => {
        if (active) {
          setError(String(e.message));
          setValue(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [...deps, version]);
  return { value, error, loading, refresh: () => bump((v) => v + 1) };
}
export function useAction(onDone?: () => void) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  return {
    busy,
    error,
    success,
    clear: () => {
      setError("");
      setSuccess("");
    },
    run: async (fn: () => Promise<any>, message = "Đã lưu thành công.") => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError("");
      setSuccess("");
      try {
        const data = await fn();
        setSuccess(message);
        onDone?.();
        return data;
      } catch (e: any) {
        setError(e.message ?? "Có lỗi xảy ra.");
        return undefined;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
  };
}
export function Result({ error, success }: { error: string; success: string }) {
  return (
    <>
      <ErrorBox error={error} />
      {success && (
        <div className="notice success" role="status">
          <CheckCircle2 size={20} />
          {success}
        </div>
      )}
    </>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  // Native controls inside a wrapping label would otherwise include all option
  // text and hints in their computed accessible name. Keep the short label as
  // the name and the hint as a separate accessible description.
  const hintId = useId();
  let control = children;
  if (isValidElement(children) && typeof children.type === "string" &&
      ["input", "select", "textarea"].includes(children.type)) {
    const element = children as ReactElement<{
      "aria-label"?: string; "aria-labelledby"?: string; "aria-describedby"?: string;
    }>;
    control = cloneElement(element, {
      ...(!element.props["aria-label"] && !element.props["aria-labelledby"] ? {"aria-label": label} : {}),
      ...(hint ? {"aria-describedby": [element.props["aria-describedby"], hintId].filter(Boolean).join(" ")} : {}),
    });
  }
  return (
    <label className="field">
      <span>{label}</span>
      {control}
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}
export function Expiry({ lot }: { lot: Row }) {
  const now = lot.local_today ?? today(),
    date = lot.expiry_date || lot.reference_date;
  if (!date) return <span className="pill neutral">Chưa rõ hạn</span>;
  const remain = Math.round((Date.parse(date) - Date.parse(now)) / 86400000);
  const reference = !lot.expiry_date;
  return (
    <span
      title={dayLabel(date)}
      className={
        "pill " + (remain < 0 ? "danger" : remain <= 3 ? "warning" : "green")
      }
    >
      {reference ? "Mốc tham khảo: " : ""}
      {remain < 0
        ? reference
          ? "đã qua"
          : "hết hạn"
        : remain === 0
          ? "hôm nay"
          : `${remain} ngày`}
    </span>
  );
}
export function Qty({
  qty,
  unit,
  estimated,
}: {
  qty: any;
  unit: string;
  estimated?: boolean;
}) {
  return (
    <>
      {estimated ? "≈ " : ""}
      {number(qty)} <small>{unit}</small>
    </>
  );
}
export function SectionTitle({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function LinkButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="link-btn" onClick={onClick}>
      {children}
      <ChevronRight size={16} />
    </button>
  );
}
