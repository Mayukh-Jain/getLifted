export interface FlameIconProps {
  className?: string;
}

export function FlameIcon({ className = "h-5 w-5" }: FlameIconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M12.6 2.6C12.2 6.1 9.8 8.2 8.2 10.6C6.9 12.6 6.5 14.9 7.5 17.2C8.5 19.5 10.7 21 13.1 21C16.7 21 19 18.2 19 14.5C19 11.4 17.2 8.6 15.1 6.7C14.7 8.4 13.8 9.4 12.9 10.1C13.6 7.5 13.5 4.8 12.6 2.6Z"
        fill="#FF9B82"
        stroke="#1B1433"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M12.3 13.2C11.4 14.3 11 15.6 11.5 16.9C11.9 17.8 12.7 18.4 13.6 18.4C14.8 18.4 15.7 17.4 15.7 16.1C15.7 14.8 14.8 13.6 13.7 12.8C13.4 13.4 12.9 13.7 12.3 13.2Z"
        fill="#D6F74A"
      />
    </svg>
  );
}
