import crypto from "node:crypto";

export type CloudinaryResourceType = "image" | "video" | "auto";

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  resourceType: "image" | "video";
  bytes: number;
  width?: number;
  height?: number;
  duration?: number;
}

export function getCloudinaryConfig(): CloudinaryConfig {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || "").trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Missing CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, or CLOUDINARY_API_SECRET");
  }
  return { cloudName, apiKey, apiSecret };
}

export function signCloudinaryParams(
  params: Record<string, string | number | undefined>,
  apiSecret: string
): string {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");

  return crypto.createHash("sha1").update(`${sorted}${apiSecret}`).digest("hex");
}

export async function uploadToCloudinary(input: {
  file: Buffer | string;
  folder: string;
  resourceType?: CloudinaryResourceType;
  publicId?: string;
  filename?: string;
}): Promise<CloudinaryUploadResult> {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const resourceType = input.resourceType || "auto";
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign: Record<string, string | number | undefined> = {
    folder: input.folder,
    public_id: input.publicId,
    timestamp,
  };
  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  const form = new FormData();
  if (typeof input.file === "string") {
    form.append("file", input.file);
  } else {
    form.append("file", new Blob([new Uint8Array(input.file)]), input.filename || "media.bin");
  }
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("folder", input.folder);
  if (input.publicId) form.append("public_id", input.publicId);
  form.append("signature", signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`;
  const res = await fetch(endpoint, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60000),
  });

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    const errMsg = (data.error as { message?: string } | undefined)?.message || res.statusText;
    throw new Error(`Cloudinary upload failed (${res.status}): ${errMsg}`);
  }

  return {
    url: String(data.secure_url || data.url || ""),
    publicId: String(data.public_id || ""),
    resourceType: data.resource_type === "video" ? "video" : "image",
    bytes: Number(data.bytes) || 0,
    width: typeof data.width === "number" ? data.width : undefined,
    height: typeof data.height === "number" ? data.height : undefined,
    duration: typeof data.duration === "number" ? data.duration : undefined,
  };
}

export async function deleteFromCloudinary(
  publicId: string,
  resourceType: "image" | "video" = "image"
): Promise<boolean> {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ public_id: publicId, timestamp }, apiSecret);

  const form = new FormData();
  form.append("public_id", publicId);
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/destroy`;
  const res = await fetch(endpoint, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) return false;
  const data = (await res.json()) as { result?: string };
  return data.result === "ok" || data.result === "not found";
}