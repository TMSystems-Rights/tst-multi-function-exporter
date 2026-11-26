/**
 * @file TST多機能エクスポーター - background.js (最終確定版: TSMアーキテクチャ)
 * @description
 * Tab Session Managerのアーキテクチャを完全に模倣
 * setTimeoutを使い、タブ作成を独立したタスクとしてブラウザのイベントキューに委ねることで、
 * メモリ負荷を最小限に抑え、究極の安定性を実現する
 */

/* global TMS_TMFE_COMMON */

const TMS_TMFE_BACKGROUND = {

	// ==============================================
	// 定数 (変更されない値)
	// ==============================================
	Const: {
		TST_ID: TMS_TMFE_COMMON.Const.TST_ID,

		// ==============================================
		// アイコンURL定義
		// ==============================================
		// TSTのfavicon表示仕様にあわせています
		// 基本はFirefox標準のfaviconから取得し、TST独自のはTST公式（下記URLの中）から取得
		// 「/viewer/svg/020_TST/」フォルダ内のSVGアイコンは、TSTの公式アイコンを使用しています
		// https://github.com/piroor/treestyletab/tree/trunk/webextensions/resources/icons
		FALLBACK_ICON_URL        : '/viewer/svg/020_TST/defaultFavicon.svg',
		ADDON_ICON_URL           : '/viewer/svg/020_TST/extensions.svg',
		LOCK_ICON_URL            : '/viewer/svg/020_TST/lockwise.svg',
		FIREFOX_ICON_URL         : 'chrome://branding/content/icon32.png',
		ROBOTS_ICON_URL          : 'chrome://browser/content/robot.ico',
		PRIVATE_BROWSING_ICON_URL: 'chrome://browser/skin/privatebrowsing/favicon.svg',
		BLOCKED_ICON_URL         : 'chrome://global/skin/icons/blocked.svg',
		DEVELOPER_ICON_URL       : 'chrome://global/skin/icons/developer.svg',
		INFO_ICON_URL            : 'chrome://global/skin/icons/info.svg',
		PERFORMANCE_ICON_URL     : 'chrome://global/skin/icons/performance.svg',
		SETTINGS_ICON_URL        : 'chrome://global/skin/icons/settings.svg',

		// ==============================================
		// TSTの内部アイコン表示ルール
		// ==============================================
		// TSTのfavicon表示仕様にあわせています
		INTERNAL_ICONS: {
			'about:about'               : 'chrome://branding/content/icon32.png',
			'about:addons'              : '/viewer/svg/020_TST/extensions.svg',
			'about:blank'               : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:blocked'             : 'chrome://global/skin/icons/blocked.svg',
			'about:buildconfig'         : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:cache'               : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:cache?device=disk'   : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:cache?device=memory' : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:cache?device=offline': '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:certerror'           : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:config'              : 'chrome://global/skin/icons/settings.svg',
			'about:crashes'             : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:debugging'           : 'chrome://global/skin/icons/developer.svg',
			'about:home'                : 'chrome://branding/content/icon32.png',
			'about:jetpack'             : 'chrome://global/skin/icons/info.svg',
			'about:license'             : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:logins'              : '/viewer/svg/020_TST/lockwise.svg',
			'about:logo'                : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:memory'              : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:mozilla'             : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:neterror'            : '/viewer/svg/020_TST/defaultFavicon.svg',
			'about:newtab'              : 'chrome://branding/content/icon32.png',
			'about:performance'         : 'chrome://global/skin/icons/performance.svg',
			'about:permissions'         : 'chrome://global/skin/icons/info.svg',
			'about:plugins'             : 'chrome://global/skin/icons/info.svg',
			'about:preferences'         : 'chrome://global/skin/icons/settings.svg',
			'about:privatebrowsing'     : 'chrome://browser/skin/privatebrowsing/favicon.svg',
			'about:robots'              : 'chrome://browser/content/robot.ico',
			'about:sessionrestore'      : 'chrome://global/skin/icons/info.svg',
			'about:support'             : 'chrome://branding/content/icon32.png',
			'about:sync-tabs'           : 'chrome://global/skin/icons/info.svg',
			'chrome://'                 : '/viewer/svg/020_TST/defaultFavicon.svg'
		}
	},

	// ==============================================
	// グローバルな状態管理
	// ==============================================
	State: {
		/**
		 * タブ復元処理の進捗を管理する、極めてシンプルなグローバルオブジェクト
		 * viewer.jsからのポーリングに対して、このオブジェクトを返します
		 * @property {boolean} inProgress - 復元処理が進行中かどうか
		 * @property {number} loaded - 読み込みが完了したタブの数
		 * @property {number} total - 復元対象の総タブ数
		 * @property {boolean} isSuppressingTst - 復元中にTSTの自動処理を抑制しているか
		 */
		restoreState: {
			inProgress: false,
			loaded: 0,
			total: 0,
			isSuppressingTst: false // TST自動処理抑制フラグ
		}
	},

	// ==============================================
	// リクエストハンドラ
	// ==============================================
	Handlers: {
		/**
		 * データ取得を伴うリクエスト（エクスポート、ビューア表示）を処理します
		 * @param {object} message - popup.jsまたはviewer.jsからのメッセージオブジェクト
		 * @param {object} [sender] - メッセージの送信元情報
		 * @returns {Promise<object>} 処理結果
		 */
		HandleDataRequest: async function (message, sender) {
			try {
				let windowId;
				// ビューアからの要求では「ビューアが属するウィンドウ」を対象にする
				// ポップアップには送信元タブがないため、その場合だけ現在のウィンドウを取得する
				if (typeof sender?.tab?.windowId === 'number') {
					windowId = sender.tab.windowId;
				} else {
					// ポップアップから呼ばれたときの対象ウィンドウ。ブラウザで今選ばれているウィンドウ
					const CURRENT_WINDOW = await browser.windows.getCurrent();
					windowId             = CURRENT_WINDOW.id;
				}

				// TSTからツリー構造を取得
				const TREE = await browser.runtime.sendMessage(
					TMS_TMFE_BACKGROUND.Const.TST_ID,
					{
						type: 'get-tree',
						window: windowId
					}
				);

				// TST が入っていない、または応答が配列でないときは、ツリーを作れない
				if (!TREE || !Array.isArray(TREE)) {
					throw new Error('TSTから有効なツリー構造（配列）を取得できませんでした。');
				}

				// TST 4.4.6以降は、TSTの特別権限を与えていない外部アドオンに対して
				// title・url等の詳細情報が伏せられます。Firefox自身のtabs APIで取得した
				// 詳細をタブIDで補完し、TSTからはツリー構造だけを利用します
				const WINDOW_TABS   = await browser.tabs.query({ windowId });
				// TST のツリーへ、Firefox のタブのタイトルや URL などを補ったもの
				const ENRICHED_TREE = TMS_TMFE_BACKGROUND.Helpers.EnrichTreeWithBrowserTabs(TREE, WINDOW_TABS);
				// ビューア自身の URL。一覧から除くのに使う
				const VIEWER_URL    = browser.runtime.getURL('viewer/viewer.html');
				// ビューア自身を一覧やエクスポートへ含めると、開くたびに自己参照のタブが増えるため除外する
				const FILTERED_TREE = TMS_TMFE_BACKGROUND.Helpers.FilterTree(ENRICHED_TREE, (tab) => tab.url !== VIEWER_URL);
				// エクスポートとビューアへ渡す形に整えたツリー
				const OUTPUT_DATA   = TMS_TMFE_BACKGROUND.Helpers.ConvertTreeForJSON(FILTERED_TREE);

				// ビューアの表示用の要求。ツリーがそろっているかを確かめてから返す
				if (message.type === 'get-viewer-data') {
					// TSTはタブ生成直後に未完成のツリーを返すことがある
					// Firefox側の実タブ数と一致するまで、ビューアへ再試行を指示する
					const EXPECTED_COUNT = WINDOW_TABS.filter((tab) => {
						// タブの URL。読み込み前のタブは pendingUrl、どちらも無いときは空文字
						const TAB_URL = tab.url || tab.pendingUrl || '';
						return TAB_URL !== VIEWER_URL;
					}).length;
					// TST のツリーに入っているタブの数
					const TREE_TAB_COUNT = TMS_TMFE_BACKGROUND.Helpers.CountTreeTabs(FILTERED_TREE);

					// TST のツリーのタブが Firefox の実タブより少ない。まだツリーができ上がっていない
					if (TREE_TAB_COUNT < EXPECTED_COUNT) {
						console.log(`[get-viewer-data] TST tree not ready: ${TREE_TAB_COUNT}/${EXPECTED_COUNT} tabs`);
						return {
							ready: false,
							reason: 'tree-count-mismatch',
							treeTabCount: TREE_TAB_COUNT,
							expectedCount: EXPECTED_COUNT,
							error: `TST tree not ready (${TREE_TAB_COUNT}/${EXPECTED_COUNT})`
						};
					}
					// 件数が一致してもタイトル補完が間に合わない場合があるため、描画可能性を別途確認する
					const UNRESOLVED_NODE = TMS_TMFE_BACKGROUND.Helpers.FindUnresolvedTitleNode(FILTERED_TREE);
					// タイトルの無いタブが残っている。補完が間に合っていない
					if (UNRESOLVED_NODE) {
						return {
							ready: false,
							reason: 'title-unresolved',
							nodeId: String(UNRESOLVED_NODE.id),
							error: `TST tree item ${UNRESOLVED_NODE.id} has no title`
						};
					}
					return { ready: true, tree: OUTPUT_DATA };
				}

				// ファイル名に入れる日時。日本時間で、区切り記号を除き、空白を _ にした文字列
				const CURRENT_DATETIME = new Date().toLocaleString('ja-JP', {
					timeZone: 'Asia/Tokyo',
					year    : 'numeric',
					month   : '2-digit',
					day     : '2-digit',
					hour    : '2-digit',
					minute  : '2-digit',
					second  : '2-digit'
				}).replace(/[:/]/g, '').replace(/\s/g, '_');

				// 保存するファイル名の、拡張子を除いた部分
				const FILE_BASE_NAME = `firefox_tab_list_${CURRENT_DATETIME}`;
				// 取得・補完した同じツリーを、要求された出力先だけ切り替えて利用する
				switch (message.type) {
					// JSON でエクスポートする
					case 'export-json': {
						// 字下げした JSON の文字列
						const JSON_STRING = JSON.stringify(OUTPUT_DATA, null, 2);
						await TMS_TMFE_BACKGROUND.Helpers.DownloadData(JSON_STRING, `${FILE_BASE_NAME}.json`);
						break;
					}
					// TSV でエクスポートする
					case 'export-tsv': {
						// TSV の文字列
						const TSV_DATA = TMS_TMFE_BACKGROUND.Helpers.ConvertTreeToTSV(OUTPUT_DATA);
						await TMS_TMFE_BACKGROUND.Helpers.DownloadData(TSV_DATA, `${FILE_BASE_NAME}.tsv`);
						break;
					}
					// ビューアを開く
					case 'open-viewer': {
						// ビューアのページの絶対 URL。開いているタブを探すのに使う
						const ABSOLUTE_VIEWER_URL = browser.runtime.getURL('/viewer/viewer.html');
						// 既に開いているビューアのタブ。無いときは空配列
						const TABS                = await browser.tabs.query({ url: ABSOLUTE_VIEWER_URL });
						// ビューアの重複起動を避け、既に開いている場合はそのタブを再利用する
						if (TABS.length > 0) {
							await browser.tabs.update(TABS[0].id, { active: true });
						} else {
							await browser.tabs.create({ url: '/viewer/viewer.html' });
						}
						break;
					}
				}
				return { success: true };
			} catch (err) {
				console.error('データリクエスト処理でエラー:', err);
				// ビューアからの要求には、表示用の形でエラーを返す
				if (message.type === 'get-viewer-data') {
					return { ready: false, error: err.message };
				}
				return { success: false, error: err.message };
			}
		},

		/**
		 * ソート前に必要なツリーを展開する処理
		 * データ取得を伴わないアクション（タブのフォーカス、削除、ソート）を処理します
		 * @param {object} message - viewer.jsからのメッセージオブジェクト
		 * @param {object} sender - メッセージの送信元情報
		 * @returns {Promise<object>} 処理結果
		 */
		HandleActionRequest: async function (message, sender) {
			try {
				// ビューアでタブをクリックした。そのタブへフォーカスを移す
				if (message.type === 'focus-tst-tab') {
					await TMS_TMFE_BACKGROUND.Helpers.FocusTab(message.tabId);
					// ビューアからタブの削除を頼まれた
				} else if (message.type === 'delete-tab') {
					await browser.tabs.remove(message.tabId);
					// ビューアからタブの並べ替えを頼まれた
				} else if (message.type === 'sort-tabs') {
					// 並べ替える親のタブ ID、並べ替え後の順のタブ ID、展開が要る祖先のタブ ID
					const { parentTabId: PARENT_TAB_ID, sortedTabIds: SORTED_TAB_IDS, ancestorIds: ANCESTOR_IDS } = message;
					// 進捗を知らせる先のビューアのタブ ID。送信元にタブが無いときは undefined
					const VIEWER_TAB_ID                                                                           = sender.tab?.id; // 送信元のタブIDを取得

					console.log(`ソート開始: parent=${PARENT_TAB_ID || 'root'}, ids=`, SORTED_TAB_IDS);

					// 並べ替えるタブが 1 件以下
					if (!SORTED_TAB_IDS || SORTED_TAB_IDS.length <= 1) {
						// 0件・1件では相対順が変わらないため、TSTへの不要な要求を省く
						return { success: true };
					}

					// 進捗通知用のヘルパー関数
					const SEND_SORT_PROGRESS = (loaded, total) => {
						// ビューアのタブが分かるときだけ知らせる
						if (VIEWER_TAB_ID) {
							browser.tabs.sendMessage(VIEWER_TAB_ID, {
								type: 'update-sort-progress',
								loaded,
								total
							}).catch(() => {}); // エラーは無視
						}
					};

					// 最初に0%の状態を通知
					SEND_SORT_PROGRESS(0, SORTED_TAB_IDS.length);

					// ソート処理の前に、必要なツリーをすべて展開する
					if (ANCESTOR_IDS && ANCESTOR_IDS.length > 0) {
						console.log('ツリーを展開します:', ANCESTOR_IDS);
						for (const ID of ANCESTOR_IDS) {
							try {
								await browser.runtime.sendMessage(TMS_TMFE_BACKGROUND.Const.TST_ID, {
									type: 'expand-tree',
									tab: ID
								});
								await TMS_TMFE_BACKGROUND.Helpers.Sleep(200); // 展開処理のための待機
							} catch (e) {
								console.warn(`タブID ${ID} の展開に失敗しました:`, e.message);
							}
						}
						console.log('ツリーの展開が完了しました。ソート処理を開始します。');
						await TMS_TMFE_BACKGROUND.Helpers.Sleep(500); // 全体的な安定化のための追加待機
					}

					// 後方のタブを固定した基準点として move-before するため、末尾から先頭へ処理する
					// 先頭から動かすと、移動済みタブの位置が後続処理で再びずれてしまう
					for (let i = SORTED_TAB_IDS.length - 2; i >= 0; i--) {
						// 移動するタブの ID
						const TAB_TO_MOVE      = SORTED_TAB_IDS[i];
						// 移動先の目印にする、直後に来るタブの ID
						const REFERENCE_TAB_ID = SORTED_TAB_IDS[i + 1];

						try {
							console.log(`[move-before] タブID ${TAB_TO_MOVE} を タブID ${REFERENCE_TAB_ID} の直前へ移動`);
							await browser.runtime.sendMessage(TMS_TMFE_BACKGROUND.Const.TST_ID, {
								type: 'move-before',
								tab: TAB_TO_MOVE,
								referenceTabId: REFERENCE_TAB_ID,
								followChildren: true
							});
							await TMS_TMFE_BACKGROUND.Helpers.Sleep(150);

							// 1件処理するごとに進捗を通知
							const LOADED_COUNT = SORTED_TAB_IDS.length - 1 - i;
							SEND_SORT_PROGRESS(LOADED_COUNT, SORTED_TAB_IDS.length);

						} catch (tstError) {
							console.warn(`タブID ${TAB_TO_MOVE} の移動に失敗しました。`, tstError.message);
						}
					}

					// 最後に100%の状態を通知
					SEND_SORT_PROGRESS(SORTED_TAB_IDS.length, SORTED_TAB_IDS.length);

					console.log('ソート処理完了');
				}
				return { success: true };
			} catch (err) {
				console.error('アクションリクエスト処理でエラー:', err);
				return { success: false, error: err.message };
			}
		},


		/**
		 * JSONデータからタブのツリーを復元するリクエストのメインハンドラ
		 * 「スプリントと休息」アーキテクチャを採用
		 * 短い区間を一気に処理した後、長い休息時間を設けることで、
		 * TSTの処理遅延を完全に解消し、データの整合性を完璧に保つ
		 * @param {Array<object>} windowsData - ウィンドウ情報の配列 [{ windowId, focused, tabs:[...] }, ...]
		 */
		HandleRestoreRequest: async function (windowsData) {

			// 同時復元は進捗状態と旧ID・新ID対応表を競合させるため、開始前に排他する
			if (TMS_TMFE_BACKGROUND.State.restoreState.inProgress) {
				return { success: false, error: '別の復元処理が実行中です。' };
			}
			// 親を必ず子より先に作成し、作成済みの新しい親IDを openerTabId に指定できる順序にする
			// 同じ深さでは元のindex順を維持し、復元後の並び替えに必要な安定した順序を得る
			const TABS_SORTED_BY_HIERARCHY = windowsData.flatMap(w => TMS_TMFE_BACKGROUND.Helpers.FlattenTreeWithDepth(w.tabs || [])).sort((a, b) => {
				// 浅い階層を先にする
				if (a.depth < b.depth) {
					return -1;
				}
				// 深い階層を後にする
				if (a.depth > b.depth) {
					return 1;
				}
				// 同じ階層では、保存時の位置が前のものを先にする
				if (a.index < b.index) {
					return -1;
				}
				// 同じ階層では、保存時の位置が後ろのものを後にする
				if (a.index > b.index) {
					return 1;
				}
				return 0;
			});
			// 保存時のタブの位置（index）の順に並べたもの。最後の並べ替えに使う
			const TABS_SORTED_BY_INDEX     = [...TABS_SORTED_BY_HIERARCHY].sort((a, b) => a.index - b.index);
			// 作成順は階層優先だが、最終的なタブバー上の順序は保存時のindexに戻す
			if (TABS_SORTED_BY_HIERARCHY.length === 0) {
				return { success: true };
			}
			TMS_TMFE_BACKGROUND.State.restoreState = {
				inProgress: true,
				loaded: 0,
				total: TABS_SORTED_BY_HIERARCHY.length,
			};
			console.log(`復元対象の総タブ数: ${TMS_TMFE_BACKGROUND.State.restoreState.total}`);
			// 開いているビューアのタブ。進捗の通知先を決めるのに使う
			const VIEWER_TABS      = await browser.tabs.query({ url: browser.runtime.getURL('/viewer/viewer.html') });
			// 進捗の通知先のビューアのタブ ID。ビューアが開いていないときは null
			const VIEWER_TAB_ID    = VIEWER_TABS.length > 0 ? VIEWER_TABS[0].id : null;
			// 復元先のウィンドウ。ブラウザで今選ばれているウィンドウ
			const CURRENT_WINDOW   = await browser.windows.getCurrent({ populate: false });
			// 復元先のウィンドウ ID
			const TARGET_WINDOW_ID = CURRENT_WINDOW.id;
			// 保存時のタブ ID から、復元で作った新しいタブ ID への対応表
			const ID_MAP           = new Map();

			// 復元の本体。時間がかかるので、応答を返したあとに動かす
			const RESTORE_PROCESS = async () => {
				// 段階と進捗をビューアへ知らせる関数。件数の無い段階では loaded と total を -1 にする
				const SEND_PROGRESS_UPDATE = (stage, stageText, loaded = -1, total = -1) => {
					// ビューアのタブが分かるときだけ知らせる
					if (VIEWER_TAB_ID) {
						// ビューアが途中で閉じられても復元本体は継続できるため、通知失敗は処理を止めない
						browser.tabs.sendMessage(VIEWER_TAB_ID, { type: 'update-progress', stage, stageText, loaded, total }).catch(() => {});
					}
				};

				try {
					// 翻訳したメッセージを返す関数
					const GET_MSG                  = TMS_TMFE_COMMON.Funcs.GetMsg;
					// プレースホルダのタブのタイトルの接頭辞。元のタイトルが無いかを見分けるのに使う
					const PLACEHOLDER_TITLE_PREFIX = `${GET_MSG('placeholderTitle')}:`;
					// タイトルの無いタブに付ける文言
					const NO_TITLE_STR             = `${GET_MSG('restoreNotitle')}:`;

					// ----------------------------------------------
					// 第１段階の処理：タブ作成（スプリント＆休息方式）
					// ----------------------------------------------
					console.log(`第1段階: タブ作成を開始します（スプリント＆休息方式）。`);

					// 作ったタブの新しい ID と、元のノードの組。第 4 段階で開閉の状態を戻すのに使う
					const CREATED_TABS_INFO = [];
					// 復元するタブの総数
					const TOTAL_TABS        = TABS_SORTED_BY_HIERARCHY.length;
					// 第 1 段階の進捗の文言
					const STAGE1_TEXT       = `${GET_MSG('restoreProgressStage1Text')}`;
					console.log(STAGE1_TEXT);
					SEND_PROGRESS_UPDATE(1, STAGE1_TEXT, 0, TOTAL_TABS);

					// スプリントカウンターを導入
					let sprintCounter = 0;
					// 何タブ作るごとに長く休むか。TST の処理が追い付くのを待つため
					const SPRINT_SIZE = 50; // 50タブごとに休息


					for (const NODE of TABS_SORTED_BY_HIERARCHY) {
						// tryの範囲をforループ内全域に広げました
						try {
							// 他の拡張機能が復元不能なURLをプレースホルダへ退避している場合、
							// プレースホルダそのものではなく、埋め込まれた元URLとタイトルを復元対象にする
							if (NODE.url && NODE.url.startsWith('moz-extension://') && NODE.url.includes('/placeholder.html?url=')) {
								try {
									// プレースホルダの URL のクエリ
									const URL_PARAMS     = new URL(NODE.url).searchParams;
									// 退避する前の URL。無いときは null
									const ORIGINAL_URL   = URL_PARAMS.get('url');
									// 退避する前のタイトル。無いときは null
									const ORIGINAL_TITLE = URL_PARAMS.get('title');

									// 元の URL が入っているときだけ書き戻す
									if (ORIGINAL_URL) {
										console.log(`プレースホルダURLをデコード: ${NODE.url} -> ${ORIGINAL_URL}`);
										NODE.url = ORIGINAL_URL; // URLを本来のものに書き換える
										// もし元のタイトルがなければ、デコードしたタイトルを使う
										if (!NODE.title || NODE.title.startsWith(PLACEHOLDER_TITLE_PREFIX)) {
											// 退避する前のタイトルが入っているときだけ使う
											if (ORIGINAL_TITLE) {
												NODE.title = ORIGINAL_TITLE;
											}
										}
									}
								} catch (e) {
									console.warn('プレースホルダURLの解析に失敗しました:', NODE.url, e);
								}
							}

							// 保存時の親IDを、先に作成済みのFirefoxタブIDへ置き換えて親子関係を再構築する
							const OPENER_TAB_ID = ID_MAP.get(NODE.openerTabId);

							// tabs.create へ渡すタブの作り方。読み込まずに破棄した状態で作る
							const CREATE_PROPERTIES = {
								windowId: TARGET_WINDOW_ID,
								openerTabId: OPENER_TAB_ID,
								url: NODE.url,
								active: false,
								pinned: !!NODE.pinned,
								discarded: true,
								cookieStoreId: NODE.cookieStoreId,
							};

							// 既定のコンテナのタブ
							if (CREATE_PROPERTIES.cookieStoreId === 'firefox-default') {
								// 既定コンテナは明示指定せず、Firefoxの通常タブ作成と同じ扱いにする
								delete CREATE_PROPERTIES.cookieStoreId;
							}

							// 新規タブ系URLはURL省略でFirefoxに生成させる。その他のabout: URLは
							// 拡張機能から直接開けないため、元URLを示す安全なプレースホルダへ置き換える
							if (!NODE.url || ['about:newtab', 'about:home', 'about:blank'].includes(NODE.url)) {
								CREATE_PROPERTIES.url       = undefined;
								CREATE_PROPERTIES.discarded = false;
								// 新規タブ系以外の about: の URL。拡張機能からは直接開けない
							} else if (NODE.url.startsWith('about:')) {
								// プレースホルダへ渡す元の URL（エンコード済み）
								const ORIGINAL_URL          = encodeURIComponent(NODE.url);
								// プレースホルダへ渡す元のタイトル（エンコード済み）。無いときは「タイトル無し」の文言
								const ORIGINAL_TITLE        = encodeURIComponent(NODE.title || NO_TITLE_STR);
								CREATE_PROPERTIES.url       = browser.runtime.getURL(`/viewer/placeholder.html?url=${ORIGINAL_URL}&title=${ORIGINAL_TITLE}`);
								CREATE_PROPERTIES.discarded = false;
							}

							// 破棄した状態で作り、かつ保存したタイトルがある
							if (CREATE_PROPERTIES.discarded && NODE.title) {
								// 破棄状態のタブはページを読み込まないため、保存済みタイトルを明示して表示を保つ
								CREATE_PROPERTIES.title = NODE.title;
							}

							// タブ作成
							const NEW_TAB = await browser.tabs.create(CREATE_PROPERTIES);
							ID_MAP.set(NODE.id, NEW_TAB.id);
							CREATED_TABS_INFO.push({ newId: NEW_TAB.id, node: NODE });
							TMS_TMFE_BACKGROUND.State.restoreState.loaded++;

							// 進捗情報をviewer.jsへ送信
							SEND_PROGRESS_UPDATE(1, STAGE1_TEXT, TMS_TMFE_BACKGROUND.State.restoreState.loaded, TOTAL_TABS);
						} catch (err) {
							console.error(`タブ作成失敗: url=${NODE.url}`, err);
							TMS_TMFE_BACKGROUND.State.restoreState.total--;
						} finally {
							// スプリントと休息のロジック
							sprintCounter++;
							// 決めたタブ数ごとに長く休む。それ以外は短く待つ
							if (sprintCounter % SPRINT_SIZE === 0) {
								console.log(`--- Checkpoint: ${sprintCounter}タブ作成完了。TST安定化のため1.5秒休息... ---`);
								await TMS_TMFE_BACKGROUND.Helpers.Sleep(1500); // 長い休息
							} else {
								await TMS_TMFE_BACKGROUND.Helpers.Sleep(50); // 通常のスプリントペース
							}
						}
					}

					// TSTがタブの作成完了するだけの待機時間を設ける
					console.log('全タブ作成完了。TSTの内部処理が安定するまで5秒間待機します...');
					await TMS_TMFE_BACKGROUND.Helpers.Sleep(5000);

					// ----------------------------------------------
					// 第２段階の処理：ソーティング
					// ----------------------------------------------
					console.log("第2段階: 並べ替えを開始します。");
					// 第 2 段階の進捗の文言
					const STAGE2_TEXT = `${GET_MSG('restoreProgressStage2Text')}`;
					console.log(STAGE2_TEXT);
					SEND_PROGRESS_UPDATE(2, STAGE2_TEXT);
					// 新しいタブ ID を、保存時の位置の順に並べたもの。作れなかったタブは除く
					const NEW_TAB_IDS_IN_CORRECT_ORDER = TABS_SORTED_BY_INDEX.map(node => ID_MAP.get(node.id)).filter(id => id);
					try {
						await browser.tabs.move(NEW_TAB_IDS_IN_CORRECT_ORDER, { windowId: TARGET_WINDOW_ID, index: 0 });
					} catch (e) {
						console.error('タブの一括移動に失敗しました。', e);
					}
					// 並べ替え後、TSTが再度ツリーを安定させるための待機時間
					console.log('全タブ並べ替え完了。TSTの内部処理が安定するまで3秒間待機します...');
					await TMS_TMFE_BACKGROUND.Helpers.Sleep(3000);

					// ----------------------------------------------
					// 第3段階の処理：アクティブタブの設定
					// ----------------------------------------------
					console.log("第3段階: アクティブタブを設定を開始します。");
					// 第 3 段階の進捗の文言
					const STAGE3_TEXT = `${GET_MSG('restoreProgressStage3Text')}`;
					console.log(STAGE3_TEXT);
					SEND_PROGRESS_UPDATE(3, STAGE3_TEXT);

					// ここで、アクティブなタブを設定するところですが、
					// アクティブにすると当拡張機能のビューア画面からそのタブ画面へフォーカス移動してしまいます
					// これだと進捗状況もわからず困るので、処理は削除
					// （将来このロジックを復活するかもしれないので、参考としてコメントアウトしコードは残します）

					// const activeNode = tabsSortedByIndex.find(t => t.active);
					// if (activeNode) {
					// 	const newActiveTabId = idMap.get(activeNode.id); if (newActiveTabId) await browser.tabs.update(newActiveTabId, { active: true });
					// }
					// await browser.windows.update(targetWindowId, { focused: true });

					// ----------------------------------------------
					// 第4段階の処理：ツリーの開閉状態を復元
					// ----------------------------------------------
					console.log("第4段階: ツリー開閉状態の復元を開始します。");
					// 第 4 段階の進捗の文言
					const STAGE4_TEXT = `${GET_MSG('restoreProgressStage4Text')}`;
					console.log(STAGE4_TEXT);
					SEND_PROGRESS_UPDATE(4, STAGE4_TEXT);
					// 子孫側から処理し、親の開閉操作が未処理の子ツリーへ影響する時間を最小化する
					for (let i = CREATED_TABS_INFO.length - 1; i >= 0; i--) {
						// 作ったタブの新しい ID と、元のノード
						const { newId: NEW_ID, node: NODE } = CREATED_TABS_INFO[i];
						// 子の無いタブには、開閉の状態が無い
						if (!NODE.children || NODE.children.length === 0) {
							continue;
						}
						try {
							// 保存時に子のツリーを畳んでいた
							if (NODE.states && NODE.states.includes('subtree-collapsed')) {
								await browser.runtime.sendMessage(TMS_TMFE_BACKGROUND.Const.TST_ID, {
									type: 'collapse-tree',
									tab: NEW_ID
								});
							} else {
								await browser.runtime.sendMessage(TMS_TMFE_BACKGROUND.Const.TST_ID, {
									type: 'expand-tree',
									tab: NEW_ID
								});
							}
							await TMS_TMFE_BACKGROUND.Helpers.Sleep(50);
						} catch (tstError) {
							console.warn(`TSTへのメッセージ送信に失敗。タブID: ${NEW_ID}`, tstError.message);
						}
					}

					// ----------------------------------------------
					// 第5段階の処理：最終処理（TSTの最終安定化のための待機）
					// ----------------------------------------------
					console.log("第5段階: 最終処理（TSTの最終安定化のための待機）を開始します。");
					// 第 5 段階で待つ秒数
					const WAIT_SECOND = 5;
					// const stage5Text = `第5段階（最終）: TST安定化のため${waitSecond}秒待機します...`;
					const STAGE5_TEXT = TMS_TMFE_COMMON.Funcs.GetMsg("restoreProgressStage5Text", WAIT_SECOND.toString());
					console.log(STAGE5_TEXT);
					SEND_PROGRESS_UPDATE(5, STAGE5_TEXT);
					console.log(`TSTの最終安定化のため、${WAIT_SECOND}秒間待機します...`);
					await TMS_TMFE_BACKGROUND.Helpers.Sleep(WAIT_SECOND * 1000);

				} catch (e) {
					console.error('タブ復元処理全体で致命的なエラーが発生しました:', e);
				} finally {
					TMS_TMFE_BACKGROUND.State.restoreState.inProgress = false;
					console.log('復元処理がすべて完了しました。');
					// ビューアが開いていれば、表示を読み直させる
					if (VIEWER_TAB_ID) {
						browser.runtime.sendMessage({ type: 'refresh-view' }).catch(() => { });
					}
				}
			};

			// メッセージ応答は開始受付時点で返し、長時間の復元はバックグラウンドで継続する
			// 実際の進捗・完了は上のプッシュ通知でビューアへ伝える
			RESTORE_PROCESS();
			return Promise.resolve({ success: true, message: '復元処理を開始しました。' });
		}
	},

	// ==============================================
	// ヘルパー関数群
	// ==============================================
	Helpers: {
		/**
		 * TSTから取得したツリー配列を、IDをキーにしたMapに変換します。（ソート処理でツリー構造を高速に参照するためのMapを作成）
		 * @param {Array<object>} nodes - TSTのツリー構造データ
		 * @returns {Map<number, object>} - タブIDをキー、タブオブジェクトを値とするMap
		 */
		BuildTabMap: function (nodes) {
			// タブ ID からノードへの対応表
			const MAP = new Map();
			/**
			 * 子孫を深さ優先で走査し、階層に関係なくIDから参照できるよう登録する
			 * @param {object} node - Mapへ登録する現在のノード
			 */
			function Traverse(node) {
				MAP.set(node.id, node);
				// 子がいるときだけ、子の下へたどる
				if (node.children && node.children.length > 0) {
					for (const CHILD of node.children) {
						Traverse(CHILD);
					}
				}
			}
			for (const NODE of nodes) {
				Traverse(NODE);
			}
			return MAP;
		},

		/**
		 * 指定されたタブのツリーにおける最後の末裔（子孫）のIDを見つける
		 * @param {number} tabId - 調査対象のタブID
		 * @param {Map<number, object>} tabMap - buildTabMapで作成したMap
		 * @returns {number|null} - 最後の末裔のタブID。子がいなければ自身のIDを返す
		 */
		FindLastDescendant: function (tabId, tabMap) {
			// たどっている途中のノード。最初は指定したタブ
			let currentNode = tabMap.get(tabId);
			// 指定したタブが対応表に無い
			if (!currentNode) {
				return null; // マップに存在しない場合はnull
			}

			// 子がいなくなるまで、一番最後の子をたどっていく
			while (currentNode.children && currentNode.children.length > 0) {
				// 今のノードの最後の子のタブ ID
				const LAST_CHILD_ID = currentNode.children[currentNode.children.length - 1].id;
				// 最後の子のノード。対応表に無いときは undefined
				const NEXT_NODE     = tabMap.get(LAST_CHILD_ID);
				// 最後の子が対応表に無いときは、そこで止める
				if (!NEXT_NODE) {
					break; // 念のため、次のノードがマップに存在しない場合はループを抜ける
				}
				currentNode = NEXT_NODE;
			}
			return currentNode.id;
		},

		/**
		 * 指定されたミリ秒だけ処理を待機します。(UIスレッドはブロックしない)
		 * @param {number} ms - 待機する時間（ミリ秒）
		 * @returns {Promise<void>}
		 */
		Sleep: function (ms) {
			return new Promise(resolve => setTimeout(resolve, ms));
		},

		/**
		 * TSTツリー内のタブノード数を再帰的に数える
		 * @param {Array<object>} nodes - TSTツリーのノード配列
		 * @returns {number}
		 */
		CountTreeTabs: function (nodes) {
			// 数えたタブの数
			let count = 0;
			for (const NODE of nodes) {
				count++;
				// 子がいれば、子も数える
				if (NODE.children && NODE.children.length > 0) {
					count += this.CountTreeTabs(NODE.children);
				}
			}
			return count;
		},

		/**
		 * TSTツリーへFirefoxのtabs APIから取得した詳細情報をタブIDで補完します
		 * TST 4.4.6以降にTST側の特別権限なしで取得したツリーでは、タイトルやURLが
		 * 含まれないため、TST固有の親子関係・状態を維持したまま補います
		 * @param {Array<object>} nodes - TSTから取得したツリーのノード配列
		 * @param {Array<browser.tabs.Tab>} browserTabs - Firefoxから取得した同一ウィンドウのタブ一覧
		 * @returns {Array<object>} 詳細情報を補完した新しいツリーのノード配列
		 */
		EnrichTreeWithBrowserTabs: function (nodes, browserTabs) {
			// TSTの応答ではtab IDが文字列になる場合があるため、Firefox API側と同じ
			// 形式へ正規化して照合する。Mapの数値キーと文字列キーは一致しない
			const TABS_BY_ID  = new Map(browserTabs.map(tab => [String(tab.id), tab]));
			// ノード 1 つと、その子孫を補う関数
			const ENRICH_NODE = (tstNode) => {
				// 同じタブ ID の Firefox のタブ。TST にだけあるタブでは undefined
				const BROWSER_TAB   = TABS_BY_ID.get(String(tstNode.id));
				// 補ったノード。元のノードは変えずに写す
				const ENRICHED_NODE = {
					...tstNode
				};

				// Firefox のタブが見つかったときだけ、タイトルや URL などを補う
				if (BROWSER_TAB) {
					ENRICHED_NODE.index         = BROWSER_TAB.index;
					ENRICHED_NODE.url           = BROWSER_TAB.url || BROWSER_TAB.pendingUrl || tstNode.url;
					ENRICHED_NODE.title         = BROWSER_TAB.title || tstNode.title;
					ENRICHED_NODE.favIconUrl    = BROWSER_TAB.favIconUrl || tstNode.favIconUrl;
					ENRICHED_NODE.pinned        = BROWSER_TAB.pinned;
					ENRICHED_NODE.discarded     = BROWSER_TAB.discarded;
					ENRICHED_NODE.hidden        = BROWSER_TAB.hidden;
					ENRICHED_NODE.cookieStoreId = BROWSER_TAB.cookieStoreId;
					ENRICHED_NODE.active        = BROWSER_TAB.active;
				}

				// 子がいれば、子も補う
				if (tstNode.children) {
					ENRICHED_NODE.children = tstNode.children.map(child => ENRICH_NODE(child));
				}
				return ENRICHED_NODE;
			};
			return nodes.map(rootNode => ENRICH_NODE(rootNode));
		},

		/**
		 * 表示できるタイトルをまだ持たないツリーノードを深さ優先で返します
		 * @param {Array<object>} nodes - 検査対象のツリーノード配列
		 * @returns {object|null} 未解決のノード。すべて解決済みの場合はnull
		 */
		FindUnresolvedTitleNode: function (nodes) {
			for (const NODE of nodes) {
				// Firefoxは破棄済みタブのタイトルにURLそのものを返す場合がある
				// URLと同一であっても有効なタイトル値であり、未取得として扱わない
				if (!NODE.title) {
					return NODE;
				}
				// 子孫の中で、最初に見つかったタイトルの無いノード。無いときは null
				const UNRESOLVED_CHILD = NODE.children && this.FindUnresolvedTitleNode(NODE.children);
				// 子孫にタイトルの無いノードがあった
				if (UNRESOLVED_CHILD) {
					return UNRESOLVED_CHILD;
				}
			}
			return null;
		},

		/**
		 * ツリー構造を再帰的にフィルタリングします
		 * @param {Array} nodes - タブのノード配列
		 * @param {Function} predicate - trueを返したノードを維持する関数
		 * @returns {Array} - フィルタリングされた新しいノード配列
		 */
		FilterTree: function (nodes, predicate) {
			// 残したノード
			const RESULT = [];
			for (const NODE of nodes) {
				// 親を除外した場合はその部分木も除外する。親のない子をルートへ昇格させず、
				// エクスポート元のツリー構造を変えないことを優先する
				if (predicate(NODE)) {
					// 残すノードの写し
					const NEW_NODE = { ...NODE }; // 元のオブジェクトを変更しないようにコピーを作成
					// 子がいれば、子も同じ条件で絞り込む
					if (NODE.children) {
						NEW_NODE.children = this.FilterTree(NODE.children, predicate);
					}
					RESULT.push(NEW_NODE);
				}
			}
			return RESULT;
		},

		/**
		 * 指定されたデータをファイル（JSON or TSV）としてダウンロードさせます
		 * @param {string} data - ダウンロードするデータ本体
		 * @param {string} filename - 保存するファイル名
		 */
		DownloadData: async function (data, filename) {
			// 拡張子に合わせたMIMEタイプを付け、ブラウザの保存ダイアログへBlob URLを渡す
			const MIME_TYPE = filename.endsWith('.json') ? 'application/json;charset=utf-8' : 'text/tab-separated-values;charset=utf-8';
			// 保存するデータの Blob
			const BLOB      = new Blob([data], { type: MIME_TYPE });
			// 保存ダイアログへ渡す Blob の URL。ダウンロードが終わったら解放する
			const BLOB_URL  = URL.createObjectURL(BLOB);
			try {
				// 始めたダウンロードの ID
				const DOWNLOAD_ID = await browser.downloads.download({ url: BLOB_URL, filename, saveAs: true });
				// ダウンロード中はBlob URLが必要なため、完了または失敗が確定してから解放する
				browser.downloads.onChanged.addListener(function onDownloadChanged(delta) {
					// このダウンロードが、完了か失敗で終わった
					if (delta.id === DOWNLOAD_ID && delta.state && delta.state.current !== 'in_progress') {
						browser.downloads.onChanged.removeListener(onDownloadChanged);
						URL.revokeObjectURL(BLOB_URL);
					}
				});
			} catch (err) {
				URL.revokeObjectURL(BLOB_URL);
				throw err;
			}
		},

		/**
		 * 指定されたタブIDのタブにフォーカスを移動します
		 * @param {number} tabId - フォーカスするタブのID
		 */
		FocusTab: async function (tabId) {
			try {
				// フォーカスするタブ
				const TAB_TO_FOCUS = await browser.tabs.get(tabId);
				// 別ウィンドウのタブでも確実に見えるよう、ウィンドウを前面化してからタブを選択する
				await browser.windows.update(TAB_TO_FOCUS.windowId, { focused: true });
				await browser.tabs.update(TAB_TO_FOCUS.id, { active: true });
				// Firefox側の選択に加え、TST側にも対象行のフォーカスを明示して表示を同期する
				await browser.runtime.sendMessage(TMS_TMFE_BACKGROUND.Const.TST_ID, { type: 'focus-tab', tab: tabId });
			} catch (error) {
				console.error(`Tab focus failed for ${tabId}: `, error);
			}
		},

		/**
		 * TSTから取得したツリー構造を、エクスポートに適した形式に再帰的に変換します
		 * @param {Array<object>} tstTree - TSTから取得したツリー構造データ
		 * @returns {Array<object>} - 整形されたツリー構造データ
		 */
		ConvertTreeForJSON: function (tstTree) {
			// ノード 1 つと、その子孫をエクスポートの形に変える関数
			const CONVERT_NODE = (tstNode) => {
				// 使うアイコンの URL。どれも無いときは既定のアイコン
				let finalFavIconUrl = TMS_TMFE_BACKGROUND.Const.FALLBACK_ICON_URL;
				// 内部アイコンの表の中で、URL に最も長く一致したキー。一致が無いときは空文字
				let bestMatchKey    = '';
				// about:cache と about:cache?device=... のような重複候補では、
				// 最長のURL接頭辞を採用して、より具体的な内部アイコンを選ぶ
				if (tstNode.url) {
					for (const KEY of Object.keys(TMS_TMFE_BACKGROUND.Const.INTERNAL_ICONS)) {
						// URL がこのキーで始まり、これまでの一致より長いか同じ長さ
						if (tstNode.url.startsWith(KEY) && KEY.length >= bestMatchKey.length) {
							bestMatchKey = KEY;
						}
					}
				}
				// 内部アイコンの表に一致した
				if (bestMatchKey) {
					finalFavIconUrl = TMS_TMFE_BACKGROUND.Const.INTERNAL_ICONS[bestMatchKey];
					// ページが持つアイコンがある
				} else if (tstNode.favIconUrl) {
					finalFavIconUrl = tstNode.favIconUrl;
					// TST が決めたアイコンがある
				} else if (tstNode.effectiveFavIconUrl) {
					finalFavIconUrl = tstNode.effectiveFavIconUrl;
				}

				// エクスポートするノード。項目名は保存形式なので変えない
				const NEW_NODE = {
					id: tstNode.id,
					index: tstNode.index,
					url: tstNode.url,
					title: tstNode.title,
					favIconUrl: finalFavIconUrl,
					pinned: tstNode.pinned || false,
					// hiddenも通常表示されていないタブなので、復元時はdiscarded相当として遅延読み込みする
					discarded: tstNode.discarded || tstNode.hidden,
					states: tstNode.states || [], // タブの折り畳み状態を表すプロパティ（展開されている場合:Array []、 畳まれている場合：Array [ "subtree-collapsed" ]）
					cookieStoreId: tstNode.cookieStoreId,
					active: tstNode.active,
				};

				// 子がいれば、子も変える
				if (tstNode.children && tstNode.children.length > 0) {
					NEW_NODE.children = tstNode.children.map(child => CONVERT_NODE(child));
				}
				return NEW_NODE;
			};
			return tstTree.map(rootNode => CONVERT_NODE(rootNode));
		},

		/**
		 * エクスポート用のツリー構造データをTSV形式の文字列に変換します
		 * @param {Array<object>} jsonData - convertTreeForJSONで生成されたツリー構造データ
		 * @returns {string} - TSV形式の文字列
		 */
		ConvertTreeToTSV: function (jsonData) {
			// ノードと、そこへ至る親の並びを、出現順に並べたもの
			const FLAT_LIST = [];

			/**
			 * ツリー構造を再帰的に巡回し、各ノードを階層パスと共にフラットなリストに変換する
			 * この関数はクロージャとして外部の`flatList`変数を直接変更します
			 * @param {object} node - 処理対象のタブノード
			 * @param {object[]} path - 現在のノードに至るまでの親ノードの配列（階層パス）
			 * @returns {void}
			 */
			function TraverseAndFlatten(node, path) {
				FLAT_LIST.push({ tab: node, path: [...path] });
				// 子がいれば、自分を親の並びへ足してから子をたどる
				if (node.children) {
					path.push(node);
					for (const CHILD of node.children) {
						TraverseAndFlatten(CHILD, path);
					}
					path.pop();
				}
			}
			for (const NODE of jsonData) {
				TraverseAndFlatten(NODE, []);
			}
			// URLごとにTSV上の行番号を控え、同一URLが複数ある場合の参照先を備考へ出す
			const URL_MAP = new Map();
			FLAT_LIST.forEach((item, index) => {
				// URL の無いタブは数えない
				if (!item.tab.url) return;
				// この URL が初めて出てきた
				if (!URL_MAP.has(item.tab.url)) {
					URL_MAP.set(item.tab.url, []);
				}
				URL_MAP.get(item.tab.url).push(index + 1);
			});
			// ツリーの最も深い階層。1 始まり
			let maxDepth = 0;
			// 全行の列数を揃えるため、ツリー全体で最も深い階層を先に求める
			FLAT_LIST.forEach(item => {
				// この行の階層の深さ。1 始まり
				const DEPTH = item.path.length + 1;
				// 今までの最も深い階層より深い
				if (DEPTH > maxDepth) maxDepth = DEPTH;
			});

			// ==============================================
			// 出力データ作成
			// ==============================================

			const GET_MSG = TMS_TMFE_COMMON.Funcs.GetMsg;


			// ----------------------------------------------
			// 見出し行の定義
			// ----------------------------------------------
			// 見出し行のラベルを取得
			const LABEL_MOST_DEPTH_NODE = GET_MSG("tsvHeader_MostDepthNode");
			// 見出しの「ID」の文言
			const LABEL_ID              = GET_MSG("tsvHeader_Id");
			// 見出しの「タイトル」の文言
			const LABEL_TITLE           = GET_MSG("tsvHeader_Title");
			// 見出しの「階層」の文言
			const LABEL_NODE            = GET_MSG("tsvHeader_Node");
			// 見出しの「URL」の文言
			const LABEL_URL             = GET_MSG("tsvHeader_Url");
			// 見出しの「備考」の文言
			const LABEL_REMARKS         = GET_MSG("tsvHeader_Remarks");

			// #列、最下層タブ列（ID、タイトル）
			const HEADER1 = ['', LABEL_MOST_DEPTH_NODE, ''];
			// 見出しの 2 行目。各列の中身の名前
			const HEADER2 = ['#', LABEL_ID, LABEL_TITLE];

			// 階層n列（ID、タイトル）
			for (let i = 1; i <= maxDepth; i++) {
				HEADER1.push(`${LABEL_NODE}${i}`, '');
				HEADER2.push(LABEL_ID, LABEL_TITLE);
			}

			// URL列、備考列
			HEADER1.push('', '');
			HEADER2.push(LABEL_URL, LABEL_REMARKS);


			// ----------------------------------------------
			// データ行の定義
			// ----------------------------------------------
			const INSERT_POS = 1; // spliceで最下層タブ列に挿入する位置
			// splice で削除する数。挿入だけするので 0
			const NO_DELETE  = 0; // spliceで削除しないフラグ用の値

			// メッセージを取得
			const TITLE_UNSET_STR     = GET_MSG("tsvRow_TitleUnset");
			// 同じ URL が複数あるときに備考へ出す文言
			const DUPLICATE_FOUND_STR = GET_MSG("tsvRow_DuplicateFound");

			// データ行。1 行がタブ 1 つ
			const ROWS = FLAT_LIST.map((item, index) => {
				// 親のパスに自分自身を足し、ルートから現在タブまでを階層列へ順番に展開する
				const ROW            = [index + 1];
				// ルートから自分までのタブの並び
				const PATH_WITH_SELF = [...item.path, item.tab];

				// 書き出すタブ ID。最下層タブ列にも使う
				let currentTabId    = '';
				// 書き出すタブのタイトル。最下層タブ列にも使う
				let currentTabTitle = '';

				for (let i = 0; i < maxDepth; i++) {
					// この階層にタブがある。無いときは「-」で埋める
					if (i < PATH_WITH_SELF.length) {
						// この階層のタブ
						const CURRENT_TAB = PATH_WITH_SELF[i];

						currentTabId    = CURRENT_TAB.id;
						currentTabTitle = (CURRENT_TAB.title || '').trim() || TITLE_UNSET_STR;
						// 表計算ソフトがURL風タイトルをリンクや別形式へ自動変換しないよう、文字列扱いにする
						currentTabTitle = currentTabTitle.startsWith('http') ? "'" + currentTabTitle : currentTabTitle;

						ROW.push(currentTabId, currentTabTitle);

						// 最下層（自分自身）のタブ
						if (i === PATH_WITH_SELF.length - 1) {
							// 最下層タブの場合、IDとタイトルを「最下層タブ」列の位置に挿入
							ROW.splice(INSERT_POS + 0, NO_DELETE, currentTabId);
							ROW.splice(INSERT_POS + 1, NO_DELETE, currentTabTitle);
						}

					} else {
						ROW.push('-', '-');
					}
				}
				// URL列も表計算ソフトで加工されないよう、先頭にシングルクォートを付ける
				ROW.push("'" + (item.tab.url || ''));
				// 備考。重複が無いときは空白 1 つ
				let remarks = ' ';
				// URL のあるタブだけ、重複を調べる
				if (item.tab.url) {
					// 同じ URL のタブの行番号
					const DUPLICATES = URL_MAP.get(item.tab.url);
					// 同じ URL のタブが自分のほかにもある
					if (DUPLICATES.length > 1) {
						remarks = `${DUPLICATE_FOUND_STR} [${DUPLICATES.length}件 No: ${DUPLICATES.join(', ')}]`;
					}
				}
				ROW.push(remarks);
				return ROW.join('\t');
			});
			return [HEADER1.join('\t'), HEADER2.join('\t'), ...ROWS].join('\n');
		},

		/**
		 * 復元するタブのツリー構造を、処理しやすいフラットなリストに変換します
		 * 各ノードの階層の深さ(depth)と、属するルートノードのID(rootId)も計算します
		 * @param {Array<object>} nodes - 元のツリー構造データ
		 * @param {number|null} parentId - 親タブのID
		 * @param {number} depth - 現在の階層の深さ
		 * @param {number|null} rootId - このツリーのルートノードのID
		 * @returns {Array<object>} - 親子、depth、rootId情報を保持したフラットなノードの配列
		 */
		FlattenTreeWithDepth: function (nodes, parentId = null, depth = 0, rootId = null) {
			// 平らにしたノードの並び
			let list = [];
			for (const NODE of nodes) {
				// 自分がルートノードの場合、自分のIDをrootIdとする
				const CURRENT_ROOT_ID = (depth === 0) ? NODE.id : rootId;

				// 自分の情報をリストに追加
				list.push({ ...NODE, openerTabId: parentId, depth: depth, rootId: CURRENT_ROOT_ID });

				// 子がいれば、自分のIDを親として、現在のrootIdを引き継いで再帰的に処理
				if (NODE.children && NODE.children.length > 0) {
					list = list.concat(this.FlattenTreeWithDepth(NODE.children, NODE.id, depth + 1, CURRENT_ROOT_ID));
				}
			}
			return list;
		}
	}
};


// ==============================================
// メインのメッセージリスナー
// ==============================================
// eslint-disable-next-line no-unused-vars
browser.runtime.onMessage.addListener((message, sender, _sendResponse) => { // sender を渡すよう修正
	// Manifest V3の非永続的な環境で非同期処理を正しく扱うため、
	// メッセージの種類に応じて、対応する非同期関数を呼び出し、その返り値(Promise)をreturnする
	switch (message.type) {
		// ビューアの表示用のツリー。送信元のウィンドウを対象にする
		case 'get-viewer-data':
			return TMS_TMFE_BACKGROUND.Handlers.HandleDataRequest(message, sender);
		// JSON のエクスポート
		case 'export-json':
		// TSV のエクスポート（falls through: JSON のエクスポートと同じ処理）
		case 'export-tsv':
		// ビューアを開く（falls through: エクスポートと同じ処理）
		case 'open-viewer':
			return TMS_TMFE_BACKGROUND.Handlers.HandleDataRequest(message);
		// タブへのフォーカス
		case 'focus-tst-tab':
		// タブの削除（falls through: フォーカスと同じ処理）
		case 'delete-tab':
			return TMS_TMFE_BACKGROUND.Handlers.HandleActionRequest(message);
		// タブの並べ替え。進捗を送信元のビューアへ知らせる
		case 'sort-tabs':
			return TMS_TMFE_BACKGROUND.Handlers.HandleActionRequest(message, sender); // sender を渡すよう修正
		// JSON からのタブの復元
		case 'restore-tabs': {
			// ビューアが読み込んだ JSON の中身
			const RESTORE_DATA = message.data;
			// JSONとして読めても空配列や配列以外は復元処理へ渡さず、入口で形式エラーにする
			if (!RESTORE_DATA || !Array.isArray(RESTORE_DATA) || RESTORE_DATA.length === 0) {
				return Promise.resolve({ success: false, error: '復元データが空か、不正な形式です。' });
			}

			let windowsData;

			// タブ配列形式とウィンドウ配列形式を、先頭要素が持つタブ固有プロパティで判別する
			// statesを先に調べることで、urlも持つ2.1.0以降形式を旧形式へ誤分類しない
			if (Object.prototype.hasOwnProperty.call(RESTORE_DATA[0], 'states')) {
				// バージョン2.1.0以降フォーマット（statesプロパティを持つタブ配列）
				console.log("バージョン2.1.0以降形式（statesプロパティ有り）のタブ配列を検出。単一ウィンドウとして復元します。");
				windowsData = [{ tabs: RESTORE_DATA, focused: true }];

				// url だけを持つタブの配列（2.0.1 以前の形式）
			} else if (Object.prototype.hasOwnProperty.call(RESTORE_DATA[0], 'url')) {
				// バージョン2.0.1以前フォーマット（urlプロパティのみを持つタブ配列）
				console.log("バージョン2.0.1以前形式（statesプロパティ無し）のタブ配列を検出。単一ウィンドウとして復元します。");
				windowsData = [{ tabs: RESTORE_DATA, focused: true }];

			} else {
				// 将来的なウィンドウ単位のフォーマット（例: { tabs: [...] }）を想定
				console.log("ウィンドウ情報を含むデータを検出しました。");
				windowsData = RESTORE_DATA;
			}

			// handleRestoreRequestに渡すのは必ずウィンドウ配列形式に統一
			return TMS_TMFE_BACKGROUND.Handlers.HandleRestoreRequest(windowsData);
		}

		// ポーリングは不要になったのでget-restore-progressは削除しても良いが、念のため残す
		case 'get-restore-progress':
			return Promise.resolve(TMS_TMFE_BACKGROUND.State.restoreState);

		// 処理途中でビューア画面との疎通が切れてしまわないようpingで対策
		case 'ping':
			return Promise.resolve({ success: true, message: 'pong' });
		default:
			console.error('不明なメッセージタイプを受信:', message.type);
			return Promise.resolve({ success: false, error: 'Unknown message type' });
	}
});


/**
 * オブジェクトを再帰的に（深く）凍結するヘルパー関数
 * @param {object} object 凍結したいオブジェクト
 * @returns {object} 凍結されたオブジェクト
 */
function DeepFreeze(object) {
	// null、オブジェクト以外、凍結済みの値は、そのまま返す
	if (object === null || typeof object !== 'object' || Object.isFrozen(object)) {
		return object;
	}
	for (const KEY of Object.keys(object)) {
		DeepFreeze(object[KEY]);
	}
	return Object.freeze(object);
}

// 意図しない変更を防ぐために、定数とヘルパー関数を凍結
DeepFreeze(TMS_TMFE_BACKGROUND.Const);
DeepFreeze(TMS_TMFE_BACKGROUND.Helpers);

// Stateは変更を許可するため、シールする（プロパティ追加はNGだが、値の変更は可）
Object.seal(TMS_TMFE_BACKGROUND.State);


// トップレベルの名前空間を凍結し、新たなプロパティの追加などを防ぐ
Object.freeze(TMS_TMFE_BACKGROUND);
