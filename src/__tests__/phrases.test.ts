import { describe, expect, it } from 'vitest';
import { splitPhrases } from '../ui/Phrases';

const cut = (text: string) => splitPhrases(text).join('|');

describe('文の折り返し', () => {
  it('文節の切れ目と句読点の後で折り、助詞や送り仮名の前では折らない', () => {
    expect(cut('日別の周回数が記録する日からさかのぼって減ります。')).toBe('日別の|周回数が|記録する|日から|さかのぼって|減ります。');
    expect(cut('明日からの日数で割って算出します')).toBe('明日からの|日数で|割って|算出します');
    expect(cut('数値をそのまま入力してください。')).toBe('数値を|そのまま|入力して|ください。');
  });

  it('1 つの言葉は分けない', () => {
    for (const word of ['切り替わります', '残り周回数', '計算し直す', '貼り付け', 'その日', 'もう一度', '「元に戻す」で', '1日ずつ', '午前4時']) {
      expect(cut(word)).toBe(word);
    }
  });

  it('かっこの内側の端と、行の頭に置けない字の前では折らない', () => {
    expect(cut('「›」が付いた行を押すと、開きます (1件)。')).toBe('「›」が|付いた|行を|押すと、|開きます |(1件)。');
  });

  it('「」の中でも、並べた名前は「・」の後で折る', () => {
    expect(cut('列の順番は「景品名・単価・在庫」です。')).toBe('列の|順番は|「景品名・|単価・|在庫」です。');
  });

  it('字を足したり落としたりしない', () => {
    const text = '在庫が無制限 (∞) の景品は「すべて交換」の対象外です。';
    expect(splitPhrases(text).join('')).toBe(text);
    expect(splitPhrases('')).toEqual(['']);
  });
});
