import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';

interface PageProps {
  title: string;
  /** Set when this replaces a form on the same page. */
  announce?: boolean;
  children: ReactNode;
}

export function Page({ title, announce = false, children }: PageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The first page of a visit has the key "default". The browser announces that one itself.
  const moved = useLocation().key !== 'default' || announce;

  useEffect(() => {
    if (moved) heading.current?.focus();
  }, [moved]);

  return (
    <>
      <title>{`${title} - Auction Platform`}</title>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <div className="mt-6 max-w-prose space-y-6">{children}</div>
    </>
  );
}
