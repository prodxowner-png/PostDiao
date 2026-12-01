import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export type ButtonVariant =
  | 'default'
  | 'secondary'
  | 'subtle'
  | 'outline'
  | 'ghost'
  | 'destructive'
  | 'destructive-soft'
  | 'link';

export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon' | 'icon-sm';

const BASE_CLASSES =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 select-none cursor-pointer disabled:pointer-events-none disabled:opacity-50 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 focus-visible:ring-offset-1 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default:
    'bg-[#0F172A] text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)] hover:bg-[#1E293B] active:bg-[#334155]',
  secondary:
    'bg-white text-[#0F172A] border border-[#E7EAF0] shadow-[0_1px_2px_rgba(10,37,64,0.04)] hover:bg-[#F8FAFC] hover:border-[#CBD5E1]',
  subtle: 'bg-[#EFF1F4] text-[#0F172A] hover:bg-[#E7EAF0]/80',
  outline:
    'border border-[#E7EAF0] bg-transparent text-[#0F172A] hover:bg-[#EFF1F4]/70 hover:border-[#CBD5E1]',
  ghost: 'bg-transparent text-[#334155] hover:bg-[#EFF1F4] hover:text-[#0F172A]',
  destructive:
    'bg-[#DF1B41] text-white shadow-[0_1px_2px_rgba(223,27,65,0.24)] hover:bg-[#C81437]',
  'destructive-soft':
    'bg-[#FEF2F2] text-[#BE123C] border border-[#FECDD3] hover:bg-[#FEE2E2]',
  link: 'text-[#7C3AED] underline-offset-4 hover:underline active:scale-100',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  default: 'h-11 sm:h-10 px-4 py-2',
  sm: 'h-10 sm:h-9 px-3 text-xs',
  lg: 'h-12 px-6 text-base font-semibold',
  icon: 'h-11 w-11 sm:h-10 sm:w-10',
  'icon-sm': 'h-10 w-10 sm:h-9 sm:w-9',
};

export function buttonVariants(options?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}): string {
  const variant = options?.variant ?? 'default';
  const size = options?.size ?? 'default';
  return cn(BASE_CLASSES, VARIANT_CLASSES[variant], SIZE_CLASSES[size], options?.className);
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'default',
      size = 'default',
      isLoading = false,
      disabled,
      type = 'button',
      children,
      ...props
    },
    ref
  ) => {
    return (
      <button
        type={type}
        className={buttonVariants({ variant, size, className })}
        ref={ref}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading && <Loader2 strokeWidth={1.75} className="size-4 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';

export { Button };
