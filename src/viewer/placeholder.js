/**
 * @file TST多機能エクスポーター - placeholder.js
 * @description
 * 拡張機能から直接開けない about: の URL のタブを復元したときに、代わりに出すページ
 * 元の URL とタイトルを表示し、URL をコピーできるようにする
 */

/* global TMS_TMFE_COMMON */

const TMS_TMFE_PLACEHOLDER = {

	/**
	 * DOM要素の参照を保持するオブジェクト
	 */
	Elements: {
		title: null,
		urlLink: null,
		copyBtn: null,

		/**
		 * プレースホルダ画面で使用するDOM要素の参照を初期化する
		 */
		Init: function () {
			this.title   = document.getElementById('tmsTmfeTitle');
			this.urlLink = document.getElementById('tmsTmfeUrlLink');
			this.copyBtn = document.getElementById('tmsTmfeCopyBtn');
		}
	},

	/**
	 * ページの状態を保持するオブジェクト
	 */
	State: {
		originalUrl: '',
		originalTitle: ''
	},

	/**
	 * イベントハンドラをまとめたオブジェクト
	 */
	Handlers: {
		/**
		 * 「URLをコピー」ボタンがクリックされたときの処理
		 */
		HandleCopyClick: function () {
			// 画面の要素の参照
			const E = TMS_TMFE_PLACEHOLDER.Elements;
			// ページの状態
			const S = TMS_TMFE_PLACEHOLDER.State;

			// 表示用に復元した元URLをコピーし、成功時だけ一時的な完了表示へ切り替える
			navigator.clipboard.writeText(S.originalUrl).then(() => {
				// コピーした直後に一時的に出す文言
				const COPIED_MSG = TMS_TMFE_COMMON.Funcs.GetMsg('placeholderCopyButtonCopied');
				// 元に戻すときのボタンの文言
				const COPY_MSG   = TMS_TMFE_COMMON.Funcs.GetMsg('placeholderCopyButton');

				E.copyBtn.textContent = COPIED_MSG;
				E.copyBtn.disabled    = true;
				setTimeout(() => {
					E.copyBtn.textContent = COPY_MSG;
					E.copyBtn.disabled    = false;
				}, 2000);
			}).catch(err => {
				console.error('クリップボードへのコピーに失敗しました:', err);
			});
		}
	},

	/**
	 * 初期化処理をまとめたオブジェクト
	 */
	Init: {
		/**
		 * ページの初期化を実行するメイン関数
		 */
		Run: function () {
			TMS_TMFE_PLACEHOLDER.Elements.Init();
			TMS_TMFE_COMMON.Funcs.SetDocumentLocale(); // ★★★ 国際化処理を呼び出し ★★★
			this.GetUrlParams();
			this.UpdateUI();
			this.SetupEventListeners();
		},

		/**
		 * URLのクエリパラメータから元のURLとタイトルを取得し、Stateに保存する
		 */
		GetUrlParams: function () {
			// ページの状態
			const S = TMS_TMFE_PLACEHOLDER.State;
			try {
				// background.jsがabout: URLと保存時タイトルを埋め込んだクエリを表示用Stateへ戻す
				const PARAMS    = new URLSearchParams(window.location.search);
				S.originalUrl   = decodeURIComponent(PARAMS.get('url') || '');
				S.originalTitle = decodeURIComponent(PARAMS.get('title') || 'タイトルなし');

			} catch (e) {
				console.error('URLパラメータの解析に失敗しました:', e);
				S.originalTitle = '情報の取得に失敗';
				S.originalUrl   = 'N/A';
			}
		},

		/**
		 * 取得した情報でUIを更新する
		 */
		UpdateUI: function () {
			// 画面の要素の参照
			const E = TMS_TMFE_PLACEHOLDER.Elements;
			// ページの状態
			const S = TMS_TMFE_PLACEHOLDER.State;

			// SetDocumentLocaleが設定した固定ページ名を残し、復元対象のタイトルだけを追記する
			document.title       += `: ${S.originalTitle}`; // 「復元情報: 元のタイトル」のようにする
			E.title.textContent   = S.originalTitle;
			E.urlLink.textContent = S.originalUrl;
			E.urlLink.href        = S.originalUrl;
		},

		/**
		 * イベントリスナーを設定する
		 */
		SetupEventListeners: function () {
			// 画面の要素の参照
			const E = TMS_TMFE_PLACEHOLDER.Elements;
			E.copyBtn.addEventListener('click', TMS_TMFE_PLACEHOLDER.Handlers.HandleCopyClick);
		}
	}
};


document.addEventListener('DOMContentLoaded', () => {
	TMS_TMFE_PLACEHOLDER.Init.Run();
});

// 意図しない変更を防ぐためにシールor凍結
Object.seal(TMS_TMFE_PLACEHOLDER.Elements);
Object.seal(TMS_TMFE_PLACEHOLDER.State);
Object.freeze(TMS_TMFE_PLACEHOLDER.Handlers);
Object.freeze(TMS_TMFE_PLACEHOLDER.Init);
Object.freeze(TMS_TMFE_PLACEHOLDER);
