'use client'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'forge'
  size?: 'sm' | 'md' | 'lg'
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center font-bold tracking-tight transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer'

  const variants = {
    primary:
      'bg-primary text-primary-foreground border-2 border-primary hover:bg-primary-hover hover:border-primary-hover',
    secondary:
      'bg-transparent text-foreground border-2 border-foreground hover:border-primary hover:text-primary',
    ghost: 'text-muted-foreground hover:text-foreground hover:bg-muted',
    danger:
      'bg-destructive text-destructive-foreground border-2 border-destructive hover:bg-destructive/90',
    forge:
      'bg-transparent border-2 border-foreground text-foreground hover:border-primary hover:text-primary',
  }

  const sizes = {
    sm: 'min-h-[40px] px-4 text-sm',
    md: 'min-h-[48px] px-6 text-base',
    lg: 'min-h-[48px] px-6 text-base',
  }

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
