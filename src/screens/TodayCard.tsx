import { EventDoc } from '../model/types';
import { DailySummary, PlanProgress, TodayGuide } from '../model/derive';
import { formatShortDate } from '../model/time';
import { fmt } from '../ui/format';
import Bar from '../ui/Bar';
import Icon from '../ui/Icon';
import SectionHead from '../ui/SectionHead';
import { farmText } from '../text';
import ap from '../assets/ap.svg';

interface Props {
  ev: EventDoc;
  daily: DailySummary;
  progress: PlanProgress;
  guide: TodayGuide | null;
  onEditPeriod: () => void;
}

/** 今日あとどれだけ回ればよいか。画面の先頭で大きく見せる */
export default function TodayCard({ ev, daily, progress, guide, onEditPeriod }: Props) {
  const today = daily.days.find((d) => d.key === daily.today);
  const todayRuns = Object.values(today?.runs ?? {}).reduce((s, n) => s + n, 0);
  const finished = progress.totalRemaining === 0;
  const met = finished || guide?.kind === 'done';
  const facts = met ? null : guide;
  return (
    <section className="section">
      <SectionHead title="今日" />
      <div className="panel today">
        {met && (
          <p className="today-met">
            <span className="tag tag-ok">{finished ? '周回はすべて完了' : '今日の目安を達成'}</span>
          </p>
        )}
        {facts && (
          <div>
            {facts.kind === 'before' && <p className="today-note">{farmText.beforeStart}</p>}
            <div className="facts">
              <span>
                {facts.kind === 'before' ? '約' : 'あと約'}
                <b>{fmt(facts.runs)}</b>周
              </span>
              <span>
                <img className="ap-mark" src={ap} alt="" />
                <b>{fmt(facts.ap)}</b>AP
              </span>
            </div>
          </div>
        )}
        {(met || facts?.kind === 'left') && (
          <Bar ratio={met || !daily.todayPace ? 1 : daily.todayAP / daily.todayPace} height={14} label="今日の目安" />
        )}
        <div className="rows">
          <div className="row">
            <span className="label">今日の記録</span>
            <span>
              {fmt(todayRuns)}周・{fmt(daily.todayAP)}AP
            </span>
          </div>
          <div className="row">
            <span className="label">全体の残り</span>
            <span>
              {fmt(progress.totalRemaining)}周・{fmt(progress.remainingAP)}AP
            </span>
          </div>
          <button className="row" onClick={onEditPeriod}>
            <span className="label">
              {daily.phase === 'before'
                ? `${formatShortDate(ev.meta.start)}に開始`
                : daily.lastDay
                  ? `${formatShortDate(daily.lastDay)}まで`
                  : '期間'}
            </span>
            <span className="row-go">
              {daily.phase === 'after'
                ? '終了'
                : daily.phase
                  ? `あと${daily.phase === 'before' ? daily.daysUntil : daily.daysLeft}日`
                  : '未設定'}
              <Icon name="right" size={14} strokeWidth={3.4} />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
