import type { ApiErrorBody, ApiErrorCode } from "@yeetster/shared";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, details: this.details } };
  }
}

export const notLoggedIn = () =>
  new ApiError(401, "NOT_LOGGED_IN", "Connect your Spotify account first.");

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
