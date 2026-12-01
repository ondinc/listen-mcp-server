import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { API_TOKEN, GRAPHQL_URL } from "../config.js";

const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_ROOM_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_ROOM_MEDIA_BYTES = 20 * 1024 * 1024 * 1024;
const DEFAULT_MULTIPART_THRESHOLD_BYTES = 500 * 1024 * 1024;

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

const AUDIO_MIME_BY_EXTENSION: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".flac": "audio/flac",
};

const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

export type RoomMediaType = "AUDIO" | "VIDEO" | "IMAGE";

export type RoomApiResponse = {
  status: number;
  body: unknown;
};

export type RoomPostsApi = {
  request: (
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    apiPath: string,
    options?: {
      query?: Record<string, string | number | boolean | undefined>;
      body?: Record<string, unknown>;
    },
  ) => Promise<RoomApiResponse>;
  uploadInlineImage: (roomId: number, filePath: string) => Promise<RoomApiResponse>;
  uploadMediaFile: (
    filePath: string,
    explicitType?: RoomMediaType,
    options?: { multipartThresholdBytes?: number },
  ) => Promise<RoomApiResponse>;
};

function redactSecret(text: string): string {
  if (!API_TOKEN) {
    return text;
  }

  return text.split(API_TOKEN).join("[REDACTED]");
}

async function parseJsonResponse(response: Response): Promise<RoomApiResponse> {
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return {
      status: response.ok ? 502 : response.status,
      body: { message: "LISTEN returned an unexpected response." },
    };
  }

  return { status: response.status, body: await response.json() };
}

function resolveMediaDescriptor(
  filePath: string,
  explicitType?: RoomMediaType,
): {
  resolvedPath: string;
  fileName: string;
  mediaType: RoomMediaType;
  contentType: string;
} {
  const resolvedPath = path.resolve(filePath);
  const ext = path.extname(resolvedPath).toLowerCase();

  let detectedType: RoomMediaType | null = null;
  let contentType: string | null = null;

  if (Object.hasOwn(IMAGE_MIME_BY_EXTENSION, ext)) {
    detectedType = "IMAGE";
    contentType = IMAGE_MIME_BY_EXTENSION[ext];
  } else if (Object.hasOwn(AUDIO_MIME_BY_EXTENSION, ext)) {
    detectedType = "AUDIO";
    contentType = AUDIO_MIME_BY_EXTENSION[ext];
  } else if (Object.hasOwn(VIDEO_MIME_BY_EXTENSION, ext)) {
    detectedType = "VIDEO";
    contentType = VIDEO_MIME_BY_EXTENSION[ext];
  }

  if (!detectedType || !contentType) {
    throw new Error(`Unsupported media extension: ${ext || "(none)"}`);
  }

  const mediaType = explicitType ?? detectedType;
  if (mediaType !== detectedType) {
    throw new Error(
      `File extension ${ext} does not match requested type ${mediaType}.`,
    );
  }

  return {
    resolvedPath,
    fileName: path.basename(resolvedPath),
    mediaType,
    contentType,
  };
}

const request: RoomPostsApi["request"] = async (method, apiPath, options = {}) => {
  const url = new URL(apiPath, GRAPHQL_URL);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${API_TOKEN}`,
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  const response = await fetch(url, {
    method,
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });

  return parseJsonResponse(response);
};

const uploadInlineImage: RoomPostsApi["uploadInlineImage"] = async (
  roomId,
  filePath,
) => {
  const resolvedPath = path.resolve(filePath);
  const stat = await fsp.stat(resolvedPath);
  if (!stat.isFile()) {
    return { status: 422, body: { message: `Not a regular file: ${resolvedPath}` } };
  }
  if (stat.size > MAX_INLINE_IMAGE_BYTES) {
    return {
      status: 422,
      body: { message: `File exceeds 10MB upload limit: ${stat.size} bytes` },
    };
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const mime = IMAGE_MIME_BY_EXTENSION[ext];
  if (!mime) {
    return {
      status: 422,
      body: { message: `Unsupported image extension: ${ext || "(none)"}` },
    };
  }

  const bytes = await fsp.readFile(resolvedPath);
  const form = new FormData();
  form.append(
    "image",
    new Blob([bytes], { type: mime }),
    path.basename(resolvedPath),
  );

  const response = await fetch(new URL(`/api/v1/rooms/${roomId}/images`, GRAPHQL_URL), {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${API_TOKEN}`,
    },
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });

  return parseJsonResponse(response);
};

async function uploadPresignedSlice(
  uploadUrl: string,
  filePath: string,
  start: number,
  end: number,
  contentLength: number,
  contentType: string,
): Promise<string | null> {
  const stream = fs.createReadStream(filePath, { start, end });
  const init: RequestInit & { duplex: "half" } = {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(contentLength),
    },
    body: Readable.toWeb(stream) as unknown as BodyInit,
    duplex: "half",
    redirect: "error",
  };

  const response = await fetch(uploadUrl, init);
  if (!response.ok) {
    const detail = redactSecret(
      (await response.text().catch(() => "")).slice(0, 300) ||
        response.statusText,
    );
    throw new Error(`Presigned upload failed (HTTP ${response.status}): ${detail}`);
  }

  return response.headers.get("etag");
}

function unwrapData<T>(response: RoomApiResponse): T {
  const payload = response.body as { data?: T; message?: string } | null;
  if (response.status >= 400 || !payload || payload.data === undefined) {
    const message = payload?.message ?? `HTTP ${response.status}`;
    throw Object.assign(new Error(redactSecret(message)), {
      httpStatus: response.status,
      httpBody: response.body,
    });
  }

  return payload.data;
}

const uploadMediaFile: RoomPostsApi["uploadMediaFile"] = async (
  filePath,
  explicitType,
  options = {},
) => {
  let descriptor;
  try {
    descriptor = resolveMediaDescriptor(filePath, explicitType);
  } catch (error) {
    return {
      status: 422,
      body: { message: error instanceof Error ? error.message : String(error) },
    };
  }

  const { resolvedPath, fileName, mediaType, contentType } = descriptor;
  const stat = await fsp.stat(resolvedPath);
  if (!stat.isFile()) {
    return { status: 422, body: { message: `Not a regular file: ${resolvedPath}` } };
  }
  if (stat.size < 1) {
    return { status: 422, body: { message: `File is empty: ${resolvedPath}` } };
  }

  const maxBytes =
    mediaType === "IMAGE" ? MAX_ROOM_IMAGE_BYTES : MAX_ROOM_MEDIA_BYTES;
  if (stat.size > maxBytes) {
    return {
      status: 422,
      body: {
        message: `File exceeds ${mediaType} upload limit: ${stat.size} bytes`,
      },
    };
  }

  const threshold =
    options.multipartThresholdBytes ?? DEFAULT_MULTIPART_THRESHOLD_BYTES;

  if (stat.size < threshold) {
    const initRes = await request("POST", "/api/v1/uploads", {
      body: {
        file_name: fileName,
        type: mediaType,
        content_type: contentType,
      },
    });
    if (initRes.status >= 400) {
      return initRes;
    }

    const initiated = unwrapData<{
      upload_url: string;
      path: string;
      public_url?: string;
    }>(initRes);

    try {
      await uploadPresignedSlice(
        initiated.upload_url,
        resolvedPath,
        0,
        stat.size - 1,
        stat.size,
        contentType,
      );
    } catch (error) {
      return {
        status: 502,
        body: { message: error instanceof Error ? error.message : String(error) },
      };
    }

    return {
      status: 200,
      body: {
        data: {
          path: initiated.path,
          public_url: initiated.public_url ?? null,
          type: mediaType,
          file_name: fileName,
          file_size: stat.size,
          multipart: false,
        },
      },
    };
  }

  const startRes = await request("POST", "/api/v1/uploads/multipart", {
    body: {
      file_name: fileName,
      type: mediaType,
      content_type: contentType,
      file_size: stat.size,
    },
  });
  if (startRes.status >= 400) {
    return startRes;
  }

  const started = unwrapData<{
    upload_id: string;
    path: string;
    public_url?: string;
    part_size: number;
    part_count: number;
  }>(startRes);

  const completedParts: { part_number: number; etag: string }[] = [];

  try {
    for (let startPart = 1; startPart <= started.part_count; startPart += 100) {
      const endPart = Math.min(started.part_count, startPart + 99);
      const partNumbers: number[] = [];
      for (let n = startPart; n <= endPart; n += 1) {
        partNumbers.push(n);
      }

      const partsRes = await request("POST", "/api/v1/uploads/multipart/parts", {
        body: {
          path: started.path,
          upload_id: started.upload_id,
          part_numbers: partNumbers,
        },
      });
      const partUrls = unwrapData<
        { part_number: number; upload_url: string; content_length: number }[]
      >(partsRes);

      for (const part of partUrls) {
        const byteStart = (part.part_number - 1) * started.part_size;
        const byteLength = Number(part.content_length);
        const byteEnd = byteStart + byteLength - 1;
        const etag = await uploadPresignedSlice(
          part.upload_url,
          resolvedPath,
          byteStart,
          byteEnd,
          byteLength,
          contentType,
        );
        if (!etag) {
          throw new Error(
            `Missing ETag header for multipart part ${part.part_number}.`,
          );
        }
        completedParts.push({ part_number: part.part_number, etag });
      }
    }

    const completeRes = await request(
      "POST",
      "/api/v1/uploads/multipart/complete",
      {
        body: {
          path: started.path,
          upload_id: started.upload_id,
          parts: completedParts,
        },
      },
    );
    if (completeRes.status >= 400) {
      return completeRes;
    }

    const completed = unwrapData<{ path: string; public_url?: string }>(
      completeRes,
    );

    return {
      status: 200,
      body: {
        data: {
          path: completed.path,
          public_url: completed.public_url ?? started.public_url ?? null,
          type: mediaType,
          file_name: fileName,
          file_size: stat.size,
          multipart: true,
        },
      },
    };
  } catch (error) {
    await request("DELETE", "/api/v1/uploads/multipart", {
      body: { path: started.path, upload_id: started.upload_id },
    }).catch(() => {});

    const err = error as { httpStatus?: number; httpBody?: unknown };
    if (err.httpStatus && err.httpBody !== undefined) {
      return { status: err.httpStatus, body: err.httpBody };
    }

    return {
      status: 502,
      body: { message: error instanceof Error ? error.message : String(error) },
    };
  }
};

export const roomPostsApi: RoomPostsApi = {
  request,
  uploadInlineImage,
  uploadMediaFile,
};
