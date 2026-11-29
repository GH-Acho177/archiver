import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return <button type="button" aria-label={label} title={label} className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-dim hover:bg-hover hover:text-text disabled:opacity-40 ${className}`} {...props}>{children}</button>;
}
