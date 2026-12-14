import React from 'react';

export const MnemosyneLogo: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="MNEMOSYNE Logo"
  >
    <rect
      x="2"
      y="2"
      width="36"
      height="36"
      rx="9"
      stroke="var(--accent-gold)"
      strokeWidth="1.6"
      fill="var(--accent-gold-soft)"
    />
    {/* Classical pillar architrave + minimalist M monogram */}
    <path
      d="M10 11H30"
      stroke="var(--accent-gold)"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
    <path
      d="M12 29V15L20 23.5L28 15V29"
      stroke="var(--text-primary)"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="20" cy="14" r="1.5" fill="var(--accent-lavender)" />
  </svg>
);
