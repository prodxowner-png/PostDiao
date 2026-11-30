import * as React from 'react';
import { cn } from '../../lib/utils';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  surface?: 'white' | 'subtle';
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, surface = 'white', ...props }, ref) => {
    return (
      <textarea
        className={cn(
          'flex min-h-[96px] w-full rounded-xl border border-[#E2E7EF] px-3.5 py-2.5 text-sm leading-relaxed text-[#0F172A] shadow-[0_1px_2px_rgba(10,37,64,0.03)] transition-all duration-150 placeholder:text-[#64748B] hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:border-[#7C3AED] focus-visible:ring-[3px] focus-visible:ring-[#7C3AED]/[0.12] disabled:cursor-not-allowed disabled:opacity-50',
          surface === 'white' ? 'bg-white' : 'bg-[#EFF1F4]/70 focus-visible:bg-white',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = 'Textarea';

export { Textarea };
