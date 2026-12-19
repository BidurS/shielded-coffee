import { useEffect } from 'react';

/** The name after every tab title. */
export const SITE_NAME = 'Shielded Coffee';

/** The tab title ("<title> · Shielded Coffee"). The pages need nothing else from the head. */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${SITE_NAME}` : SITE_NAME;
  }, [title]);
}
