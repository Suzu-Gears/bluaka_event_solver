import { ReactNode, useState } from 'react';
import { HelpText } from '../text';
import Sheet from './Sheet';
import Phrases from './Phrases';

interface Props {
  /** ウィンドウの見出し (何の説明か) */
  title: string;
  /** 説明 (src/text.ts に書く) */
  text?: HelpText;
  /** 段落だけで足りないとき */
  children?: ReactNode;
}

/** 文の並びを、段落と箇条書きにする */
export function Paragraphs({ text }: { text: HelpText }) {
  return text.map((t) =>
    typeof t === 'string' ? (
      <p key={t}>
        <Phrases text={t} />
      </p>
    ) : (
      <div key={t.head} className="help-list">
        <h3>{t.head}</h3>
        <ul>
          {t.list.map((item) => (
            <li key={item}>
              <Phrases text={item} />
            </li>
          ))}
        </ul>
      </div>
    ),
  );
}

/** 見出しの横の「?」。押すと、その項目の説明をウィンドウで出す (画面には説明を書かない) */
export default function HelpButton({ title, text, children }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="help-btn"
        onClick={(e) => {
          // 行全体を押せるところ (目標の一覧など) に置いても、行の方は開かない
          e.stopPropagation();
          setOpen(true);
        }}
        aria-label={`${title}の説明`}
      >
        ?
      </button>
      <Sheet open={open} title={title} onClose={() => setOpen(false)}>
        <div className="help-body">
          {text && <Paragraphs text={text} />}
          {children}
        </div>
      </Sheet>
    </>
  );
}
