import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { showToast } from '../../store/store';
import { formatKey, normalizeKey } from '../../sync/client';
import { joinWithKey } from '../../sync/engine';
import Icon from '../../ui/Icon';
import { copyText } from './copyText';
import { RunTask } from './useTask';
import { syncText } from '../../text';
import Phrases from '../../ui/Phrases';

/** ブラウザのパスワード管理に同期コードを覚えさせるための名前 */
const CREDENTIAL_NAME = 'ブルアカ周回ソルバー 同期';

/** ほかの端末で発行した同期コードを入れて、同期を始めるフォーム */
export function JoinForm({ busy, run }: { busy: boolean; run: RunTask }) {
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const errorId = useId();
  const errorBox = useRef<HTMLParagraphElement>(null);
  // キーボードが出ていると、欄のすぐ下が見えている範囲の外になる
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  // 同期に成功するとこのフォームは消えるので、そのあとで保存を促す (KeyPanel の save の説明を参照)
  const join = (e: FormEvent) => {
    e.preventDefault();
    const key = normalizeKey(input);
    if (!key) {
      setError(syncText.badKey);
      return;
    }
    void run(async () => {
      await joinWithKey(key);
      setInput('');
      offerToPasswordManager(formatKey(key));
      setTimeout(emulateNavigation, 0);
    });
  };

  return (
    <form className="key-panel" onSubmit={join}>
      <CredentialUsername />
      <input
        className="key-box"
        type="password"
        name="password"
        autoComplete="current-password"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="XXXX-XXXX-XXXX-XXXX"
        aria-label="同期コード"
        aria-invalid={error !== ''}
        aria-describedby={error ? errorId : undefined}
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          setError('');
        }}
      />
      {error && (
        <p ref={errorBox} className="field-error" id={errorId} role="alert">
          <Phrases text={error} />
        </p>
      )}
      <button className="btn btn-do btn-block" type="submit" disabled={busy || !input.trim()}>
        この同期コードで同期
      </button>
    </form>
  );
}

interface KeyPanelProps {
  syncKey: string;
  shown: boolean;
  onShow: (shown: boolean) => void;
}

/** この端末で使っている同期コードの表示・コピーと「パスワードに保存」 */
export function KeyPanel({ syncKey, shown, onShow }: KeyPanelProps) {
  const [saved, setSaved] = useState(false);
  const text = formatKey(syncKey);

  /**
   * 「パスワードに保存」。iPhone・Android・PC で共通の手順 (実機で確認済み):
   * 送信は止めて fetch し、成功したら PasswordCredential で保存を促し (Chrome)、
   * フォームを外して history.replaceState で画面の移動を真似る (Safari と Chrome)。
   * 送信先の /api/sync/saved は何もせず 204 を返すだけで、同期コードは送らない
   */
  const save = (e: FormEvent) => {
    e.preventDefault();
    void (async () => {
      try {
        const res = await fetch('/api/sync/saved', { method: 'POST' });
        if (!res.ok) throw new Error(String(res.status));
      } catch {
        showToast(syncText.saveFailed);
        return;
      }
      offerToPasswordManager(text);
      flushSync(() => setSaved(true));
      emulateNavigation();
    })();
  };

  const show = (
    <button
      type="button"
      className="icon-btn key-show"
      onClick={() => onShow(!shown)}
      aria-label={shown ? '同期コードを隠す' : '同期コードを表示'}
    >
      <Icon name={shown ? 'eyeOff' : 'eye'} size={22} />
    </button>
  );
  const copy = (
    <button type="button" className="btn btn-act" onClick={() => copyText(text, '同期コード')}>
      <Icon name="copy" size={16} />
      コピー
    </button>
  );

  // 保存を促した後はフォームを外す (ブラウザが「送信が済んだ」と判断するため)
  if (saved) {
    return (
      <div className="key-panel">
        <div className="key-line">
          <div className="key-box">{shown ? text : '••••-••••-••••-••••'}</div>
          {show}
        </div>
        <div className="btn-row">{copy}</div>
        <p className="help" role="status">
          <Phrases text={syncText.savePrompt} />
        </p>
      </div>
    );
  }

  // パスワード管理に保存できるよう、同期コードを見えるパスワード欄として置く
  return (
    <form className="key-panel" onSubmit={save}>
      <CredentialUsername />
      <div className="key-line">
        {/* readOnly にすると iOS がフォーカスさせず保存も提案しないので、変更を無視する形で固定する */}
        <input
          className="key-box"
          type={shown ? 'text' : 'password'}
          name="password"
          autoComplete="current-password"
          value={text}
          onChange={() => {}}
          spellCheck={false}
          aria-label="同期コード"
        />
        {show}
      </div>
      <div className="btn-row">
        {copy}
        <button type="submit" className="btn btn-act">
          <Icon name="key" size={18} />
          パスワードに保存
        </button>
      </div>
    </form>
  );
}

/** 保存するパスワードの名前。display:none だとブラウザが無視するので、見えない大きさで置く */
function CredentialUsername() {
  return (
    <input
      className="credential-username"
      type="text"
      name="username"
      autoComplete="username"
      value={CREDENTIAL_NAME}
      readOnly
      tabIndex={-1}
      aria-hidden
    />
  );
}

/** Chrome / Edge 向け。フォームの送信では保存を提案しないので、明示的に渡す (Safari には無い) */
function offerToPasswordManager(password: string) {
  const Credential = (
    window as unknown as {
      PasswordCredential?: new (init: { id: string; password: string; name?: string }) => Credential;
    }
  ).PasswordCredential;
  if (!Credential || !navigator.credentials?.store) return;
  navigator.credentials
    .store(new Credential({ id: CREDENTIAL_NAME, password, name: 'ブルアカ イベント周回ソルバー' }))
    .catch(() => {});
}

/** 送信の後にフォームを外したうえで、画面の移動を真似る (ブラウザが送信の成功と判断する合図) */
function emulateNavigation() {
  history.replaceState(history.state, '', location.href);
}
