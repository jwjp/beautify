import { useEffect, useRef, useState } from 'react';

/** Copies text and remembers which button was used for a moment. */
export function useCopy(onError: (failed: boolean) => void) {
  const [copied, setCopied] = useState<string | number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(id: string | number, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      onError(false);
      setCopied(id);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(null), 1800);
    } catch {
      onError(true);
    }
  }
  return { copied, copy };
}
