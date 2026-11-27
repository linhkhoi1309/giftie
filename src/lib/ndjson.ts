// Incremental parser for newline-delimited JSON (the agent stream format, contracts.ts).
// Feed it chunks as they arrive; it returns every complete line parsed so far and keeps the partial tail.
export function createNdjsonParser<T>() {
  let buffer = ''
  return {
    push(chunk: string): T[] {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      return lines.filter((l) => l.trim()).map((l) => JSON.parse(l) as T)
    },
    // Call once the stream ends: parses a last line that had no trailing newline.
    flush(): T[] {
      const rest = buffer.trim()
      buffer = ''
      return rest ? [JSON.parse(rest) as T] : []
    },
  }
}
