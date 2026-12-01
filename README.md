# LISTEN MCP Server

LISTEN MCP Serverは、[LISTEN](https://listen.style/) のポッドキャストデータをClaudeやCursorなどのLLMクライアント（AIエディタ/アシスタント）から直接操作できるようにするための [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) 準拠のサーバーです。

このサーバーを経由することで、AIエディタとチャットしながら「自分の最新ポッドキャスト一覧を教えて」「このエピソードの文字起こしを取得してブログ記事にまとめて」といった高度な指示がシームレスに行えるようになります。

## 🌟 主な機能 (Tools)

AIから以下の情報にアクセスできます。

- **`get_my_podcasts`**  
  ご自身が管理（認証済み）しているポッドキャストの一覧を取得します。

- **`get_podcast_episodes`**  
  特定のポッドキャストIDを指定して、そこに含まれるエピソード一覧を取得します。

- **`get_episode_transcript`**  
  指定したエピソードの文字起こしデータを取得します。出力フォーマットとして `txt`（プレーンテキスト）、`srt`、`vtt` をサポートしています。

- **`get_episode_transcript_segments`**
  管理する回の文字起こしを、発言番号・時刻・話者・出演者・更新バージョン付きで取得します。秒数で絞り込み、ページを分けて取得できます。

- **`update_episode_transcript_segments`**
  発言の本文を最大200件まとめて修正します。時刻・話者・出演者・チャプターはそのままです。取得時の `version` を渡し、競合した場合は再取得します。`dryRun: true` で修正前後の差分だけ確認できます。番組オーナー権限とAPIトークンの `read`（取得）・`update`（更新・プレビュー）権限が必要です。

- **`get_me`**  
  ご自身のプロフィールデータや統計情報を取得します。

- **`get_following_podcasts`**  
  ご自身がLISTEN内でフォローしているポッドキャストの一覧を取得します。

- **`get_playback_history`**  
  ご自身が最近再生したエピソードの履歴を取得します。

- **`search_podcasts` / `search_users`**  
  キーワードからLISTEN上のポッドキャスト・ユーザーを横断検索します。

- **`get_podcast` / `get_episode`**  
  任意のポッドキャストやエピソードの「詳細情報（ホスト、概要、公開日時など）」を取得します。

- **`get_my_episode_reviews`**  
  ご自身が書いた「感想（EpisodeReview）」を最新順に一覧取得します。引用機能を用いた場合、引用されたテキスト（`quoteText`）を含めて取得します。

- **`list_rooms` / `get_room`**  
  ご自身がオーナーまたは共同管理者のrooom一覧・詳細（プラン・コレクション・ストレージ残量・ピン留め投稿ID）を取得します。

- **`list_room_posts` / `get_room_post`**  
  rooom内の投稿一覧・詳細（本文HTML、添付メディア、変換状態 `media_processing_status`、`updated_at`）を取得します。

- **`upload_room_media` / `upload_room_image`**  
  動画・音声・カバー画像（大容量分割アップロード対応）や本文インライン画像をアップロードします。

- **`create_room_post` / `update_room_post` / `delete_room_post` / `pin_room_post` / `unpin_room_post`**  
  rooom投稿（テキスト・画像・音声・動画）の作成、部分更新、削除、アバウト固定の切り替えを行います。

### rooomオーナー向けの利用イメージと必要な権限

rooom のオーナーまたは共同管理者は、以下のような指示をチャットからそのまま行えます。

- 「最新エピソードの文字起こしから、メンバー向けの補足記事をrooomに下書きして（関連エピソードも紐づけ）」
- 「この限定動画（`.mp4`）とサムネイル画像をアップして、有料プラン限定・冒頭30秒お試し再生つきで金曜20時に予約投稿して」
- 「先週の投稿の本文を一部直して、この投稿をルームのアバウトに固定して」

`create_room_post` は既定で `status: "draft"`・`send_post_added_mail: false`（通知メール・Pushを飛ばさない）で作成されるため、AIに下書きを作らせて内容を確認してから公開できます。

- **必要な権限**: 対象ルームのオーナーまたは共同管理者権限 ＋ APIトークンの `read`（一覧・詳細確認）、`create`（作成・メディア/画像アップロード）、`update`（部分更新・アバウト固定）、`delete`（削除）
- **関連ドキュメント**: [LISTEN MCP Server ヘルプ](https://listen.style/document/mcp_server) / [rooom投稿の管理 REST API](https://listen.style/api-docs/room-posts)

---

## 🚀 使い方 (エンドユーザー向け)

### 事前準備：APIトークンの発行

1. LISTEN（ [https://listen.style/](https://listen.style/) ）にログインします。
2. 画面右上のユーザーアイコンから「API Tokens（APIトークン）」設定ページを開きます。
3. 新しいAPIトークンを作成し、発行された文字列を**手元にコピー**しておいてください。（※セキュリティのため、一度しか表示されません）

> **最新機能（v1.2.0: rooom投稿・メディアアップロード対応）をすぐ使う場合**  
> GitHub Release の配布パッケージ（`https://github.com/ondinc/listen-mcp-server/releases/download/v1.2.0/ondinc-listen-mcp-server-1.2.0.tgz`）を `npx` の `--package` に指定して起動できます。

### Claude Desktopでの設定

Claude Desktopの設定ファイル（Macの場合は `~/Library/Application Support/Claude/claude_desktop_config.json`）を開き、`mcpServers` オブジェクトに以下を追記してアプリを再起動します。

```json
{
  "mcpServers": {
    "listen-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "--package=https://github.com/ondinc/listen-mcp-server/releases/download/v1.2.0/ondinc-listen-mcp-server-1.2.0.tgz",
        "listen-mcp-server"
      ],
      "env": {
        "LISTEN_API_TOKEN": "【コピーしたAPIトークン】",
        "LISTEN_GRAPHQL_URL": "https://listen.style/graphql"
      }
    }
  }
}
```

### Cursorでの設定

1. Cursorのエディター設定（Settings）から **Features > MCP** を開きます。
2. **「+ Add New MCP Server」** をクリックし、以下のように設定します。

- **Name**: `listen-mcp`
- **Type**: `command`
- **Command**: `npx -y --package=https://github.com/ondinc/listen-mcp-server/releases/download/v1.2.0/ondinc-listen-mcp-server-1.2.0.tgz listen-mcp-server`
- **Environment Variables**:
  ```
  LISTEN_API_TOKEN=【コピーしたAPIトークン】
  LISTEN_GRAPHQL_URL=https://listen.style/graphql
  ```

### Codexでの設定

CLIから直接追加するか、設定ファイル（`config.toml`）を編集します。

**方法1：CLIから追加する（推奨）**
ターミナルを開き、以下のコマンドの `【コピーしたAPIトークン】` の部分をご自身のものに書き換えて実行してください。
```bash
codex mcp add listen-mcp --env LISTEN_API_TOKEN=【コピーしたAPIトークン】 --env LISTEN_GRAPHQL_URL=https://listen.style/graphql -- npx -y --package=https://github.com/ondinc/listen-mcp-server/releases/download/v1.2.0/ondinc-listen-mcp-server-1.2.0.tgz listen-mcp-server
```

**方法2：設定ファイル（config.toml）を編集する**
`~/.codex/config.toml` を開き、以下の内容を追記してください。
```toml
[mcp_servers.listen-mcp]
command = "npx"
args = ["-y", "--package=https://github.com/ondinc/listen-mcp-server/releases/download/v1.2.0/ondinc-listen-mcp-server-1.2.0.tgz", "listen-mcp-server"]

[mcp_servers.listen-mcp.env]
LISTEN_API_TOKEN = "【コピーしたAPIトークン】"
LISTEN_GRAPHQL_URL = "https://listen.style/graphql"
```

### Antigravityでの設定

Antigravityの設定ファイル（`~/.gemini/config/mcp_config.json`）を開き、`mcpServers` オブジェクト内に以下を追記してエージェントを再読み込みしてください。

```json
{
  "mcpServers": {
    "listen-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "--package=https://github.com/ondinc/listen-mcp-server/releases/download/v1.2.0/ondinc-listen-mcp-server-1.2.0.tgz",
        "listen-mcp-server"
      ],
      "env": {
        "LISTEN_API_TOKEN": "【コピーしたAPIトークン】",
        "LISTEN_GRAPHQL_URL": "https://listen.style/graphql"
      }
    }
  }
}
```

---

## 🛠 開発者向け (ローカルでの起動・デバッグ)

ローカルでリポジトリを手元にクローンし、開発およびテストを行う場合の手順です。

### インストールとビルド
```bash
git clone https://github.com/ondinc/listen-mcp-server.git
cd listen-mcp-server
npm install
npm run build
```

### Inspectorによる機能テスト
ターミナルで以下のコマンドを実行することで、ブラウザ上でMCPの各ツールをテストできます。

```bash
LISTEN_API_TOKEN="【あなたのAPIトークン】" \
LISTEN_GRAPHQL_URL="https://listen.style/graphql" \
npx @modelcontextprotocol/inspector node build/index.js
```
（※ローカル開発用のURL（例: `https://listen.test/...`）に向けてテストしたい場合は、自己署名証明書によるfetchエラーを回避するため、先頭に `NODE_TLS_REJECT_UNAUTHORIZED=0` を付与して実行してください）
