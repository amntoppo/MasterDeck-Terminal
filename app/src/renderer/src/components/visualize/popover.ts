import { useEffect, useRef, useState } from 'react'

/** A menu that opens under its button: a click outside or Escape closes it (Escape before the details panel behind it). */
export function usePopover() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', esc, true)
    }
  }, [open])
  return { open, setOpen, box, button }
}
