import { Fragment } from 'react';

/** 折ってよい所に入れる、幅の無い空白。<wbr> だと読み上げが文節ごとに切れるので、字として入れる */
const BREAK = '\u200b';

const HIRAGANA = /[ぁ-ん]/;
/** 行の頭に置かない字と、前の語に付ける字 */
const NOT_HEAD = /[、。」』）)・…：:！!？?ー〜→\s]/;
/** 後ろを離さない字 */
const NOT_TAIL = /[「『（(\s]/;
/** 送り仮名の後に漢字が続いて 1 語になるもの (に・て・で は助詞なので入れない。切り替え・計算し直す・残り周回数・貼り付け) */
const COMPOUND = /[一-龠々][いきぎしじちびみりえけげせねべめれ]$/;
/** 後ろの語と離さない言葉 (その日・この端末・お知らせ・やり直す・もう一度) */
const PREFIX = /(?:[こそど]の|[おご]|やり|もう)$/;
/** ひらがなが続いていても、前で切ってよい言葉 */
const WORD = /^(?:[こそ]の|すべて|ほかの|さかのぼ|もう一度)/;
/** 途中で折らない、短いボタンや画面の名前 (「元に戻す」) */
const NAME = /「[^」・]{1,9}」/g;

const startsWord = (text: string, i: number) =>
  WORD.test(text.slice(i, i + 4)) || (/[てで]/.test(text[i - 1]) && text.startsWith('ください', i));

/**
 * 文を、折ってよい所で分ける。ひらがなから漢字・カタカナ・数字に変わる所、句読点の後、「この」などの前だけで折る。
 * ブラウザに任せると「からさ/かのぼって」「割/って」のように語の途中で折れるため
 */
export function splitPhrases(text: string): string[] {
  const inName = new Set<number>();
  for (const m of text.matchAll(NAME)) {
    for (let k = 1; k < m[0].length; k++) inName.add(m.index + k);
  }
  const out: string[] = [];
  let from = 0;
  for (let i = 1; i < text.length; i++) {
    const a = text[i - 1];
    const b = text[i];
    if (inName.has(i) || NOT_HEAD.test(b) || (NOT_TAIL.test(a) && !(a === ' ' && b === '('))) continue;
    const before = text.slice(from, i);
    const ok =
      /[、。・→]/.test(a) ||
      /[「『（(]/.test(b) ||
      (HIRAGANA.test(a) &&
        !PREFIX.test(before) &&
        (startsWord(text, i) || (!HIRAGANA.test(b) && !COMPOUND.test(before))));
    if (!ok) continue;
    out.push(before);
    from = i;
  }
  out.push(text.slice(from));
  return out;
}

/** これより長い文節は、狭い欄に入りきらないことがあるので、中でも折れるようにする */
const LONG = 12;

/**
 * 画面に出す文。文節の途中で折らない。
 * CSS の word-break: keep-all は、Safari だと「「」の後で折れるので使わず、文節ごとに囲む
 */
export default function Phrases({ text }: { text: string }) {
  return (
    <span className="phrases">
      {splitPhrases(text).map((phrase, i) => (
        <Fragment key={i}>
          {i > 0 && BREAK}
          <span className={phrase.length > LONG ? undefined : 'phrase'}>{phrase}</span>
        </Fragment>
      ))}
    </span>
  );
}
