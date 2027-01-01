#!/usr/bin/env node
/**
 * Example: Minimal DokanDesk Webhook Receiver with HMAC-SHA256 verification
 * and replay-window protection.
 *
 * Usage:
 *   DOKANDESK_WEBHOOK_SECRET=replace-me PORT=4010 node docs/examples/webhook-receiver.mjs
 */

import http from 'node:http';
import crypto from 'node:crypto';

const webhookSecret = process.env.DOKANDESK_WEBHOOK_SECRET;
if (!webhookSecret) {
  console.error('Error: DOKANDESK_WEBHOOK_SECRET environment variable is required.');
  process.exit(1);
}

const port = Number(process.env.PORT || 4010);
const toleranceSec = 300;

function verifyDokanDeskSignature(secret, header, rawBody) {
  if (!header || typeof header !== 'string') return false;

  let timestampSec = null;
  const signatures = [];

  for (const part of header.split(',')) {
    const [k, v] = part.trim().split('=', 2);
    if (k === 't') timestampSec = Number.parseInt(v, 10);
    if (k === 'v1' && v && /^[a-f0-9]{64}$/i.test(v)) signatures.push(v.toLowerCase());
  }

  if (!timestampSec || signatures.length === 0) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > toleranceSec) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  return signatures.some((sig) => {
    const actualBuf = Buffer.from(sig, 'hex');
    return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const signatureHeader = req.headers['x-dokandesk-signature'];

    if (!verifyDokanDeskSignature(webhookSecret, signatureHeader, rawBody)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid webhook signature' }));
      return;
    }

    const eventType = req.headers['x-dokandesk-event'];
    const deliveryId = req.headers['x-dokandesk-delivery-id'];
    const payload = JSON.parse(rawBody);

    console.log(
      `[webhook] verified event=${eventType} deliveryId=${deliveryId} eventId=${payload.id}`,
    );

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ received: true }));
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`DokanDesk webhook receiver listening on http://127.0.0.1:${port}/webhook`);
});
