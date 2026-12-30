import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';

interface PageProps {
  title: string;
  /** Set when this replaces a form on the same page. */
  announce?: boolean;
  /** Uses the full width instead of a comfortable line length. */
  wide?: boolean;
  children: ReactNode;
}

export function Page({ title, announce = false, wide = false, children }: PageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The first page of a visit has the key "default". The browser announces that one itself.
  // Decided once, so that changing a filter on the same page leaves the focus alone.
  const { key } = useLocation();
  const [moved] = useState(key !== 'default' || announce);

  useEffect(() => {
    if (moved) heading.current?.focus();
  }, [moved]);

  return (
    <>
      <title>{`${title} - Auction Platform`}</title>
      <h1 ref={heading} tabIndex={-1} className="wrap-anywhere">
        {title}
      </h1>
      <div className={`mt-6 space-y-6 ${wide ? '' : 'max-w-prose'}`}>{children}</div>
    </>
  );
}
