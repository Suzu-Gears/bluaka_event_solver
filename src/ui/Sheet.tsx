import { ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { clearToast } from '../store/store';
import { focusOr } from './focus';
import Icon from './Icon';
import { isImeKey } from './ime';
import { watchKeyboard } from './keyboard';
import { popSheet, pushSheet, topSheet } from './sheetStack';

interface SheetProps {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 下端に固定するボタンなど */
  footer?: ReactNode;
  /** 画面の高さいっぱいまで広げる */
  tall?: boolean;
}

/**
 * 開いてからこの時間 (ms) は、指やマウスで押せない。開くボタンを二度押しすると、
 * 2 回目が後ろの幕や、確認のウィンドウの実行するボタンに当たるため
 */
const DOUBLE_PRESS = 400;

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 画面の真ん中に出るウィンドウ。
 * キーボードで使えるよう、開いたらフォーカスをウィンドウに移し、Tab はウィンドウの中だけを巡り、
 * 閉じたら開いたときのボタンに戻す。最初の入力欄にはフォーカスしない (スマホでキーボードが出てしまうので)
 */
export default function Sheet({ open, title, onClose, children, footer, tall }: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const underKeyboard = useRef(false);
  // onClose は描画のたびに変わる。重なりの順番の登録をやり直さないよう、最新のものを ref から呼ぶ
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });

  // 開いたら直前の操作のトーストは片付ける (シートの下のボタンにかぶるため)。
  // onClose は描画のたびに変わりうるので、シート内で出したトーストまで消さないよう open だけを見る
  useEffect(() => {
    if (open) clearToast();
  }, [open]);

  // 開いたらウィンドウにフォーカスし、閉じたら開く前の場所に戻す。
  // 後ろを inert にするとフォーカスが外れるので、開いたボタンは重なりに加える前に控える
  useEffect(() => {
    const me = panelRef.current;
    if (!open || !me) return;
    const opener = document.activeElement;
    pushSheet(me);
    me.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (topSheet() !== me) return;
      // 変換中の Esc は、変換の取り消し
      if (isImeKey(e)) return;
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab') trapTab(e, panelRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const wasTop = topSheet() === me;
      popSheet(me);
      // 上に別のウィンドウが残っているときは、そちらのフォーカスを奪わない
      if (wasTop) focusOr(opener);
    };
  }, [open]);

  useEffect(() => {
    const layer = panelRef.current?.parentElement;
    if (!open || !layer) return;
    layer.style.pointerEvents = 'none';
    const timer = setTimeout(() => {
      layer.style.pointerEvents = '';
    }, DOUBLE_PRESS);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => (open ? followKeyboard(panelRef.current) : undefined), [open]);

  if (!open) return null;

  return createPortal(
    <div className="sheet-layer" role="presentation">
      <div
        className="sheet-backdrop"
        // キーボードが閉じた直後は、キーのつもりのタップがここに届く。click のころには高さが戻っているので、
        // 指を下ろしたときに、キーボードの下だった場所かを見ておく
        onPointerDown={(e) => {
          const layer = e.currentTarget.parentElement;
          underKeyboard.current = !!layer && e.clientY > layer.getBoundingClientRect().bottom;
        }}
        onClick={() => !underKeyboard.current && onClose()}
      />
      <div
        ref={panelRef}
        className={`sheet${tall ? ' sheet-tall' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="sheet-head">
          <h2 className="sheet-title" id={titleId}>
            {title}
          </h2>
          <button className="icon-btn sheet-close" onClick={onClose} aria-label="閉じる">
            <Icon name="close" size={26} strokeWidth={2.4} />
          </button>
        </div>
        {/* 操作の結果の置き場所 (中身は Toast.tsx)。読み上げの領域は、文が入る前から置いておく */}
        <div className="sheet-note">
          <div className="sr-only" role="status" />
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * iPhone のキーボードは固定配置の高さを変えないので、そのままだとウィンドウの下半分が裏に隠れ、
 * 見出しと × が画面の外へ出る。見えている範囲に合わせて縮め、打っている欄を見せる
 */
function followKeyboard(panel: HTMLElement | null) {
  const layer = panel?.parentElement;
  const body = panel?.querySelector('.sheet-body');
  if (!panel || !layer || !body) return;
  let height = 0;
  // iOS は欄を見せるために後ろのページごと送るので、キーボードが出る前の位置を控えて戻す
  let pageY = window.scrollY;
  const showField = () => {
    const field = document.activeElement;
    if (!field || !body.contains(field)) return;
    // 端に置くと隣の欄が隠れ、iOS の ∧∨ がその欄を飛ばすので、真ん中に置く
    const at = field.getBoundingClientRect();
    const box = body.getBoundingClientRect();
    body.scrollTop += (at.top + at.bottom - box.top - box.bottom) / 2;
  };
  const stop = watchKeyboard((view) => {
    layer.classList.toggle('sheet-short', view !== null);
    layer.style.top = view ? `${view.top}px` : '';
    layer.style.height = view ? `${view.height}px` : '';
    const before = height;
    height = view?.height ?? 0;
    if (height === before) return;
    if (view) showField();
    else window.scrollTo(0, pageY);
  });
  // iOS は欄に入ったその場で ∧∨ の行き先を決めるので、後回しにせずに見せる
  const onFocus = () => {
    if (height) showField();
    else pageY = window.scrollY;
  };
  panel.addEventListener('focusin', onFocus);
  return () => {
    stop();
    panel.removeEventListener('focusin', onFocus);
    if (height) window.scrollTo(0, pageY);
  };
}

/** Tab と Shift+Tab がウィンドウの外へ出ないよう、端で反対側に回す */
function trapTab(e: KeyboardEvent, panel: HTMLElement | null) {
  if (!panel) return;
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (items.length === 0) {
    e.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const inside = active instanceof Node && panel.contains(active);
  if (e.shiftKey && (!inside || active === first || active === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (!inside || (active === last && !last.matches('input[type="date"]')))) {
    // 日付の欄の Tab は、年・月・日の間を移るのに使う
    e.preventDefault();
    first.focus();
  }
}
