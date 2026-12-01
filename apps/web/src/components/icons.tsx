/** Small stroke icons (24×24, currentColor) for the navigation. Decorative: the links carry the text. */
const base = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const ListIcon = () => (
  <svg {...base}>
    <path d="M8 6h13M8 12h13M8 18h13" />
    <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
  </svg>
);

export const PlusIcon = () => (
  <svg {...base}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** A dumbbell: the Exercises tab, and (small) a heavy dumbbell's handle next to its weight. */
export const DumbbellIcon = ({ size = 24 }: { size?: number | string }) => (
  <svg {...base} width={size} height={size}>
    <path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11" />
  </svg>
);

/** A bare bar with its collars: the bar a barbell's plates are loaded on. */
export const BarIcon = ({ size = 24 }: { size?: number | string }) => (
  <svg {...base} width={size} height={size}>
    <path d="M2 12h20M5 9.5v5M19 9.5v5" />
  </svg>
);

/** A weight plate: the plates loaded on a heavy dumbbell's handle. */
export const PlateIcon = ({ size = 24 }: { size?: number | string }) => (
  <svg {...base} width={size} height={size}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </svg>
);

/** Two arrows chasing each other: a routine that repeats. */
export const RepeatIcon = () => (
  <svg {...base}>
    <path d="M17 2l4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="M7 22l-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </svg>
);

export const UserIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
  </svg>
);

/** A chevron pointing down: tap to show more. */
export const ChevronDownIcon = () => (
  <svg {...base} width={20} height={20}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/** Two chain links: exercises done as a superset. */
export const SupersetIcon = ({ size = 18 }: { size?: number | string }) => (
  <svg {...base} width={size} height={size}>
    <path d="M9 15l6-6" />
    <path d="M11 6l.46-.54a5 5 0 0 1 7.08 7.08L18 13" />
    <path d="M13 18l-.4.53a5.07 5.07 0 0 1-7.12 0 4.97 4.97 0 0 1 0-7.07L6 11" />
  </svg>
);

/** A pencil: edit. Small enough to sit next to each exercise. */
export const PencilIcon = () => (
  <svg {...base} width={18} height={18}>
    <path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    <path d="m15 5 4 4" />
  </svg>
);
