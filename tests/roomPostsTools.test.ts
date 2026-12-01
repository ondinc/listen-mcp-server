import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { roomPostsApi } from "../src/tools/roomPostsApi.js";
import { registerRoomPostsTools } from "../src/tools/roomPostsTools.js";

vi.mock("../src/config.js", () => ({
  API_TOKEN: "test-room-token",
  GRAPHQL_URL: "https://listen.example/graphql",
}));

describe("rooom post management tools", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("routes room CRUD, pin/unpin, delete, and inline image upload through the REST API", async () => {
    const server = new McpServer({ name: "test-server", version: "1" });
    registerRoomPostsTools(server, { roomPostsApi });
    const client = new Client({ name: "test-client", version: "1" });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: [{ id: 2, title: "Room" }] }))
      .mockResolvedValueOnce(Response.json({ data: { id: 2, pinned_post_id: 10 } }))
      .mockResolvedValueOnce(
        Response.json({ data: [{ id: 10 }], meta: { has_more: false } }),
      )
      .mockResolvedValueOnce(Response.json({ data: { id: 10, body: "<p>hi</p>" } }))
      .mockResolvedValueOnce(
        Response.json({ data: { url: "https://rooom.example/img.avif" } }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json({ data: { id: 11 } }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ message: "Conflict" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ data: { id: 11, is_pinned: true } }))
      .mockResolvedValueOnce(Response.json({ data: { id: 11, is_pinned: false } }))
      .mockResolvedValueOnce(Response.json({ data: { id: 11, deleted: true } }));

    vi.stubGlobal("fetch", fetchMock);

    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "listen-mcp-room-"));
    const imgPath = path.join(tmpDir, "chart.png");
    await fsp.writeFile(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    try {
      const rooms = await client.callTool({ name: "list_rooms", arguments: {} });
      expect(rooms.isError).toBe(false);
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        new URL("https://listen.example/api/v1/rooms"),
        expect.objectContaining({
          method: "GET",
          headers: expect.objectContaining({
            Authorization: "Bearer test-room-token",
          }),
        }),
      );

      const room = await client.callTool({
        name: "get_room",
        arguments: { room_id: 2 },
      });
      expect(room.isError).toBe(false);

      const posts = await client.callTool({
        name: "list_room_posts",
        arguments: { room_id: 2, status: "published", post_type: "video", limit: 10 },
      });
      expect(posts.isError).toBe(false);
      expect(fetchMock).toHaveBeenNthCalledWith(
        3,
        new URL(
          "https://listen.example/api/v1/rooms/2/posts?status=published&post_type=video&limit=10",
        ),
        expect.objectContaining({ method: "GET" }),
      );

      const post = await client.callTool({
        name: "get_room_post",
        arguments: { room_id: 2, post_id: 10 },
      });
      expect(post.isError).toBe(false);

      const inlineImg = await client.callTool({
        name: "upload_room_image",
        arguments: { room_id: 2, file_path: imgPath },
      });
      expect(inlineImg.isError).toBe(false);

      const created = await client.callTool({
        name: "create_room_post",
        arguments: {
          room_id: 2,
          title: "Video Post",
          post_type: "video",
          free_preview_seconds: 30,
          media_upload_path: "graphql-tmp/video.mp4",
        },
      });
      expect(created.isError).toBe(false);
      expect(fetchMock).toHaveBeenNthCalledWith(
        6,
        new URL("https://listen.example/api/v1/rooms/2/posts"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            title: "Video Post",
            post_type: "video",
            free_preview_seconds: 30,
            media_upload_path: "graphql-tmp/video.mp4",
          }),
        }),
      );

      const conflict = await client.callTool({
        name: "update_room_post",
        arguments: {
          room_id: 2,
          post_id: 11,
          title: "Stale",
          expected_updated_at: "2026-01-01T00:00:00Z",
        },
      });
      expect(conflict.isError).toBe(true);

      const pinned = await client.callTool({
        name: "pin_room_post",
        arguments: { room_id: 2, post_id: 11 },
      });
      expect(pinned.isError).toBe(false);
      expect(fetchMock).toHaveBeenNthCalledWith(
        8,
        new URL("https://listen.example/api/v1/rooms/2/posts/11/pin"),
        expect.objectContaining({ method: "PUT" }),
      );

      const unpinned = await client.callTool({
        name: "unpin_room_post",
        arguments: { room_id: 2, post_id: 11 },
      });
      expect(unpinned.isError).toBe(false);
      expect(fetchMock).toHaveBeenNthCalledWith(
        9,
        new URL("https://listen.example/api/v1/rooms/2/posts/11/pin"),
        expect.objectContaining({ method: "DELETE" }),
      );

      const deleted = await client.callTool({
        name: "delete_room_post",
        arguments: { room_id: 2, post_id: 11 },
      });
      expect(deleted.isError).toBe(false);
      expect(fetchMock).toHaveBeenNthCalledWith(
        10,
        new URL("https://listen.example/api/v1/rooms/2/posts/11"),
        expect.objectContaining({ method: "DELETE" }),
      );
    } finally {
      await client.close();
      await server.close();
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("uploads room media via single PUT without sending Authorization header to presigned URL", async () => {
    const server = new McpServer({ name: "test-server", version: "1" });
    registerRoomPostsTools(server, { roomPostsApi });
    const client = new Client({ name: "test-client", version: "1" });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            upload_url: "https://s3.example/presigned-put",
            path: "graphql-tmp/clip.mp4",
            public_url: "https://cdn.example/clip.mp4",
          },
        }),
      )
      .mockResolvedValueOnce(new Response("", { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "listen-mcp-single-"));
    const videoPath = path.join(tmpDir, "clip.mp4");
    await fsp.writeFile(videoPath, Buffer.from("mp4-bytes"));

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    try {
      const res = await client.callTool({
        name: "upload_room_media",
        arguments: { file_path: videoPath },
      });
      expect(res.isError).toBe(false);
      const parsed = JSON.parse((res.content[0] as { text: string }).text);
      expect(parsed.body.data).toEqual({
        path: "graphql-tmp/clip.mp4",
        public_url: "https://cdn.example/clip.mp4",
        type: "VIDEO",
        file_name: "clip.mp4",
        file_size: 9,
        multipart: false,
      });

      const presignedCall = fetchMock.mock.calls[1];
      expect(presignedCall[0]).toBe("https://s3.example/presigned-put");
      expect(presignedCall[1].headers).not.toHaveProperty("Authorization");
    } finally {
      await client.close();
      await server.close();
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("supports multipart media upload and aborts on failure", async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "listen-mcp-mp-"));
    const audioPath = path.join(tmpDir, "episode.mp3");
    await fsp.writeFile(audioPath, Buffer.from("0123456789abcde"));

    const fetchSuccess = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            upload_id: "mp-1",
            path: "graphql-tmp/multipart/1/ep.mp3",
            public_url: "https://cdn.example/ep.mp3",
            part_size: 10,
            part_count: 2,
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              part_number: 1,
              upload_url: "https://s3.example/part-1",
              content_length: 10,
            },
            {
              part_number: 2,
              upload_url: "https://s3.example/part-2",
              content_length: 5,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        new Response("", { status: 200, headers: { ETag: '"e1"' } }),
      )
      .mockResolvedValueOnce(
        new Response("", { status: 200, headers: { ETag: '"e2"' } }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: {
            path: "graphql-tmp/multipart/1/ep.mp3",
            public_url: "https://cdn.example/ep.mp3",
          },
        }),
      );

    vi.stubGlobal("fetch", fetchSuccess);

    try {
      const okRes = await roomPostsApi.uploadMediaFile(audioPath, undefined, {
        multipartThresholdBytes: 10,
      });
      expect(okRes.status).toBe(200);
      expect((okRes.body as { data: { multipart: boolean } }).data.multipart).toBe(
        true,
      );

      const fetchFail = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            data: {
              upload_id: "mp-2",
              path: "graphql-tmp/multipart/1/ep.mp3",
              part_size: 10,
              part_count: 2,
            },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            data: [
              {
                part_number: 1,
                upload_url: "https://s3.example/part-1",
                content_length: 10,
              },
            ],
          }),
        )
        .mockResolvedValueOnce(new Response("S3 Error", { status: 500 }))
        .mockResolvedValueOnce(Response.json({ data: { cancelled: true } }));

      vi.stubGlobal("fetch", fetchFail);
      const failRes = await roomPostsApi.uploadMediaFile(audioPath, "AUDIO", {
        multipartThresholdBytes: 10,
      });
      expect(failRes.status).toBe(502);
      expect(fetchFail).toHaveBeenNthCalledWith(
        4,
        new URL("https://listen.example/api/v1/uploads/multipart"),
        expect.objectContaining({ method: "DELETE" }),
      );
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
