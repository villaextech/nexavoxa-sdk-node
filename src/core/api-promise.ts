/** What one request produced: the parsed body and the raw HTTP response. */
export interface APIResult<T> {
  data: T;
  response: Response;
}

/** `data` with the HTTP response it came in, from {@link APIPromise.withResponse}. */
export interface WithResponse<T> {
  data: T;
  response: Response;
  /** The `X-Request-Id` of the response. Quote it to support. */
  requestId: string | null;
}

/**
 * A Promise for a parsed response body, which can also give you the HTTP response.
 *
 * ```ts
 * const agent = await client.agents.get(42);
 * const { data, response, requestId } = await client.agents.get(42).withResponse();
 * ```
 */
export class APIPromise<T> extends Promise<T> {
  readonly #result: Promise<APIResult<T>>;
  #data: Promise<T> | undefined;

  // Derived promises (`then`, `catch`, `finally`) are plain Promises.
  static override get [Symbol.species](): PromiseConstructor {
    return Promise;
  }

  constructor(result: Promise<APIResult<T>>) {
    super((resolve) => {
      // This Promise itself is never observed: `then` reads `#result` instead.
      resolve(null as T);
    });
    this.#result = result;
  }

  /** The parsed body, the HTTP response and the request id. */
  async withResponse(): Promise<WithResponse<T>> {
    const { data, response } = await this.#result;
    return { data, response, requestId: response.headers.get("x-request-id") };
  }

  #parse(): Promise<T> {
    this.#data ??= this.#result.then((r) => r.data);
    return this.#data;
  }

  override then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.#parse().then(onfulfilled, onrejected);
  }

  override catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<T | TResult> {
    return this.#parse().catch(onrejected);
  }

  override finally(onfinally?: (() => void) | null): Promise<T> {
    return this.#parse().finally(onfinally);
  }
}
