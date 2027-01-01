import { useEffect, useRef } from 'react';

const GUARD = 500;

/**
 * 押した所に続けて出るボタン用。出た直後は false を返すので、二重タップの 2 回目で実行しないようにできる
 */
export function useShownGuard(): () => boolean {
  const shownAt = useRef(Infinity);
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);
  return () => Date.now() - shownAt.current >= GUARD;
}
