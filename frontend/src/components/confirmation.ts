export interface Confirmation {
  title: string
  description: string
  action: string
  danger?: boolean
}

export function createConfirmationRequest(
  confirmation: Confirmation, owner: object, isCurrent: () => boolean, accept: () => void,
) {
  let open = true
  return {
    confirmation,
    owner,
    finish(confirmed: boolean) {
      if (!open) return
      open = false
      if (confirmed && isCurrent()) accept()
    },
  }
}

export type ConfirmationRequest = ReturnType<typeof createConfirmationRequest>
