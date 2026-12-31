/* 狭い列で名前を折る場所。CSS の word-break: keep-all と合わせ、<wbr> の所で折る */

/** 編成名。「◯◯編成」は「編成」の前で折る */
export function FormationName({ label }: { label: string }) {
  const body = label.endsWith('編成') ? label.slice(0, -2) : '';
  if (!body) return label;
  return (
    <>
      {body}
      <wbr />
      編成
    </>
  );
}

/**
 * 表の見出しのアイテム名。ふつうは 2 行の長さがそろう所で折る (CSS の text-wrap: balance)。
 * 「イベントPt」のように短い名前に英数字が続くものは、英数字の前で折る
 */
export function HeadName({ name }: { name: string }) {
  const m = /^([^\x20-\x7e]{1,4})([\x21-\x7e]{1,6})$/.exec(name);
  if (!m) return <span>{name}</span>;
  return (
    <span className="keep">
      {m[1]}
      <wbr />
      {m[2]}
    </span>
  );
}
