export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  mode: 'cookie' | 'bearer';
  getAccessToken?: () => string | null | Promise<string | null>;
  getCsrfToken?: () => string | null;
  onRefreshToken?: () => Promise<boolean>;
  onUnauthorized?: () => void;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export class TutorPulseApiClient {
  private readonly config: ApiClientConfig;
  private refreshPromise: Promise<boolean> | null = null;

  constructor(config: ApiClientConfig) {
    this.config = config;
  }

  async request<T>(
    path: string,
    options: RequestInit & { idempotent?: boolean; skipRefresh?: boolean } = {},
  ): Promise<T> {
    const { idempotent, skipRefresh, ...fetchOptions } = options;
    const headers = new Headers(fetchOptions.headers);

    if (
      fetchOptions.body &&
      !(fetchOptions.body instanceof FormData) &&
      !headers.has('Content-Type')
    ) {
      headers.set('Content-Type', 'application/json');
    }

    if (idempotent && !headers.has('Idempotency-Key')) {
      headers.set('Idempotency-Key', generateIdempotencyKey());
    }

    if (this.config.mode === 'bearer' && this.config.getAccessToken) {
      const token = await this.config.getAccessToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const method = (fetchOptions.method ?? 'GET').toUpperCase();
    if (
      this.config.mode === 'cookie' &&
      !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
      this.config.getCsrfToken
    ) {
      const csrf = this.config.getCsrfToken();
      if (csrf) {
        headers.set('x-csrf-token', csrf);
      }
    }

    const url = `${this.config.baseUrl.replace(/\/$/, '')}${path}`;
    const response = await fetch(url, {
      ...fetchOptions,
      headers,
      credentials: this.config.mode === 'cookie' ? 'include' : 'omit',
    });

    if (response.status === 401 && !skipRefresh && this.config.onRefreshToken) {
      if (!this.refreshPromise) {
        this.refreshPromise = this.config.onRefreshToken().finally(() => {
          this.refreshPromise = null;
        });
      }
      const refreshed = await this.refreshPromise;
      if (refreshed) {
        return this.request<T>(path, { ...options, skipRefresh: true });
      }
      this.config.onUnauthorized?.();
    }

    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? await response.json().catch(() => ({}))
      : await response.text().catch(() => '');

    if (!response.ok) {
      const errObj = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<
        string,
        unknown
      >;
      throw new ApiError(
        response.status,
        String(errObj.code ?? 'API_ERROR'),
        String(errObj.message ?? `Request failed (${response.status})`),
        errObj.details,
      );
    }

    return payload as T;
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  post<T>(path: string, body?: unknown, opts?: { idempotent?: boolean }): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
      idempotent: opts?.idempotent,
    });
  }

  patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }
}
