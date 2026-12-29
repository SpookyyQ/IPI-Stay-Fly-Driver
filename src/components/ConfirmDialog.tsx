import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle } from 'lucide-react'

interface Props {
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  // Portal: the tab panels are transformed, which would trap a fixed overlay.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 text-white" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={e => e.stopPropagation()}
        className="w-[23rem] max-w-[90vw] rounded-2xl border border-white/10 bg-[#141416] p-5 shadow-2xl"
      >
        <p className="font-semibold">{title}</p>
        <div className="mt-3 flex items-center gap-3">
          <AlertCircle size={24} className="shrink-0 text-amber-400" />
          <p className="text-sm text-white/75">{message}</p>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button autoFocus onClick={onCancel} className="rounded-lg px-4 py-2 text-sm text-white/75 transition hover:bg-white/10">
            {cancelLabel}
          </button>
          <button onClick={onConfirm} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-black transition hover:brightness-110">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
