<#
.SYNOPSIS
  FDE デバッグ用: zip をビルドし、Firefox プロファイルの extensions フォルダへ xpi として配置する

.DESCRIPTION
  本スクリプトは debug-tools/ に置き、親ディレクトリを拡張プロジェクトのルートとして動作する
  TST 多機能エクスポーター・TST タブカラーなど、同じ構成（src/manifest.json, package.json, dist/）の
  プロジェクト間で流用できる
  npm run build:zip で dist/ に zip を作り、プロファイルの extensions/{拡張 ID}.xpi へ上書きでコピーする
  dist/ の zip と、プロファイルのほかのファイルは削除しない

  前提:
    - 環境変数 FirefoxDebugTargetProfilePath に FDE 用プロファイルパスを設定済みであること
    - FDE / Firefox は完全終了していること（xpi がロックされていないこと）

.PARAMETER Version
  配置する zip のバージョン。省略時は src/manifest.json の version を使用する

.OUTPUTS
  なし。xpi はプロファイルの extensions フォルダへファイルとして書く

.EXAMPLE
  pwsh -NoProfile -File debug-tools/CreateXpiForDebug.ps1

.EXAMPLE
  pwsh -NoProfile -File debug-tools/CreateXpiForDebug.ps1 -Version 2.1.0

.NOTES
  前提を満たさないとき、ビルドに失敗したとき、zip が見つからないときは、エラーを出して終了コード 1（ビルドの失敗はその終了コード）で終わる
#>
param (
	[string]$Version
)

Set-StrictMode -Version Latest

# ==============================================
# 関数
# ==============================================

<#
.SYNOPSIS
  xpi の配置先へ書き込めるかを確かめる

.DESCRIPTION
  既存の xpi があるときは、排他で開けるかを試す（Firefox の起動中はここで失敗する）
  xpi がまだ無いときは、extensions フォルダに確認用のファイルを作って消せるかを試す
  確認用のファイルのほかは、何も作らず、何も消さない

.PARAMETER ProfilePath
  FDE 用の Firefox プロファイルのフォルダ

.PARAMETER XpiPath
  配置する xpi のフルパス。親フォルダを extensions フォルダとして扱う

.OUTPUTS
  System.Boolean
  書き込めるとき true。プロファイルや extensions フォルダが無いとき、ロックされているときは、エラーを出して false
#>
function Test-XpiDeployReady {
	param (
		[string]$ProfilePath,
		[string]$XpiPath
	)

	# プロファイルのフォルダが無い
	if (-not (Test-Path -LiteralPath $ProfilePath)) {
		Write-Error "プロファイルが見つかりません: $ProfilePath"
		return $false
	}

	# parent.lock は環境によって Firefox 終了後も 0 バイトで残るため判定に使わない
	# xpi 本体（または extensions フォルダ）が排他ロック可能かで判定する

	# xpi を置く extensions フォルダ
	$extensionsDir = Split-Path -Parent $XpiPath
	# extensions フォルダが無い
	if (-not (Test-Path -LiteralPath $extensionsDir)) {
		Write-Error "extensions フォルダが見つかりません: $extensionsDir"
		return $false
	}

	# 既存 xpi がある場合: 排他オープンできるか試す（Firefox 起動中はここで失敗する）
	if (Test-Path -LiteralPath $XpiPath) {
		try {
			# 既存の xpi を、ほかから開けない形で開いたストリーム。確かめたらすぐ閉じる
			$stream = [System.IO.File]::Open(
				$XpiPath,
				[System.IO.FileMode]::Open,
				[System.IO.FileAccess]::ReadWrite,
				[System.IO.FileShare]::None
			)
			$stream.Close()
			$stream.Dispose()
		} catch {
			Write-Error @"
xpi を上書きできません（ファイルがロックされています）。
FDE / Firefox を完全終了してから再実行してください。
xpi: $XpiPath
"@
			return $false
		}
	} else {
		# xpi が未配置の場合: extensions フォルダへの書き込み可否を probe ファイルで確認
		try {
			# 確認用のファイルのパス。ほかのファイルと重ならないよう GUID を付ける
			$probePath = Join-Path $extensionsDir (".write-probe-{0}" -f [guid]::NewGuid())
			# 作った確認用のファイルのストリーム。確かめたらすぐ閉じて、ファイルごと消す
			$probe = [System.IO.File]::Create($probePath)
			$probe.Close()
			$probe.Dispose()
			Remove-Item -LiteralPath $probePath -Force
		} catch {
			Write-Error @"
extensions フォルダに書き込めません。
FDE / Firefox を完全終了してから再実行してください。
フォルダ: $extensionsDir
"@
			return $false
		}
	}

	return $true
}

<#
.SYNOPSIS
  manifest.json から Firefox 拡張 ID（gecko.id）を取得する

.DESCRIPTION
  sideload 時の xpi ファイル名 {id}.xpi に使用する
  ファイルは読むだけで、書き換えない

.PARAMETER ManifestPath
  拡張機能の manifest.json のフルパス

.OUTPUTS
  System.String
  拡張 ID。ファイルが無いとき、gecko.id が無いときは、エラーを出して $null
#>
function Get-ExtensionIdFromManifest {
	param (
		[string]$ManifestPath
	)

	# manifest.json が無い
	if (-not (Test-Path -LiteralPath $ManifestPath)) {
		Write-Error "manifest.json が見つかりません: $ManifestPath"
		return $null
	}

	# manifest.json の中身
	$manifest = Get-Content $ManifestPath -Raw | ConvertFrom-Json
	# 拡張 ID。manifest.json に書かれていないときは $null
	$extensionId = $manifest.browser_specific_settings.gecko.id

	# 拡張 ID が書かれていない、または空
	if ([string]::IsNullOrWhiteSpace($extensionId)) {
		Write-Error "browser_specific_settings.gecko.id が manifest.json にありません: $ManifestPath"
		return $null
	}

	return $extensionId
}

<#
.SYNOPSIS
  package.json から npm パッケージ名を取得する

.DESCRIPTION
  build-zip.py の出力 zip 名（<name>-<version>.zip）の解決に使用する
  ファイルは読むだけで、書き換えない

.PARAMETER PackageJsonPath
  プロジェクトの package.json のフルパス

.OUTPUTS
  System.String
  パッケージ名。ファイルが無いとき、name が無いときは、エラーを出して $null
#>
function Get-PackageNameFromPackageJson {
	param (
		[string]$PackageJsonPath
	)

	# package.json が無い
	if (-not (Test-Path -LiteralPath $PackageJsonPath)) {
		Write-Error "package.json が見つかりません: $PackageJsonPath"
		return $null
	}

	# package.json の中身
	$package = Get-Content $PackageJsonPath -Raw | ConvertFrom-Json
	# パッケージ名。package.json に書かれていないときは $null
	$packageName = $package.name

	# パッケージ名が書かれていない、または空
	if ([string]::IsNullOrWhiteSpace($packageName)) {
		Write-Error "name が package.json にありません: $PackageJsonPath"
		return $null
	}

	return $packageName
}

# ==============================================
# メイン処理
# ==============================================

# ----- 配置先と zip 名を決める -----

# debug-tools/ の親ディレクトリをプロジェクトルートとする（他プロジェクトへコピーしても動作する）
$RootDir = Split-Path -Parent $PSScriptRoot
# 拡張機能の manifest.json
$ManifestPath = Join-Path $RootDir "src\manifest.json"
# zip 名を決めるのに使う package.json
$PackageJsonPath = Join-Path $RootDir "package.json"
# build:zip が zip を書き出すフォルダ
$DistDir = Join-Path $RootDir "dist"
# FDE 用の Firefox プロファイルのフォルダ。環境変数が無いときは $null
$ProfilePath = $env:FirefoxDebugTargetProfilePath

# 環境変数でプロファイルが指定されていない
if ([string]::IsNullOrWhiteSpace($ProfilePath)) {
	Write-Error "環境変数 FirefoxDebugTargetProfilePath が未設定です。"
	Exit 1
}

# manifest から拡張 ID を取得し、配置先 xpi パスを決定
$ExtensionId = Get-ExtensionIdFromManifest -ManifestPath $ManifestPath
# 拡張 ID が取れなかった
if ($null -eq $ExtensionId) {
	Exit 1
}
# 配置する xpi のフルパス。プロファイルの extensions フォルダの {拡張 ID}.xpi
$XpiPath = Join-Path $ProfilePath "extensions\${ExtensionId}.xpi"

# build-zip.py と同じ zip 名規則を使うため package.json からパッケージ名を取得
$PackageName = Get-PackageNameFromPackageJson -PackageJsonPath $PackageJsonPath
# パッケージ名が取れなかった
if ($null -eq $PackageName) {
	Exit 1
}

# ----- ビルドして配置する -----

# ビルド前: xpi が上書き可能な状態か確認
Write-Host "xpi 配置先の状態を確認しています..."
# 配置先へ書き込めない
if (-not (Test-XpiDeployReady -ProfilePath $ProfilePath -XpiPath $XpiPath)) {
	Exit 1
}
Write-Host "OK: xpi を配置可能な状態です。"

Push-Location $RootDir
try {
	# dist/<package-name>-<version>.zip を生成
	npm run build:zip
	# ビルドに失敗した。終了コードはビルドのものをそのまま返す
	if ($LASTEXITCODE -ne 0) {
		Write-Error "build:zip に失敗しました。"
		Exit $LASTEXITCODE
	}

	# -Version 未指定時は manifest.json からバージョンを取得
	if ([string]::IsNullOrWhiteSpace($Version)) {
		Write-Host "バージョンが指定されていないため、src\manifest.json から取得します。"
		# manifest.json の version。書かれていないときは $null
		$Version = (Get-Content $ManifestPath -Raw | ConvertFrom-Json).version
	}

	# manifest.json にもバージョンが無かった
	if ([string]::IsNullOrWhiteSpace($Version)) {
		Write-Error "バージョンが取得できませんでした。"
		Exit 1
	}

	# 配置する zip のフルパス。build-zip.py の出力名と同じ規則
	$ZipPath = Join-Path $DistDir "${PackageName}-${Version}.zip"

	# そのバージョンの zip がビルドされていない
	if (-not (Test-Path -LiteralPath $ZipPath)) {
		Write-Error "zip が見つかりません: $ZipPath"
		Exit 1
	}

	# ビルド中に Firefox が起動された場合に備え、配置直前にも再確認する
	if (-not (Test-XpiDeployReady -ProfilePath $ProfilePath -XpiPath $XpiPath)) {
		Exit 1
	}

	Write-Host "バージョン '${Version}' の xpi を配置します。"
	Copy-Item -LiteralPath $ZipPath -Destination $XpiPath -Force
	Write-Host "OK: $XpiPath"
} finally {
	Pop-Location
}

Write-Host "FDE を再起動して拡張を読み込み直してください。"
