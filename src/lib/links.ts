// Deep links into the Agent (DESIGN.md §3, PLAN.md K4.4). The Agent screen turns recipientId / occasionId / fundId
// into a context chip (labelled `label`) sent with every message, and prefills the input with `q`.
// Reminder notifications from the backend (B4.2) should use the same format in Notification.link.

interface AgentLinkOptions {
  q?: string
  recipient?: { id: string; name: string }
  occasion?: { id: string; title: string }
  fund?: { id: string; title: string }
}

export function agentLink({ q, recipient, occasion, fund }: AgentLinkOptions = {}): string {
  const p = new URLSearchParams()
  if (recipient) p.set('recipientId', recipient.id)
  if (occasion) p.set('occasionId', occasion.id)
  if (fund) p.set('fundId', fund.id)
  // The chip says what the chat is about: the occasion ("Sinh nhật Mẹ") beats the fund beats the person
  const label = occasion?.title ?? fund?.title ?? recipient?.name
  if (label && (recipient || occasion || fund)) p.set('label', label)
  if (q) p.set('q', q)
  const query = p.toString()
  return query ? `/agent?${query}` : '/agent'
}

// "Plan gift" buttons on Home, Calendar, PersonDetail
export const planGiftLink = (
  recipient: { id: string; name: string },
  occasion?: { id: string; title: string },
  message?: string,
) => agentLink({ recipient, occasion, q: message })

// A prefilled question with no record attached (holidays, budget, new group gift)
export const askLink = (q: string) => agentLink({ q })
