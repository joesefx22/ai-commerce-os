export interface TelegramMessageLike {
  message_id?: number;
  chat?: { id?: number | string };
  text?: string;
  caption?: string;
  voice?: { file_id?: string };
  photo?: Array<{ file_id: string; width?: number; height?: number }>;
  video?: { file_id: string; mime_type?: string; file_name?: string };
  document?: { file_id: string; mime_type?: string; file_name?: string };
}

export interface TelegramCallbackQueryLike {
  id: string;
  data?: string;
  message?: { message_id?: number; chat?: { id?: number | string } };
}

export interface TelegramUpdateLike {
  message?: TelegramMessageLike;
  callback_query?: TelegramCallbackQueryLike;
}
