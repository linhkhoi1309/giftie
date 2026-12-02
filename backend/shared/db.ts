import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'

// Single-table access (PLAN.md §5). Every item is { pk, sk, model, ...fields, gsi1pk?, gsi1sk? }; the key
// attributes never leave the backend (`strip`). Ownership comes from the key: user data lives under USER#<userId>,
// and every handler builds that pk from the verified token, so one user can't address another user's items.

export const TABLE_NAME = process.env.TABLE_NAME ?? 'giftie'

export const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
})

// ---------- keys ----------

export type Model =
  | 'PROFILE'
  | 'RECIPIENT'
  | 'OCCASION'
  | 'ORDER'
  | 'CARD'
  | 'FUND'
  | 'LEDGER'
  | 'NOTIF'
  | 'VOUCHER'
  | 'CONV'
  | 'CONVLOG' // a conversation's Bedrock history, kept out of the CONV item the app reads
  | 'TRACE'
  | 'JOB'
  | 'EMPLOYEE'
  | 'CONTRIB'
  | 'FEED'
  | 'PRODUCT'
  | 'PINGUARD' // wrong-PIN counter and lock (shared/pin.ts)
  | 'PIN' // the user's own payment PIN, salted scrypt hash (shared/pin.ts)
  | 'MARKER' // once-a-day markers under pk SYSTEM (the nightly demo reset)
  | 'RATE' // per-user agent turn counters (rate limit)
  | 'LOCK' // one agent turn at a time per conversation
  | 'PARTNER' // a shop partner, under pk PARTNERS (shared/partners.ts)
  | 'MEMBER' // who works for which shop, under pk PARTNERS
  | 'OFFER' // a shop or Giftie voucher everyone can use, under pk CATALOG
  | 'PLEDGER' // a shop wallet movement, under pk PARTNER#<id>
  | 'REDEEM' // an offer used in a paid order, under pk PARTNER#<id> (or GIFTIE)
  | 'AUDIT' // an admin or shop action, under pk AUDIT
  | 'CLAIM' // an offer the user added to their Wallet with its code (shared/partners.ts redeemCode)

export const pk = {
  user: (userId: string) => `USER#${userId}`,
  fund: (fundId: string) => `FUND#${fundId}`, // contributions + feed (contributors aren't users)
  catalog: 'CATALOG',
  partners: 'PARTNERS', // every shop and membership
  partner: (partnerId: string) => `PARTNER#${partnerId}`, // a shop's wallet ledger and redemptions
  audit: 'AUDIT',
}

export const sk = (model: Model, id?: string) => (id === undefined ? model : `${model}#${id}`)

export const gsi = {
  slug: (slug: string) => `SLUG#${slug}`, // public /c/:slug and /g/:slug
  pendingJobs: 'JOB#pending', // gsi1sk = runAt
  shop: (partnerId: string) => `SHOP#${partnerId}`, // a shop's order queue: orders by createdAt
}

export interface Keys {
  pk: string
  sk: string
  gsi1pk?: string
  gsi1sk?: string
}

type Item = Keys & { model: Model; owner?: string } & Record<string, unknown>

// Drops the storage attributes, leaving the API shape from src/shared/contracts.ts
export function strip<T>(item: Record<string, unknown>): T {
  const { pk: _pk, sk: _sk, gsi1pk: _g1, gsi1sk: _g2, model: _m, owner: _o, ttl: _t, ...rest } = item
  return rest as T
}

// ---------- reads ----------

export async function getItem<T>(key: Keys): Promise<T | undefined> {
  const { Item } = await doc.send(new GetCommand({ TableName: TABLE_NAME, Key: { pk: key.pk, sk: key.sk } }))
  return Item ? strip<T>(Item) : undefined
}

// Raw item with keys and owner, for code that needs to know where a public record lives
export async function getRaw(key: Keys): Promise<Item | undefined> {
  const { Item } = await doc.send(new GetCommand({ TableName: TABLE_NAME, Key: { pk: key.pk, sk: key.sk } }))
  return Item as Item | undefined
}

// Every item of one model across the table (keys only), up to `limit`. Only the admin dashboard scans: fine for a
// demo-sized table; a real one would keep an account index or counters instead.
export async function scanModel(model: Model, limit = 500): Promise<{ items: Keys[]; truncated: boolean }> {
  const items: Keys[] = []
  let ExclusiveStartKey: Record<string, unknown> | undefined
  do {
    const page = await doc.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: '#m = :m',
        ProjectionExpression: 'pk, sk',
        ExpressionAttributeNames: { '#m': 'model' },
        ExpressionAttributeValues: { ':m': model },
        ExclusiveStartKey,
      }),
    )
    items.push(...((page.Items ?? []) as Keys[]))
    ExclusiveStartKey = page.LastEvaluatedKey
  } while (ExclusiveStartKey && items.length < limit)
  return { items: items.slice(0, limit), truncated: !!ExclusiveStartKey || items.length > limit }
}

async function queryPages(input: ConstructorParameters<typeof QueryCommand>[0]): Promise<Item[]> {
  const items: Item[] = []
  let ExclusiveStartKey: Record<string, unknown> | undefined
  do {
    const page = await doc.send(new QueryCommand({ ...input, ExclusiveStartKey }))
    items.push(...((page.Items ?? []) as Item[]))
    ExclusiveStartKey = page.LastEvaluatedKey
  } while (ExclusiveStartKey)
  return items
}

// Every item of one model in a partition, e.g. queryModel(pk.user('khoi'), 'RECIPIENT'). `within` narrows to
// composite ids: queryModel(p, 'TRACE', conversationId) reads TRACE#<conversationId>#…
export async function queryModel<T>(partition: string, model: Model, within?: string): Promise<T[]> {
  const items = await queryPages({
    TableName: TABLE_NAME,
    KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
    ExpressionAttributeValues: { ':pk': partition, ':prefix': within ? `${model}#${within}#` : `${model}#` },
  })
  return items.map((i) => strip<T>(i))
}

// The whole partition (a user's full context in one Query, or everything to delete on reset)
export async function queryPartition(partition: string): Promise<Item[]> {
  return queryPages({
    TableName: TABLE_NAME,
    KeyConditionExpression: 'pk = :pk',
    ExpressionAttributeValues: { ':pk': partition },
  })
}

export async function queryGsi1(gsi1pk: string, opts: { before?: string; limit?: number } = {}): Promise<Item[]> {
  const { Items = [] } = await doc.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'GSI1',
      KeyConditionExpression: opts.before ? 'gsi1pk = :pk AND gsi1sk <= :before' : 'gsi1pk = :pk',
      ExpressionAttributeValues: { ':pk': gsi1pk, ...(opts.before ? { ':before': opts.before } : {}) },
      Limit: opts.limit,
    }),
  )
  return Items as Item[]
}

// ---------- writes ----------

export function item(key: Keys, model: Model, data: object, owner?: string): Item {
  return { ...data, ...key, model, owner }
}

export async function putItem(key: Keys, model: Model, data: object, owner?: string): Promise<void> {
  await doc.send(new PutCommand({ TableName: TABLE_NAME, Item: item(key, model, data, owner) }))
}

export class ConditionFailed extends Error {}

// Sets the given fields (undefined values are skipped) and returns the updated item. `condition` is a
// ConditionExpression over the same names, e.g. 'attribute_exists(pk)'; failing it throws ConditionFailed.
export async function updateItem<T>(
  key: Keys,
  fields: Record<string, unknown>,
  opts: { condition?: string; values?: Record<string, unknown>; names?: Record<string, string> } = {},
): Promise<T> {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined)
  if (!entries.length) {
    const current = await getItem<T>(key)
    if (!current) throw new ConditionFailed('not found')
    return current
  }
  const names: Record<string, string> = { ...opts.names }
  const values: Record<string, unknown> = { ...opts.values }
  const sets = entries.map(([k, v], i) => {
    names[`#f${i}`] = k
    values[`:f${i}`] = v
    return `#f${i} = :f${i}`
  })
  try {
    const { Attributes } = await doc.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { pk: key.pk, sk: key.sk },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ConditionExpression: opts.condition ?? 'attribute_exists(pk)',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      }),
    )
    return strip<T>(Attributes ?? {})
  } catch (err) {
    if ((err as Error).name === 'ConditionalCheckFailedException') throw new ConditionFailed((err as Error).message)
    throw err
  }
}

export async function deleteItem(key: Keys, opts: { mustExist?: boolean } = {}): Promise<void> {
  try {
    await doc.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: { pk: key.pk, sk: key.sk },
        ConditionExpression: opts.mustExist ? 'attribute_exists(pk)' : undefined,
      }),
    )
  } catch (err) {
    if ((err as Error).name === 'ConditionalCheckFailedException') throw new ConditionFailed((err as Error).message)
    throw err
  }
}

// All-or-nothing writes (payments: order status + balance + ledger entry). Max 100 items per call.
export type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number]

export async function transact(items: TransactItem[]): Promise<void> {
  try {
    await doc.send(
      new TransactWriteCommand({
        TransactItems: items.map((t) => {
          for (const op of Object.values(t))
            if (op && typeof op === 'object') (op as { TableName?: string }).TableName = TABLE_NAME
          return t
        }),
      }),
    )
  } catch (err) {
    if ((err as Error).name === 'TransactionCanceledException') throw new ConditionFailed((err as Error).message)
    throw err
  }
}

// Bulk put/delete in chunks of 25 (seeding and "Reset demo data"); retries unprocessed items
export async function batchWrite(puts: Item[], deletes: Keys[] = []): Promise<void> {
  const requests = [
    ...deletes.map((k) => ({ DeleteRequest: { Key: { pk: k.pk, sk: k.sk } } })),
    ...puts.map((Item) => ({ PutRequest: { Item } })),
  ]
  for (let i = 0; i < requests.length; i += 25) {
    let pending: typeof requests | undefined = requests.slice(i, i + 25)
    for (let attempt = 0; pending?.length && attempt < 5; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 100 * 2 ** attempt))
      const { UnprocessedItems } = await doc.send(new BatchWriteCommand({ RequestItems: { [TABLE_NAME]: pending } }))
      pending = UnprocessedItems?.[TABLE_NAME] as typeof requests | undefined
    }
    if (pending?.length) throw new Error(`batchWrite: ${pending.length} items left unprocessed`)
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
}
