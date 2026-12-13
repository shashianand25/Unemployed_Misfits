import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  glow?: boolean;
  style?: React.CSSProperties;
}

export default function Card({ children, className, glow, style }: CardProps) {
  return (
    <div
      className={className}
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: 24,
        boxShadow: glow ? '0 0 24px rgba(124,58,237,0.25)' : 'none',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
