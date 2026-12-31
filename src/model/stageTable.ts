import { Item } from './types';
import { itemName } from './derive';
import { STAGE_IDS, stageAP } from './stages';
import { plainNumber, sameName } from './table';
import { pasteStagesText } from '../text';

/** 貼り付けた表の 1 行 */
export interface PastedStage {
  /** ステージ番号 '1'〜'12' */
  name: string;
  /** 基礎ドロップ数 (列の順) */
  drops: number[];
}

export interface StageTableResult {
  rows: PastedStage[];
  /** 見出しのアイテム名 (列の順)。見出しが無ければ空 */
  itemNames: string[];
  /** 読めなかった所。そのまま画面に出す */
  problems: string[];
}

/** ドロップ数。空欄・「-」・「なし」は 0。整数でなければ null (列のずれに気付けるよう、小数も切り捨てずに断る) */
function dropCount(raw: string): number | null {
  const s = plainNumber(raw);
  if (/^([-‐‑‒–—―−ー]*|なし|無し?)$/.test(s)) return 0;
  return /^\d{1,7}$/.test(s) ? Number(s) : null;
}

/** 「Q9」「9-」「ステージ９」などから番号を取り出す。数字が無いか 2 つ以上あれば null */
function stageNumber(raw: string): string | null {
  const found = raw.normalize('NFKC').match(/\d+/g);
  return found?.length === 1 ? String(Number(found[0])) : null;
}

const isAPName = (raw: string) => /^(消費)?(AP|スタミナ)$/i.test(plainNumber(raw));
const isAPValue = (raw: string, stage: string) =>
  plainNumber(raw).replace(/AP$/i, '') === String(stageAP(stage));

/**
 * 「ステージ番号・AP・ドロップ数…」の表を読む。
 * タブ → カンマ → 空白の順に、使われているもので区切る。
 * 番号のある行より上の、番号の無い行はアイテム名の見出しとみなす。AP の列は無くてもよい
 */
export function parseStageTable(text: string): StageTableResult {
  const problems: { line: number; reason: string }[] = [];
  const spaced = !/[\t,，]/.test(text);
  const delimiter = text.includes('\t') ? '\t' : spaced ? /\s+/ : /[,，]/;

  let header: { line: number; cells: string[] } | null = null;
  const data: { line: number; stage: string; cells: string[] }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (raw.trim() === '') return;
    const line = i + 1;
    // 空白で区切るときは、「ステージ 9」の番号までを 1 つの列とみなす
    const src = spaced ? raw.trim().replace(/^([^\d０-９\s]+)\s+(?=[\d０-９])/, '$1') : raw;
    const cells = src.split(delimiter).map((c) => c.trim());
    const stage = stageNumber(cells[0]);
    if (stage === null) {
      if (data.length > 0) {
        problems.push({ line, reason: pasteStagesText.noStage });
        return;
      }
      // 見出しは表のすぐ上の行。それより上 (表の題など) は使わない
      if (header) problems.push({ line: header.line, reason: pasteStagesText.noStage });
      header = { line, cells };
    } else if (!STAGE_IDS.includes(stage)) {
      problems.push({ line, reason: pasteStagesText.outOfRange(stage) });
    } else if (data.some((d) => d.stage === stage)) {
      problems.push({ line, reason: pasteStagesText.duplicate(stage) });
    } else {
      data.push({ line, stage, cells });
    }
  });

  const heads = (header as { cells: string[] } | null)?.cells ?? null;
  const width = Math.max(0, ...data.map((d) => d.cells.length), heads?.length ?? 0);
  let columns = Array.from({ length: Math.max(0, width - 1) }, (_, k) => k + 1);
  if (heads) {
    columns = columns.filter((c) => {
      if (heads[c]) return !isAPName(heads[c]);
      if (data.some((d) => d.cells[c])) {
        problems.push({ line: 0, reason: pasteStagesText.noHead(c + 1) });
      }
      return false;
    });
  } else if (width > 2 && data.every((d) => isAPValue(d.cells[1] ?? '', d.stage))) {
    // 見出しが無いときは、2 列目がどの行もそのステージの消費 AP と同じなら AP の列とみなす
    columns = columns.slice(1);
  }

  const rows: PastedStage[] = [];
  for (const { line, stage, cells } of data) {
    // 空白で区切ると空欄が詰まるので、列の数が合わない行はどの列が抜けたか分からない
    if (spaced && cells.length !== width) {
      problems.push({ line, reason: pasteStagesText.columnCount(width, cells.length) });
      continue;
    }
    const drops = columns.map((c) => dropCount(cells[c] ?? ''));
    const bad = drops.indexOf(null);
    if (bad >= 0) {
      problems.push({ line, reason: pasteStagesText.notInteger(cells[columns[bad]]) });
    } else if (drops.length === 0) {
      problems.push({ line, reason: pasteStagesText.noDrops });
    } else {
      rows.push({ name: stage, drops: drops as number[] });
    }
  }

  return {
    rows,
    itemNames: heads ? columns.map((c) => heads[c]) : [],
    problems: problems
      .sort((a, b) => a.line - b.line)
      .map((p) => (p.line > 0 ? pasteStagesText.atLine(p.line, p.reason) : p.reason)),
  };
}

/**
 * 表の列をどのアイテムに入れるか。見出しがあれば名前で、無ければ並び順で合わせる。
 * index が -1 の列は、name のアイテムを新しく作る
 */
export function matchColumns(
  items: Item[],
  { rows, itemNames }: Pick<StageTableResult, 'rows' | 'itemNames'>,
): { index: number; name: string }[] {
  const width = Math.max(itemNames.length, ...rows.map((r) => r.drops.length));
  return Array.from({ length: width }, (_, j) => {
    const name = itemNames[j]?.trim();
    const index = name
      ? items.findIndex((it, i) => sameName(itemName(it, i), name))
      : j < items.length
        ? j
        : -1;
    return { index, name: index >= 0 ? itemName(items[index], index) : name || `アイテム${j + 1}` };
  });
}
