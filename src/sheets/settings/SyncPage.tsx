import { useState } from 'react';
import { formatDateTime } from '../../model/time';
import { showToast } from '../../store/store';
import { SyncError } from '../../sync/client';
import { SyncPhase, SyncStatus, rotateSyncKey, startWithNewKey, stopSync, syncNow } from '../../sync/engine';
import ConfirmSheet from '../../ui/ConfirmSheet';
import HelpButton from '../../ui/HelpButton';
import { IconName } from '../../ui/Icon';
import TextInput from '../../ui/TextInput';
import { keepFocus } from '../../ui/focus';
import { JoinForm, KeyPanel } from './KeyForms';
import Phrases from '../../ui/Phrases';
import SettingRow from './SettingRow';
import { RunTask } from './useTask';
import { syncText } from '../../text';

/** 同期の状態の見せ方。状態を足したときに書き忘れないよう、すべての状態を型で求める */
export const PHASES: Record<SyncPhase, { text: string; icon: IconName; bad?: boolean }> = {
  off: { text: syncText.phase.off, icon: 'cloud' },
  idle: { text: syncText.phase.idle, icon: 'cloudOk' },
  syncing: { text: syncText.phase.syncing, icon: 'cloud' },
  error: { text: syncText.phase.error, icon: 'cloudErr', bad: true },
  offline: { text: syncText.phase.offline, icon: 'cloudOff' },
  unauthorized: { text: syncText.phase.unauthorized, icon: 'cloudErr', bad: true },
};

interface Props {
  status: SyncStatus;
  busy: boolean;
  run: RunTask;
  keyShown: boolean;
  onShowKey: (shown: boolean) => void;
}

/** 同期: 始める前は同期コードの発行と入力、始めた後は状態と同期コード、めったに使わない操作 */
export default function SyncPage({ status, busy, run, keyShown, onShowKey }: Props) {
  /** 確かめるウィンドウを出している操作 */
  const [asking, setAsking] = useState<'rotate' | 'stop' | null>(null);
  if (status.key === '') {
    return (
      <div className="list">
        <StartRow busy={busy} run={run} onStart={() => onShowKey(true)} />
        <SettingRow
          title="同期コードを入力"
          sub={syncText.join}
          help={<HelpButton title="同期コードを入力" text={syncText.joinHelp} />}
          stacked
        >
          <JoinForm busy={busy} run={run} />
        </SettingRow>
      </div>
    );
  }

  const phase = PHASES[status.phase];
  const revoked = status.phase === 'unauthorized';
  const rotate = () =>
    void run(async () => {
      await rotateSyncKey();
      // 新しい同期コードを控えてもらう
      onShowKey(true);
      showToast(syncText.rotated);
    }).then(() => setAsking(null));
  const stop = () => {
    stopSync();
    setAsking(null);
    requestAnimationFrame(keepFocus);
    showToast(syncText.stopped);
  };

  return (
    <div className="list">
      <SettingRow icon={phase.icon} title={<Phrases text={phase.text} />} sub={statusNote(status)} bad={phase.bad}>
        <button
          className="btn btn-do"
          disabled={busy || status.phase === 'syncing'}
          onClick={() => run(() => syncNow())}
        >
          今すぐ同期
        </button>
      </SettingRow>
      {revoked && (
        <SettingRow
          title="同期コードを入力"
          sub={syncText.revokedInput}
          stacked
        >
          <JoinForm busy={busy} run={run} />
        </SettingRow>
      )}
      <SettingRow
        title={revoked ? '今の同期コード' : '同期コード'}
        sub={revoked ? syncText.revokedKey : syncText.key}
        help={<SyncHelp />}
        stacked
      >
        {/* 同期コードを再発行したら、新しいものをまた保存できるよう初めの状態に戻す */}
        <KeyPanel key={status.key} syncKey={status.key} shown={keyShown} onShow={onShowKey} />
      </SettingRow>
      <SettingRow
        title={<>同期コードの<wbr />再発行</>}
        sub={syncText.rotate}
        help={<HelpButton title="同期コードの再発行" text={syncText.rotateHelp} />}
      >
        <button className="btn btn-act" disabled={busy} onClick={() => setAsking('rotate')}>
          再発行
        </button>
      </SettingRow>
      <SettingRow
        title="同期をやめる"
        // 同期コードがこの端末から消えるので、控えたかを確かめてもらう
        sub={syncText.stop}
        help={<HelpButton title="同期をやめる" text={syncText.stopHelp} />}
      >
        <button
          className="btn btn-act btn-danger"
          // 再発行の返事を待つ間にやめると、新しい同期コードを受け取れない
          disabled={busy}
          onClick={() => setAsking('stop')}
        >
          やめる
        </button>
      </SettingRow>
      {asking === 'rotate' && (
        <ConfirmSheet
          title="同期コードを再発行"
          text={syncText.rotateConfirm}
          action="再発行"
          disabled={busy}
          onConfirm={rotate}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'stop' && (
        <ConfirmSheet
          title="同期をやめる"
          text={syncText.stopConfirm}
          action="同期をやめる"
          disabled={busy}
          onConfirm={stop}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}

/** 状態の下に添える文。失敗したときは理由、そうでなければ最後に同期した日時 */
function statusNote({ phase, error, lastSyncAt }: SyncStatus): string | undefined {
  if (phase === 'offline') return syncText.offline;
  // 使えなくなったときの説明は、下の「同期コードを入力」に書く
  if (phase === 'unauthorized') return undefined;
  if (error && phase !== 'idle') return error;
  return lastSyncAt > 0 ? formatDateTime(lastSyncAt) : undefined;
}

function SyncHelp() {
  return <HelpButton title="同期" text={syncText.help} />;
}

/** 同期コードを発行して同期を始める。サーバーが招待制なら、断られたときに招待コードの欄を出す */
function StartRow({ busy, run, onStart }: { busy: boolean; run: RunTask; onStart: () => void }) {
  const [invite, setInvite] = useState('');
  const [needInvite, setNeedInvite] = useState(false);
  const start = () =>
    run(
      async () => {
        await startWithNewKey(invite || undefined);
        onStart();
      },
      (e) => e instanceof SyncError && e.status === 403 && setNeedInvite(true),
    );
  return (
    <SettingRow
      title="同期コードを発行"
      sub={syncText.start}
      help={<SyncHelp />}
      stacked
    >
      {needInvite && (
        <label className="field">
          <span className="field-label">招待コード</span>
          <TextInput value={invite} onChange={(e) => setInvite(e.target.value)} />
        </label>
      )}
      <button className="btn btn-do btn-block" disabled={busy} onClick={start}>
        発行
      </button>
    </SettingRow>
  );
}
