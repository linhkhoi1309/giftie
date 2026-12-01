import type {
  AdminOverview,
  AdminUserRow,
  AgentTrace,
  Contribution,
  Conversation,
  GroupFund,
  LedgerEntry,
  Order,
} from '../../src/shared/contracts'
import { pk, queryPartition, scanModel, strip } from './db'
import { isOpen } from './funds'
import { checkMoney } from './moneyCheck'
import { isDemoUser } from './pin'
import { deriveProfile, listContributions, type StoredProfile } from './repo'

// Admin dashboard (GET /admin/overview, view only). Reads every account on request: a Scan for the profiles, then
// one Query per account (profile, ledger, orders, funds, chats and traces all live in USER#<id>). Fine at demo
// size; a real deployment would keep an account index and running counters instead.

export interface AccountData {
  userId: string
  profile: StoredProfile
  ledger: LedgerEntry[]
  orders: Order[]
  funds: { fund: GroupFund; contributions: Contribution[] }[]
  conversations: Pick<Conversation, 'id' | 'updatedAt'>[]
  traces: Pick<AgentTrace, 'conversationId' | 'tool' | 'ms' | 'guardrail'>[]
}

const DAY_MS = 86_400_000
const count = <T>(rows: T[], key: (r: T) => string) =>
  rows.reduce<Record<string, number>>((acc, r) => ((acc[key(r)] = (acc[key(r)] ?? 0) + 1), acc), {})
const latest = (dates: (string | undefined)[]) => dates.filter(Boolean).sort().at(-1)

// Everything the page shows, from the accounts' data. Pure, so it's unit-tested on the seed.
export function summarize(accounts: AccountData[], now = new Date(), truncated = false): AdminOverview {
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString()
  const week = since(7)
  const dayStart = since(1)

  const rows: AdminUserRow[] = accounts.map((a) => {
    const profile = deriveProfile(a.profile, a.ledger, now)
    return {
      userId: a.userId,
      name: profile.name,
      demo: isDemoUser(a.userId),
      wallet: profile.walletBalance,
      monthSpent: profile.monthSpent,
      orders: a.orders.length,
      funds: a.funds.length,
      openedAt: a.ledger.find((l) => l.id === 'l-open')?.createdAt,
      lastActive: latest(a.conversations.map((c) => c.updatedAt)),
      ...(a.profile.disabled ? { disabled: true } : {}),
    }
  })
  rows.sort((x, y) => (y.lastActive ?? '').localeCompare(x.lastActive ?? '') || x.userId.localeCompare(y.userId))

  const ledger = accounts.flatMap((a) => a.ledger)
  const debits = (from: string) => ledger.filter((l) => l.amount < 0 && l.createdAt >= from).reduce((s, l) => s - l.amount, 0)

  const orders = accounts.flatMap((a) => a.orders.map((o) => ({ ...o, userId: a.userId })))
  const recent = [...orders]
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
    .slice(0, 20)
    .map(({ id, type, items, transferAmount, employeeIds, total, status, createdAt, userId, recipientName }) => ({
      id,
      type,
      items,
      transferAmount,
      employeeIds,
      total,
      status,
      createdAt,
      userId,
      recipientName,
    }))

  const funds = accounts.flatMap((a) => a.funds.map((f) => f.fund))
  const in3Days = new Date(now.getTime() + 3 * DAY_MS).toISOString()

  // Agent use over the last 7 days: chats updated since, and the tool steps of those chats
  const recentChats = new Set(
    accounts.flatMap((a) => a.conversations.filter((c) => c.updatedAt >= week).map((c) => `${a.userId}|${c.id}`)),
  )
  const steps = accounts.flatMap((a) => a.traces.filter((t) => recentChats.has(`${a.userId}|${t.conversationId}`)))
  const tools = steps.filter((t) => !t.guardrail)
  const toolCounts = count(tools, (t) => t.tool)

  const problems = accounts.flatMap((a) =>
    checkMoney({ userId: a.userId, walletBalance: a.profile.walletBalance, ledger: a.ledger, orders: a.orders, funds: a.funds }),
  )

  return {
    generatedAt: now.toISOString(),
    truncated,
    users: {
      total: rows.length,
      demo: rows.filter((r) => r.demo).length,
      selfSignedUp: rows.filter((r) => !r.demo).length,
      new7d: rows.filter((r) => r.openedAt && r.openedAt >= week).length,
      active7d: rows.filter((r) => r.lastActive && r.lastActive >= week).length,
      rows,
    },
    money: {
      walletTotal: rows.reduce((s, r) => s + r.wallet, 0),
      paidToday: debits(dayStart),
      paid7d: debits(week),
      refunds7d: ledger.filter((l) => l.kind === 'refund' && l.createdAt >= week).reduce((s, l) => s + l.amount, 0),
    },
    orders: { total: orders.length, byStatus: count(orders, (o) => o.status), byType: count(orders, (o) => o.type), recent },
    funds: {
      total: funds.length,
      byStatus: count(funds, (f) => f.status),
      collected: funds.reduce((s, f) => s + f.collected, 0),
      open: funds.filter(isOpen).length,
      dueIn3Days: funds.filter((f) => isOpen(f) && f.deadline <= in3Days).length,
    },
    agent: {
      conversations7d: recentChats.size,
      chatUsers7d: new Set([...recentChats].map((k) => k.split('|')[0])).size,
      toolSteps: tools.length,
      guardrailSteps: steps.length - tools.length,
      avgToolMs: tools.length ? Math.round(tools.reduce((s, t) => s + t.ms, 0) / tools.length) : 0,
      topTools: Object.entries(toolCounts)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 8)
        .map(([tool, n]) => ({ tool, count: n })),
    },
    moneyCheck: { accounts: accounts.length, problems },
  }
}

// One account's data from its partition (one Query), plus the contributions of the funds it organises
async function loadAccount(userId: string): Promise<AccountData | undefined> {
  const items = await queryPartition(pk.user(userId))
  const of = <T>(model: string) => items.filter((i) => i.model === model).map((i) => strip<T>(i))
  const profile = of<StoredProfile>('PROFILE')[0]
  if (!profile) return undefined
  const funds = of<GroupFund>('FUND')
  return {
    userId,
    profile,
    ledger: of<LedgerEntry>('LEDGER'),
    orders: of<Order>('ORDER'),
    funds: await Promise.all(funds.map(async (fund) => ({ fund, contributions: await listContributions(fund.id) }))),
    conversations: of<Conversation>('CONV').map(({ id, updatedAt }) => ({ id, updatedAt })),
    traces: of<AgentTrace>('TRACE').map(({ conversationId, tool, ms, guardrail }) => ({ conversationId, tool, ms, guardrail })),
  }
}

export async function adminOverview(now = new Date()): Promise<AdminOverview> {
  const { items, truncated } = await scanModel('PROFILE')
  const ids = items.map((i) => i.pk.replace(/^USER#/, ''))
  const accounts: AccountData[] = []
  // A few accounts at a time, so a big table doesn't burst the read capacity
  for (let i = 0; i < ids.length; i += 10) {
    const batch = await Promise.all(ids.slice(i, i + 10).map(loadAccount))
    accounts.push(...batch.filter((a): a is AccountData => !!a))
  }
  return summarize(accounts, now, truncated)
}
