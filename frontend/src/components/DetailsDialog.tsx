import { t } from '../i18n'
import { useId, useRef, type ReactNode } from 'react'
import { Button, CloseButton } from './ui'

export function DetailsDialog({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  return <>
    <Button variant="secondary" onClick={() => dialog.current?.showModal()}>{t(label)}</Button>
    <dialog className="workspace-dialog" ref={dialog} aria-labelledby={id}>
      <div className="admin-heading-row"><h2 id={id}>{t(title)}</h2>
        <CloseButton label={t("Close details")} onClick={() => dialog.current?.close()} />
      </div>
      {children}
    </dialog>
  </>
}
