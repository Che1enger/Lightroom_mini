import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';

interface ButtonProps {
    label: string;
    icon?: string;
    art?: ReactNode;
    pressed?: boolean;
    /** Инструмент уже что-то меняет: рядом с ним стоит точка. */
    changed?: boolean;
    disabled?: boolean;
    onClick: () => void;
}

export function ToolButton({ label, icon, art, pressed, changed, disabled, onClick }: ButtonProps) {
    const button = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (pressed) button.current?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }, [pressed]);
    return (
        <button ref={button} type="button" className="tool" aria-pressed={pressed} disabled={disabled} onClick={onClick}>
            <span className={changed ? 'tool__art is-changed' : 'tool__art'}>{art ?? <Icon name={icon!} />}</span>
            {label}
        </button>
    );
}

/** Ряд инструментов: на телефоне листается пальцем, на компьютере — колесом. */
export function ToolRow({ label, children }: { label: string; children: ReactNode }) {
    const row = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const element = row.current!;
        const onWheel = (event: WheelEvent) => {
            if (element.scrollWidth <= element.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
            event.preventDefault();
            element.scrollLeft += event.deltaY;
        };
        element.addEventListener('wheel', onWheel, { passive: false });
        return () => element.removeEventListener('wheel', onWheel);
    }, []);
    return (
        <div ref={row} className="tools" role="group" aria-label={label}>
            {children}
        </div>
    );
}
