import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp, testConfig } from './helpers.js';

const form = {
  name: 'Jane <b>Smith</b>',
  email: 'Jane@Example.com',
  phone: '+44 7700 900123',
  service: 'Web Development Services',
  topic: 'Graphic Design',
  message: 'Please call me about a new website.\nThanks!',
  consent: true,
};

// An app whose Brevo calls go to a fake fetch that records them.
function appWithBrevo(reply = { status: 201, body: '{"messageId":"<1@brevo>"}' }) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return new Response(reply.body, { status: reply.status });
  };
  const app = makeApp({ ...testConfig({ BREVO_API_KEY: 'test-key' }), fetch });
  return { app, calls };
}

test('a valid enquiry is emailed through Brevo to the company, with reply-to set to the visitor', async () => {
  const { app, calls } = appWithBrevo();
  const res = await request(app).post('/api/contact').send(form);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });

  assert.equal(calls.length, 1);
  const { url, options, body } = calls[0];
  assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['api-key'], 'test-key');
  assert.deepEqual(body.sender, {
    name: 'Signature International Services',
    email: 'connect@signatureintlservices.com',
  });
  assert.deepEqual(body.to, [{ email: 'connect@signatureintlservices.com' }]);
  assert.deepEqual(body.replyTo, { name: 'Jane <b>Smith</b>', email: 'jane@example.com' });
  assert.match(body.subject, /Web Development Services/);
  assert.match(body.textContent, /Topic: Graphic Design/);
  assert.match(body.htmlContent, /Jane &lt;b&gt;Smith&lt;\/b&gt;/, 'visitor text is escaped in the HTML');
  assert.doesNotMatch(body.htmlContent, /<b>Smith/);
});

test('invalid fields are refused one by one and nothing is sent', async () => {
  const { app, calls } = appWithBrevo();
  const res = await request(app)
    .post('/api/contact')
    .send({ ...form, email: 'nope', phone: 'x', message: 'short', consent: false, name: '' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.errors.map((e) => e.field).sort(), ['consent', 'email', 'message', 'name', 'phone']);
  assert.equal(calls.length, 0);
});

test('a filled honeypot gets a normal answer but sends nothing', async () => {
  const { app, calls } = appWithBrevo();
  const res = await request(app)
    .post('/api/contact')
    .send({ ...form, website: 'http://spam.example' });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('a Brevo error is logged and the visitor gets a clear message', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const { app } = appWithBrevo({ status: 401, body: '{"code":"unauthorized","message":"Key not found"}' });
  const res = await request(app).post('/api/contact').send(form);
  assert.equal(res.status, 502);
  assert.match(res.body.message, /connect@signatureintlservices\.com/);
  assert.match(String(logged.mock.calls[0].arguments.join(' ')), /Brevo responded 401: .*Key not found/);
});

test('without a Brevo key, development does a dry run and production refuses', async (t) => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const dev = await request(makeApp()).post('/api/contact').send(form);
  assert.deepEqual(dev.body, { ok: true, dryRun: true });

  const live = await request(makeApp(testConfig({ NODE_ENV: 'production' })))
    .post('/api/contact')
    .send(form);
  assert.equal(live.status, 503);
});

test('more than 5 messages an hour from one visitor are refused', async () => {
  const { app, calls } = appWithBrevo();
  for (let i = 0; i < 5; i += 1) assert.equal((await request(app).post('/api/contact').send(form)).status, 200);
  const sixth = await request(app).post('/api/contact').send(form);
  assert.equal(sixth.status, 429);
  assert.match(sixth.body.message, /wait an hour/);
  assert.equal(calls.length, 5);
});
