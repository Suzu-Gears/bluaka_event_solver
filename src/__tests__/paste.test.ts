import { describe, expect, it } from 'vitest';
import { makeItem } from '../model/factory';
import { parseShopTable } from '../model/shop';
import { wholeNumber } from '../model/table';
import { matchColumns, parseStageTable } from '../model/stageTable';
import { typedBonus } from '../ui/BonusInput';
import { addItem, createEvent, importStages, updateItem } from '../store/actions';
import { formationsNamedAfter } from '../model/bonus';
import { activeEvent, getState } from '../store/store';

const rowsOf = (text: string) => parseStageTable(text).rows.map((r) => [r.name, ...r.drops]);

describe('ステージの表の貼り付け', () => {
  it('ドロップなしの書き方と全角を読む', () => {
    expect(rowsOf('ステージ\tAP\tA\tB\tC\n9\t20\t36\t-\tなし\n１０\t２０\t１８\t－\t')).toEqual([
      ['9', 36, 0, 0],
      ['10', 18, 0, 0],
    ]);
  });

  it('見出しが無くても、1 行目を見出しとみなさない', () => {
    const table = parseStageTable('9\t20\t３６\t-\n10\t20\t36\t0');
    expect(table.itemNames).toEqual([]);
    expect(table.rows).toHaveLength(2);
  });

  it('番号の前後の文字を除く', () => {
    expect(rowsOf('Q9\t20\t1\n10-\t20\t2\nステージ１１\t20\t3\n012\t20\t4')).toEqual([
      ['9', 1],
      ['10', 2],
      ['11', 3],
      ['12', 4],
    ]);
  });

  it('AP の列が無い表の、最初のドロップ数を捨てない', () => {
    expect(rowsOf('ステージ\tイベントPt\tボール\n9\t20\t22')).toEqual([['9', 20, 22]]);
    expect(rowsOf('9\t21\t22')).toEqual([['9', 21, 22]]);
    // 見出しが無くても、2 列目がそのステージの消費 AP なら AP の列
    expect(rowsOf('4\t10\t7\n5\t15\t8\n9\t20AP\t9')).toEqual([['4', 7], ['5', 8], ['9', 9]]);
    expect(rowsOf('9\t20\n10\t20')).toEqual([['9', 20], ['10', 20]]);
  });

  it('空白とカンマの区切りを読む', () => {
    expect(rowsOf('9 20 21 22\nステージ10　20　23　24')).toEqual([['9', 21, 22], ['10', 23, 24]]);
    expect(rowsOf('9, 20, 21\n10，20，22')).toEqual([['9', 21], ['10', 22]]);
  });

  it('読めない行を、行番号と理由で返す', () => {
    const { rows, problems } = parseStageTable(
      'ステージ\tAP\tA\n9\t20\t36.5\n\n10\t20\t18\n13\t20\t1\n10\t20\t5\n合計\t\t9',
    );
    expect(rows).toEqual([{ name: '10', drops: [18] }]);
    expect(problems).toEqual([
      '2行目: 「36.5」を整数として読み取れません',
      '5行目: ステージ13は1〜12の範囲外です',
      '6行目: ステージ10が重複しています',
      '7行目: ステージ番号がありません',
    ]);
  });

  it('空白区切りで列の数が合わない行は、ずれたまま取り込まない', () => {
    const { rows, problems } = parseStageTable('9 20 1 2 3\n10 20 1 3');
    expect(rows).toHaveLength(1);
    expect(problems).toEqual(['2行目: 列数が一致しません (5列のところ4列)']);
  });

  it('見出しが無いのに数がある列は、読み飛ばしたことを知らせる', () => {
    const table = parseStageTable('題\nステージ\tA\t\tB\t\n9\t1\t5\t2\t');
    expect(table.itemNames).toEqual(['A', 'B']);
    expect(table.rows[0].drops).toEqual([1, 2]);
    expect(table.problems).toEqual(['3列目は見出しがないためスキップします', '1行目: ステージ番号がありません']);
  });

  it('列をアイテムに合わせる (見出しは名前で、無ければ並び順)', () => {
    const items = ['イベントPt', 'ボール'].map((n) => makeItem(n));
    expect(matchColumns(items, parseStageTable('ステージ\tボール\tイベントＰｔ\t券\n9\t1\t2\t3'))).toEqual([
      { index: 1, name: 'ボール' },
      { index: 0, name: 'イベントPt' },
      { index: -1, name: '券' },
    ]);
    expect(matchColumns(items, parseStageTable('9 1 2 3')).map((c) => c.index)).toEqual([0, 1, -1]);
  });

  it('取り込むと、無いアイテムを作り、隠したステージを表示にする', () => {
    createEvent('取り込み');
    addItem('ボール');
    importStages(parseStageTable('ステージ\tAP\tボール\t倒した敵の数\n1\t10\t4\t6'));
    const ev = activeEvent()!;
    expect(ev.items.map((i) => [i.name, i.bonus])).toEqual([['ボール', true], ['倒した敵の数', false]]);
    expect(ev.formations.map((f) => f.name)).toEqual(['ボール編成']);
    expect(ev.stages[0].off).toBe(false);
    expect(ev.items.map((i) => ev.stages[0].base[i.id])).toEqual([4, 6]);
    // 同じ表をもう一度入れても変わらないが、押した結果は知らせる
    importStages(parseStageTable('1\t10\t4\t6'));
    expect(getState().toast?.message).toContain('変わりません');
  });
});

describe('交換所の表の貼り付け', () => {
  it('全角の数字と区切りを読む', () => {
    const read = (text: string) => parseShopTable(text).entries.map((e) => [e.name, e.price, e.stock]);
    expect(read('百科事典\t２，０００\t１０')).toEqual([['百科事典', 2000, 10]]);
    expect(read('百科事典，２００，ｘ３０')).toEqual([['百科事典', 200, 30]]);
  });
});

describe('ボーナス値の打ち込み', () => {
  it('選べる値に合わせ、数字でなければ変えない', () => {
    expect(typedBonus('１３０％')).toBe(130);
    expect(typedBonus('83')).toBe(85);
    expect(typedBonus('')).toBeNull();
    expect(typedBonus('abc')).toBeNull();
  });
});

describe('アイテム名の打ち直し', () => {
  it('途中でほかのアイテムと同じ名前になっても、そのアイテムの編成名は変わらない', () => {
    createEvent('打ち直し');
    addItem('コイン');
    const id = addItem('コインB');
    const following = formationsNamedAfter(activeEvent()!, id);
    for (const name of ['コイン', 'コインC']) updateItem(id, { name }, undefined, following);
    expect(activeEvent()!.formations.map((f) => f.name)).toEqual(['コイン編成', 'コインC編成']);
  });

  it('同じ名前のアイテムがほかにあれば、どちらの編成も追従させない', () => {
    createEvent('同じ名前');
    addItem('コイン');
    const id = addItem('コイン');
    expect(formationsNamedAfter(activeEvent()!, id)).toEqual([]);
  });
});

describe('数字の欄に打った字', () => {
  it.each([
    ['12', '12'],
    ['１２', '12'],
    ['1,234', '1234'],
    ['', ''],
    ['12あ', null],
    ['-3', null],
    ['1.5', null],
  ])('%s → %s', (typed, expected) => {
    expect(wholeNumber(typed)).toBe(expected);
  });
});
