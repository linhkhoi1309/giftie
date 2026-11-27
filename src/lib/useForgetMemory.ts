import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Recipient } from '../shared/contracts'
import { api } from './api'

// Update both caches that show memories (the People list and the person's detail) after a delete
export function useForgetMemory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ recipientId, memoryId }: { recipientId: string; memoryId: string }) =>
      api('DELETE /recipients/:id/memories/:memoryId', { params: { id: recipientId, memoryId } }),
    onSuccess: (fresh, { recipientId }) => {
      queryClient.setQueryData<Recipient[]>(['recipients'], (old) =>
        old?.map((r) => (r.id === recipientId ? { ...r, memories: fresh.memories } : r)),
      )
      queryClient.setQueryData<Recipient>(['recipients', recipientId], (old) =>
        old ? { ...old, memories: fresh.memories } : old,
      )
    },
  })
}
