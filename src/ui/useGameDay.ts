import { useEffect, useState } from 'react';
import { addDays, gameDay, gameDayStart } from '../model/time';

/**
 * 今のゲーム内の日付 (4 時切り替え)。4 時をまたいだときと、アプリに戻ってきたときに新しい日付に変わる。
 * 開いたままや裏に置いたまま朝を迎えても、「今日の消費・目安」が前の日のままにならないようにする
 */
export function useGameDay(): string {
  const [today, setToday] = useState(() => gameDay(Date.now()));

  useEffect(() => {
    const refresh = () => setToday(gameDay(Date.now()));
    // 次の 4 時に切り替える (裏にいるあいだはタイマーが遅れるので、戻ったときにも確かめる)
    const timer = setTimeout(refresh, gameDayStart(addDays(today, 1)) - Date.now() + 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [today]);

  return today;
}
