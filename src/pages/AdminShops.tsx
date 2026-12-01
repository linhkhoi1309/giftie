import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { ErrorState, SkeletonList } from '../components/shell/States'
import { Button, Card, Field, Input, Pill, Select, Table, td, th } from '../components/web/Web'
import { ApiFailure, api } from '../lib/api'
import { formatRelative, formatVnd } from '../lib/format'
import { useAct, useAdminAudit, useAdminDisputes, useAdminPartners, useAdminReview, useAdminVouchers } from '../lib/partnerQueries'
import type { AdminUserRow, OfferInput, Partner, ProductCategory, Voucher } from '../shared/contracts'
import { OfferForm, OfferRows, offerToInput } from './Partner'

// The admin's tabs for shops, accounts, review, Giftie vouchers, disputes and the audit log (docs/PARTNERS.md §4).
// Every change asks for a reason where it affects someone else, and lands in the audit log.

const CATEGORIES: ProductCategory[] = ['flowers', 'cakes', 'tea_coffee', 'plants', 'cosmetics', 'gadgets', 'experiences', 'egift', 'fashion', 'toys']

const ErrorLine = ({ err }: { err: unknown }) =>
  err ? (
    <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{err instanceof ApiFailure ? err.body.message : String(err)}</p>
  ) : null

// ---------- shops ----------

export function AdminPartners() {
  const { t } = useTranslation()
  const partners = useAdminPartners()
  const [form, setForm] = useState({ name: '', category: 'flowers' as ProductCategory, ownerEmail: '', commissionPct: '' })
  const create = useAct(
    () =>
      api('POST /admin/partners', {
        body: {
          name: form.name.trim(),
          category: form.category,
          ownerEmail: form.ownerEmail.trim().toLowerCase(),
          ...(form.commissionPct ? { commissionPct: Number(form.commissionPct) } : {}),
        },
      }),
    'admin',
  )
  const patch = useAct(
    (a: { id: string; body: { status?: 'active' | 'suspended'; commissionPct?: number | null; reason?: string } }) =>
      api('PATCH /admin/partners/:id', { params: { id: a.id }, body: a.body as never }),
    'admin',
  )
  if (partners.isPending) return <SkeletonList rows={5} />
  if (partners.isError) return <ErrorState onRetry={() => void partners.refetch()} />
  const setStatus = (p: Partner, status: 'active' | 'suspended') => {
    const reason = status === 'suspended' ? window.prompt(t('adminShops.reasonPrompt')) : ''
    if (status === 'suspended' && !reason) return
    patch.mutate({ id: p.id, body: { status, reason: reason || undefined } })
  }
  return (
    <>
      <Card title={t('adminShops.invite')}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            create.mutate(undefined, { onSuccess: () => setForm({ ...form, name: '', ownerEmail: '', commissionPct: '' }) })
          }}
          className="grid items-end gap-3 md:grid-cols-[2fr_1fr_2fr_1fr_auto]"
        >
          <Field label={t('adminShops.shopName')}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} required />
          </Field>
          <Field label={t('partner.f.category')}>
            <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ProductCategory })}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`categories.${c}`, { defaultValue: c })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('adminShops.ownerEmail')}>
            <Input type="email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} required />
          </Field>
          <Field label={t('adminShops.commission')}>
            <Input
              type="number"
              min={0}
              max={50}
              placeholder="8–15"
              value={form.commissionPct}
              onChange={(e) => setForm({ ...form, commissionPct: e.target.value })}
            />
          </Field>
          <Button type="submit" tone="brand" disabled={create.isPending} className="h-10">
            + {t('adminShops.create')}
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted">{t('adminShops.inviteHelp')}</p>
        <ErrorLine err={create.error} />
      </Card>
      <Card title={t('adminShops.shops', { count: partners.data.length })}>
        <Table
          head={
            <>
              <th className={th}>{t('adminShops.shop')}</th>
              <th className={th}>{t('adminShops.owner')}</th>
              <th className={th}>{t('partner.col.areas')}</th>
              <th className={`${th} text-right`}>{t('adminShops.commission')}</th>
              <th className={`${th} text-right`}>{t('partner.balance')}</th>
              <th className={th}>{t('partner.col.status')}</th>
              <th className={th} />
            </>
          }
        >
          {partners.data.map((p) => (
            <tr key={p.id} className="hover:bg-canvas">
              <td className={td}>
                <span className="font-medium">{p.name}</span>
                <span className="block text-xs text-muted">
                  {t(`categories.${p.category}`, { defaultValue: p.category })}
                  {p.autoFulfil ? ' · 🤖 demo' : ''}
                  {p.printsCards ? ' · 🖨️' : ''}
                </span>
              </td>
              <td className={`${td} text-xs`}>{p.ownerEmail || '—'}</td>
              <td className={`${td} text-xs`}>{p.delivery.areas.join(', ') || t('partner.eGift')}</td>
              <td className={`${td} text-right tabular-nums`}>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  defaultValue={p.commissionPct ?? ''}
                  placeholder={t('adminShops.byCategory')}
                  className="ml-auto h-8 w-24 text-right"
                  onBlur={(e) => {
                    const next = e.target.value === '' ? null : Number(e.target.value)
                    if (next !== (p.commissionPct ?? null)) patch.mutate({ id: p.id, body: { commissionPct: next } })
                  }}
                />
              </td>
              <td className={`${td} text-right tabular-nums`}>{formatVnd(p.balance)}</td>
              <td className={td}>
                <Pill status={p.status} label={t(`adminShops.status.${p.status}`)} />
              </td>
              <td className={`${td} text-right`}>
                {p.status === 'suspended' ? (
                  <Button tone="ghost" onClick={() => setStatus(p, 'active')}>
                    {t('adminShops.reactivate')}
                  </Button>
                ) : (
                  <Button tone="ghost" className="text-danger" onClick={() => setStatus(p, 'suspended')}>
                    {t('adminShops.suspend')}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
        <ErrorLine err={patch.error} />
      </Card>
    </>
  )
}

// ---------- accounts ----------

export function AdminAccounts({ rows }: { rows: AdminUserRow[] }) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState('')
  const toggle = useAct(
    (a: { userId: string; disable: boolean; reason?: string }) =>
      api(a.disable ? 'POST /admin/accounts/:userId/disable' : 'POST /admin/accounts/:userId/enable', {
        params: { userId: a.userId },
        body: { reason: a.reason },
      }),
    'admin',
  )
  const q = query.trim().toLowerCase()
  const shown = rows.filter((r) => !q || r.userId.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
  return (
    <Card
      title={t('adminShops.accounts', { count: rows.length })}
      actions={<Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('adminShops.search')} className="h-9 w-64" />}
    >
      <Table
        head={
          <>
            <th className={th}>{t('admin.account')}</th>
            <th className={`${th} text-right`}>{t('admin.wallet')}</th>
            <th className={`${th} text-right`}>{t('admin.orders')}</th>
            <th className={`${th} text-right`}>{t('admin.lastActive')}</th>
            <th className={th}>{t('partner.col.status')}</th>
            <th className={th} />
          </>
        }
      >
        {shown.map((u) => (
          <tr key={u.userId} className="hover:bg-canvas">
            <td className={td}>
              <span className="font-medium">{u.name}</span>{' '}
              {u.demo && <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-muted">demo</span>}
              <span className="block text-xs text-muted">{u.userId}</span>
            </td>
            <td className={`${td} text-right tabular-nums`}>{formatVnd(u.wallet)}</td>
            <td className={`${td} text-right tabular-nums`}>{u.orders}</td>
            <td className={`${td} text-right text-xs text-muted`}>{u.lastActive ? formatRelative(u.lastActive, i18n.language) : '—'}</td>
            <td className={td}>
              <Pill status={u.disabled ? 'suspended' : 'active'} label={u.disabled ? t('adminShops.disabled') : t('adminShops.enabled')} />
            </td>
            <td className={`${td} text-right`}>
              {u.disabled ? (
                <Button tone="ghost" onClick={() => toggle.mutate({ userId: u.userId, disable: false })}>
                  {t('adminShops.enable')}
                </Button>
              ) : (
                <Button
                  tone="ghost"
                  className="text-danger"
                  onClick={() => {
                    const reason = window.prompt(t('adminShops.reasonPrompt'))
                    if (reason) toggle.mutate({ userId: u.userId, disable: true, reason })
                  }}
                >
                  {t('adminShops.disable')}
                </Button>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-xs text-muted">{t('adminShops.disableHelp')}</p>
      <ErrorLine err={toggle.error} />
    </Card>
  )
}

// ---------- review queue ----------

export function AdminReview() {
  const { t } = useTranslation()
  const review = useAdminReview()
  const decide = useAct(
    (a: { kind: 'product' | 'voucher'; id: string; ok: boolean; reason?: string }) =>
      a.ok
        ? api('POST /admin/review/:kind/:id/approve', { params: { kind: a.kind, id: a.id } })
        : api('POST /admin/review/:kind/:id/reject', { params: { kind: a.kind, id: a.id }, body: { reason: a.reason ?? '' } }),
    'admin',
  )
  if (review.isPending) return <SkeletonList rows={4} />
  if (review.isError) return <ErrorState onRetry={() => void review.refetch()} />
  const shopName = (id?: string) => review.data.partners.find((p) => p.id === id)?.name ?? id ?? 'Giftie'
  const buttons = (kind: 'product' | 'voucher', id: string) => (
    <span className="flex justify-end gap-1">
      <Button tone="brand" disabled={decide.isPending} onClick={() => decide.mutate({ kind, id, ok: true })}>
        ✓ {t('adminShops.approve')}
      </Button>
      <Button
        tone="danger"
        disabled={decide.isPending}
        onClick={() => {
          const reason = window.prompt(t('adminShops.rejectPrompt'))
          if (reason) decide.mutate({ kind, id, ok: false, reason })
        }}
      >
        {t('adminShops.reject')}
      </Button>
    </span>
  )
  const { products, vouchers } = review.data
  return (
    <>
      <Card title={t('adminShops.reviewProducts', { count: products.length })}>
        {!products.length ? (
          <p className="text-sm text-muted">✓ {t('adminShops.nothingToReview')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {products.map((p) => {
              const shown = { ...p, ...p.pending }
              return (
                <li key={p.id} className="flex flex-wrap items-start gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {shown.name} <span className="text-sm text-muted">· {formatVnd(shown.price)}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {shopName(p.partnerId)} · {t(`categories.${shown.category}`, { defaultValue: shown.category })} ·{' '}
                      {p.pending ? t('adminShops.editOfLive') : t('adminShops.newProduct')}
                    </p>
                    <p className="mt-1 text-sm">{shown.description}</p>
                    {p.pending && (
                      <p className="mt-1 text-xs text-muted">
                        {t('adminShops.changes')}: {Object.keys(p.pending).join(', ')}
                      </p>
                    )}
                  </div>
                  {buttons('product', p.id)}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      <Card title={t('adminShops.reviewVouchers', { count: vouchers.length })}>
        {!vouchers.length ? (
          <p className="text-sm text-muted">✓ {t('adminShops.nothingToReview')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {vouchers.map((v) => (
              <li key={v.id} className="flex flex-wrap items-start gap-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    <span className="font-mono">{v.code}</span> · {v.title}
                  </p>
                  <p className="text-xs text-muted">
                    {shopName(v.partnerId)} · {v.type === 'percent' ? `−${v.value}%` : `−${formatVnd(v.value)}`}
                    {v.minSpend ? ` · ${t('partner.from')} ${formatVnd(v.minSpend)}` : ''}
                    {v.budget ? ` · ${t('partner.f.budget')} ${formatVnd(v.budget)}` : ''} · {t('partner.until')} {v.expiresAt.slice(0, 10)}
                  </p>
                </div>
                {buttons('voucher', v.id)}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ErrorLine err={decide.error} />
    </>
  )
}

// ---------- Giftie vouchers ----------

const in30 = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)

export function AdminVouchers() {
  const { t } = useTranslation()
  const vouchers = useAdminVouchers()
  const [editing, setEditing] = useState<{ id?: string; input: OfferInput } | null>(null)
  const save = useAct(
    (e: { id?: string; input: OfferInput }) =>
      e.id ? api('PATCH /admin/vouchers/:id', { params: { id: e.id }, body: e.input }) : api('POST /admin/vouchers', { body: e.input }),
    'admin',
  )
  const status = useAct(
    (a: { id: string; status: 'active' | 'paused' }) => api('PATCH /admin/vouchers/:id', { params: { id: a.id }, body: { status: a.status } }),
    'admin',
  )
  if (vouchers.isPending) return <SkeletonList rows={4} />
  if (vouchers.isError) return <ErrorState onRetry={() => void vouchers.refetch()} />
  return (
    <>
      {editing && (
        <OfferForm
          value={editing.input}
          isNew={!editing.id}
          saving={save.isPending}
          error={save.error}
          onCancel={() => setEditing(null)}
          onSave={(input) => save.mutate({ id: editing.id, input }, { onSuccess: () => setEditing(null) })}
        />
      )}
      <Card
        title={t('adminShops.giftieVouchers')}
        actions={
          <Button
            tone="brand"
            onClick={() =>
              setEditing({
                input: { code: '', title: '', type: 'fixed', value: 30_000, minSpend: 200_000, stackable: true, expiresAt: in30(), perUserLimit: 1 },
              })
            }
          >
            + {t('partner.newVoucher')}
          </Button>
        }
      >
        <p className="mb-3 text-xs text-muted">{t('adminShops.giftieVoucherHelp')}</p>
        <OfferRows
          offers={vouchers.data}
          onEdit={(o: Voucher) => setEditing({ id: o.id, input: offerToInput(o) })}
          onStatus={(o, a) => status.mutate({ id: o.id, status: a === 'pause' ? 'paused' : 'active' })}
        />
        <ErrorLine err={status.error} />
      </Card>
    </>
  )
}

// ---------- disputes ----------

export function AdminDisputes() {
  const { t, i18n } = useTranslation()
  const disputes = useAdminDisputes()
  const refund = useAct(
    (a: { userId: string; orderId: string; reason: string; amount?: number }) => api('POST /admin/refunds', { body: a }),
    'admin',
  )
  if (disputes.isPending) return <SkeletonList rows={4} />
  if (disputes.isError) return <ErrorState onRetry={() => void disputes.refetch()} />
  return (
    <Card title={t('adminShops.disputes', { count: disputes.data.length })}>
      <p className="mb-3 text-xs text-muted">{t('adminShops.disputesHelp')}</p>
      {!disputes.data.length ? (
        <p className="text-sm text-muted">✓ {t('adminShops.noDisputes')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {disputes.data.map((o) => (
            <li key={`${o.owner}-${o.id}`} className="flex flex-wrap items-start gap-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  <OrderStatusChip status={o.status} /> {o.items.map((i) => i.name).join(', ')} · {formatVnd(o.total)}
                </p>
                <p className="text-xs text-muted">
                  {o.partnerName} · {o.owner} → {o.recipientName ?? '—'} · {formatRelative(o.statusHistory.at(-1)?.at ?? o.createdAt, i18n.language)}
                </p>
                {o.failReason && <p className="mt-1 text-sm text-danger">⚠️ {o.failReason}</p>}
              </div>
              <Button
                tone="danger"
                disabled={refund.isPending}
                onClick={() => {
                  const reason = window.prompt(t('adminShops.refundPrompt', { amount: formatVnd(o.total) }))
                  if (reason) refund.mutate({ userId: o.owner, orderId: o.id, reason })
                }}
              >
                ↩ {t('adminShops.refund')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine err={refund.error} />
    </Card>
  )
}

// ---------- audit log ----------

export function AdminAudit() {
  const { t, i18n } = useTranslation()
  const audit = useAdminAudit()
  if (audit.isPending) return <SkeletonList rows={6} />
  if (audit.isError) return <ErrorState onRetry={() => void audit.refetch()} />
  return (
    <Card title={t('adminShops.audit')}>
      {!audit.data.length ? (
        <p className="text-sm text-muted">—</p>
      ) : (
        <Table
          head={
            <>
              <th className={th}>{t('admin.when')}</th>
              <th className={th}>{t('adminShops.who')}</th>
              <th className={th}>{t('adminShops.action')}</th>
              <th className={th}>{t('adminShops.target')}</th>
              <th className={th}>{t('adminShops.reason')}</th>
            </>
          }
        >
          {audit.data.map((a) => (
            <tr key={a.id}>
              <td className={`${td} text-xs whitespace-nowrap text-muted`}>{formatRelative(a.at, i18n.language)}</td>
              <td className={`${td} text-xs`}>
                {a.actorId}
                <span className="block text-muted">
                  {a.actorRole}
                  {a.partnerId ? ` · ${a.partnerId}` : ''}
                </span>
              </td>
              <td className={`${td} font-mono text-xs`}>{a.action}</td>
              <td className={`${td} max-w-[16rem] truncate text-xs`}>{a.target}</td>
              <td className={`${td} max-w-[20rem] text-xs`}>{a.reason ?? ''}</td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  )
}
