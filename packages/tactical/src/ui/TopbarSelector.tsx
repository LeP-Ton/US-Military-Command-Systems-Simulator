import { useEffect, useRef, useState, type ReactNode } from "react";

interface TopbarSelectorProps<T extends string | number> {
  className: string;
  label: string;
  title: string;
  trigger: string;
  value: T;
  options: readonly { id: T; content: ReactNode }[];
  onChange: (value: T) => void;
  highlight?: boolean;
}

export function TopbarSelector<T extends string | number>({
  className, label, title, trigger, value, options, onChange, highlight,
}: TopbarSelectorProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedOptionRef = useRef<HTMLButtonElement>(null);

  const closeAndRestoreFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    selectedOptionRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeAndRestoreFocus();
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  return <div className={`topbar-selector ${className}`} ref={rootRef}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
    <button ref={triggerRef} type="button" className={`selector-trigger${highlight ? " active" : ""}`}
      aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen((previous) => !previous)}>
      <span>{trigger}</span>
      <i aria-hidden="true" />
    </button>
    {open && <div className="selector-popover" role="dialog" aria-label={title}>
      <div className="selector-title">{title}</div>
      <div className="selector-options">
        {options.map((option) => {
          const selected = option.id === value;
          return <button key={option.id} type="button" ref={selected ? selectedOptionRef : undefined}
            aria-pressed={selected}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              const next = event.key === "ArrowUp" ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
              if (next instanceof HTMLButtonElement) next.focus();
            }}
            onClick={() => {
              onChange(option.id);
              closeAndRestoreFocus();
            }}>
            {option.content}
          </button>;
        })}
      </div>
    </div>}
  </div>;
}
