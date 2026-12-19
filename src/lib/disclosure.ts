import { useId, useState } from 'react';

/**
 * A text button that opens content beneath it (never a tooltip): button[aria-expanded][aria-controls],
 * and the content opens to its height. Closed content is inert, so it is neither read nor focused.
 */
export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  const id = useId();
  return {
    open,
    setOpen,
    button: { 'aria-expanded': open, 'aria-controls': id, onClick: () => setOpen((o) => !o), type: 'button' as const },
    panel: { id, open },
  };
}

