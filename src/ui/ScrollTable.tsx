import { ReactNode, useEffect, useRef, useState } from 'react';
import { watchKeyboard } from './keyboard';

/**
 * 横にスクロールする表。続きがある側の端を薄くして、隠れた列があることを示す。
 * 列の幅がちょうど画面の端で切れると、隠れた列が無いように見えてしまうため。
 * iOS はスクロールバーを常に表示できないので、これで代わりにする。
 * 左に sticky で固定した列 (.col-head とその左の列) があれば、その内側を薄くする。
 *
 * head を渡すと、縦に送っても上のバーの下に残る帯として表の上に出す
 * (表は横スクロールの箱の中なので、thead の sticky は画面に対して効かない)。
 * 列の幅が合うよう、表と同じ作りの table を渡す。見た目だけで読み上げないので、同じ見出しは表の中にも置く
 */
export default function ScrollTable({ head, children }: { head?: ReactNode; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const headWrap = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const el = wrap.current;
    const box = frame.current;
    if (!el || !box) return;
    const update = () => {
      if (headWrap.current) headWrap.current.scrollLeft = el.scrollLeft;
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
      // 左に固定した列 (クリア・ステージ番号など) のうち、いちばん右の列の右端から薄くする
      const head = el.querySelector<HTMLElement>('tbody .col-head');
      const stickyRight = head ? head.getBoundingClientRect().right - el.getBoundingClientRect().left : 0;
      box.style.setProperty('--fade-left', `${Math.max(0, stickyRight)}px`);
      // 見出しの段には色が付いているので、ぼかしの色を分ける (帯を別に出す表の見出しは白)
      const thead = headWrap.current ? null : el.querySelector('thead');
      box.style.setProperty('--head-h', `${thead?.getBoundingClientRect().height ?? 0}px`);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const table = el.firstElementChild;
    if (table) ro.observe(table);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  // iOS はキーボードが出ると見えている範囲だけをずらし、sticky の帯が画面の上へ出るので、その分だけ下げる
  const hasHead = head !== undefined;
  useEffect(() => {
    if (!hasHead) return;
    return watchKeyboard((view) => frame.current?.style.setProperty('--view-top', `${view?.top ?? 0}px`));
  }, [hasHead]);

  return (
    <div
      ref={frame}
      className="scroll-frame"
      data-more-left={more.left || undefined}
      data-more-right={more.right || undefined}
    >
      {head && (
        <div className="scroll-head" aria-hidden>
          <div ref={headWrap}>{head}</div>
        </div>
      )}
      <div ref={wrap} className="table-wrap">
        {children}
      </div>
    </div>
  );
}
