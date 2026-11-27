// Phones get the native share sheet (Zalo, Messenger…); desktops copy the link. Returns what happened.
export async function shareLink(url: string, title: string): Promise<'shared' | 'copied' | 'cancelled'> {
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ url, title })
      return 'shared'
    } catch {
      return 'cancelled'
    }
  }
  await navigator.clipboard.writeText(url)
  return 'copied'
}

export const publicCardUrl = (slug: string) => `${window.location.origin}/c/${slug}`
export const fundShareUrl = (slug: string) => `${window.location.origin}/g/${slug}`
