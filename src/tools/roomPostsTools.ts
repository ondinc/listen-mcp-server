import { z } from "zod/v3";
import type { RoomApiResponse } from "./roomPostsApi.js";
import type { ToolDeps, ToolRegistrationServer } from "./toolTypes.js";

const positiveInt = z.number().int().min(1);
const postStatus = z.enum(["draft", "scheduled", "published"]);
const postType = z.enum(["text", "image", "audio", "video"]);
const episodeUlid = z.string().regex(/^[a-zA-Z0-9]{26}$/);

function result(response: RoomApiResponse) {
  const { status, body } = response;
  return {
    isError: status >= 400,
    content: [{ type: "text" as const, text: JSON.stringify({ status, body }) }],
  };
}

function compactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

export function registerRoomPostsTools(
  server: ToolRegistrationServer,
  { roomPostsApi }: Pick<ToolDeps, "roomPostsApi">,
) {
  server.registerTool(
    "list_rooms",
    {
      description:
        "認証ユーザーがオーナーまたは共同管理者になっているrooomの一覧（プラン・コレクション・ストレージ残量・ピン留め投稿IDを含む）を取得します。",
      annotations: { readOnlyHint: true },
      inputSchema: {},
    },
    async () => result(await roomPostsApi.request("GET", "/api/v1/rooms")),
  );

  server.registerTool(
    "get_room",
    {
      description:
        "指定したrooomの詳細情報（プラン・コレクション・ストレージ使用量・ピン留め投稿ID）を取得します。",
      annotations: { readOnlyHint: true },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
      },
    },
    async ({ room_id }) =>
      result(await roomPostsApi.request("GET", `/api/v1/rooms/${room_id}`)),
  );

  server.registerTool(
    "list_room_posts",
    {
      description:
        "rooomの投稿一覧（下書き・予約・公開済み）を新しい順に取得します。statusやpost_type、room_book_idで絞り込み、before_idでページングできます。",
      annotations: { readOnlyHint: true },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        status: postStatus.optional().describe("投稿ステータスで絞り込み"),
        post_type: postType.optional().describe("投稿種別で絞り込み"),
        room_book_id: positiveInt.optional().describe("コレクションIDで絞り込み"),
        before_id: positiveInt.optional().describe("このIDより古い投稿を取得"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("取得件数（既定20、最大100）"),
      },
    },
    async ({ room_id, ...query }) =>
      result(
        await roomPostsApi.request("GET", `/api/v1/rooms/${room_id}/posts`, {
          query,
        }),
      ),
  );

  server.registerTool(
    "get_room_post",
    {
      description:
        "rooom投稿の詳細（HTML本文、カバー画像、添付メディア、media_processing_status、plan_ids、updated_at）を取得します。",
      annotations: { readOnlyHint: true },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        post_id: positiveInt.describe("対象の投稿ID"),
      },
    },
    async ({ room_id, post_id }) =>
      result(
        await roomPostsApi.request(
          "GET",
          `/api/v1/rooms/${room_id}/posts/${post_id}`,
        ),
      ),
  );

  server.registerTool(
    "upload_room_media",
    {
      description:
        "ローカルの動画・音声・画像ファイルを /api/v1/uploads（大容量時は分割アップロード）でアップロードし、create_room_post / update_room_post に渡す一時 path を返します。",
      annotations: { readOnlyHint: false },
      inputSchema: {
        file_path: z.string().min(1).describe("ローカルの動画・音声・画像ファイルの絶対パス"),
        type: z
          .enum(["AUDIO", "VIDEO", "IMAGE"])
          .optional()
          .describe("メディア種別（省略時は拡張子から自動判定）"),
      },
    },
    async ({ file_path, type }) =>
      result(await roomPostsApi.uploadMediaFile(file_path, type)),
  );

  server.registerTool(
    "upload_room_image",
    {
      description:
        "投稿本文に埋め込むインライン画像をアップロードし、<img src=...> に使える URL を返します（最大10MB）。",
      annotations: { readOnlyHint: false },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        file_path: z.string().min(1).describe("ローカル画像ファイルの絶対パス"),
      },
    },
    async ({ room_id, file_path }) =>
      result(await roomPostsApi.uploadInlineImage(room_id, file_path)),
  );

  server.registerTool(
    "create_room_post",
    {
      description:
        "rooomに新しい投稿（text / image / audio / video）を作成します。既定では status=draft、send_post_added_mail=false です。",
      annotations: { readOnlyHint: false },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        title: z.string().min(1).max(255).describe("投稿タイトル"),
        body: z.string().nullable().optional().describe("HTML本文"),
        post_type: postType.optional().describe("投稿種別（既定 text）"),
        status: postStatus.optional().describe("公開状態（既定 draft）"),
        plan_ids: z
          .array(positiveInt)
          .optional()
          .describe("閲覧を許可する room_plan ID の配列"),
        send_post_added_mail: z
          .boolean()
          .optional()
          .describe("公開時にメール/Push通知を送るか（既定 false）"),
        scheduled_at: z
          .string()
          .nullable()
          .optional()
          .describe("予約公開日時（ISO 8601、status=scheduled 時必須）"),
        room_book_id: positiveInt
          .nullable()
          .optional()
          .describe("同ルーム内のコレクションID"),
        episode_id: episodeUlid
          .nullable()
          .optional()
          .describe("同番組のエピソードULID"),
        free_preview_seconds: z
          .union([z.literal(0), z.literal(30), z.literal(60), z.literal(90)])
          .optional()
          .describe("有料音声/動画の無料プレビュー秒数（0, 30, 60, 90）"),
        media_upload_path: z
          .string()
          .nullable()
          .optional()
          .describe("upload_room_media で取得した path（image/audio/video用）"),
        cover_upload_path: z
          .string()
          .nullable()
          .optional()
          .describe("upload_room_media で取得したカバー画像用 IMAGE path"),
        should_normalize: z
          .boolean()
          .optional()
          .describe("音声・動画の音量正規化を行うか（既定 true）"),
      },
    },
    async ({ room_id, ...fields }) =>
      result(
        await roomPostsApi.request("POST", `/api/v1/rooms/${room_id}/posts`, {
          body: compactObject(fields),
        }),
      ),
  );

  server.registerTool(
    "update_room_post",
    {
      description:
        "既存のrooom投稿を部分更新します。省略した項目（plan_ids 等）は変更されません。expected_updated_at で楽観ロックできます。",
      annotations: { readOnlyHint: false },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        post_id: positiveInt.describe("対象の投稿ID"),
        title: z.string().min(1).max(255).optional().describe("更新後のタイトル"),
        body: z.string().nullable().optional().describe("更新後のHTML本文"),
        post_type: postType.optional().describe("更新後の投稿種別"),
        status: postStatus.optional().describe("更新後の公開状態"),
        plan_ids: z
          .array(positiveInt)
          .optional()
          .describe("閲覧許可する room_plan ID の配列（置換）"),
        send_post_added_mail: z.boolean().optional().describe("通知設定"),
        scheduled_at: z
          .string()
          .nullable()
          .optional()
          .describe("更新後の予約公開日時（ISO 8601）"),
        room_book_id: positiveInt
          .nullable()
          .optional()
          .describe("更新後のコレクションID（nullで解除）"),
        episode_id: episodeUlid
          .nullable()
          .optional()
          .describe("更新後のエピソードULID（nullで解除）"),
        free_preview_seconds: z
          .union([z.literal(0), z.literal(30), z.literal(60), z.literal(90)])
          .optional()
          .describe("更新後の無料プレビュー秒数（0, 30, 60, 90）"),
        media_upload_path: z
          .string()
          .nullable()
          .optional()
          .describe("差し替えるメディアの upload_room_media path"),
        cover_upload_path: z
          .string()
          .nullable()
          .optional()
          .describe("差し替えるカバー画像の upload_room_media path"),
        remove_media: z
          .boolean()
          .optional()
          .describe("true で添付メディアを削除"),
        remove_cover: z
          .boolean()
          .optional()
          .describe("true でカバー画像を削除"),
        should_normalize: z
          .boolean()
          .optional()
          .describe("差し替え時の音量正規化フラグ"),
        expected_updated_at: z
          .string()
          .nullable()
          .optional()
          .describe("get_room_post で取得した updated_at"),
      },
    },
    async ({ room_id, post_id, ...fields }) =>
      result(
        await roomPostsApi.request(
          "PATCH",
          `/api/v1/rooms/${room_id}/posts/${post_id}`,
          { body: compactObject(fields) },
        ),
      ),
  );

  server.registerTool(
    "delete_room_post",
    {
      description: "rooom投稿と添付メディアファイルを削除します。",
      annotations: { readOnlyHint: false, destructiveHint: true },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        post_id: positiveInt.describe("削除する投稿ID"),
      },
    },
    async ({ room_id, post_id }) =>
      result(
        await roomPostsApi.request(
          "DELETE",
          `/api/v1/rooms/${room_id}/posts/${post_id}`,
        ),
      ),
  );

  server.registerTool(
    "pin_room_post",
    {
      description: "指定した投稿をrooomのアバウト（固定記事）に設定します。",
      annotations: { readOnlyHint: false },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        post_id: positiveInt.describe("固定する投稿ID"),
      },
    },
    async ({ room_id, post_id }) =>
      result(
        await roomPostsApi.request(
          "PUT",
          `/api/v1/rooms/${room_id}/posts/${post_id}/pin`,
        ),
      ),
  );

  server.registerTool(
    "unpin_room_post",
    {
      description: "rooomのアバウト固定設定を解除します。",
      annotations: { readOnlyHint: false },
      inputSchema: {
        room_id: positiveInt.describe("対象のrooom ID"),
        post_id: positiveInt.describe("固定解除する投稿ID"),
      },
    },
    async ({ room_id, post_id }) =>
      result(
        await roomPostsApi.request(
          "DELETE",
          `/api/v1/rooms/${room_id}/posts/${post_id}/pin`,
        ),
      ),
  );
}
