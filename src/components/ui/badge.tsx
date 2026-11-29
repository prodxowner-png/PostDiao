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
  'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium tracking-wide transition-colors select-none whitespace-nowrap';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: 'border-[#E3E8EE] bg-[#EFF1F4] text-[#425466]',
  primary: 'border-[#635BFF]/20 bg-[#635BFF]/[0.08] text-[#635BFF]',
  'primary-solid':
    'border-transparent bg-[#635BFF] text-white shadow-[0_1px_2px_rgba(99,91,255,0.24)]',
  success: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
  warning: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  destructive: 'border-[#FECDD3] bg-[#FEF2F2] text-[#BE123C]',
  info: 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]',
  outline: 'border-[#E3E8EE] bg-white text-[#0A2540]',
};

const DOT_COLOR_MAP: Record<BadgeVariant, string> = {
  default: 'bg-[#697386]',
  primary: 'bg-[#635BFF]',
  'primary-solid': 'bg-white',
  success: 'bg-[#10B981]',
  warning: 'bg-[#F59E0B]',
  destructive: 'bg-[#DF1B41]',
  info: 'bg-[#0EA5E9]',
  outline: 'bg-[#0A2540]',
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
