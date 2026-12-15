/** One stroke family, 1.5px on a 16px grid. */
const base = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const ExternalIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v4h-9v-9h4" />
  </svg>
);

export const CheckIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="m3.5 8.5 3 3 6-7" />
  </svg>
);

export const CrossIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="m4 4 8 8M12 4l-8 8" />
  </svg>
);

export const BackIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M10 3.5 5.5 8l4.5 4.5" />
  </svg>
);

export const ArrowIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M2.5 8h11M9 3.5 13.5 8 9 12.5" />
  </svg>
);

export const PlusIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M8 3v10M3 8h10" />
  </svg>
);

export const CopyIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" />
  </svg>
);

/** The wordmark's glyph: one hire on top, the two it makes below, the top one in persimmon. */
export const BrandMark = () => (
  <svg className="brand__mark" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path d="M9 4.5v4.5M4 13V9h10v4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="9" cy="3.5" r="2.5" fill="var(--accent)" />
    <circle cx="4" cy="14.5" r="2.25" fill="currentColor" />
    <circle cx="14" cy="14.5" r="2.25" fill="currentColor" />
  </svg>
);
