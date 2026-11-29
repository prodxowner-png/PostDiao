import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  surface?: 'white' | 'subtle';
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, surface = 'white', ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex h-11 sm:h-10 w-full rounded-lg border border-[#E3E8EE] px-3.5 py-2 text-sm text-[#0A2540] shadow-[0_1px_2px_rgba(10,37,64,0.03)] transition-all duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-[#697386] hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:border-[#635BFF] focus-visible:ring-2 focus-visible:ring-[#635BFF]/20 disabled:cursor-not-allowed disabled:opacity-50',
          surface === 'white' ? 'bg-white' : 'bg-[#EFF1F4]/70 focus-visible:bg-white',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export { Input };
