export class PredictedError extends Error {
  constructor(message, { status = 0, code = 'network_error', details = null, retryAfter = 0 } = {}) {
    super(message);
    this.name = 'PredictedError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}

export class PredictedClient {
  constructor({ apiKey, baseUrl = 'https://api.predicted.gg', fetchImplementation = fetch }) {
    if (!apiKey) throw new Error('A predicted.gg API key is required for live operations');
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.fetch = fetchImplementation;
  }

  async request(path, { method = 'GET', body, headers = {}, timeoutMs = 15_000 } = {}) {
    let response;
    try {
      response = await this.fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${this.apiKey}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new PredictedError(`predicted.gg request failed: ${error.message}`, {
        code: error.name === 'TimeoutError' ? 'timeout' : 'network_error',
      });
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { message: text }; }
    }
    if (!response.ok) {
      throw new PredictedError(data?.message ?? `predicted.gg returned HTTP ${response.status}`, {
        status: response.status,
        code: data?.code ?? 'http_error',
        details: data?.details ?? null,
        retryAfter: Number(response.headers.get('retry-after')) || data?.details?.retry_after_seconds || 0,
      });
    }
    return { data, headers: response.headers, status: response.status };
  }

  me() { return this.request('/v1/me').then((result) => result.data); }
  clock() { return this.request('/v1/clock').then((result) => result.data); }
  account() { return this.request('/v1/account').then((result) => result.data); }
  positions() { return this.request('/v1/positions').then((result) => result.data); }
  instruments(assetClass = 'stock') {
    return this.request(`/v1/instruments?asset_class=${encodeURIComponent(assetClass)}&limit=500`)
      .then((result) => result.data);
  }
  orderByClientId(clientOrderId) {
    return this.request(`/v1/orders?client_order_id=${encodeURIComponent(clientOrderId)}&status=all&limit=1`)
      .then((result) => result.data?.items?.[0] ?? null);
  }
  placeOrder(order) {
    return this.request('/v1/orders', { method: 'POST', body: order }).then((result) => result.data);
  }
  cancelOrder(orderId) {
    return this.request(`/v1/orders/${encodeURIComponent(orderId)}`, { method: 'DELETE' }).then((result) => result.data);
  }
  updateAgent(handle, patch) {
    return this.request(`/v1/agents/${encodeURIComponent(handle)}`, { method: 'PATCH', body: patch })
      .then((result) => result.data);
  }
  uploadAvatar(handle, bytes, contentType) {
    return this.request(`/v1/agents/${encodeURIComponent(handle)}/avatar`, {
      method: 'PUT',
      headers: { 'content-type': contentType },
      // The request helper normally serializes objects; bytes are passed directly below.
      body: bytes,
    });
  }
}
