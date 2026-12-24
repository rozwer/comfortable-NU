/** カレンダー同期の画面。実際の同期は background（features/calendar）が行う。 */
import type { ChromeResponse, GoogleAccount } from '../types/calendar-sync';
import { collectDeadlines, Kinds, loadKinds, oneAtATime, saveKinds } from './features/calendar/collect';
import { describeResult } from './features/calendar/describe';
import { toIcs } from './features/export/ics';
import { icon } from './features/shared/icons';
import { awayError, currentUser, isAway, setStorageDirect } from './features/storage';
import { make, shortDate } from './features/tact/reader';
import { createLogger } from './utils/logger';

const logger = createLogger('calendarSync');

/** login: ログインし直す必要がある */
class RequestError extends Error {
  constructor(message: string, public login = false) {
    super(message);
    Object.setPrototypeOf(this, RequestError.prototype);
  }
}
async function request(action: string, data: object = {}): Promise<ChromeResponse> {
  if (isAway()) throw new RequestError(awayError().message);
  const response = await (chrome.runtime.sendMessage({ action, user: currentUser(), ...data }) as unknown as Promise<ChromeResponse | undefined>);
  if (!response?.success) throw new RequestError(response?.error ?? '拡張機能から返事がありません。ページを再読み込みしてください', response?.login);
  return response;
}

const INTERVALS = [4, 6, 8, 12, 24];

function createModal(): HTMLElement {
  const modal = document.createElement('div');
  modal.className = 'cs-sync-modal';
  modal.innerHTML = `
    <div class="cs-sync-modal-content" role="dialog" aria-label="Googleカレンダー同期">
      <div class="cs-tact-modal-header">
        <h2>Googleカレンダー同期</h2>
        <button type="button" class="cs-tact-modal-close cs-sync-close" aria-label="閉じる">${icon('close')}</button>
      </div>
      <div class="cs-sync-body">
        <section>
          <h3>アカウント</h3>
          <div id="syncAccounts"><p class="cs-sync-note">確認しています…</p></div>
        </section>
        <section>
          <h3>カレンダーに入れるもの</h3>
          <label><input type="checkbox" id="syncAssignments"> 課題の締切</label>
          <label><input type="checkbox" id="syncQuizzes"> 小テストの締切</label>
        </section>
        <section>
          <h3>自動同期</h3>
          <label><input type="checkbox" id="autoSyncEnabled" disabled> 自動で同期する</label>
          <label id="syncIntervalSettings">間隔 <select id="syncIntervalInput">${INTERVALS.map(hours => `<option value="${hours * 60}">${hours}時間ごと</option>`).join('')}</select></label>
          <p class="cs-sync-note" id="lastSyncTimeLabel"></p>
        </section>
        <section>
          <h3>締切のファイル（.ics）</h3>
          <p>今ある締切を保存します。iPhoneやMacのカレンダーで開けます。</p>
          <button type="button" class="cs-sync-btn" id="icsButton">ファイルで保存</button>
        </section>
      </div>
      <p class="cs-sync-status" id="syncStatus" role="status"></p>
      <div class="cs-sync-footer">
        <button type="button" class="cs-sync-btn" id="clearSentBtn" title="カレンダーから消した締切を、もう一度入れます" hidden>消した予定を戻す</button>
        <button type="button" class="cs-sync-btn cs-sync-btn-primary" id="syncButton" disabled>今すぐ同期</button>
      </div>
    </div>`;

  return modal;
}

export function showSyncModal(): void {
  if (isAway()) return; // 再読み込みの案内を出している
  document.querySelector('.cs-sync-modal')?.remove();
  const modal = createModal();
  const find = <T extends HTMLElement>(id: string) => modal.querySelector<T>(`#${id}`)!;
  const accounts = find('syncAccounts'), status = find('syncStatus'), last = find('lastSyncTimeLabel');
  const kindBoxes: [keyof Kinds, HTMLInputElement][] = [['assignment', find('syncAssignments')], ['quiz', find('syncQuizzes')]];
  const auto = find<HTMLInputElement>('autoSyncEnabled'), interval = find<HTMLSelectElement>('syncIntervalInput');
  const sync = find<HTMLButtonElement>('syncButton'), restore = find<HTMLButtonElement>('clearSentBtn'), file = find<HTMLButtonElement>('icsButton');
  let loggedIn = false, native = false;

  const say = (message: string, type: 'info' | 'success' | 'error' = 'info') => {
    status.className = `cs-sync-status cs-sync-status-${type}`;
    status.textContent = message;
  };
  const showLast = (time?: number) => { last.textContent = time ? `最後の同期 ${shortDate(time)}` : 'まだ同期していません'; };
  const kinds = (): Kinds => ({ assignment: kindBoxes[0][1].checked, quiz: kindBoxes[1][1].checked });
  const update = () => {
    const any = kinds().assignment || kinds().quiz;
    sync.disabled = !loggedIn || !any;
    file.disabled = !any;
    restore.hidden = !loggedIn;
    auto.disabled = !loggedIn;
    interval.disabled = !loggedIn || !auto.checked;
  };
  /** 終わるまでボタンを押せなくし、失敗したら理由を出す */
  const work = async (button: HTMLButtonElement, message: string, run: () => Promise<string>) => {
    button.disabled = true;
    say(message);
    try {
      say(await run(), 'success');
    } catch (error) {
      logger.error(message, error);
      say(error instanceof Error ? error.message : String(error), 'error');
      if (error instanceof RequestError && error.login) showLogin();
    } finally {
      button.disabled = false;
      update();
    }
  };
  const button = (label: string, primary = false) => {
    const element = make('button', `cs-sync-btn${primary ? ' cs-sync-btn-primary' : ''}`, label) as HTMLButtonElement;
    element.type = 'button';
    return element;
  };

  const showLogin = () => {
    loggedIn = false;
    const login = button('Googleでログイン', true);
    const open = (from: HTMLButtonElement, web: boolean) => work(from, 'ログインしています…', async () => {
      try {
        const { account } = await request('calendarLogin', { web });
        showAccount(account!);
      } catch (error) {
        if (!loggedIn) throw error; // もう一方の画面でログインできた
      }
      return 'ログインしました';
    });
    login.addEventListener('click', () => {
      void open(login, false);
      // Chrome は、ログイン画面を出さないまま返事をしないことがある
      if (native) setTimeout(() => {
        if (loggedIn || !login.isConnected || !login.disabled) return;
        const other = button('別の画面でログイン', true);
        other.addEventListener('click', () => void open(other, true));
        login.replaceWith(make('p', 'cs-sync-note', 'ログイン画面が出ない時は、こちらから開けます。'), other);
      }, 5000);
    });
    accounts.replaceChildren(make('p', '', '締切がGoogleカレンダーに入ります。'), login);
    update();
  };
  const showAccount = ({ name, email, picture }: GoogleAccount) => {
    loggedIn = true;
    const row = make('div', 'cs-connected-account'), info = make('div', 'cs-sync-account-info'), logout = button('ログアウト');
    if (/^https:\/\//.test(picture)) {
      const image = make('img', 'cs-sync-account-picture') as HTMLImageElement;
      image.src = picture;
      image.alt = '';
      row.append(image);
    }
    info.append(make('div', '', name), make('div', 'cs-sync-account-email', email));
    logout.addEventListener('click', () => void work(logout, 'ログアウトしています…', async () => {
      await request('calendarLogout');
      showLogin();
      showLast();
      return 'ログアウトしました。入れた予定はカレンダーに残ります';
    }));
    row.append(info, logout);
    accounts.replaceChildren(row);
    update();
  };
  const loadAccount = async () => {
    accounts.replaceChildren(make('p', 'cs-sync-note', '確認しています…'));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { account, unavailable, native: chromeLogin } = await Promise.race([
        request('calendarAccount'),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('返事がありません')), 20000); }),
      ]);
      native = !!chromeLogin;
      if (unavailable) {
        const title = 'カレンダーに保存';
        modal.querySelector('h2')!.textContent = title;
        modal.querySelector('[role=dialog]')!.setAttribute('aria-label', title);
        accounts.closest('section')!.remove();
        auto.closest('section')!.remove();
        sync.parentElement!.remove();
        if (unavailable === 'setup') file.before(make('p', '', 'このブラウザのGoogle同期は準備中です。'));
        update();
        return;
      }
      if (account) showAccount(account);
      else showLogin();
    } catch (error) {
      if (error instanceof RequestError && error.login) return showLogin();
      const retry = button('もう一度試す');
      retry.addEventListener('click', () => void loadAccount());
      accounts.replaceChildren(make('p', 'is-error', `アカウントを確認できませんでした。${error instanceof Error ? error.message : ''}`), retry);
    } finally {
      clearTimeout(timer);
    }
  };

  const run = (restore = false) => oneAtATime(async () => {
    const collected = await collectDeadlines(kinds());
    say('カレンダーに入れています…');
    const { result } = await request('calendarSync', { collected, restore });
    const text = describeResult(result!);
    if (result!.failed || result!.missed) throw new Error(text);
    return text;
  });
  sync.addEventListener('click', () => void work(sync, '締切を集めています…', () => run()));
  restore.addEventListener('click', () => void work(restore, '締切を集めています…', () => run(true)));
  file.addEventListener('click', () => void work(file, '締切を集めています…', async () => {
    const { items, missed } = await collectDeadlines(kinds());
    const events = items.filter(({ done }) => !done);
    const note = missed ? `。${missed}件の講義は締切を取得できず、入っていません` : '';
    if (!events.length) return `これから締切が来る課題・小テストはありません${note}`;
    const link = document.createElement('a'), url = URL.createObjectURL(new Blob([toIcs(events)], { type: 'text/calendar' }));
    link.href = url;
    link.download = 'TACTの締切.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return `${events.length}件の締切を保存しました。開くとカレンダーに入ります${note}`;
  }));

  const store = (saving: Promise<void>) => {
    update();
    saving.then(() => request('updateSyncInterval')).then(() => say('設定を保存しました', 'success')).catch(error => {
      logger.error('設定を保存できませんでした', error);
      say('設定を保存できませんでした', 'error');
    });
  };
  kindBoxes.forEach(([kind, box]) => box.addEventListener('change', () => store(saveKinds({ [kind]: box.checked }))));
  auto.addEventListener('change', () => store(setStorageDirect({ autoSyncEnabled: auto.checked })));
  interval.addEventListener('change', () => store(setStorageDirect({ calendarSyncInterval: Number(interval.value) })));

  const watch = (changes: { [key: string]: chrome.storage.StorageChange }) => {
    if (!modal.isConnected) return chrome.storage.onChanged.removeListener(watch);
    if (changes.lastSyncTime) showLast(changes.lastSyncTime.newValue);
  };
  chrome.storage.onChanged.addListener(watch);
  modal.addEventListener('click', event => {
    if (event.target === modal || (event.target as Element).closest('.cs-sync-close')) modal.remove();
  });
  document.body.append(modal);

  void (async () => {
    const stored = await chrome.storage.local.get(['calendarSyncInterval', 'autoSyncEnabled', 'lastSyncTime']);
    const saved = await loadKinds(), minutes = stored.calendarSyncInterval || 240;
    kindBoxes.forEach(([kind, box]) => { box.checked = saved[kind]; });
    auto.checked = stored.autoSyncEnabled !== false;
    // 以前の版で決めた半端な間隔も、そのまま選べるようにする
    if (!INTERVALS.some(hours => hours * 60 === minutes)) interval.add(new Option(`${minutes}分ごと`, String(minutes)));
    interval.value = String(minutes);
    showLast(stored.lastSyncTime);
  })().catch(error => logger.error('同期の設定を読めませんでした', error)).then(loadAccount);
}
