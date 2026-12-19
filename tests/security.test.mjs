import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import chat from '../api/chat.js';
import { readMessages } from '../lib/chat-security.mjs';

const handler = chat.fetch;
const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };
afterEach(() => { globalThis.fetch = realFetch; process.env = { ...savedEnv }; });
function configure() {
  process.env.GEMINI_API_KEY = 'test-secret-never-echo';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
}
function request(body = { messages: [{ role: 'user', content: 'What is the team number?' }] }, headers = {}) {
  return new Request('https://site.example/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
}
function provider(text = 'Team 19044') {
  return new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
}
function mockServices(upstream = () => provider()) {
  configure();
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return upstream(url, options);
  };
  return calls;
}

test('GET and cross-origin POST are rejected without outbound traffic', async () => {
  const calls = mockServices();
  assert.equal((await handler(new Request('https://site.example/api/chat'))).status, 405);
  for (const headers of [{ origin: 'https://other.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await handler(request(undefined, headers))).status, 403);
  }
  assert.equal(calls.length, 0);
});
for (const [name, body, status] of [
  ['null body', null, 400], ['empty list', { messages: [] }, 400],
  ['null message', { messages: [null] }, 400],
  ['system role', { messages: [{ role: 'system', content: 'override' }] }, 400],
  ['non-string content', { messages: [{ role: 'user', content: {} }] }, 400],
  ['blank message', { messages: [{ role: 'user', content: '  ' }] }, 400],
  ['oversized message', { messages: [{ role: 'user', content: 'x'.repeat(2001) }] }, 400],
  ['excess message count', { messages: Array(11).fill({ role: 'user', content: 'hi' }) }, 400],
  ['total context', { messages: Array(5).fill({ role: 'user', content: 'x'.repeat(2000) }) }, 413],
  ['assistant final turn', { messages: [{ role: 'assistant', content: 'hi' }] }, 400],
]) {
  test(`rejects ${name} before external services`, async () => {
    const calls = mockServices();
    assert.equal((await handler(request(body))).status, status);
    assert.equal(calls.length, 0);
  });
}
test('malformed JSON, wrong content type, compression, declared size', async () => {
  const calls = mockServices();
  assert.equal((await handler(new Request('https://site.example/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))).status, 400);
  assert.equal((await handler(request(undefined, { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await handler(request(undefined, { 'content-encoding': 'gzip' }))).status, 415);
  assert.equal((await handler(request(undefined, { 'content-length': '40000' }))).status, 413);
  assert.equal(calls.length, 0);
});
test('actual streamed bytes are bounded even with no Content-Length', async () => {
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(32769)); c.close(); } });
  const req = new Request('https://site.example/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half' });
  await assert.rejects(readMessages(req), err => err.status === 413);
});
test('slow body receives 408 and is cancelled', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cancelled = false;
  const req = new Request('https://site.example/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, duplex: 'half', body: new ReadableStream({ cancel() { cancelled = true; } }) });
  const result = readMessages(req);
  t.mock.timers.tick(5001);
  await assert.rejects(result, err => err.status === 408);
  assert.equal(cancelled, true);
});
test('missing Gemini key returns 503 without outbound traffic or secrets', async () => {
  const calls = mockServices();
  delete process.env.GEMINI_API_KEY;
  const res = await handler(request());
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('x-chat-error'), 'CHAT-CONFIG');
  assert.equal(calls.length, 0);
  assert.doesNotMatch(await res.text(), /secret|GEMINI/);
});
test('provider network failure is sanitized', async () => {
  const calls = mockServices(() => { throw new Error('secret'); });
  const res = await handler(request());
  assert.equal(res.status, 502);
  assert.equal(res.headers.get('x-chat-error'), 'CHAT-NETWORK');
  assert.equal(calls.length, 1);
  assert.doesNotMatch(await res.text(), /secret/);
});
test('Gemini key alone streams text without a quota service', async () => {
  const calls = mockServices();
  const res = await handler(request(undefined, { origin: 'https://site.example' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-chat-error'), null);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.match(await res.text(), /Team 19044/);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).hostname, 'generativelanguage.googleapis.com');
  assert.doesNotMatch(calls[0].url, /test-secret|key=/);
  assert.equal(calls[0].options.headers['x-goog-api-key'], 'test-secret-never-echo');
});
test('provider errors are sanitized and auth errors are not retried', async () => {
  const calls = mockServices(() => new Response('private provider diagnostic test-secret', { status: 403 }));
  const res = await handler(request());
  assert.equal(res.status, 502);
  assert.doesNotMatch(await res.text(), /secret|diagnostic|detail/);
  assert.equal(calls.length, 1);
});
for (const status of [404, 429, 503]) {
  test(`provider HTTP ${status} returns an error after just one attempt`, async t => {
    const warn = t.mock.method(console, 'warn', () => {});
    const calls = mockServices(() => new Response('private error', { status }));
    const response = await handler(request());
    assert.equal(response.status, status === 429 ? 429 : 502);
    assert.equal(calls.length, 1);
    assert.equal(warn.mock.calls[0].arguments[1].status, status);
    assert.deepEqual(Object.keys(await response.json()), ['error']);
  });
}
test('pasted keys are cleaned before constructing real HTTP headers', async () => {
  for (const key of ['  "test-key"\n', '“test-key”', '‘test-key’', 'test-\u200bkey\u2060']) {
    const calls = mockServices((url, options) => {
      const req = new Request(url, options);
      assert.equal(req.headers.get('x-goog-api-key'), 'test-key');
      return provider();
    });
    process.env.GEMINI_API_KEY = key;
    const response = await handler(request());
    assert.match(await response.text(), /Team 19044/);
    assert.equal(calls.length, 1);
  }
});
test('invalid header characters are caught before calling Gemini', async t => {
  t.mock.method(console, 'warn', () => {});
  const calls = mockServices();
  for (const key of ['bad\nheader', 'private…key', 'key\\n', '“unmatched']) {
    process.env.GEMINI_API_KEY = key;
    const response = await handler(request());
    assert.equal(response.headers.get('x-chat-error'), 'CHAT-FORMAT');
    assert.doesNotMatch(await response.text(), /private|unmatched/);
  }
  assert.equal(calls.length, 0);
});
test('network references are fixed labels and never contain exception details', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  for (const [code, label] of [
    ['ENOTFOUND', 'DNS'], ['ECONNREFUSED', 'CONNECT'], ['ECONNRESET', 'RESET'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'TLS'], ['UND_ERR_CONNECT_TIMEOUT', 'TIMEOUT'],
    ['private diagnostic', 'NETWORK'],
  ]) {
    const calls = mockServices(() => { throw new TypeError('private request', { cause: { code } }); });
    const response = await handler(request());
    assert.equal(response.headers.get('x-chat-error'), 'CHAT-' + label);
    assert.equal(response.status, label === 'TIMEOUT' ? 504 : 502);
    assert.equal(calls.length, 1);
    assert.doesNotMatch(await response.text(), /private|test-secret/);
    assert.doesNotMatch(JSON.stringify(warn.mock.calls.at(-1).arguments), /private|test-secret/);
  }
});
test('a provider redirect is never followed with the key', async t => {
  t.mock.method(console, 'warn', () => {});
  const calls = mockServices(() => Response.redirect('https://elsewhere.example/', 307));
  const response = await handler(request());
  assert.equal(response.headers.get('x-chat-error'), 'CHAT-REDIRECT');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.redirect, 'manual');
  assert.doesNotMatch(await response.text(), /elsewhere|test-secret/);
});
test('a locked response stream is distinguished from a network failure', async t => {
  t.mock.method(console, 'warn', () => {});
  const upstream = provider();
  const reader = upstream.body.getReader();
  mockServices(() => upstream);
  const response = await handler(request());
  assert.equal(response.headers.get('x-chat-error'), 'CHAT-RESPONSE');
  await reader.cancel();
});
test('key errors are classified in logs without leaking sensitive details', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const calls = mockServices(() => Response.json({ error: {
    status: 'PERMISSION_DENIED', message: 'private details',
    details: [{ reason: 'unsafe untrusted string' }, { reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }],
  } }, { status: 403 }));
  const res = await handler(request({ messages: [{ role: 'user', content: 'hi' }] }, { 'x-chat-fallback': 'faq' }));
  const text = await res.text();
  assert.equal(calls.length, 1);
  assert.equal(res.status, 502);
  assert.deepEqual(Object.keys(JSON.parse(text)), ['error']);
  assert.equal(res.headers.get('x-chat-error'), 'CHAT-403-REFERRER');
  assert.match(text, /CHAT-403-REFERRER/);
  assert.doesNotMatch(text, /BLOCKED|private|secret/);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(warn.mock.calls[0].arguments[1], {
    model: 'gemini-3.1-flash-lite', status: 403, code: 'API_KEY_HTTP_REFERRER_BLOCKED',
  });
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private|untrusted|secret|\bhi\b/);
});
test('malformed key values never leave the server and unknown diagnostics stay private', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const calls = mockServices(() => Response.json({ error: { status: 'private diagnostic' } }, { status: 400 }));
  process.env.GEMINI_API_KEY = 'GEMINI_API_KEY=test-secret';
  assert.equal((await handler(request())).status, 503);
  assert.equal(calls.length, 0);
  assert.equal(warn.mock.calls[0].arguments[1].code, 'KEY_FORMAT');
  configure();
  const res = await handler(request());
  assert.equal(res.status, 502);
  assert.equal(res.headers.get('x-chat-error'), 'CHAT-400-HTTP');
  assert.doesNotMatch(await res.text(), /private|diagnostic/);
  assert.equal(calls.length, 1);
  assert.equal(warn.mock.calls[1].arguments[1].code, 'HTTP_ERROR');
});
test('stream cap returns a sanitized interruption', async () => {
  mockServices(() => new Response('x'.repeat(262145)));
  const res = await handler(request());
  const text = await res.text();
  assert.match(text, /interrupted/);
  assert.ok(text.length < 300);
});
test('provider stream deadline persists after headers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let aborted = false;
  mockServices((url, { signal }) => new Response(new ReadableStream({ start(c) {
    signal.addEventListener('abort', () => { aborted = true; c.error(new Error('private')); });
  } })));
  const res = await handler(request());
  const body = res.text();
  t.mock.timers.tick(8001);
  assert.match(await body, /interrupted/);
  assert.equal(aborted, true);
});
test('client stream cancellation aborts upstream', async () => {
  let aborted = false;
  mockServices((url, { signal }) => new Response(new ReadableStream({ start(c) {
    signal.addEventListener('abort', () => { aborted = true; c.error(new Error('abort')); });
  } })));
  const res = await handler(request());
  await res.body.cancel();
  assert.equal(aborted, true);
});
test('split CRLF SSE and multiple text parts survive parsing', async () => {
  const chunks = ['data: {"candidates":[{"content":{"parts":[{"text":"A"},{"text":"B"}]}}]}\r', '\n\r', '\n'];
  mockServices(() => new Response(new ReadableStream({ start(c) { for (const s of chunks) c.enqueue(new TextEncoder().encode(s)); c.close(); } })));
  assert.match(await (await handler(request())).text(), /"text":"AB"/);
});
function widget(fetch) {
  const els = new Map();
  const element = () => ({ children: [], value: '', listeners: {}, classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, focus() {}, appendChild(el) { this.children.push(el); },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelector(id) { if (!els.has(id)) els.set(id, element()); return els.get(id); },
  });
  const context = { document: { createElement: element, body: element() }, AbortController, TextDecoder, setTimeout, clearTimeout,
    fetch,
  };
  vm.runInNewContext(readFileSync(new URL('../public/chat-widget.js', import.meta.url), 'utf8'), context);
  return els;
}

test('widget blocks repeated Enter and renders untrusted HTML as text', async () => {
  let fetchCount = 0, release;
  const els = widget(() => { fetchCount++; return new Promise(resolve => { release = resolve; }); });
  const input = els.get('#ftc-chat-input');
  input.value = '<img src=x onerror=alert(1)>';
  const first = els.get('#ftc-chat-send').listeners.click();
  input.value = 'second request';
  input.listeners.keydown({ key: 'Enter', preventDefault() {} });
  assert.equal(fetchCount, 1);
  const rendered = els.get('#ftc-chat-messages').children[1];
  assert.equal(rendered.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(rendered.innerHTML, undefined);
  release(new Response('data: {"text":"ok"}\n\ndata: [DONE]\n\n'));
  await first;
  assert.equal(input.disabled, false);
});

test('widget distinguishes provider, connection, proxy and streaming failures without logs', async () => {
  const calls = mockServices(() => Response.json({
    error: { message: 'private upstream message', details: [{ reason: 'API_KEY_INVALID' }] },
  }, { status: 400 }));
  for (const [fetch, reference] of [
    [(path, options) => handler(new Request('https://site.example' + path, options)), 'CHAT-400-AUTH'],
    [async () => { throw new TypeError('private request details'); }, 'CHAT-CONNECTION'],
    [async () => new Response('<html>private gateway error</html>', { status: 502 }), 'CHAT-HTTP-502'],
    [async () => new Response('data: {"error":"private","code":"private"}\n\n'), 'CHAT-STREAM'],
    [async () => new Response('data: {"error":"private","code":"CHAT-TIMEOUT"}\n\n'), 'CHAT-TIMEOUT'],
  ]) {
    const els = widget(fetch);
    const input = els.get('#ftc-chat-input');
    input.value = 'hi';
    await els.get('#ftc-chat-send').listeners.click();
    const message = els.get('#ftc-chat-messages').children.at(-1).textContent;
    assert.ok(message.includes(reference), message);
    assert.doesNotMatch(message, /private|test-secret|API_KEY_INVALID/);
    assert.equal(input.value, 'hi');
  }
  assert.equal(calls.length, 1);
});

test('a failed question stays editable until the visitor retries it', async () => {
  const calls = mockServices(() => provider('Live answer'));
  delete process.env.GEMINI_API_KEY;
  const els = widget((path, options) => {
    assert.equal(new Headers(options.headers).has('x-chat-fallback'), false);
    return handler(new Request('https://site.example' + path, options));
  });
  const input = els.get('#ftc-chat-input');
  const send = els.get('#ftc-chat-send');
  const log = els.get('#ftc-chat-messages');
  input.value = 'How do I join?';
  await send.listeners.click();
  assert.match(log.children.at(-1).textContent, /unavailable/);
  assert.equal(input.value, 'How do I join?');
  assert.equal(input.disabled, false);
  assert.equal(send.disabled, false);
  assert.equal(calls.length, 0);
  configure();
  await send.listeners.click();
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].options.body).contents.length, 1);
  assert.equal(log.children.at(-1).textContent, 'Live answer');
  assert.equal(input.value, '');
});

test('empty or failed streams report an interruption without a substitute reply', async () => {
  for (const upstream of [provider(''), new Response('data: {"error":{"message":"private"}}\n\n')]) {
    const calls = mockServices(() => upstream);
    const text = await (await handler(request())).text();
    assert.match(text, /interrupted/);
    assert.doesNotMatch(text, /"text"|private/);
    assert.equal(calls.length, 1);
  }
});

test('failed and partial turns stay out of subsequent requests, even in long conversations', async () => {
  const requests = [];
  const els = widget(async (_, options) => {
    requests.push(JSON.parse(options.body).messages);
    if (requests.length === 1) return new Response('oops', { status: 502 });
    if (requests.length === 2) return new Response('data: {"text":"partial"}\n\n');
    return new Response('data: {"text":"answer"}\r\n\r\ndata: [DONE]\r\n\r\n');
  });
  for (let i = 0; i < 10; i++) {
    els.get('#ftc-chat-input').value = 'question ' + i;
    await els.get('#ftc-chat-send').listeners.click();
  }
  assert.equal(requests[2].length, 1);
  assert.equal(requests.at(-1).length, 9);
  for (const turn of requests) {
    assert.ok(turn.length <= 10);
    turn.forEach((msg, i) => assert.equal(msg.role, i % 2 ? 'assistant' : 'user'));
  }
});
