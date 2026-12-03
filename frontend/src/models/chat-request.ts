import "server-only";

import { model, models, type Model, Schema } from "mongoose";

/**
 * Chat rate limiting: one document per question per limit key (see lib/chat-limit.ts). Keys have
 * different windows (10 minutes, 1 day), so each document carries its own expiry date and the
 * TTL index deletes it then (expires: 0 = "at expireAt"), instead of one fixed age for all.
 */
const chatRequestSchema = new Schema({
  key: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  expireAt: { type: Date, required: true, expires: 0 },
});
// Counting is "this key, newer than the window start": one index serves it.
chatRequestSchema.index({ key: 1, createdAt: 1 });

type ChatRequestFields = { key: string; createdAt: Date; expireAt: Date };

export const ChatRequest: Model<ChatRequestFields> =
  (models.ChatRequest as Model<ChatRequestFields> | undefined) ??
  model<ChatRequestFields>("ChatRequest", chatRequestSchema);
