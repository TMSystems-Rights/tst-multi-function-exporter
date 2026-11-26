/**
 * @file TST多機能エクスポーター - popup.js
 * @description
 * ポップアップのボタンから background.js へ処理を頼むだけの、シンプルなリモコン役
 */

/* global TMS_TMFE_COMMON */

const TMS_TMFE_POPUP = {

	/**
	 * DOM要素の参照を保持するオブジェクト
	 */
	Elements: {
		exportJsonBtn: null,
		exportTsvBtn: null,
		openViewerBtn: null,

		/**
		 * DOM要素の参照を初期化する
		 */
		Init: function () {
			this.exportJsonBtn = document.getElementById('tmsTmfeExportJsonBtn');
			this.exportTsvBtn  = document.getElementById('tmsTmfeExportTsvBtn');
			this.openViewerBtn = document.getElementById('tmsTmfeOpenViewerBtn');
		}
	},

	/**
	 * バックグラウンドへのアクションをまとめたオブジェクト
	 */
	Actions: {
		/**
		 * background.jsへメッセージを送信し、UIのフィードバックを行う
		 * @param {'export-json' | 'export-tsv' | 'open-viewer'} type - 送信するメッセージのタイプ
		 */
		SendMessageToBackground: async function (type) {
			// メッセージ種別から操作元ボタンを引き、処理中表示と再操作防止を共通化する
			const GET_MSG    = TMS_TMFE_COMMON.Funcs.GetMsg;
			// メッセージ種別から操作元ボタンへの対応表
			const BUTTON_MAP = {
				'export-json': TMS_TMFE_POPUP.Elements.exportJsonBtn,
				'export-tsv': TMS_TMFE_POPUP.Elements.exportTsvBtn,
				'open-viewer': TMS_TMFE_POPUP.Elements.openViewerBtn
			};
			// 操作元のボタン
			const BUTTON     = BUTTON_MAP[type];
			// 対応するボタンが無い種別では、何もしない
			if (!BUTTON) return;

			// originalTextは、data-i18n属性から取得するのではなく、実行時のtextContentから取得する方が安全
			const ORIGINAL_TEXT = BUTTON.textContent;
			BUTTON.textContent  = GET_MSG("statusRequesting");
			BUTTON.disabled     = true;

			try {
				// background.js からのレスポンス。成功したときは success が true
				const RESPONSE = await browser.runtime.sendMessage({ type: type });
				// 成功したときだけ、完了表示にしてポップアップを閉じる
				if (RESPONSE && RESPONSE.success) {
					BUTTON.textContent = GET_MSG("statusDone");
					// 完了表示を利用者が確認できる短い時間を置いてからポップアップを閉じる
					setTimeout(() => window.close(), 500);
				} else {
					// 成功応答だが、エラー内容が返ってきた場合
					throw new Error((RESPONSE && RESPONSE.error) || GET_MSG("errorUnknown"));
				}
			} catch (error) {
				console.error(`[${type}] の実行に失敗:`, error);
				// ユーザーに出すエラーの文言。エラーに文言が無いときは「不明なエラー」の文言
				const ERROR_MESSAGE = (error && error.message) ? error.message : GET_MSG("errorUnknown");
				alert(GET_MSG("errorGeneric", ERROR_MESSAGE));
				// 失敗時はポップアップを閉じず、修正後に同じ操作を再試行できる状態へ戻す
				BUTTON.textContent = ORIGINAL_TEXT;
				BUTTON.disabled    = false;
			}
		}
	},

	/**
	 * 初期化処理をまとめたオブジェクト
	 */
	Init: {
		/**
		 * ポップアップの初期化を実行するメイン関数
		 */
		Run: function () {
			TMS_TMFE_POPUP.Elements.Init();
			// 独自のテキスト設定関数を廃止し、共通関数を呼び出す
			TMS_TMFE_COMMON.Funcs.SetDocumentLocale();
			this.SetupEventListeners();
		},

		/**
		 * UI要素にイベントリスナーを設定する
		 */
		SetupEventListeners: function () {
			// 画面の要素の参照
			const E = TMS_TMFE_POPUP.Elements;
			// バックグラウンドへのアクション
			const A = TMS_TMFE_POPUP.Actions;

			E.exportJsonBtn.addEventListener('click', () => A.SendMessageToBackground('export-json'));
			E.exportTsvBtn.addEventListener('click', () => A.SendMessageToBackground('export-tsv'));
			E.openViewerBtn.addEventListener('click', () => A.SendMessageToBackground('open-viewer'));
		}
	}
};

// ページ読み込み完了時に初期化処理を実行
document.addEventListener('DOMContentLoaded', () => {
	TMS_TMFE_POPUP.Init.Run();
});

// 意図しない変更を防ぐためにシールor凍結
Object.seal(TMS_TMFE_POPUP.Elements);
Object.freeze(TMS_TMFE_POPUP.Actions);
Object.freeze(TMS_TMFE_POPUP.Init);
Object.freeze(TMS_TMFE_POPUP);

