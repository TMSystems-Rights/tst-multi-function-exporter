/**
 * @file TST多機能エクスポーター - viewer.js (真の最終完成版: イベント駆動同期アーキテクチャ)
 * @description
 * background.jsからの進捗通知(update-progress)を受け取り、UIを更新する
 * ポーリングは不要
 */

/* global TMS_TMFE_COMMON */

const TMS_TMFE_VIEWER = {

	// ==============================================
	// 定数
	// ==============================================
	Const: {
		progressRatePrefix: null,
		treePollIntervalMs: 1500,
		treePollMaxWaitMs: 60000,
		modeSyncIntervalMs: 250,
		modeSyncMaxTicks: 40,
		modeStorageKey: 'tmViewerMode',
	},

	// ==============================================
	// グローバルな状態管理
	// ==============================================
	State: {
		currentMode: 'browse', // 'browse' or 'sort'
		modeSyncTimerId: null,
	},

	// ==============================================
	// DOM要素の参照
	// ==============================================
	Elements: {
		treeContainer: null,
		loadingMask: null,
		controlButtons: null,
		fileInput: null,
		progressBar: null,
		progressText: null,
		spinner: null,
		progressContainer: null,
		loadingText: null,
		loadingContent: null,
		modeSelector: null,
		header: null,

		/**
		 * DOM要素の参照を初期化する
		 */
		Init: function () {
			this.treeContainer     = document.getElementById('tmsTmfeTreeContainer');
			this.loadingMask       = document.getElementById('tmsTmfeLoadingMask');
			this.controlButtons    = document.querySelectorAll('.tms-tmfe-controls button');
			this.fileInput         = document.getElementById('tmsTmfeFileInput');
			this.progressBar       = document.getElementById('tmsTmfeProgressBar');
			this.progressText      = document.getElementById('tmsTmfeProgressText');
			this.spinner           = document.getElementById('tmsTmfeSpinner');
			this.progressContainer = document.getElementById('tmsTmfeProgressContainer');
			this.loadingText       = document.getElementById('tmsTmfeLoadingText');
			this.loadingContent    = document.querySelector('.tms-tmfe-loading-content');
			this.modeSelector      = document.getElementById('tmsTmfeModeSelector');
			this.header            = document.getElementById('tmsTmfeViewerHeader');

			// 進捗率の接頭辞設定
			TMS_TMFE_VIEWER.Const.progressRatePrefix = TMS_TMFE_COMMON.Funcs.GetMsg('restoreProgressRatePrefix');
		}
	},

	// ==============================================
	// イベントハンドラ
	// ==============================================
	Handlers: {
		/**
		 * ファイル選択時のイベントハンドラ
		 * @param {Event} event - input要素のchangeイベント
		 */
		HandleFileSelect: async function (event) {
			// 選んだ JSON ファイル。選択をやめたときは undefined
			const FILE = event.target.files[0];
			// ファイルが選ばれていない
			if (!FILE) return;

			// ファイル読込と復元開始の二重操作を防ぐため、バックグラウンドへ渡す前にUIをロックする
			TMS_TMFE_VIEWER.UI.SetLoadingState(true, 'restoring', 'viewerRestoring');
			try {
				// ファイルの中身の文字列
				const FILE_CONTENT    = await FILE.text();
				// 復元するタブ。JSON として読めないときは例外になる
				const TABS_TO_RESTORE = JSON.parse(FILE_CONTENT);
				// background.jsに復元開始を依頼するだけ。進捗管理はbackground.jsに任せる
				await browser.runtime.sendMessage({ type: 'restore-tabs', data: TABS_TO_RESTORE });
			} catch (error) {
				console.error('復元エラー:', error);
				alert(TMS_TMFE_COMMON.Funcs.GetMsg("errorGeneric", error.message));
				TMS_TMFE_VIEWER.UI.SetLoadingState(false);
			} finally {
				// 同じファイルを続けて選択してもchangeイベントが再発火するよう、選択値を消しておく
				event.target.value = '';
			}
		},

		/**
		 * ツリーコンテナ内でのクリックイベントを処理します
		 * @param {MouseEvent} event - クリックイベント
		 */
		HandleTreeClick: function (event) {
			// リンクのクリックは実ページへの遷移ではなく、対応するFirefoxタブの選択として扱う
			if (event.target.tagName === 'A') {
				event.preventDefault();
				// クリックしたリンクのタブ ID（文字列）。属性が無いときは undefined
				const TAB_ID = event.target.dataset.tabId;
				// タブ ID の分かるリンクだけ、そのタブへフォーカスを移す
				if (TAB_ID) {
					browser.runtime.sendMessage({ type: 'focus-tst-tab', tabId: parseInt(TAB_ID, 10) });
				}
			} else {
				// リンク以外の行領域は、子を持つノードの展開・折りたたみに使用する
				const TARGET_LI = event.target.closest('li');
				// 子を持つ行をクリックしたときだけ、開閉を切り替える
				if (TARGET_LI && TARGET_LI.classList.contains('tms-tmfe-parent')) {
					TARGET_LI.classList.toggle('tms-tmfe-open');
				}
			}
		},

		/**
		 * ツリーコンテナ内での右クリックでカスタムコンテキストメニューを表示します
		 * @param {MouseEvent} event - contextmenuイベント
		 */
		HandleTreeContextMenu: function (event) {
			event.preventDefault();
			TMS_TMFE_VIEWER.UI.ContextMenu.Close();

			// 今の表示モード。browse は閲覧、sort は並べ替え
			const MODE = TMS_TMFE_VIEWER.State.currentMode;

			// 1. クリックされた場所から、最も近い`<li>`要素を探す
			const CLICKED_LI = event.target.closest('li');
			// 行の外を右クリックした
			if (!CLICKED_LI) return; // li要素の上でなければ何もしない

			// 2. `<li>`要素から`<a>`タグの情報を取得する
			const CLICKED_A = CLICKED_LI.querySelector(':scope > .tms-tmfe-li-content a');
			// 行にリンクが無い
			if (!CLICKED_A) return;
			// 右クリックした行のタブ ID（文字列）
			const TAB_ID   = CLICKED_A.dataset.tabId;
			// 右クリックした行のタブのタイトル。削除の確認に出す
			const TAB_TEXT = CLICKED_A.textContent;

			// 右クリックした位置に出すメニュー。項目が無いときは出さない
			const MENU = TMS_TMFE_VIEWER.UI.ContextMenu.Create(event.clientX, event.clientY);

			// 閲覧モードでは、削除だけを出す
			if (MODE === 'browse') {
				// ピン留めタブは誤操作時の影響が大きいため、ビューアからの削除対象にしない
				if (TAB_ID !== 'pinned') {
					MENU.appendChild(TMS_TMFE_VIEWER.UI.ContextMenu.CreateDeleteMenuItem(TAB_TEXT, TAB_ID));
				}
				// 並べ替えモードでは、並べ替えと削除を出す
			} else if (MODE === 'sort') {
				// 3. ソート対象グループを特定する
				let sortMenuItemId = null;

				// 右クリックした行が入っている一覧（ul）
				const PARENT_UL = CLICKED_LI.parentElement;
				// 一覧が見つかったときだけ、並べ替えの範囲を決める
				if (PARENT_UL) {
					// ソートされる範囲を事前に見せるため、同じ親を持つ兄弟だけをハイライトする
					for (const CHILD_LI of PARENT_UL.children) {
						// ピン留めタブは並べ替えないので、ハイライトしない
						if (!CHILD_LI.classList.contains('tms-tmfe-pinned-tab')) {
							CHILD_LI.classList.add('tms-tmfe-sort-target');
						}
					}

					// ルートの一覧の中の行
					if (PARENT_UL.parentElement.id === 'tmsTmfeTreeContainer') {
						// ルート階層
						sortMenuItemId = 'root';
					} else {
						// 子階層
						sortMenuItemId = PARENT_UL.parentElement.dataset.liId; // 親のliのID
					}
				}

				// 4. メニューを作成する
				if (sortMenuItemId) {
					MENU.appendChild(TMS_TMFE_VIEWER.UI.ContextMenu.CreateSortMenuItem(sortMenuItemId));
				}

				// 削除メニューは、クリックされたタブ自身を対象に追加
				if (TAB_ID !== 'pinned') {
					MENU.appendChild(TMS_TMFE_VIEWER.UI.ContextMenu.CreateDeleteMenuItem(TAB_TEXT, TAB_ID));
				}
			}

			// メニューに項目が 1 つ以上あるときだけ出す
			if (MENU.hasChildNodes()) {
				document.body.appendChild(MENU);
			}
		},
	},

	// ==============================================
	// UI描画・操作
	// ==============================================
	UI: {
		/**
		 * 画面のローディング状態を管理します
		 * @param {boolean} isLoading - ローディング状態にするか否か
		 * @param {'loading' | 'restoring'} [mode='loading'] - 'loading': 通常読み込み, 'restoring': タブ復元
		 * @param {string} [messageKey='viewerLoading'] - 表示するメッセージのi18nキー
		 */
		SetLoadingState: function (isLoading, mode = 'loading', messageKey = "viewerLoading") {
			// 画面の要素の参照
			const E = TMS_TMFE_VIEWER.Elements;
			// 読み込み中にする
			if (isLoading) {
				// 非同期処理中の再実行を防ぎ、通常読込と進捗表示のどちらか一方だけを表示する
				E.controlButtons.forEach(btn => btn.disabled = true);
				E.loadingMask.classList.add('tms-tmfe-is-active');

				// タブの復元と並べ替えでは、プログレスバーを出す
				if (mode === 'restoring') {
					E.loadingContent.style.display    = 'none';
					E.progressContainer.style.display = 'block';
					E.progressBar.style.width         = '0%';
					E.progressText.textContent        = TMS_TMFE_COMMON.Funcs.GetMsg(messageKey);
				} else {
					E.loadingContent.style.display    = 'block';
					E.progressContainer.style.display = 'none';
					E.loadingText.textContent         = TMS_TMFE_COMMON.Funcs.GetMsg(messageKey);
					E.spinner.style.display           = 'block';
				}
			} else {
				E.loadingMask.classList.remove('tms-tmfe-is-active');
				E.controlButtons.forEach(btn => btn.disabled = false);
				E.spinner.style.display = 'none';
			}
		},

		/**
		 * 選択モードを localStorage に保存する（ブラウザ再起動後も復元するため）
		 * @param {'browse' | 'sort'} mode
		 */
		SaveModePreference: function (mode) {
			try {
				localStorage.setItem(TMS_TMFE_VIEWER.Const.modeStorageKey, mode);
			} catch (e) {
				console.warn('モード設定の保存に失敗しました:', e);
			}
		},

		/**
		 * localStorage からモードを復元し、ラジオと State に反映する
		 * @returns {'browse' | 'sort'} 復元後のモード
		 */
		RestoreModePreference: function () {
			try {
				// 保存しておいたモード。保存が無いときは null
				const SAVED = localStorage.getItem(TMS_TMFE_VIEWER.Const.modeStorageKey);
				// 想定外の保存値は採用せず、HTML側で選択されている既定モードを維持する
				if (SAVED === 'browse' || SAVED === 'sort') {
					// 保存したモードのラジオボタン
					const RADIO = document.querySelector(`input[name="view-mode"][value="${SAVED}"]`);
					// ラジオボタンが見つかったときだけ選ぶ
					if (RADIO) {
						RADIO.checked = true;
					}
				}
			} catch (e) {
				console.warn('モード設定の復元に失敗しました:', e);
			}
			return this.SyncModeFromRadio();
		},

		/**
		 * ブラウザが復元したラジオの選択状態を内部状態に同期する
		 * @returns {'browse' | 'sort'} 同期後のモード
		 */
		SyncModeFromRadio: function () {
			// 選ばれているラジオボタン。どれも選ばれていないときは null
			const CHECKED_RADIO = document.querySelector('input[name="view-mode"]:checked');
			// 選ばれているラジオボタンがあるときだけ、状態へ写す
			if (CHECKED_RADIO) {
				TMS_TMFE_VIEWER.State.currentMode = CHECKED_RADIO.value;
			}
			return TMS_TMFE_VIEWER.State.currentMode;
		},

		/**
		 * TST のツリー構築完了を待ちながらビューア用ツリーデータを取得する
		 * @returns {Promise<Array<object>>}
		 */
		FetchViewerTreeWithRetry: async function () {
			// 取り直しをやめる時刻（エポックミリ秒）
			const DEADLINE = Date.now() + TMS_TMFE_VIEWER.Const.treePollMaxWaitMs;
			// 最後に分かった待ちの理由。画面とエラーに出す
			let lastDetail = '';

			// TSTは起動直後や大量タブ復元直後にツリーを段階的に構築するため、
			// background.jsがreadyを返すまで上限時間内で再取得する
			while (Date.now() < DEADLINE) {
				// background.js からのレスポンス。ツリーがそろっていれば ready が true
				const RESPONSE = await browser.runtime.sendMessage({ type: 'get-viewer-data' });

				// ツリーがそろっている
				if (RESPONSE?.ready && Array.isArray(RESPONSE.tree)) {
					return RESPONSE.tree;
				} else {
					// 利用者が「件数待ち」と「タイトル待ち」を区別できる表示へ変換する
					if (RESPONSE?.reason === 'tree-count-mismatch') {
						lastDetail = TMS_TMFE_COMMON.Funcs.GetMsg('viewerTreeStatusCountMismatch', [
							String(RESPONSE.treeTabCount),
							String(RESPONSE.expectedCount)
						]);
						// タイトルの無いタブが残っている
					} else if (RESPONSE?.reason === 'title-unresolved') {
						lastDetail = TMS_TMFE_COMMON.Funcs.GetMsg('viewerTreeStatusTitlePending', [RESPONSE.nodeId]);
					} else {
						lastDetail = RESPONSE?.error || TMS_TMFE_COMMON.Funcs.GetMsg('viewerTreeStatusUnavailable');
					}
					console.log('ツリーデータを取得できませんでした。再取得を試みます...', RESPONSE);
				}
				this.SetTreeLoadingDetail(lastDetail);

				await new Promise(resolve => setTimeout(resolve, TMS_TMFE_VIEWER.Const.treePollIntervalMs));
			}

			throw new Error(TMS_TMFE_COMMON.Funcs.GetMsg('errorViewerTreeTimeoutDetail', lastDetail));
		},

		/**
		 * 読み込み中の画面へ、直近のTSTツリー待機理由を表示します
		 * @param {string} detail - 待機理由の表示文字列
		 */
		SetTreeLoadingDetail: function (detail) {
			TMS_TMFE_VIEWER.Elements.loadingText.textContent = `${TMS_TMFE_COMMON.Funcs.GetMsg('viewerLoading')} ${detail}`;
		},

		/**
		 * ツリーを再描画するメイン関数
		 * @param {boolean} [expandAfterRender=false] - 描画後にツリーを全展開するか
		 * @param {{openIds: Set<string>, scrollY: number}|null} [stateToRestore=null] - 復元するUIの状態
		 */
		RenderTree: async function (expandAfterRender = false, stateToRestore = null) {
			this.SetLoadingState(true, 'loading');
			// 再描画でDOMを置き換える前に、開閉状態とスクロール位置を退避する
			const OPEN_PARENT_IDS = stateToRestore ? stateToRestore.openIds : this.GetOpenParentIds();
			// 描画した後に戻すスクロール位置（px）
			const SCROLL_Y        = stateToRestore ? stateToRestore.scrollY : window.scrollY;
			// 画面の要素の参照
			const E               = TMS_TMFE_VIEWER.Elements;
			try {
				// ビューアに出すツリー
				const TREE_DATA = await this.FetchViewerTreeWithRetry();

				// 出すタブがある
				if (TREE_DATA && TREE_DATA.length > 0) {
					// buildHtmlList内で表示値をエスケープしたHTMLだけを一括反映する
					E.treeContainer.innerHTML = this.BuildHtmlList(TREE_DATA);
					document.title            = `${TMS_TMFE_COMMON.Funcs.GetMsg("viewerTitle")} - ${new Date().toLocaleString()}`;
					// 描画した後にすべて開く。そうでなければ、前の開閉の状態を戻す
					if (expandAfterRender) {
						this.ExpandAll();
					} else {
						this.RestoreOpenParents(OPEN_PARENT_IDS);
					}
					window.scrollTo(0, SCROLL_Y);
				} else {
					E.treeContainer.innerHTML = `<p>${TMS_TMFE_COMMON.Funcs.GetMsg("errorNoTabToDisp")}</p>`;
				}
				// ポーリング完了後にラジオ復元が終わっている場合があるため、表示直前に再同期する
				this.DeferModeSyncUntilStable();
				this.SetLoadingState(false);
			} catch (error) {
				console.error('renderTreeでエラー:', error);
				// 画面に出すエラーの文言。時間切れのときは、待ちの理由を含んだ文言をそのまま出す
				const ERROR_MESSAGE       = error.message.startsWith(TMS_TMFE_COMMON.Funcs.GetMsg('errorViewerTreeTimeout'))
					? error.message
					: TMS_TMFE_COMMON.Funcs.GetMsg("errorGeneric", error.message);
				E.treeContainer.innerHTML = `<p>${ERROR_MESSAGE}</p>`;
				this.DeferModeSyncUntilStable();
				this.SetLoadingState(false);
			}
		},

		/**
		 * ツリー構造データからHTML文字列を再帰的に生成します
		 * @param {Array<object>} nodes - ツリー構造データ
		 * @returns {string} - 生成されたHTML文字列
		 */
		BuildHtmlList: function (nodes) {
			// ノードが無いときは、何も作らない
			if (!nodes || nodes.length === 0) return '';
			// 作っている HTML の文字列
			let html = '<ul>';
			for (const NODE of nodes) {
				// 子の有無とピン留め状態をCSSクラスへ変換し、表示・操作の制御に共用する
				const HAS_CHILDREN = NODE.children && NODE.children.length > 0;
				// この行に付ける class
				const CLASSES      = [];
				// 子がいる行は、開閉できるようにする
				if (HAS_CHILDREN) {
					CLASSES.push('tms-tmfe-parent');
				}
				// ピン留めタブ
				if (NODE.pinned) { // node.pinnedプロパティをチェック
					CLASSES.push('tms-tmfe-pinned-tab');
				}
				// li 要素に付ける class 属性。class が無いときは空文字
				const CLASS_ATTR = CLASSES.length > 0 ? ` class="${CLASSES.join(' ')}"` : '';
				html            += `<li${CLASS_ATTR} data-li-id="${NODE.id}">`;

				// アイコンの部分の HTML
				let iconImg = '';
				// URL・タイトル・faviconは外部ページ由来なので、HTMLへ埋め込む前に必ずエスケープする
				if (NODE.favIconUrl) {
					iconImg = `<div class="tms-tmfe-favicon-wrapper"><img src="${this.EscapeHtml(NODE.favIconUrl)}" class="tms-tmfe-favicon" alt=""></div>`;
				} else {
					iconImg = `<div class="tms-tmfe-favicon-wrapper"></div>`;
				}
				html += `<div class="tms-tmfe-li-content">${iconImg}<div class="tms-tmfe-link-wrapper"><a data-tab-id="${NODE.id}" href="${this.EscapeHtml(NODE.url || '#')}">${this.EscapeHtml(NODE.title)}</a></div></div>`;
				// 子がいれば、子の一覧も作る
				if (HAS_CHILDREN) {
					html += this.BuildHtmlList(NODE.children);
				}
				html += '</li>';
			}
			html += '</ul>';
			return html;
		},

		/**
		 * 現在開いているフォルダのIDをSetとして取得します
		 * @returns {Set<string>} - 開いているフォルダの`data-li-id`の集合
		 */
		GetOpenParentIds: function () {
			// 開いている行の ID
			const IDS = new Set();
			document.querySelectorAll('#tmsTmfeTreeContainer li.tms-tmfe-parent.tms-tmfe-open').forEach(li => {
				IDS.add(li.dataset.liId);
			});
			return IDS;
		},

		/**
		 * フォルダの開閉状態を復元します
		 * @param {Set<string>} ids - 復元するフォルダIDの集合
		 */
		RestoreOpenParents: function (ids) {
			ids.forEach(id => {
				// 開いていた行
				const LI = document.querySelector(`li[data-li-id="${id}"]`);
				// 行が今のツリーにもあるときだけ開く
				if (LI) {
					LI.classList.add('tms-tmfe-open');
				}
			});
		},

		/**
		 * ツリー内のすべてのフォルダを展開します
		 */
		ExpandAll: function () {
			document.querySelectorAll('#tmsTmfeTreeContainer li.tms-tmfe-parent').forEach(li => li.classList.add('tms-tmfe-open'));
		},

		/**
		 * ツリー内のすべてのフォルダを折りたたみます
		 */
		CollapseAll: function () {
			document.querySelectorAll('#tmsTmfeTreeContainer li.tms-tmfe-parent').forEach(li => li.classList.remove('tms-tmfe-open'));
		},

		/**
		 * 文字列をHTMLエスケープします
		 * @param {string|undefined|null} str - エスケープする文字列
		 * @returns {string} - エスケープされた文字列
		 */
		EscapeHtml: function (str) {
			// null と undefined は空文字にする
			if (str === null || typeof str === 'undefined') return '';
			// textContentへ代入してブラウザ自身に特殊文字をエスケープさせ、生成結果だけを取り出す
			const P       = document.createElement("p");
			P.textContent = str;
			return P.innerHTML;
		},

		/**
		 * モードに応じてUIの全体的なスタイルを更新する（ラジオの checked を唯一の真実源とする）
		 */
		UpdateModeStyles: function () {
			// pageshow時にブラウザがフォーム値を復元する場合があるため、Stateではなくラジオを正とする
			const MODE   = this.SyncModeFromRadio();
			// body 要素。並べ替えモードの色を付ける
			const BODY   = document.body;
			// ヘッダの要素。並べ替えモードの色を付ける
			const HEADER = TMS_TMFE_VIEWER.Elements.header;
			// 並べ替えモード
			if (MODE === 'sort') {
				BODY.classList.add('tms-tmfe-sort-mode-active');
				HEADER.classList.add('tms-tmfe-sort-mode-active');
			} else {
				BODY.classList.remove('tms-tmfe-sort-mode-active');
				HEADER.classList.remove('tms-tmfe-sort-mode-active');
			}

			// モードを選ぶラジオボタンのラベル
			const LABELS = document.querySelectorAll('#tmsTmfeModeSelector label');
			LABELS.forEach(label => {
				// ラベルの中のラジオボタン
				const INPUT = label.querySelector('input[type="radio"]');
				// 選ばれているラジオボタンのラベルだけ、選ばれた見た目にする
				if (INPUT && INPUT.checked) {
					label.classList.add('tms-tmfe-selected');
				} else {
					label.classList.remove('tms-tmfe-selected');
				}
			});
		},

		/**
		 * フォーム復元が遅延するケース向けに、ラジオ状態の安定までモード同期を繰り返す
		 */
		DeferModeSyncUntilStable: function () {
			// 前の同期のタイマーが動いている
			if (TMS_TMFE_VIEWER.State.modeSyncTimerId) {
				// 再描画やpageshowが連続しても同期タイマーを多重起動しない
				clearInterval(TMS_TMFE_VIEWER.State.modeSyncTimerId);
			}

			// 同期した回数
			let ticks    = 0;
			// 最後に同期したモード。まだ同期していないときは null
			let lastMode = null;
			// 保存したモードを読み直し、変わっていれば見た目を合わせる関数
			const APPLY  = () => {
				// 読み直したモード
				const MODE = this.RestoreModePreference();
				// モードが前回から変わった
				if (MODE !== lastMode) {
					lastMode = MODE;
					this.UpdateModeStyles();
					console.log(`[mode-sync] モードを "${MODE}" に同期しました。`);
				}
			};

			APPLY();
			TMS_TMFE_VIEWER.State.modeSyncTimerId = setInterval(() => {
				APPLY();
				// ブラウザのフォーム復元待ちを無期限に続けず、規定回数で監視を終了する
				if (++ticks >= TMS_TMFE_VIEWER.Const.modeSyncMaxTicks) {
					clearInterval(TMS_TMFE_VIEWER.State.modeSyncTimerId);
					TMS_TMFE_VIEWER.State.modeSyncTimerId = null;
				}
			}, TMS_TMFE_VIEWER.Const.modeSyncIntervalMs);
		},

		/**
		 * 接続が切れた場合にUIを無効化し、リロードを促す
		 */
		ShowConnectionError: function () {
			// 画面の要素の参照
			const E                   = TMS_TMFE_VIEWER.Elements;
			// 接続が切れたことを伝える文言
			const MESSAGE             = TMS_TMFE_COMMON.Funcs.GetMsg("errorConnectionLost");
			E.loadingText.textContent = MESSAGE;
			// ボタン類を全て無効化
			E.controlButtons.forEach(btn => btn.disabled = true);
			document.querySelector('#tmsTmfeModeSelector').disabled = true;

			// マスクとメッセージだけ表示
			E.loadingMask.classList.add('tms-tmfe-is-active');
			E.loadingContent.style.display    = 'block';
			E.progressContainer.style.display = 'none';
			E.spinner.style.display           = 'none'; // スピナーは非表示
		},


		// コンテキストメニュー関連のヘルパーをまとめる
		ContextMenu: {
			/**
			 * カスタムコンテキストメニューの親要素を作成します
			 * @param {number} x - 表示するx座標
			 * @param {number} y - 表示するy座標
			 * @returns {HTMLDivElement} - 生成されたメニューのDOM要素
			 */
			Create: function (x, y) {
				// contextmenuイベントのビューポート座標に合わせて、右クリック位置へ表示する
				const MENU      = document.createElement('div');
				MENU.className  = 'tms-tmfe-custom-context-menu';
				MENU.style.left = `${x}px`;
				MENU.style.top  = `${y}px`;
				return MENU;
			},

			/**
			 * 「このタブを削除」のメニュー項目を作成します
			 * @param {string} title - 削除対象タブのタイトル
			 * @param {string} tabId - 削除対象タブのID
			 * @returns {HTMLDivElement} - 生成されたメニュー項目のDOM要素
			 */
			CreateDeleteMenuItem: function (title, tabId) {
				// 削除のメニュー項目の要素
				const MENU_ITEM     = document.createElement('div');
				MENU_ITEM.className = 'tms-tmfe-custom-context-menu-item';
				MENU_ITEM.innerText = `${TMS_TMFE_COMMON.Funcs.GetMsg("contextMenuDelete") || 'このタブを削除'}\n${title}`;
				MENU_ITEM.addEventListener('click', async () => {
					try {
						// 確認ダイアログ
						if (!confirm(TMS_TMFE_COMMON.Funcs.GetMsg('confirmToDelte'))) {
							this.Close(); // キャンセル時はメニューを閉じる
							return;
						}

						// 削除後の再描画で利用者の閲覧位置が飛ばないよう、現在のUI状態を引き継ぐ
						const OPEN_PARENT_IDS = TMS_TMFE_VIEWER.UI.GetOpenParentIds();
						// 削除した後に戻すスクロール位置（px）
						const SCROLL_Y        = window.scrollY;
						// background.js からのレスポンス。削除できたときは success が true
						const RESPONSE        = await browser.runtime.sendMessage({ type: 'delete-tab', tabId: parseInt(tabId, 10) });
						// 削除できたときだけ、ツリーを描き直す
						if (RESPONSE && RESPONSE.success) {
							await TMS_TMFE_VIEWER.UI.RenderTree(false, { openIds: OPEN_PARENT_IDS, scrollY: SCROLL_Y });
						}
					} catch (err) {
						alert(TMS_TMFE_COMMON.Funcs.GetMsg("errorGeneric", err.message));
						console.error('タブの削除に失敗しました:', err);
					}
					this.Close();
				});
				return MENU_ITEM;
			},

			/**
			 * 「この階層をソート」のメニュー項目を作成します
			 * @param {string} targetId - ソート対象の親タブのID、または 'root'
			 * @returns {HTMLDivElement} - 生成されたメニュー項目のDOM要素
			 */
			CreateSortMenuItem: function (targetId) {
				// 並べ替えのメニュー項目の要素
				const MENU_ITEM     = document.createElement('div');
				MENU_ITEM.className = 'tms-tmfe-custom-context-menu-item';
				MENU_ITEM.innerText = TMS_TMFE_COMMON.Funcs.GetMsg("contextMenuSort") || 'この階層をタイトル昇順でソート';

				MENU_ITEM.addEventListener('click', async () => {
					// 確認ダイアログ
					if (!confirm(TMS_TMFE_COMMON.Funcs.GetMsg('confirmToSort'))) {
						this.Close(); // キャンセル時はメニューを閉じる
						return;
					}

					// 並べ替える行が入っている一覧（ul）。見つからないときは null
					let childListElement = null;
					// background.js へ渡す親のタブ ID。ルートのときは null
					let parentTabIdForBg = null;
					// 並べ替える前に開く祖先のタブ ID。ルート側から順に入れる
					const ANCESTOR_IDS   = []; // [追加] 祖先タブのIDを格納する配列

					// ルートの一覧を並べ替える
					if (targetId === 'root') {
						// ルート階層のソート
						childListElement = document.querySelector('#tmsTmfeTreeContainer > ul');
						parentTabIdForBg = null; // background.js へは null を渡す
					} else {
						// 通常階層のソート
						const PARENT_LI = document.querySelector(`li[data-li-id="${targetId}"]`);
						// 親の行が見つからない
						if (!PARENT_LI) {
							this.Close();
							return;
						}
						childListElement = PARENT_LI.querySelector(':scope > ul');
						parentTabIdForBg = parseInt(targetId, 10);

						// TSTでは折りたたまれた祖先配下の移動が正しく反映されない場合があるため、
						// background.jsでルート側から展開できる順序に祖先IDを収集する
						let current = PARENT_LI;
						while (current && current.parentElement?.parentElement.id !== 'tmsTmfeTreeContainer') {
							// 一つ上の階層の行。ルートの一覧のときは li 要素ではない
							const ANCESTOR_LI = current.parentElement.parentElement;
							// 一つ上が行のときだけ、その行を祖先として足す
							if (ANCESTOR_LI && ANCESTOR_LI.tagName === 'LI') {
								ANCESTOR_IDS.unshift(parseInt(ANCESTOR_LI.dataset.liId, 10));
								current = ANCESTOR_LI;
							} else {
								break;
							}
						}
						ANCESTOR_IDS.push(parentTabIdForBg); // 自分自身も展開対象に含める
					}

					// 並べ替える一覧が見つからない
					if (!childListElement) {
						this.Close();
						return;
					}

					// DOMの直下だけを収集し、子孫を別階層のソートへ巻き込まない
					const CHILDREN_INFO = [];
					for (const CHILD_LI of childListElement.children) {
						// li 要素でないものは飛ばす
						if (CHILD_LI.tagName !== 'LI') continue;
						// この行のリンク
						const LINK = CHILD_LI.querySelector(':scope > .tms-tmfe-li-content a');
						// ピン留めタブは通常タブと配置領域が異なるため、タイトルソートから除外する
						// 旧データの'pinned'疑似IDと現在のCSSクラスの両方を確認して互換性を保つ
						if (LINK && LINK.dataset.tabId && LINK.dataset.tabId !== 'pinned' && !CHILD_LI.classList.contains('tms-tmfe-pinned-tab')) {
							CHILDREN_INFO.push({
								id: parseInt(LINK.dataset.tabId, 10),
								title: (LINK.textContent || '').trim().toLowerCase()
							});
						}
					}

					// ソート対象が1つ以下なら何もしない
					if (CHILDREN_INFO.length <= 1) {
						this.Close();
						return;
					}

					console.log('ソート前の配列:', JSON.parse(JSON.stringify(CHILDREN_INFO)));

					// 大文字小文字を区別せず、"Tab 2"を"Tab 10"より前にする自然順で並べる
					CHILDREN_INFO.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));

					// 並べ替えた後の順のタブ ID
					const SORTED_TAB_IDS = CHILDREN_INFO.map(info => info.id);
					console.log('ソート後のID配列:', SORTED_TAB_IDS);

					// background.jsにソートを依頼
					try {
						// restoringモードでプログレスバーを表示するように変更
						TMS_TMFE_VIEWER.UI.SetLoadingState(true, 'restoring', 'viewerSorting');
						// background.js からのレスポンス。並べ替えたときは success が true
						const RESPONSE = await browser.runtime.sendMessage({
							type: 'sort-tabs',
							parentTabId: parentTabIdForBg, // ルートの場合は null
							sortedTabIds: SORTED_TAB_IDS,
							ancestorIds: ANCESTOR_IDS // 祖先IDリストを渡す
						});
						// 並べ替えたときだけ、ツリーを描き直す
						if (RESPONSE && RESPONSE.success) {
							// 応答直後はTSTのツリー更新が終わっていない場合があるため、少し待ってから再取得する
							setTimeout(() => {
								// 描き直す前に開いていた行の ID
								const OPEN_PARENT_IDS = TMS_TMFE_VIEWER.UI.GetOpenParentIds();
								// 描き直した後に戻すスクロール位置（px）
								const SCROLL_Y        = window.scrollY;
								TMS_TMFE_VIEWER.UI.RenderTree(false, { openIds: OPEN_PARENT_IDS, scrollY: SCROLL_Y });
							}, 800);
						} else {
							throw new Error(RESPONSE.error || 'ソート処理に失敗しました。');
						}
					} catch (err) {
						alert(TMS_TMFE_COMMON.Funcs.GetMsg("errorGeneric", err.message));
						console.error('タブのソートに失敗しました:', err);
						TMS_TMFE_VIEWER.UI.SetLoadingState(false);
					} finally {
						this.Close();
					}
				});
				return MENU_ITEM;
			},

			/**
			 * 表示されているカスタムコンテキストメニューを閉じます
			 */
			Close: function () {
				// ハイライトを解除
				document.querySelectorAll('li.tms-tmfe-sort-target').forEach(el => {
					el.classList.remove('tms-tmfe-sort-target');
				});
				// 既存のメニューを削除
				const EXISTING_MENU = document.querySelector('.tms-tmfe-custom-context-menu');
				// メニューが出ているときだけ消す
				if (EXISTING_MENU) {
					EXISTING_MENU.remove();
				}
			}
		},
	},


	// ==============================================
	// 初期化処理
	// ==============================================
	Init: {
		/**
		 * ページロード時に実行されるメインの初期化処理
		 */
		Run: function () {
			TMS_TMFE_VIEWER.Elements.Init();
			TMS_TMFE_COMMON.Funcs.SetDocumentLocale();
			this.SetupEventListeners();

			// ブラウザが復元したラジオの選択状態を内部状態に同期する
			TMS_TMFE_VIEWER.UI.RestoreModePreference();

			TMS_TMFE_VIEWER.UI.RenderTree(true);
			// ローディング中のヘッダー色用（renderTree 完了後にも deferModeSyncUntilStable で再適用）
			TMS_TMFE_VIEWER.UI.UpdateModeStyles();

			// 5秒ごとにbackgroundとの接続を確認するpingを開始
			setInterval(async () => {
				try {
					await browser.runtime.sendMessage({ type: 'ping' });
				} catch (error) {
					console.error('バックグラウンドとの接続が切れました。', error.message);
					TMS_TMFE_VIEWER.UI.ShowConnectionError();
					// 一度エラーになったら、以降のpingを止める
					// (実際にはこのsetInterval自体は止まらないが、UIが無効化されるので問題ない)
				}
			}, 5000); // 5秒ごと
		},

		/**
		 * ページ上のすべてのUI要素に対するイベントリスナーを初期化します
		 */
		SetupEventListeners: function () {
			// 画面の要素の参照
			const E        = TMS_TMFE_VIEWER.Elements;
			// 描画と操作の関数
			const UI       = TMS_TMFE_VIEWER.UI;
			// イベントハンドラ
			const HANDLERS = TMS_TMFE_VIEWER.Handlers;

			// 画面の状態
			const STATE = TMS_TMFE_VIEWER.State;

			// 固定ボタンは個別登録し、動的に再生成するツリー項目はコンテナへのイベント委譲で処理する
			document.getElementById('tmsTmfeRefreshBtn').addEventListener('click', () => UI.RenderTree(true));
			document.getElementById('tmsTmfeExpandAll').addEventListener('click', UI.ExpandAll);
			document.getElementById('tmsTmfeCollapseAll').addEventListener('click', UI.CollapseAll);
			document.getElementById('tmsTmfeRestoreBtn').addEventListener('click', () => E.fileInput.click());
			E.fileInput.addEventListener('change', HANDLERS.HandleFileSelect);

			// モード切替時にスタイル更新関数を呼び出す
			E.modeSelector.addEventListener('change', (event) => {
				STATE.currentMode = event.target.value;
				UI.SaveModePreference(event.target.value);
				console.log(`モードが "${STATE.currentMode}" に変更されました。`);
				UI.UpdateModeStyles();
				UI.ContextMenu.Close();
			});

			window.addEventListener('pageshow', () => {
				// 戻る・進むキャッシュから復帰した場合も、ブラウザが復元したラジオ状態を取り込む
				UI.DeferModeSyncUntilStable();
			});

			document.addEventListener('click', UI.ContextMenu.Close);
			E.treeContainer.addEventListener('click', HANDLERS.HandleTreeClick);
			E.treeContainer.addEventListener('contextmenu', HANDLERS.HandleTreeContextMenu);

			// backgrpound.jsからのプッシュ通知を受信するリスナー
			browser.runtime.onMessage.addListener((message) => {
				// 復元が終わった
				if (message.type === 'refresh-view') {
					// 完了時にUIを更新
					console.log('バックグラウンドから最終更新通知を受信。再描画します。');
					UI.SetLoadingState(false);
					UI.RenderTree(true);
					// 復元の進捗
				} else if (message.type === 'update-progress') {
					// 詳細な進捗情報に基づいてUIを更新する
					const { stage: STAGE, stageText: STAGE_TEXT, loaded: LOADED, total: TOTAL } = message;

					// ----- テキストを更新 -----
					if (STAGE === 1) {
						// 第1段階は、詳細情報（件数、パーセント）も表示
						const PERCENTAGE           = (TOTAL > 0) ? ((LOADED / TOTAL) * 100).toFixed(1) : '0.0';
						E.progressText.textContent = `${STAGE_TEXT} ${LOADED} / ${TOTAL} (${TMS_TMFE_VIEWER.Const.progressRatePrefix}${PERCENTAGE}%)`;
					} else {
						// 第2段階以降は、ステージ名のみ表示
						E.progressText.textContent = STAGE_TEXT;
					}

					// ----- プログレスバーを更新 -----
					// 所要時間の大半を占めるタブ作成へ0～80%を割り当て、
					// 残りの固定ステージを85～100%へ段階的にマッピングする
					let barPercentage = 0;
					// 第 1 段階（タブの作成）
					if (STAGE === 1) {
						// 第1段階は最も時間がかかるため、バーの0% -> 80% を割り当てる
						barPercentage = (TOTAL > 0) ? (LOADED / TOTAL) * 80 : 0;
						// 第 2 段階（並べ替え）
					} else if (STAGE === 2) {
						barPercentage = 85;
						// 第 3 段階（アクティブタブの設定）
					} else if (STAGE === 3) {
						barPercentage = 90;
						// 第 4 段階（開閉の状態の復元）
					} else if (STAGE === 4) {
						barPercentage = 95;
						// 第 5 段階（最後の待機）
					} else if (STAGE === 5) {
						barPercentage = 100;
					}

					E.progressBar.style.width = `${barPercentage}%`;


					// 並べ替えの進捗
				} else if (message.type === 'update-sort-progress') { // ソート処理時の進捗表示
					// 並べ替えたタブの数と、並べ替えるタブの総数
					const { loaded: LOADED, total: TOTAL } = message;
					// 進捗の割合（%）。小数 1 桁の文字列。総数が 0 のときは 0.0
					const PERCENTAGE                       = (TOTAL > 0) ? ((LOADED / TOTAL) * 100).toFixed(1) : '0.0';
					E.progressBar.style.width              = `${PERCENTAGE}%`;
					E.progressText.textContent             = `${TMS_TMFE_COMMON.Funcs.GetMsg('viewerSorting')} ${LOADED} / ${TOTAL} (${TMS_TMFE_VIEWER.Const.progressRatePrefix}${PERCENTAGE}%)`;
				}


			});
		}
	}
};

// ==============================================
// ページ読み込み完了時の処理開始
// ==============================================
document.addEventListener('DOMContentLoaded', () => {
	TMS_TMFE_VIEWER.Init.Run();
});


// 意図しない変更を防ぐためにシールor凍結
Object.seal(TMS_TMFE_VIEWER.Elements);
Object.freeze(TMS_TMFE_VIEWER.Handlers);
Object.freeze(TMS_TMFE_VIEWER.UI);
Object.freeze(TMS_TMFE_VIEWER.UI.ContextMenu);
Object.freeze(TMS_TMFE_VIEWER.Init);
Object.freeze(TMS_TMFE_VIEWER);
