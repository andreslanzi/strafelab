interface SpinnerProps {
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

const sizes = {
  xs: 'w-3 h-3 border',
  sm: 'w-4 h-4 border-[1.5px]',
  md: 'w-5 h-5 border-2',
}

export function Spinner({ size = 'sm', className = '' }: SpinnerProps) {
  return (
    <span
      className={`inline-block rounded-full border-current border-t-transparent animate-spin opacity-70 ${sizes[size]} ${className}`}
      aria-hidden="true"
    />
  )
}
