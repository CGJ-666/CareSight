import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialog } from './useDialog';

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg' | 'report';
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialog(open, onClose, panelRef);
  if (!open) return null;

  return createPortal(
    <div className="overlay overlay--modal" onMouseDown={onClose}>
      <section
        ref={panelRef}
        className={`modal modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal__head">
          <div>
            {eyebrow ? <div className="drawer__eyebrow">{eyebrow}</div> : null}
            <h2 className="modal__title" id={titleId}>
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭弹窗"
            data-dialog-autofocus
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer ? <footer className="modal__foot">{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}
