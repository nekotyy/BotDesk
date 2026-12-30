import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

type DialogProps = {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
};

export function Dialog({ title, children, onClose }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="dialog" aria-label={title} closedby="any"
    onClose={(event) => { if (!event.currentTarget.open) onClose(); }}>
    <header>
      <h2>{title}</h2>
      <button className="icon-button" aria-label="Закрыть" onClick={onClose}><X /></button>
    </header>
    {children}
  </dialog>;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Не удалось выполнить действие.';
}

export function menuKeyDown(e: React.KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(e.key)) return;
  if (e.key === 'Tab') return e.currentTarget.hidePopover();
  e.preventDefault();
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
  buttons[(next + buttons.length) % buttons.length]?.focus();
}
