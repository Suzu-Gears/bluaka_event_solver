import { Fragment, useState } from 'react';
import { EventDoc } from '../model/types';
import { DailySummary, DayStat } from '../model/derive';
import { formatDay, formatShortDate } from '../model/time';
import { focusRowButton } from '../ui/focus';
import { fmt } from '../ui/format';
import HelpButton from '../ui/HelpButton';
import Icon from '../ui/Icon';
import ScrollTable from '../ui/ScrollTable';
import SectionHead from '../ui/SectionHead';
import { dayRows } from './dayRows';
import { dayText } from '../text';

interface Props {
  ev: EventDoc;
  daily: DailySummary;
  onOpen: (dayKey: string) => void;
}

/** 日別の記録の表 (日付順)。記録のある日の行を押すと、その日の一覧を開く */
export default function DayCard({ ev, daily, onOpen }: Props) {
  // 開いた「記録なし」のまとまり (いちばん古い日で覚える。日が進んで新しい日が足されても開いたままにする)
  const [opened, setOpened] = useState<readonly string[]>([]);
  const toggle = (key: string) =>
    setOpened((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));
  return (
    <section className="section">
      <SectionHead
        title="日別の記録"
        help={<HelpButton title="日別の記録" text={dayText.help} />}
      />
      <div className="panel day-panel">
        {/* 文字を大きくしたときなど、幅が足りなければ横に送る */}
        <ScrollTable>
          <table className="day-table">
            <thead>
              <tr>
                <th>日付</th>
                <th className="runs">周回</th>
                <th>
                  消費
                  <small>AP</small>
                </th>
                <th>
                  目安
                  <small>AP</small>
                </th>
                <th>
                  残り
                  <small>AP</small>
                </th>
                <th className="row-chevron" />
              </tr>
            </thead>
            <tbody>
              {dayRows(daily.days, daily.today).map((row) => {
                if (row.kind === 'day') {
                  return <Day key={row.day.key} ev={ev} day={row.day} today={daily.today} onOpen={onOpen} />;
                }
                if (row.kind === 'future') {
                  const [first] = row.days;
                  return (
                    <tr key="future">
                      <td>{row.days.length > 1 ? `${formatShortDate(first.key)}〜` : formatDay(first.key)}</td>
                      <td />
                      <td />
                      <td>{first.pace !== null ? fmt(first.pace) : ''}</td>
                      <td />
                      <td />
                    </tr>
                  );
                }
                const [first] = row.days;
                const last = row.days[row.days.length - 1];
                const open = opened.includes(first.key);
                return (
                  <Fragment key={first.key}>
                    <tr
                      className="none clickable"
                      onClick={(e) => {
                        focusRowButton(e);
                        toggle(first.key);
                      }}
                    >
                      <td>
                        <button className="day-open" aria-expanded={open}>
                          {formatShortDate(first.key)}〜{formatShortDate(last.key)}
                        </button>
                      </td>
                      <td className="runs" colSpan={3}>
                        記録なし
                      </td>
                      <td>{last.remainingAP !== null ? fmt(last.remainingAP) : ''}</td>
                      <td className="row-chevron">
                        <Icon name={open ? 'up' : 'down'} size={16} strokeWidth={3} />
                      </td>
                    </tr>
                    {open &&
                      row.days.map((day) => (
                        <Day key={day.key} ev={ev} day={day} today={daily.today} onOpen={onOpen} />
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </ScrollTable>
      </div>
    </section>
  );
}

function Day({ ev, day: d, today, onOpen }: { ev: EventDoc; day: DayStat; today: string; onOpen: Props['onOpen'] }) {
  const some = d.entries.length > 0;
  const future = d.key > today;
  return (
    <tr
      className={`${d.key === today ? 'is-today' : ''}${some ? ' clickable' : ''}`}
      onClick={(e) => {
        if (!some) return;
        focusRowButton(e);
        onOpen(d.key);
      }}
    >
      {/* 行を押して開く。キーボードでは日付のボタンから開く */}
      <td>
        {some ? (
          <button className="day-open" aria-label={`${formatDay(d.key)}の記録を開く`}>
            {formatDay(d.key)}
          </button>
        ) : (
          formatDay(d.key)
        )}
      </td>
      <td className="runs">
        {ev.stages.map((s) => d.runs[s.id] && <span key={s.id}>{`${s.id}×${d.runs[s.id]}`}</span>)}
      </td>
      <td>{future && d.ap === 0 ? '' : fmt(d.ap)}</td>
      <td>{d.pace !== null ? fmt(d.pace) : ''}</td>
      <td>{d.remainingAP !== null ? fmt(d.remainingAP) : ''}</td>
      <td className="row-chevron">{some && <Icon name="right" size={14} strokeWidth={3.4} />}</td>
    </tr>
  );
}
