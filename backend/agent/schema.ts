// The subset of JSON Schema our tool definitions use. The same object is sent to Bedrock as the tool's inputSchema
// and checked here, because Nova follows tool schemas less strictly than Claude (PLAN.md §4.2): a bad call gets
// the errors back as its tool result instead of running.

export type Schema =
  | { type: 'string'; description?: string; enum?: readonly string[]; maxLength?: number }
  | { type: 'integer' | 'number'; description?: string; minimum?: number; maximum?: number }
  | { type: 'boolean'; description?: string }
  | { type: 'array'; description?: string; items: Schema; maxItems?: number }
  | ObjectSchema

export interface ObjectSchema {
  type: 'object'
  description?: string
  properties: Record<string, Schema>
  required?: readonly string[]
}

// Returns human-readable errors ("budgetMax: expected integer"), empty when valid. Unknown properties are
// reported too, so the model learns the real parameter names.
export function validate(schema: Schema, value: unknown, path = 'input'): string[] {
  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string') return [`${path}: expected string`]
      if (schema.enum && !schema.enum.includes(value)) return [`${path}: must be one of ${schema.enum.join(', ')}`]
      if (schema.maxLength !== undefined && value.length > schema.maxLength)
        return [`${path}: longer than ${schema.maxLength} characters`]
      return []
    case 'integer':
    case 'number':
      if (typeof value !== 'number' || Number.isNaN(value)) return [`${path}: expected ${schema.type}`]
      if (schema.type === 'integer' && !Number.isInteger(value)) return [`${path}: expected integer`]
      if (schema.minimum !== undefined && value < schema.minimum) return [`${path}: must be ≥ ${schema.minimum}`]
      if (schema.maximum !== undefined && value > schema.maximum) return [`${path}: must be ≤ ${schema.maximum}`]
      return []
    case 'boolean':
      return typeof value === 'boolean' ? [] : [`${path}: expected boolean`]
    case 'array':
      if (!Array.isArray(value)) return [`${path}: expected array`]
      if (schema.maxItems !== undefined && value.length > schema.maxItems)
        return [`${path}: at most ${schema.maxItems} items`]
      return value.flatMap((v, i) => validate(schema.items, v, `${path}[${i}]`))
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${path}: expected object`]
      const obj = value as Record<string, unknown>
      const errors: string[] = []
      for (const key of schema.required ?? []) if (obj[key] === undefined) errors.push(`${path}.${key}: required`)
      for (const [key, v] of Object.entries(obj)) {
        const sub = schema.properties[key]
        if (!sub) errors.push(`${path}.${key}: unknown property`)
        else if (v !== undefined && v !== null) errors.push(...validate(sub, v, `${path}.${key}`))
      }
      return errors
    }
  }
}

// Nova sometimes sends numbers as strings ("500000") or a whole object as a JSON string. Fix the harmless cases
// before validating, so a near-miss doesn't cost a round trip.
export function coerce(schema: Schema, value: unknown): unknown {
  if (typeof value === 'string' && (schema.type === 'integer' || schema.type === 'number')) {
    const n = Number(value.replace(/[_.,\s₫]/g, ''))
    return value.trim() && !Number.isNaN(n) ? n : value
  }
  if (typeof value === 'string' && schema.type === 'boolean' && (value === 'true' || value === 'false'))
    return value === 'true'
  if (typeof value === 'string' && (schema.type === 'object' || schema.type === 'array')) {
    try {
      return coerce(schema, JSON.parse(value))
    } catch {
      return value
    }
  }
  if (schema.type === 'array' && Array.isArray(value)) return value.map((v) => coerce(schema.items, v))
  if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value))
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, schema.properties[k] ? coerce(schema.properties[k], v) : v]),
    )
  return value
}
