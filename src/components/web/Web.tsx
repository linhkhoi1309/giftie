import {
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

// Building blocks of the desktop web pages (the admin dashboard and the shop partner portal): a sticky header
// with tabs, cards, bars, table cells and form fields. The phone app keeps its own components.

export function WebHeader({
  title,
  subtitle,
  actions,
  tabs,
  tab,
  onTab,
  backTo = "/settings",
  backLabel,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  tabs?: { id: string; label: string; badge?: number }[];
  tab?: string;
  onTab?: (id: string) => void;
  backTo?: string;
  backLabel: string;
}) {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-3">
        <span className="text-2xl" aria-hidden>
          🎁
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold">{title}</h1>
          {subtitle && (
            <p className="truncate text-xs text-muted">{subtitle}</p>
          )}
        </div>
        {actions}
        <Link
          to={backTo}
          className="shrink-0 rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-white"
        >
          {backLabel}
        </Link>
      </div>
      {tabs && (
        <nav
          className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6"
          role="tablist"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => onTab?.(t.id)}
              className={`shrink-0 border-b-2 px-3 py-2 text-sm font-semibold ${
                tab === t.id
                  ? "border-brand text-brand"
                  : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t.label}
              {!!t.badge && (
                <span className="ml-1.5 rounded-full bg-brand px-1.5 text-[11px] text-white">
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}

export const WebBody = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6">
    {children}
  </div>
);

export function Card({
  title,
  children,
  className = "",
  actions,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col rounded-2xl bg-surface p-5 shadow-card ${className}`}
    >
      {(title || actions) && (
        <div className="mb-3 flex items-center gap-3">
          {title && (
            <h2 className="flex-1 text-sm font-semibold text-muted uppercase">
              {title}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-card">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}
    </div>
  );
}

// One labelled bar per key, as a share of the largest
export function Bars({
  counts,
  label,
}: {
  counts: Record<string, number>;
  label: (key: string) => string;
}) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (!rows.length) return <p className="text-sm text-muted">—</p>;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map(([key, n]) => (
        <li
          key={key}
          className="grid grid-cols-[minmax(7rem,10rem)_1fr_2.5rem] items-center gap-3 text-sm"
        >
          <span className="truncate text-muted">{label(key)}</span>
          <span
            className="h-2.5 rounded-full bg-brand/80"
            style={{ width: `${Math.max(4, (n / max) * 100)}%` }}
          />
          <span className="text-right font-medium tabular-nums">{n}</span>
        </li>
      ))}
    </ul>
  );
}

export const th = "px-3 py-2 text-left text-xs font-medium text-muted";
export const td = "px-3 py-2.5 align-middle";

export function Table({
  head,
  children,
  minWidth = "40rem",
}: {
  head: ReactNode;
  children: ReactNode;
  minWidth?: string;
}) {
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead className="border-b border-line">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export const inputClass =
  "h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm";

export function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-1 text-sm ${className}`}>
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={`${inputClass} ${props.className ?? ""}`} />
);

export const Select = ({
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) => (
  <select {...props} className={`${inputClass} ${props.className ?? ""}`}>
    {children}
  </select>
);

type Tone = "brand" | "plain" | "danger" | "ghost";
const tones: Record<Tone, string> = {
  brand: "bg-brand text-white",
  plain: "border border-line bg-surface",
  danger: "border border-danger/40 text-danger",
  ghost: "text-brand",
};
export function Button({
  tone = "plain",
  children,
  ...props
}: {
  tone?: Tone;
  children: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`rounded-full px-3.5 py-1.5 text-sm font-semibold disabled:opacity-50 ${tones[tone]} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}

const statusTone: Record<string, string> = {
  active: "bg-success-soft text-success",
  pending: "bg-warning-soft text-warning",
  draft: "bg-canvas text-muted",
  paused: "bg-canvas text-muted",
  rejected: "bg-danger-soft text-danger",
  expired: "bg-canvas text-muted",
  invited: "bg-warning-soft text-warning",
  suspended: "bg-danger-soft text-danger",
};
export const Pill = ({ status, label }: { status: string; label: string }) => (
  <span
    className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${statusTone[status] ?? "bg-canvas text-muted"}`}
  >
    {label}
  </span>
);

// An inline confirmation under a row, in place of a browser pop-up: says what will happen, can require a reason,
// and only then runs the action. Used for refunds, suspensions, disabling accounts and rejections.
export function ConfirmPanel({
  message,
  confirmLabel,
  reasonLabel,
  reasonRequired = true,
  tone = "danger",
  busy,
  onConfirm,
  onCancel,
}: {
  message: ReactNode;
  confirmLabel: string;
  reasonLabel?: string;
  reasonRequired?: boolean;
  tone?: "danger" | "brand";
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const ok = !reasonLabel || !reasonRequired || reason.trim().length > 0;
  return (
    <form
      role="alertdialog"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onConfirm(reason.trim());
      }}
      className={`mt-2 flex flex-col gap-2 rounded-xl border p-3 text-sm ${
        tone === "danger"
          ? "border-danger/30 bg-danger-soft"
          : "border-brand/30 bg-brand-soft"
      }`}
    >
      <p>{message}</p>
      {reasonLabel && (
        <Input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder={reasonLabel}
          aria-label={reasonLabel}
          required={reasonRequired}
        />
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          tone={tone}
          disabled={!ok || busy}
          className={tone === "danger" ? "!bg-danger !text-white" : ""}
        >
          {busy ? "…" : confirmLabel}
        </Button>
        <Button tone="ghost" onClick={onCancel}>
          {t("web.cancel")}
        </Button>
      </div>
    </form>
  );
}

// Text search over a few fields, then one page of the result
export function usePaged<T>(
  rows: T[],
  fields: (row: T) => (string | undefined)[],
  pageSize = 20,
) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const q = query.trim().toLowerCase();
  const matched = q
    ? rows.filter((r) => fields(r).some((f) => f?.toLowerCase().includes(q)))
    : rows;
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  const current = Math.min(page, pages - 1);
  return {
    query,
    setQuery: (v: string) => {
      setQuery(v);
      setPage(0);
    },
    page: current,
    pages,
    setPage,
    total: matched.length,
    rows: matched.slice(current * pageSize, (current + 1) * pageSize),
  };
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <Input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="h-9 w-64"
    />
  );
}

export function Pager({
  page,
  pages,
  total,
  setPage,
}: {
  page: number;
  pages: number;
  total: number;
  setPage: (p: number) => void;
}) {
  const { t } = useTranslation();
  if (pages <= 1)
    return total ? null : (
      <p className="py-4 text-center text-sm text-muted">
        {t("web.noResults")}
      </p>
    );
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-sm">
      <span className="text-muted">
        {t("web.page", { page: page + 1, pages, total })}
      </span>
      <Button
        disabled={page === 0}
        onClick={() => setPage(page - 1)}
        aria-label={t("web.prev")}
      >
        ‹
      </Button>
      <Button
        disabled={page >= pages - 1}
        onClick={() => setPage(page + 1)}
        aria-label={t("web.next")}
      >
        ›
      </Button>
    </div>
  );
}
