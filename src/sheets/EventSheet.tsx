import { RefObject, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { EventDoc } from '../model/types';
import { liveEvents } from '../model/factory';
import { planProgress } from '../model/derive';
import { MAX_DAYS, moveStart, periodEnd } from '../model/period';
import { addDays, daysBetween, formatShortDate } from '../model/time';
import { createEvent, deleteEvent, switchEvent, updateMeta } from '../store/actions';
import { useStore } from '../store/store';
import Sheet from '../ui/Sheet';
import ConfirmSheet from '../ui/ConfirmSheet';
import DateInput from '../ui/DateInput';
import Icon from '../ui/Icon';
import HelpButton from '../ui/HelpButton';
import Segment from '../ui/Segment';
import Stepper from '../ui/Stepper';
import TextInput from '../ui/TextInput';
import { fmt } from '../ui/format';
import { afterIme } from '../ui/ime';
import { eventText } from '../text';

/** 開く所。list はイベントを選ぶウィンドウ、edit は表示中のイベントの設定 */
export type EventPage = 'list' | 'edit';

interface Props {
  ev: EventDoc | null;
  /** 開く所。null なら閉じている。一覧を通さずに設定を開いたときは、× で画面に戻る */
  page: EventPage | null;
  onPage: (page: EventPage | null) => void;
}

/** 開始日の下限 (ブルアカの配信開始)。年を途中まで打った 0202 年などを受け付けない */
const FIRST_DAY = '2021-02-04';

const PERIOD_BY = [
  { value: 'days', label: '日数で決める' },
  { value: 'end', label: '終了日で決める' },
] as const;

const NO_NAME = '(名前なし)';

function period(ev: EventDoc): string {
  return `${formatShortDate(ev.meta.start)}〜${formatShortDate(periodEnd(ev.meta))}`;
}

function remaining(ev: EventDoc): string {
  const progress = planProgress(ev);
  return progress ? `残り${fmt(progress.totalRemaining)}周` : '計画なし';
}

/** イベントを選ぶウィンドウ。行を押すと切り替え、鉛筆を押すと、そのイベントの設定を重ねて開く */
export default function EventSheet({ ev, page, onPage }: Props) {
  const doc = useStore((s) => s.doc);
  // 一覧の鉛筆で開いたイベント
  const [picked, setPicked] = useState<string | null>(null);
  // 期間は「開始日 + 日数」か「開始日 + 終了日」で決める (持つのは開始日と日数)
  const [byEnd, setByEnd] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);

  // 表示中のイベントを先頭に置く
  const events = liveEvents(doc).sort((a, b) => Number(b.id === ev?.id) - Number(a.id === ev?.id));
  const editing = page === 'edit' ? ev : page === 'list' ? events.find((e) => e.id === picked) : null;

  const close = () => {
    setPicked(null);
    onPage(null);
  };
  /** 設定を閉じる。一覧から開いたときは一覧に戻る */
  const closeEdit = () => (page === 'list' ? setPicked(null) : close());

  /** 作ったら設定に移って名前の欄を選んでおき、続けて名前と期間を直せるようにする */
  const create = (name: string, copyFrom?: EventDoc) => {
    // iOS は押した処理の中でフォーカスしないとキーボードを出さないので、描き直しを待たずに済ませる
    flushSync(() => {
      createEvent(name, copyFrom);
      onPage('edit');
    });
    nameField.current?.focus();
    nameField.current?.select();
  };

  return (
    <>
      <Sheet open={page === 'list'} title="イベント" onClose={close}>
        <div className="list">
          {events.map((e) => (
            <div key={e.id} className="list-row event-row">
              <button
                className="event-pick"
                aria-current={e.id === ev?.id ? 'true' : undefined}
                onClick={() => {
                  switchEvent(e.id);
                  close();
                }}
              >
                <span className="main">
                  <span className="title">{e.meta.name || NO_NAME}</span>{' '}
                  <span className="sub">
                    {period(e)}・<span>{remaining(e)}</span>
                  </span>
                </span>
                {e.id === ev?.id && <span className="tag">表示中</span>}
              </button>
              <button
                className="icon-btn"
                aria-label={`「${e.meta.name || NO_NAME}」の設定`}
                onClick={() => setPicked(e.id)}
              >
                <Icon name="edit" size={22} strokeWidth={2.4} />
              </button>
            </div>
          ))}
        </div>
        <div className="btn-row">
          <button className="btn btn-act" onClick={() => afterIme(() => create('新しいイベント'))}>
            新規作成
          </button>
          {ev && (
            <button className="btn btn-act" onClick={() => afterIme(() => create(`${ev.meta.name}のコピー`, ev))}>
              コピーして作成
            </button>
          )}
        </div>
        {ev && (
          <p className="help event-help">
            コピーで引き継ぐもの
            <HelpButton title="コピーして作成" text={eventText.copyHelp} />
          </p>
        )}
      </Sheet>
      {editing && (
        <EventSettings
          key={editing.id}
          ev={editing}
          nameField={nameField}
          byEnd={byEnd}
          onByEnd={setByEnd}
          onClose={closeEdit}
        />
      )}
    </>
  );
}

interface SettingsProps {
  ev: EventDoc;
  nameField: RefObject<HTMLInputElement>;
  byEnd: boolean;
  onByEnd: (byEnd: boolean) => void;
  onClose: () => void;
}

/** 1 つのイベントの設定 (名前と期間) と削除。表示していないイベントも、切り替えずに直せる */
function EventSettings({ ev, nameField, byEnd, onByEnd, onClose }: SettingsProps) {
  const { id, meta } = ev;
  const [deleting, setDeleting] = useState(false);
  const set = (patch: Partial<EventDoc['meta']>, key?: string) => updateMeta(patch, key, id);
  return (
    <Sheet open title="イベントの設定" onClose={onClose}>
      <label className="field">
        <span className="field-label">イベント名</span>
        <TextInput
          ref={nameField}
          className="event-name-input"
          value={meta.name}
          onChange={(e) => set({ name: e.target.value }, `meta-name:${id}`)}
        />
      </label>
      <label className="field">
        <span className="field-label">開始日</span>
        <DateInput value={meta.start} min={FIRST_DAY} onChange={(start) => set(moveStart(meta, start, byEnd))} />
      </label>
      <div className="field">
        <span className="field-label event-period">
          <span>期間</span>
          <span>
            {period(ev)}
            {/* 日数で決めるときは、下の欄に出ている */}
            {byEnd && `・${meta.days}日間`}
          </span>
        </span>
        <Segment
          label="期間の決め方"
          options={PERIOD_BY}
          value={byEnd ? 'end' : 'days'}
          onChange={(v) => onByEnd(v === 'end')}
        />
      </div>
      {byEnd ? (
        <DateInput
          ariaLabel="終了日"
          value={periodEnd(meta)}
          min={meta.start}
          max={addDays(meta.start, MAX_DAYS - 1)}
          onChange={(end) => set({ days: daysBetween(meta.start, end) })}
        />
      ) : (
        <div className="days-row">
          <Stepper
            label="開催日数"
            value={meta.days}
            min={1}
            max={MAX_DAYS}
            ends={false}
            unit="日"
            onChange={(v) => set({ days: v }, `meta-days:${id}`)}
          />
          {[7, 14].map((d) => (
            <button key={d} className="chip" aria-pressed={meta.days === d} onClick={() => set({ days: d })}>
              {d}日
            </button>
          ))}
        </div>
      )}
      <div className="event-delete">
        <button className="btn btn-act btn-danger" onClick={() => setDeleting(true)}>
          {/* 長い名前は途中を「…」にして、「を削除」まで見せる */}
          <span className="event-delete-text">
            「<span>{meta.name || NO_NAME}</span>」を削除
          </span>
        </button>
      </div>
      {deleting && (
        <ConfirmSheet
          title="イベントを削除"
          text={eventText.deleteConfirm(meta.name || NO_NAME)}
          action="削除"
          onConfirm={() => {
            deleteEvent(id, meta.name);
            onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </Sheet>
  );
}
