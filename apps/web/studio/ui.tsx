"use client";

import { useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

/* ---------- Accessible tabs (roving tabindex + arrow keys) ---------- */

export type TabItem<T extends string> = { id: T; label: ReactNode; done?: boolean };

export const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
export const panelId = (prefix: string, id: string) => `${prefix}-panel-${id}`;

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  prefix,
  className = "",
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  prefix: string;
  className?: string;
}) {
  const t = useTranslations("common");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (index + 1) % items.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = (index - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = items[next];
    if (!target) return;
    onChange(target.id);
    refs.current[next]?.focus();
  };

  return (
    <div role="tablist" aria-label={label} className={`tabs ${className}`}>
      {items.map((item, i) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={tabId(prefix, item.id)}
            aria-selected={selected}
            aria-controls={panelId(prefix, item.id)}
            tabIndex={selected ? 0 : -1}
            className="tab"
            data-done={item.done ? "true" : undefined}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {item.label}
            {item.done && <span className="sr-only">{t("completed")}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Small feedback primitives ---------- */

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

export function SkeletonLines({ rows = 4 }: { rows?: number }) {
  const t = useTranslations("common");
  return (
    <div className="stack" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{t("loading")}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
          key={i}
          className="skeleton"
          style={{ width: `${100 - ((i * 13) % 40)}%` }}
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorBanner({
  message,
  onDismiss,
  onRetry,
}: {
  message: string;
  onDismiss: () => void;
  onRetry?: () => void;
}) {
  const t = useTranslations("common");
  return (
    <div role="alert" className="notice error banner">
      <span>{message}</span>
      <span className="row">
        {onRetry && (
          <button type="button" className="btn-ghost" onClick={onRetry}>
            ↻ {t("retry")}
          </button>
        )}
        <button type="button" className="btn-ghost" onClick={onDismiss} aria-label={t("dismiss")}>
          ✕
        </button>
      </span>
    </div>
  );
}

/* ---------- Theme (light / dark) ---------- */

export type Theme = "light" | "dark";

export function useTheme() {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    setTheme(current === "light" ? "light" : "dark");
  }, []);

  const toggle = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem("theme", next);
      } catch {
        /* storage unavailable (private mode) — theme still applies for this session */
      }
      return next;
    });
  }, []);

  return { theme, toggle };
}
