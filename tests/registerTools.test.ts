import { describe, expect, it, vi } from "vitest";
import type { ToolRegistrationServer } from "../src/tools/toolTypes.js";
import { registerTools } from "../src/tools/registerTools.js";

describe("src/tools/registerTools.ts", () => {
  it("registers the expected tool names", () => {
    const registerToolMock = vi.fn();
    const mockServer: ToolRegistrationServer = {
      registerTool: registerToolMock,
    };
    const mockDeps = {
      fetchGraphQL: vi.fn(),
      fetchTranscriptSegments: vi.fn(),
      roomPostsApi: {
        request: vi.fn(),
        uploadInlineImage: vi.fn(),
        uploadMediaFile: vi.fn(),
      },
      makeToolLogger: vi.fn(),
    };

    expect(() => registerTools(mockServer, mockDeps)).not.toThrow();

    const toolNames = registerToolMock.mock.calls.map((call) => call[0]);
    expect(toolNames).toHaveLength(24);
    expect(toolNames).toEqual([
      "get_my_podcasts",
      "get_me",
      "get_following_podcasts",
      "get_playback_history",
      "get_my_episode_reviews",
      "get_podcast_episodes",
      "get_podcast",
      "get_episode_transcript",
      "get_episode",
      "get_episode_transcript_segments",
      "update_episode_transcript_segments",
      "search_podcasts",
      "search_users",
      "list_rooms",
      "get_room",
      "list_room_posts",
      "get_room_post",
      "upload_room_media",
      "upload_room_image",
      "create_room_post",
      "update_room_post",
      "delete_room_post",
      "pin_room_post",
      "unpin_room_post",
    ]);
  });
});
