export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const notFound = (msg = 'Not found') => new HttpError(404, msg);
export const badRequest = (msg, details) => new HttpError(400, msg, details ? { details } : {});
export const conflict = (msg, extra) => new HttpError(409, msg, extra);
export const forbidden = (msg = 'Forbidden') => new HttpError(403, msg);
