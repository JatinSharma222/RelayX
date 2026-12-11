// An error that carries the HTTP status the error middleware should respond with.
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** The input field that's wrong, if it's one, so forms can show the message there. */
    public readonly field?: string
  ) {
    super(message);
    this.name = "HttpError";
  }
}
