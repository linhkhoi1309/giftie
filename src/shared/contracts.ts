// Shared contracts between the PWA and the agent Lambda (PLAN.md task J1.1).
// DRAFT: review together on Day 1 before building against it. Both sides import from here.

// ---------- Agent request ----------

export interface AgentContext {
  recipientId?: string
  occasionId?: string
  fundId?: string
}

export interface AgentRequest {
  conversationId: string
  message: string
  context?: AgentContext
}

// ---------- Streamed events (newline-delimited JSON) ----------

export type AgentEvent =
  | { type: 'step'; stepId: string; tool: string; label: string; status: 'running' | 'done' | 'error'; ms?: number }
  | { type: 'message'; text: string }
  | { type: 'ui'; block: UiBlock }
  | { type: 'done'; conversationId: string }
  | { type: 'error'; message: string; retryable: boolean }

// ---------- UI blocks (DESIGN.md §4.3 chat components) ----------

export interface GiftOption {
  productId: string
  name: string
  merchant: string
  price: number // VND
  imageUrl: string
  why: string
}

export interface PriceLine {
  label: string
  amount: number // negative for discounts
  voucherId?: string
}

export interface DeliverySlot {
  slotId: string
  date: string // ISO date
  from: string // "09:00"
  to: string // "11:00"
}

interface BlockBase {
  blockId: string
  suggestions?: string[] // max 3 quick replies
}

export type UiBlock =
  | (BlockBase & { kind: 'gift_options'; options: GiftOption[] })
  | (BlockBase & { kind: 'price_breakdown'; lines: PriceLine[]; total: number; saved: number })
  | (BlockBase & { kind: 'card_preview'; cardId: string; templateId: string; message: string; style: CardStyle })
  | (BlockBase & { kind: 'slot_picker'; slots: DeliverySlot[] })
  | (BlockBase & { kind: 'approval'; orderId: string; summary: string; total: number; withinCap: boolean })
  | (BlockBase & { kind: 'status'; orderId: string; status: OrderStatus; cardUrl?: string })
  | (BlockBase & { kind: 'group_fund'; fundId: string; title: string; collected: number; target: number; shareUrl: string })
  | (BlockBase & { kind: 'warning'; level: 'info' | 'warn' | 'block'; title: string; detail: string })

// ---------- Shared enums ----------

export type CardMode = 'own' | 'polish' | 'ai'
export type CardStyle = 'wishes' | 'luc_bat' | 'verse_4' | 'verse_5' | 'cau_doi' | 'funny' | 'formal' | 'romantic'
export type CardLanguage = 'vi' | 'en' | 'both'

export type OrderType = 'gift' | 'transfer' | 'group'
export type OrderStatus = 'pending_approval' | 'paid' | 'scheduled' | 'out_for_delivery' | 'delivered' | 'cancelled'

export type LedgerKind = 'gift_payment' | 'transfer' | 'contribution' | 'auto_buy' | 'refund'

export type FundStatus =
  | 'collecting'
  | 'reached'
  | 'ordered'
  | 'deadline_missed'
  | 'extended'
  | 'downgraded'
  | 'refunded'
