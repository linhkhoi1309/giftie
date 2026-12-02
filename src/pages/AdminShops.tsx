import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { OrderStatusChip } from "../components/orders/OrderStatusChip";
import { ErrorState, SkeletonList } from "../components/shell/States";
import { ErrorLine } from "../components/web/ErrorLine";
import { RefundPanel, type RefundInput } from "../components/web/RefundPanel";
import {
  Button,
  Card,
  ConfirmPanel,
  Field,
  Input,
  Pager,
  Pill,
  SearchBox,
  Select,
  Table,
  td,
  th,
  usePaged,
} from "../components/web/Web";
import { api } from "../lib/api";
import { formatEndDate } from "../lib/dates";
import { formatRelative, formatVnd } from "../lib/format";
import {
  useAct,
  useAdminAudit,
  useAdminDisputes,
  useAdminPartners,
  useAdminReview,
  useAdminVouchers,
} from "../lib/partnerQueries";
import type {
  AdminUserRow,
  OfferInput,
  Partner,
  ProductCategory,
  ShopOrder,
  Voucher,
} from "../shared/contracts";
import { OfferForm, OfferRows, offerToInput } from "./Partner";

// The admin's tabs for shops, accounts, review, Giftie vouchers, disputes and the audit log (docs/PARTNERS.md §4).
// Every change asks for a reason where it affects someone else, and lands in the audit log.

const CATEGORIES: ProductCategory[] = [
  "flowers",
  "cakes",
  "tea_coffee",
  "plants",
  "cosmetics",
  "gadgets",
  "experiences",
  "egift",
  "fashion",
  "toys",
];


// ---------- shops ----------

export function AdminPartners() {
  const { t } = useTranslation();
  const partners = useAdminPartners();
  const [form, setForm] = useState({
    name: "",
    category: "flowers" as ProductCategory,
    ownerEmail: "",
    commissionPct: "",
  });
  const create = useAct(
    () =>
      api("POST /admin/partners", {
        body: {
          name: form.name.trim(),
          category: form.category,
          ownerEmail: form.ownerEmail.trim().toLowerCase(),
          ...(form.commissionPct
            ? { commissionPct: Number(form.commissionPct) }
            : {}),
        },
      }),
    "admin",
  );
  const patch = useAct(
    (a: {
      id: string;
      body: {
        status?: "active" | "suspended";
        commissionPct?: number | null;
        reason?: string;
      };
    }) =>
      api("PATCH /admin/partners/:id", {
        params: { id: a.id },
        body: a.body as never,
      }),
    "admin",
  );
  const paged = usePaged(partners.data ?? [], (p) => [
    p.name,
    p.ownerEmail,
    p.id,
    p.category,
  ]);
  const [asking, setAsking] = useState<{
    id: string;
    status: "active" | "suspended";
  } | null>(null);
  if (partners.isPending) return <SkeletonList rows={5} />;
  if (partners.isError)
    return <ErrorState onRetry={() => void partners.refetch()} />;
  const setStatus = (
    p: Partner,
    status: "active" | "suspended",
    reason: string,
  ) =>
    patch.mutate(
      { id: p.id, body: { status, reason: reason || undefined } },
      { onSuccess: () => setAsking(null) },
    );
  return (
    <>
      <Card title={t("adminShops.invite")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(undefined, {
              onSuccess: () =>
                setForm({
                  ...form,
                  name: "",
                  ownerEmail: "",
                  commissionPct: "",
                }),
            });
          }}
          className="grid items-end gap-3 md:grid-cols-[2fr_1fr_2fr_1fr_auto]"
        >
          <Field label={t("adminShops.shopName")}>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              maxLength={60}
              required
            />
          </Field>
          <Field label={t("partner.f.category")}>
            <Select
              value={form.category}
              onChange={(e) =>
                setForm({
                  ...form,
                  category: e.target.value as ProductCategory,
                })
              }
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`categories.${c}`, { defaultValue: c })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("adminShops.ownerEmail")}>
            <Input
              type="email"
              value={form.ownerEmail}
              onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })}
              required
            />
          </Field>
          <Field label={t("adminShops.commission")}>
            <Input
              type="number"
              min={0}
              max={50}
              placeholder="8–15"
              value={form.commissionPct}
              onChange={(e) =>
                setForm({ ...form, commissionPct: e.target.value })
              }
            />
          </Field>
          <Button
            type="submit"
            tone="brand"
            disabled={create.isPending}
            className="h-10"
          >
            + {t("adminShops.create")}
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted">{t("adminShops.inviteHelp")}</p>
        <ErrorLine err={create.error} />
      </Card>
      <Card
        title={t("adminShops.shops", { count: partners.data.length })}
        actions={
          <SearchBox
            value={paged.query}
            onChange={paged.setQuery}
            placeholder={t("adminShops.searchShops")}
          />
        }
      >
        <Table
          head={
            <>
              <th className={th}>{t("adminShops.shop")}</th>
              <th className={th}>{t("adminShops.owner")}</th>
              <th className={th}>{t("partner.col.areas")}</th>
              <th className={`${th} text-right`}>
                {t("adminShops.commission")}
              </th>
              <th className={`${th} text-right`}>{t("partner.balance")}</th>
              <th className={th}>{t("partner.col.status")}</th>
              <th className={th} />
            </>
          }
        >
          {paged.rows.map((p) => (
            <Fragment key={p.id}>
              <tr className="hover:bg-canvas">
                <td className={td}>
                  <span className="font-medium">{p.name}</span>
                  <span className="block text-xs text-muted">
                    {t(`categories.${p.category}`, {
                      defaultValue: p.category,
                    })}
                    {p.autoFulfil ? " · 🤖 demo" : ""}
                    {p.printsCards ? " · 🖨️" : ""}
                  </span>
                </td>
                <td className={`${td} text-xs`}>{p.ownerEmail || "—"}</td>
                <td className={`${td} text-xs`}>
                  {p.delivery.areas.join(", ") || t("partner.eGift")}
                </td>
                <td className={`${td} text-right tabular-nums`}>
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    defaultValue={p.commissionPct ?? ""}
                    placeholder={t("adminShops.byCategory")}
                    className="ml-auto h-8 w-24 text-right"
                    onBlur={(e) => {
                      const next =
                        e.target.value === "" ? null : Number(e.target.value);
                      if (next !== (p.commissionPct ?? null))
                        patch.mutate({
                          id: p.id,
                          body: { commissionPct: next },
                        });
                    }}
                  />
                </td>
                <td className={`${td} text-right tabular-nums`}>
                  {formatVnd(p.balance)}
                </td>
                <td className={td}>
                  <Pill
                    status={p.status}
                    label={t(`adminShops.status.${p.status}`)}
                  />
                </td>
                <td className={`${td} text-right`}>
                  {p.status === "suspended" ? (
                    <Button
                      tone="ghost"
                      onClick={() => setAsking({ id: p.id, status: "active" })}
                    >
                      {t("adminShops.reactivate")}
                    </Button>
                  ) : (
                    <Button
                      tone="ghost"
                      className="text-danger"
                      onClick={() =>
                        setAsking({ id: p.id, status: "suspended" })
                      }
                    >
                      {t("adminShops.suspend")}
                    </Button>
                  )}
                </td>
              </tr>
              {asking?.id === p.id && (
                <tr>
                  <td colSpan={7} className="px-3 pb-3">
                    {asking.status === "suspended" ? (
                      <ConfirmPanel
                        message={t("adminShops.confirmSuspend", {
                          name: p.name,
                        })}
                        confirmLabel={t("adminShops.suspend")}
                        reasonLabel={t("adminShops.reasonLabel")}
                        busy={patch.isPending}
                        onConfirm={(reason) =>
                          setStatus(p, "suspended", reason)
                        }
                        onCancel={() => setAsking(null)}
                      />
                    ) : (
                      <ConfirmPanel
                        tone="brand"
                        message={t("adminShops.confirmReactivate", {
                          name: p.name,
                        })}
                        confirmLabel={t("adminShops.reactivate")}
                        reasonLabel={t("adminShops.reasonOptional")}
                        reasonRequired={false}
                        busy={patch.isPending}
                        onConfirm={(reason) => setStatus(p, "active", reason)}
                        onCancel={() => setAsking(null)}
                      />
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
        <Pager {...paged} />
        <ErrorLine err={patch.error} />
      </Card>
    </>
  );
}

// ---------- accounts ----------

export function AdminAccounts({ rows }: { rows: AdminUserRow[] }) {
  const { t, i18n } = useTranslation();
  const paged = usePaged(rows, (r) => [r.userId, r.name]);
  const [asking, setAsking] = useState<string | null>(null);
  const toggle = useAct(
    (a: { userId: string; disable: boolean; reason?: string }) =>
      api(
        a.disable
          ? "POST /admin/accounts/:userId/disable"
          : "POST /admin/accounts/:userId/enable",
        {
          params: { userId: a.userId },
          body: { reason: a.reason },
        },
      ),
    "admin",
  );
  const run = (userId: string, disable: boolean, reason: string) =>
    toggle.mutate(
      { userId, disable, reason: reason || undefined },
      { onSuccess: () => setAsking(null) },
    );
  return (
    <Card
      title={t("adminShops.accounts", { count: rows.length })}
      actions={
        <SearchBox
          value={paged.query}
          onChange={paged.setQuery}
          placeholder={t("adminShops.search")}
        />
      }
    >
      <Table
        head={
          <>
            <th className={th}>{t("admin.account")}</th>
            <th className={`${th} text-right`}>{t("admin.wallet")}</th>
            <th className={`${th} text-right`}>{t("admin.orders")}</th>
            <th className={`${th} text-right`}>{t("admin.lastActive")}</th>
            <th className={th}>{t("partner.col.status")}</th>
            <th className={th} />
          </>
        }
      >
        {paged.rows.map((u) => (
          <Fragment key={u.userId}>
            <tr className="hover:bg-canvas">
              <td className={td}>
                <span className="font-medium">{u.name}</span>{" "}
                {u.demo && (
                  <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-muted">
                    demo
                  </span>
                )}
                <span className="block text-xs text-muted">{u.userId}</span>
              </td>
              <td className={`${td} text-right tabular-nums`}>
                {formatVnd(u.wallet)}
              </td>
              <td className={`${td} text-right tabular-nums`}>{u.orders}</td>
              <td className={`${td} text-right text-xs text-muted`}>
                {u.lastActive
                  ? formatRelative(u.lastActive, i18n.language)
                  : "—"}
              </td>
              <td className={td}>
                <Pill
                  status={u.disabled ? "suspended" : "active"}
                  label={
                    u.disabled
                      ? t("adminShops.disabled")
                      : t("adminShops.enabled")
                  }
                />
              </td>
              <td className={`${td} text-right`}>
                <Button
                  tone="ghost"
                  className={u.disabled ? "" : "text-danger"}
                  onClick={() => setAsking(u.userId)}
                >
                  {u.disabled
                    ? t("adminShops.enable")
                    : t("adminShops.disable")}
                </Button>
              </td>
            </tr>
            {asking === u.userId && (
              <tr>
                <td colSpan={6} className="px-3 pb-3">
                  {u.disabled ? (
                    <ConfirmPanel
                      tone="brand"
                      message={t("adminShops.confirmEnable", {
                        name: u.name,
                        id: u.userId,
                      })}
                      confirmLabel={t("adminShops.enable")}
                      reasonLabel={t("adminShops.reasonOptional")}
                      reasonRequired={false}
                      busy={toggle.isPending}
                      onConfirm={(reason) => run(u.userId, false, reason)}
                      onCancel={() => setAsking(null)}
                    />
                  ) : (
                    <ConfirmPanel
                      message={t("adminShops.confirmDisable", {
                        name: u.name,
                        id: u.userId,
                      })}
                      confirmLabel={t("adminShops.disable")}
                      reasonLabel={t("adminShops.reasonLabel")}
                      busy={toggle.isPending}
                      onConfirm={(reason) => run(u.userId, true, reason)}
                      onCancel={() => setAsking(null)}
                    />
                  )}
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </Table>
      <Pager {...paged} />
      <p className="mt-3 text-xs text-muted">{t("adminShops.disableHelp")}</p>
      <ErrorLine err={toggle.error} />
    </Card>
  );
}

// ---------- review queue ----------

type Decide = (
  a: { kind: "product" | "voucher"; id: string; ok: boolean; reason?: string },
  done: () => void,
) => void;

// Approve at once; reject only with a reason the shop will see
function ReviewButtons({
  kind,
  id,
  busy,
  decide,
}: {
  kind: "product" | "voucher";
  id: string;
  busy: boolean;
  decide: Decide;
}) {
  const { t } = useTranslation();
  const [rejecting, setRejecting] = useState(false);
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="flex gap-1">
        <Button
          tone="brand"
          disabled={busy}
          onClick={() => decide({ kind, id, ok: true }, () => {})}
        >
          ✓ {t("adminShops.approve")}
        </Button>
        <Button
          tone="danger"
          disabled={busy}
          onClick={() => setRejecting(true)}
        >
          {t("adminShops.reject")}
        </Button>
      </span>
      {rejecting && (
        <ConfirmPanel
          message={t("adminShops.confirmReject")}
          confirmLabel={t("adminShops.reject")}
          reasonLabel={t("adminShops.rejectLabel")}
          busy={busy}
          onConfirm={(reason) =>
            decide({ kind, id, ok: false, reason }, () => setRejecting(false))
          }
          onCancel={() => setRejecting(false)}
        />
      )}
    </div>
  );
}

export function AdminReview() {
  const { t, i18n } = useTranslation();
  const review = useAdminReview();
  const mutation = useAct(
    (a: {
      kind: "product" | "voucher";
      id: string;
      ok: boolean;
      reason?: string;
    }) =>
      a.ok
        ? api("POST /admin/review/:kind/:id/approve", {
            params: { kind: a.kind, id: a.id },
          })
        : api("POST /admin/review/:kind/:id/reject", {
            params: { kind: a.kind, id: a.id },
            body: { reason: a.reason ?? "" },
          }),
    "admin",
  );
  const decide: Decide = (a, done) => mutation.mutate(a, { onSuccess: done });
  const shopName = (id?: string) =>
    review.data?.partners.find((p) => p.id === id)?.name ?? id ?? "Giftie";
  const products = usePaged(
    review.data?.products ?? [],
    (p) => [p.name, p.pending?.name, shopName(p.partnerId), p.category],
    10,
  );
  const vouchers = usePaged(
    review.data?.vouchers ?? [],
    (v) => [v.code, v.title, shopName(v.partnerId)],
    10,
  );
  if (review.isPending) return <SkeletonList rows={4} />;
  if (review.isError)
    return <ErrorState onRetry={() => void review.refetch()} />;
  return (
    <>
      <Card
        title={t("adminShops.reviewProducts", {
          count: review.data.products.length,
        })}
        actions={
          <SearchBox
            value={products.query}
            onChange={products.setQuery}
            placeholder={t("adminShops.searchReview")}
          />
        }
      >
        {!review.data.products.length ? (
          <p className="text-sm text-muted">
            ✓ {t("adminShops.nothingToReview")}
          </p>
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-line">
              {products.rows.map((p) => {
                const shown = { ...p, ...p.pending };
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-start gap-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {shown.name}{" "}
                        <span className="text-sm text-muted">
                          · {formatVnd(shown.price)}
                        </span>
                      </p>
                      <p className="text-xs text-muted">
                        {shopName(p.partnerId)} ·{" "}
                        {t(`categories.${shown.category}`, {
                          defaultValue: shown.category,
                        })}{" "}
                        ·{" "}
                        {p.pending
                          ? t("adminShops.editOfLive")
                          : t("adminShops.newProduct")}
                      </p>
                      <p className="mt-1 text-sm">{shown.description}</p>
                      {p.pending && (
                        <p className="mt-1 text-xs text-muted">
                          {t("adminShops.changes")}:{" "}
                          {Object.keys(p.pending).join(", ")}
                        </p>
                      )}
                    </div>
                    <ReviewButtons
                      kind="product"
                      id={p.id}
                      busy={mutation.isPending}
                      decide={decide}
                    />
                  </li>
                );
              })}
            </ul>
            <Pager {...products} />
          </>
        )}
      </Card>
      <Card
        title={t("adminShops.reviewVouchers", {
          count: review.data.vouchers.length,
        })}
        actions={
          <SearchBox
            value={vouchers.query}
            onChange={vouchers.setQuery}
            placeholder={t("adminShops.searchReview")}
          />
        }
      >
        {!review.data.vouchers.length ? (
          <p className="text-sm text-muted">
            ✓ {t("adminShops.nothingToReview")}
          </p>
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-line">
              {vouchers.rows.map((v) => (
                <li
                  key={v.id}
                  className="flex flex-wrap items-start gap-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      <span className="font-mono">{v.code}</span> · {v.title}
                    </p>
                    <p className="text-xs text-muted">
                      {shopName(v.partnerId)} ·{" "}
                      {v.type === "percent"
                        ? `−${v.value}%`
                        : `−${formatVnd(v.value)}`}
                      {v.minSpend
                        ? ` · ${t("partner.from")} ${formatVnd(v.minSpend)}`
                        : ""}
                      {v.budget
                        ? ` · ${t("partner.f.budget")} ${formatVnd(v.budget)}`
                        : ""}{" "}
                      · {t("partner.until")} {formatEndDate(v.expiresAt, i18n.language)}
                    </p>
                  </div>
                  <ReviewButtons
                    kind="voucher"
                    id={v.id}
                    busy={mutation.isPending}
                    decide={decide}
                  />
                </li>
              ))}
            </ul>
            <Pager {...vouchers} />
          </>
        )}
      </Card>
      <ErrorLine err={mutation.error} />
    </>
  );
}

// ---------- Giftie vouchers ----------

const in30 = () =>
  new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

export function AdminVouchers() {
  const { t } = useTranslation();
  const vouchers = useAdminVouchers();
  const [editing, setEditing] = useState<{
    id?: string;
    input: OfferInput;
  } | null>(null);
  const save = useAct(
    (e: { id?: string; input: OfferInput }) =>
      e.id
        ? api("PATCH /admin/vouchers/:id", {
            params: { id: e.id },
            body: e.input,
          })
        : api("POST /admin/vouchers", { body: e.input }),
    "admin",
  );
  const status = useAct(
    (a: { id: string; status: "active" | "paused" }) =>
      api("PATCH /admin/vouchers/:id", {
        params: { id: a.id },
        body: { status: a.status },
      }),
    "admin",
  );
  if (vouchers.isPending) return <SkeletonList rows={4} />;
  if (vouchers.isError)
    return <ErrorState onRetry={() => void vouchers.refetch()} />;
  return (
    <>
      {editing && (
        <OfferForm
          value={editing.input}
          isNew={!editing.id}
          saving={save.isPending}
          error={save.error}
          onCancel={() => setEditing(null)}
          onSave={(input) =>
            save.mutate(
              { id: editing.id, input },
              { onSuccess: () => setEditing(null) },
            )
          }
        />
      )}
      <Card
        title={t("adminShops.giftieVouchers")}
        actions={
          <Button
            tone="brand"
            onClick={() =>
              setEditing({
                input: {
                  code: "",
                  title: "",
                  type: "fixed",
                  value: 30_000,
                  minSpend: 200_000,
                  stackable: true,
                  expiresAt: in30(),
                  perUserLimit: 1,
                },
              })
            }
          >
            + {t("partner.newVoucher")}
          </Button>
        }
      >
        <p className="mb-3 text-xs text-muted">
          {t("adminShops.giftieVoucherHelp")}
        </p>
        <OfferRows
          offers={vouchers.data}
          onEdit={(o: Voucher) =>
            setEditing({ id: o.id, input: offerToInput(o) })
          }
          onStatus={(o, a) =>
            status.mutate({
              id: o.id,
              status: a === "pause" ? "paused" : "active",
            })
          }
        />
        <ErrorLine err={status.error} />
      </Card>
    </>
  );
}

// ---------- disputes ----------

export function AdminDisputes() {
  const { t } = useTranslation();
  const disputes = useAdminDisputes();
  const delivered = (disputes.data ?? []).filter((o) => o.status !== "failed");
  const paged = usePaged(
    delivered,
    (o) => [o.id, o.owner, o.partnerName, o.recipientName, ...o.items.map((i) => i.name)],
    10,
  );
  if (disputes.isPending) return <SkeletonList rows={4} />;
  if (disputes.isError)
    return <ErrorState onRetry={() => void disputes.refetch()} />;
  const failed = disputes.data.filter((o) => o.status === "failed");
  return (
    <>
      <Card title={t("adminShops.disputes", { count: failed.length })}>
        <p className="mb-3 text-xs text-muted">{t("adminShops.disputesHelp")}</p>
        {!failed.length ? (
          <p className="text-sm text-muted">✓ {t("adminShops.noDisputes")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {failed.map((o) => (
              <DisputeRow key={`${o.owner}-${o.id}`} o={o} />
            ))}
          </ul>
        )}
      </Card>
      <Card
        title={t("adminShops.deliveredOrders", { count: delivered.length })}
        actions={
          <SearchBox
            value={paged.query}
            onChange={paged.setQuery}
            placeholder={t("adminShops.searchOrders")}
          />
        }
      >
        <p className="mb-3 text-xs text-muted">{t("adminShops.deliveredHelp")}</p>
        {!paged.rows.length ? (
          <p className="text-sm text-muted">{t("adminShops.noDelivered")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {paged.rows.map((o) => (
              <DisputeRow key={`${o.owner}-${o.id}`} o={o} />
            ))}
          </ul>
        )}
        <Pager {...paged} />
      </Card>
    </>
  );
}

// One order an admin may refund: what happened, then the refund form with the split and who pays
function DisputeRow({ o }: { o: ShopOrder }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const refund = useAct(
    (a: RefundInput) =>
      api("POST /admin/refunds", {
        body: { userId: o.owner, orderId: o.id, ...a },
      }),
    "admin",
  );
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            <OrderStatusChip status={o.status} />{" "}
            {o.items.map((i) => i.name).join(", ")} · {formatVnd(o.total)}
          </p>
          <p className="text-xs text-muted">
            {o.partnerName} · {o.owner} → {o.recipientName ?? "—"} ·{" "}
            {formatRelative(o.statusHistory.at(-1)?.at ?? o.createdAt, i18n.language)} · #{o.id.slice(-6)}
          </p>
          {o.failReason && (
            <p className="mt-1 text-sm text-danger">⚠️ {o.failReason}</p>
          )}
          {(o.refundedAmount ?? 0) > 0 && (
            <p className="mt-1 text-xs text-muted">
              ↩{" "}
              {t("partner.refunded", {
                amount: formatVnd(o.refundedAmount!),
                shop: formatVnd(o.refundedByShop ?? 0),
              })}
            </p>
          )}
        </div>
        {!open && (
          <Button tone="danger" onClick={() => setOpen(true)}>
            ↩ {t("adminShops.refund")}
          </Button>
        )}
      </div>
      {open && (
        <RefundPanel
          order={o}
          canChoosePayer
          busy={refund.isPending}
          onConfirm={(r) => refund.mutate(r, { onSuccess: () => setOpen(false) })}
          onCancel={() => setOpen(false)}
        />
      )}
      <ErrorLine err={refund.error} />
    </li>
  );
}

// ---------- audit log ----------

export function AdminAudit() {
  const { t, i18n } = useTranslation();
  const audit = useAdminAudit();
  // "order.refund.held" → "Hoàn tiền (từ tiền Giftie đang giữ)"; a code without a translation shows as stored
  const actionLabel = (code: string) =>
    t(`auditAction.${code.replaceAll(".", "_")}`, { defaultValue: code });
  const paged = usePaged(
    audit.data ?? [],
    (a) => [a.actorId, a.action, actionLabel(a.action), a.target, a.reason, a.partnerId],
    25,
  );
  if (audit.isPending) return <SkeletonList rows={6} />;
  if (audit.isError) return <ErrorState onRetry={() => void audit.refetch()} />;
  return (
    <Card
      title={t("adminShops.audit")}
      actions={
        <SearchBox
          value={paged.query}
          onChange={paged.setQuery}
          placeholder={t("adminShops.searchAudit")}
        />
      }
    >
      <Table
        head={
          <>
            <th className={th}>{t("admin.when")}</th>
            <th className={th}>{t("adminShops.who")}</th>
            <th className={th}>{t("adminShops.action")}</th>
            <th className={th}>{t("adminShops.target")}</th>
            <th className={th}>{t("adminShops.reason")}</th>
          </>
        }
      >
        {paged.rows.map((a) => (
          <tr key={a.id}>
            <td className={`${td} text-xs whitespace-nowrap text-muted`}>
              {formatRelative(a.at, i18n.language)}
            </td>
            <td className={`${td} text-xs`}>
              {a.actorId}
              <span className="block text-muted">
                {a.actorRole}
                {a.partnerId ? ` · ${a.partnerId}` : ""}
              </span>
            </td>
            {/* Plain words for the action; the stored code stays in the tooltip for support */}
            <td className={`${td} text-xs`} title={a.action}>
              {actionLabel(a.action)}
            </td>
            <td className={`${td} max-w-[16rem] truncate text-xs`}>
              {a.target}
            </td>
            <td className={`${td} max-w-[20rem] text-xs`}>{a.reason ?? ""}</td>
          </tr>
        ))}
      </Table>
      <Pager {...paged} />
    </Card>
  );
}
