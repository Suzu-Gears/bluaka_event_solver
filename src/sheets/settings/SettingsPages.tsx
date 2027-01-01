import { ReactNode, useEffect, useRef } from 'react';
import { focusOr } from '../../ui/focus';
import Icon, { IconName } from '../../ui/Icon';
import { isImeKey } from '../../ui/ime';
import Sheet from '../../ui/Sheet';
import { topSheet } from '../../ui/sheetStack';
import UpdateCard from './UpdateCard';
import { closeSettings, useSettingsOpen } from './settingsNav';

export interface SettingsEntry {
  id: string;
  icon: IconName;
  title: string;
  /** いまの状態か、何ができるか */
  sub: string;
  /** うまくいっていない (赤くする) */
  bad?: boolean;
  /** 知らせがある */
  dot?: boolean;
  /** 開くウィンドウの中身 */
  body?: ReactNode;
  /** ウィンドウの代わりに開くページ */
  href?: string;
}

interface Props {
  entries: SettingsEntry[];
  /** 開いている項目のウィンドウ。設定の画面を通さずに、上のバーなどからも開ける */
  item: string | null;
  onItem: (id: string | null) => void;
}

/** 設定の画面と、選んだ項目のウィンドウ */
export default function SettingsPages({ entries, item, onItem }: Props) {
  const open = useSettingsOpen();
  // 端末の「戻る」で画面を離れたら、開いていた項目も閉じる
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) onItem(null);
    wasOpen.current = open;
  }, [open, onItem]);

  const current = entries.find((e) => e.body && e.id === item);
  return (
    <>
      {open && <SettingsScreen entries={entries} onItem={onItem} />}
      {current && (
        <Sheet key={current.id} open title={current.title} onClose={() => onItem(null)}>
          {current.body}
        </Sheet>
      )}
    </>
  );
}

/** 設定の画面。元の画面は、位置と開いている所を残したまま、下で見えなくしておく (styles/settings.css) */
function SettingsScreen({ entries, onItem }: Pick<Props, 'entries' | 'onItem'>) {
  const title = useRef<HTMLHeadingElement>(null);

  // 開いたら題にフォーカスし、閉じたら開く前の場所に戻す
  useEffect(() => {
    const opener = document.activeElement;
    title.current?.focus({ preventScroll: true });
    return () => focusOr(opener);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !topSheet() && !isImeKey(e)) closeSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <header className="topbar settings-bar">
        <button className="back-btn" onClick={closeSettings} aria-label="戻る">
          <Icon name="back" size={28} strokeWidth={2.15} />
        </button>
        <h1 ref={title} tabIndex={-1}>
          設定
        </h1>
      </header>
      <main className="settings-screen" tabIndex={-1}>
        <UpdateCard />
        <div className="list">
          {entries.map((e) => {
            const className = `list-row${e.bad ? ' bad' : ''}`;
            const row = (
              <>
                <span className="badge-host">
                  <Icon name={e.icon} size={26} />
                  {e.dot && <span className="badge-dot" aria-hidden />}
                </span>
                <span className="main">
                  <span className="title">{e.title}</span> <span className="sub">{e.sub}</span>
                </span>
                <Icon name="right" size={18} strokeWidth={3} />
              </>
            );
            return e.href ? (
              <a key={e.id} className={className} href={e.href}>
                {row}
              </a>
            ) : (
              <button key={e.id} className={className} onClick={() => onItem(e.id)}>
                {row}
              </button>
            );
          })}
        </div>
        <p className="help settings-note">ブルーアーカイブの非公式ツールです。</p>
      </main>
    </>
  );
}
