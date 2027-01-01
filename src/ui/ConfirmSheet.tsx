import Phrases from './Phrases';
import Sheet from './Sheet';
import { useShownGuard } from './useShownGuard';

interface Props {
  title: string;
  /** 段落ごとの文 */
  text: string[];
  /** 実行するボタンの文 */
  action: string;
  /** 実行中。取り消せないので、終わるまで閉じることもできない */
  disabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** 実行してよいかを確かめるウィンドウ */
export default function ConfirmSheet({ title, text, action, disabled, onConfirm, onClose }: Props) {
  const ready = useShownGuard();
  const close = () => {
    if (!disabled) onClose();
  };
  return (
    <Sheet
      open
      title={title}
      onClose={close}
      footer={
        <>
          <button className="btn btn-act" disabled={disabled} onClick={close}>
            キャンセル
          </button>
          <button className="btn btn-do" disabled={disabled} onClick={() => ready() && onConfirm()}>
            {action}
          </button>
        </>
      }
    >
      <div className="confirm-text">
        {text.map((t) => (
          <p key={t}>
            <Phrases text={t} />
          </p>
        ))}
      </div>
    </Sheet>
  );
}
