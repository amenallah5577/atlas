import { useEffect, useRef, type ReactNode } from 'react';
import { setState } from '../state/store';
import { Icon, type IconName } from './Icon';

/** A native modal <dialog> that opens on mount, closes the app dialog on Esc or the close button, and returns focus on unmount. */
export function Modal({ id, title, icon, closeLabel, className = 'sheet', onClose, children }: {
    id: string; title: ReactNode; icon?: IconName; closeLabel: string; className?: string; onClose?: () => void; children: ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current!;
        const previous = document.activeElement as HTMLElement | null;
        if (!dialog.open) dialog.showModal?.();
        return () => {
            if (dialog.open) dialog.close?.();
            if (previous?.isConnected) previous.focus();
        };
    }, []);
    const close = () => { onClose?.(); setState({ dialog: null }); };
    return (
        <dialog ref={ref} id={id} className={className} aria-labelledby={id + '-title'} onClose={close} onCancel={event => { event.preventDefault(); close(); }}>
            <div className="dialog-heading">
                <h2 id={id + '-title'}>{icon && <Icon name={icon} />}{title}</h2>
                <button className="icon" type="button" aria-label={closeLabel} onClick={close}><Icon name="x" /></button>
            </div>
            {children}
        </dialog>
    );
}

export function IconButton({ label, icon, className = 'quiet', onClick, ...rest }: {
    label?: string; icon: IconName; className?: string; onClick?: () => void } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
    return <button type="button" className={className} onClick={onClick} {...rest}><Icon name={icon} />{label}</button>;
}
