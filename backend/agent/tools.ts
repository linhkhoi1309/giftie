import { daysBetween, nextOccurrence } from '../../src/lib/dates'
import type { Language, UiBlock, UserProfile } from '../../src/shared/contracts'
import * as repo from '../shared/repo'
import type { ObjectSchema } from './schema'

// Agent tools (PLAN.md §6). Each tool declares its input schema (sent to Bedrock and validated before running),
// a plain-words label for the progress steps, and what it returns to the model. Tools that render something
// return UI blocks; tools that must stop the loop (request_approval) set endTurn.

export interface ToolCtx {
  userId: string
  profile: UserProfile
  lang: Language
  conversationId: string
}

export interface ToolOutcome {
  result: unknown // JSON sent back to the model
  summary: string // trace panel "output", e.g. "5 people"
  blocks?: UiBlock[]
  endTurn?: boolean
}

export interface Tool<I = Record<string, unknown>> {
  name: string
  description: string
  input: ObjectSchema
  label: (lang: Language, input: I) => string
  summarize?: (input: I) => string // trace panel "input"; defaults to the JSON
  guardrail?: boolean // listed under "Safety checks" in the trace panel
  run: (input: I, ctx: ToolCtx) => Promise<ToolOutcome>
}

const vi = (lang: Language, viText: string, enText: string) => (lang === 'en' ? enText : viText)
const noInput: ObjectSchema = { type: 'object', properties: {} }

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const getUserContext: Tool = {
  name: 'get_user_context',
  description:
    "The signed-in user's profile: name, today's date (use it for all date math), wallet balance, per-payment and monthly caps, what is left this month, and their monthly gift budget.",
  input: noInput,
  label: (lang) => vi(lang, 'Đọc hồ sơ của bạn', 'Reading your profile'),
  run: async (_, { profile }) => ({
    result: {
      name: profile.name,
      today: profile.today,
      weekday: WEEKDAYS[new Date(`${profile.today}T12:00:00Z`).getUTCDay()],
      language: profile.language,
      walletBalance: profile.walletBalance,
      txnCap: profile.txnCap,
      monthlyCap: profile.monthlyCap,
      monthSpent: profile.monthSpent,
      monthlyCapLeft: Math.max(0, profile.monthlyCap - profile.monthSpent),
      monthlyGiftBudget: profile.monthlyGiftBudget,
    },
    summary: `${profile.today} · ví ${profile.walletBalance.toLocaleString('vi-VN')}₫`,
  }),
}

const listRecipients: Tool = {
  name: 'list_recipients',
  description:
    'Everyone the user has saved: id, name, relationship, the Vietnamese kinship term to use for them, birthday, interests and delivery area. Call this to find who "mẹ", "sếp", "Vy"… refers to.',
  input: noInput,
  label: (lang) => vi(lang, 'Xem danh sách người thân', 'Looking up your people'),
  run: async (_, { userId }) => {
    const people = await repo.listRecipients(userId)
    return {
      result: people.map(({ id, name, relationship, kinshipTerm, birthday, interests, deliveryArea }) => ({
        id,
        name,
        relationship,
        kinshipTerm,
        birthday,
        interests,
        deliveryArea,
      })),
      summary: `${people.length} người`,
    }
  },
}

type RecipientInput = { recipientId: string }

const getRecipient: Tool<RecipientInput> = {
  name: 'get_recipient',
  description:
    'One person in full: memories (likes, dislikes, allergies, past gifts), address and delivery area, notes, their upcoming occasions with days left, and what the user gave them before. Always read this before suggesting gifts.',
  input: {
    type: 'object',
    properties: { recipientId: { type: 'string', description: 'id from list_recipients or the chat context' } },
    required: ['recipientId'],
  },
  label: (lang) => vi(lang, 'Nhớ lại sở thích', 'Recalling what they like'),
  summarize: (i) => i.recipientId,
  run: async ({ recipientId }, { userId, profile }) => {
    const [r, occasions, orders] = await Promise.all([
      repo.getRecipient(userId, recipientId),
      repo.listOccasions(userId),
      repo.listOrders(userId),
    ])
    if (!r)
      return {
        result: { error: `No recipient ${recipientId}. Call list_recipients for valid ids.` },
        summary: 'not found',
      }
    const upcoming = occasions
      .filter((o) => o.recipientId === r.id)
      .map((o) => {
        const date = nextOccurrence(o.date, profile.today, o.recurring)
        return { occasionId: o.id, type: o.type, title: o.title, date, daysLeft: daysBetween(profile.today, date) }
      })
      .filter((o) => o.daysLeft >= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft)
    const pastGifts = orders
      .filter((o) => o.recipientId === r.id && o.status !== 'cancelled' && o.status !== 'pending_approval')
      .map((o) => ({ date: o.createdAt.slice(0, 10), items: o.items.map((i) => i.name), total: o.total }))
    return {
      result: {
        id: r.id,
        name: r.name,
        relationship: r.relationship,
        kinshipTerm: r.kinshipTerm,
        birthday: r.birthday,
        address: r.address,
        deliveryArea: r.deliveryArea,
        interests: r.interests,
        notes: r.notes,
        memories: r.memories.map((m) => ({ text: m.text, source: m.source, date: m.createdAt.slice(0, 10) })),
        upcomingOccasions: upcoming,
        pastGifts,
      },
      summary: `${r.name}: ${r.memories.length} ghi nhớ, ${pastGifts.length} quà trước`,
    }
  },
}

// Inputs are validated against each tool's schema before run(), so the registry can erase the input type
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = Tool<any>

export const tools: AnyTool[] = [getUserContext, listRecipients, getRecipient]
