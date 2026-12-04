import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestModel, MODEL_RETRY_DELAYS, ModelRequestError } from '../server/model-request';
const env = { DEEPSEEK_API_KEY: 'test-only' };
test('temporary model failures retry silently ten times with varied intervals', async () => {
  let calls = 0,
    clock = 0;
  const intervals: number[] = [];
  const data = await requestModel(env, { messages: [] }, 150000, {
    now: () => clock,
    sleep: async (ms) => {
      intervals.push(ms);
      clock += ms;
    },
    fetcher: async () => {
      calls++;
      return calls <= 10
        ? new Response('', { status: 500 })
        : Response.json({ choices: ['complete'] });
    },
  });
  assert.equal(calls, 11);
  assert.deepEqual(intervals, MODEL_RETRY_DELAYS);
  assert.deepEqual(data.choices, ['complete']);
});
test('exhausted retries report only a useful final failure without raw upstream status', async () => {
  let calls = 0;
  await assert.rejects(
    requestModel(env, {}, 150000, {
      sleep: async () => {},
      now: () => 0,
      fetcher: async () => {
        calls++;
        return new Response('', { status: 500 });
      },
    }),
    (error: Error) => error instanceof ModelRequestError && !error.message.includes('500')
  );
  assert.equal(calls, 11);
});
test('network and invalid JSON are retried; permanent account errors are not repeatedly billed', async () => {
  let calls = 0;
  await requestModel(env, {}, 150000, {
    sleep: async () => {},
    now: () => 0,
    fetcher: async () => {
      calls++;
      if (calls === 1) {
        throw Error('network');
      }
      if (calls === 2) {
        return new Response('incomplete');
      }
      return Response.json({ ok: true });
    },
  });
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(
    requestModel(env, {}, 150000, {
      fetcher: async () => {
        calls++;
        return new Response('', { status: 402 });
      },
      sleep: async () => {
        throw Error('should not wait');
      },
    }),
    /余额不足/
  );
  assert.equal(calls, 1);
});
test('retry waiting cannot outlive the request and project lease deadline', async () => {
  let clock = 0,
    calls = 0;
  await assert.rejects(
    requestModel(env, {}, 1000, {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      fetcher: async () => {
        calls++;
        return new Response('', { status: 503 });
      },
    }),
    ModelRequestError
  );
  assert.equal(calls, 2);
  assert.equal(clock, 500);
});
