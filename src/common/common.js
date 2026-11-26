/**
 * @file TST多機能エクスポーター - common.js
 * @description
 * background・ポップアップ・ビューア・プレースホルダの各ページで共有する定数と関数
 * 各ページで、ほかのスクリプトより先に読み込む
 */

/** 各ページで共有する定数・変数・関数をまとめた名前空間 */
const TMS_TMFE_COMMON = {

	// 共通定数を定義する場所
	Const: {
		TST_ID: 'treestyletab@piro.sakura.ne.jp' // Tree Style TabのアプリケーションID

	},

	// 共通変数を定義する場所
	Vars: {
	},

	// 共通関数を定義する場所
	Funcs: {
		/**
		 * 国際化メッセージを取得するショートカット関数
		 * @param {string} key - messages.jsonに定義されたキー
		 * @param {string|string[]} [substitutions] - メッセージ内のプレースホルダを置き換える文字列
		 * @returns {string}
		 */
		GetMsg: function (key, substitutions) {
			try {
				// substitutionsが未定義なら空配列、文字列なら配列化、配列ならそのまま使う
				const SUBS = !substitutions ? [] : (Array.isArray(substitutions) ? substitutions : [substitutions]);
				return browser.i18n.getMessage(key, SUBS);
			} catch (e) {
				console.error(`i18nキー "${key}" の取得に失敗しました。`, e);
				return key;
			}
		},

		/**
		 * HTMLドキュメント内の国際化テキストを動的に設定する
		 */
		SetDocumentLocale: function () {
			// 翻訳したメッセージを返す関数
			const GET_MSG = this.GetMsg; // this経由で同じオブジェクト内の関数を呼び出す

			// data-i18n属性を持つすべての要素にテキストを設定
			document.querySelectorAll('[data-i18n]').forEach(elem => {
				// この要素の data-i18n 属性の値（messages.json のキー）
				const KEY  = elem.getAttribute('data-i18n');
				// 翻訳した文言
				const TEXT = GET_MSG(KEY);

				// 同じdata-i18n指定を、入力欄・値を持つ部品・通常要素へ適切なプロパティで反映する
				if (elem.hasAttribute('data-i18n-placeholder')) {
					elem.placeholder = TEXT;
					// value 属性を持つ部品（ボタンなど）は、値へ入れる
				} else if (elem.hasAttribute('value')) {
					elem.value = TEXT;
				} else {
					elem.textContent = TEXT;
				}
			});

			// ページタイトルを設定
			const TITLE_ELEM = document.querySelector('title[data-i18n]');
			// data-i18n を持つ title 要素があるときだけ、ページのタイトルを設定する
			if (TITLE_ELEM) {
				// title 要素の data-i18n 属性の値
				const KEY      = TITLE_ELEM.getAttribute('data-i18n');
				document.title = GET_MSG(KEY);
			}
		},

		/**
		 * 指定文字数を超える表示文字列を省略記号付きで切り詰める
		 * @param {string} str - 切り詰める文字列
		 * @param {number} maxLen - 省略記号を含む最大文字数
		 * @returns {string} 最大文字数以内に収めた文字列
		 */
		CutStringByLength: function (str, maxLen) {
			// 文字列が無いときは空文字を返す
			if (!str) {
				return '';
			}
			// 最大文字数を超えるときだけ切り詰める
			if (str.length > maxLen) {
				// 末尾の1文字分を省略記号へ割り当て、返却値をmaxLen文字以内に保つ
				return str.substring(0, maxLen - 1) + '…';
			}
			return str; // substringは不要。元の文字列がmaxLen以下ならそのまま返す
		}


	}
};

/**
 * オブジェクトを再帰的に（深く）凍結する関数 (ESLint no-prototype-builtins 対応版)
 * @param {object} object 凍結したいオブジェクト
 * @returns {object} 凍結されたオブジェクト
 */
function DeepFreeze(object) {
	// null、オブジェクト以外、凍結済みの値は、そのまま返す
	if (object === null || typeof object !== 'object' || Object.isFrozen(object)) {
		return object;
	}

	// for...in の代わりに、自身のプロパティのみを列挙する Object.keys を使うとより安全
	for (const KEY of Object.keys(object)) {
		// プロパティの値がオブジェクトなら再帰的に凍結
		DeepFreeze(object[KEY]);
	}

	return Object.freeze(object);
}

// Vars を「封印」する
// これでプロパティの追加・削除が禁止されますが、値の変更は許可されます
Object.seal(TMS_TMFE_COMMON.Vars);

// 自作「DeepFreeze」関数をつかって、深い凍結を行う）
// この場合、下記記載のオブジェクト含め、配下（最下層までのすべて）を「凍結」する（プロパティの追加・削除・値の変更がすべて禁止）
DeepFreeze(TMS_TMFE_COMMON.Funcs);
DeepFreeze(TMS_TMFE_COMMON.Const);

// (推奨)TMS_TMFE_COMMONのトップレベル自体も保護する
// これにより、TMS_TMFE_COMMON.NewNamespace = {} のような意図しない名前空間の追加や、
// TMS_TMFE_COMMON.Vars = null のような上書きを防ぐことが可能
// ここではfreezeを使い、トップレベルの構造を完全に固定する
// （いまの構造なら上記でfreezeしてるので大丈夫なはずだけど、保険の意味とあくまでコードサンプルとして記述しておく）
Object.freeze(TMS_TMFE_COMMON);

