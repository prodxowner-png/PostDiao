import * as React from 'react';
import { cn } from '../../lib/utils';

export type BadgeVariant =
  | 'default'
  | 'primary'
  | 'primary-solid'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'info'
  | 'outline';

const BASE_CLASSES =
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tracking-wide transition-colors select-none whitespace-nowrap';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: 'border-[#E7EAF0] bg-[#EFF1F4] text-[#334155]',
  primary: 'border-[#7C3AED]/20 bg-[#7C3AED]/[0.08] text-[#7C3AED]',
  'primary-solid':
    'border-transparent bg-[#7C3AED] text-white shadow-[0_1px_2px_rgba(124,58,237,0.24)]',
  success: 'border-emerald-600/15 bg-emerald-50 text-[#047857]',
  warning: 'border-amber-600/15 bg-amber-50 text-[#B45309]',
  destructive: 'border-rose-600/15 bg-rose-50 text-[#BE123C]',
  info: 'border-indigo-600/15 bg-indigo-50 text-[#0369A1]',
  outline: 'border-[#E7EAF0] bg-white text-[#0F172A]',
};

const DOT_COLOR_MAP: Record<BadgeVariant, string> = {
  default: 'bg-[#64748B]',
  primary: 'bg-[#7C3AED]',
  'primary-solid': 'bg-white',
  success: 'bg-[#10B981]',
  warning: 'bg-[#F59E0B]',
  destructive: 'bg-[#DF1B41]',
  info: 'bg-[#0EA5E9]',
  outline: 'bg-[#0F172A]',
};

export function badgeVariants(options?: { variant?: BadgeVariant; className?: string }): string {
  const variant = options?.variant ?? 'default';
  return cn(BASE_CLASSES, VARIANT_CLASSES[variant], options?.className);
}

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
}

function Badge({ className, variant = 'default', dot = false, children, ...props }: BadgeProps) {
  return (
    <span className={badgeVariants({ variant, className })} {...props}>
      {dot && <span className={cn('size-1.5 rounded-full shrink-0', DOT_COLOR_MAP[variant])} />}
      {children}
    </span>
  );
}

export { Badge };
