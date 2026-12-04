import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCapture } from '../server/visual-review.ts';
test('visual reviewer requires real image data and bounded render measurements', () => {
  assert.throws(
    () =>
      validateCapture({
        screenshot: 'https://paid.example/photo',
        metrics: { width: 1000, height: 800 },
      }),
    /截图/
  );
  assert.throws(
    () =>
      validateCapture({
        screenshot: 'data:image/jpeg;base64,AAAA',
        metrics: { width: -1, height: 800 },
      }),
    /尺寸/
  );
  assert.doesNotThrow(() =>
    validateCapture({
      screenshot: 'data:image/jpeg;base64,AAAA',
      metrics: { width: 1000, height: 800 },
    })
  );
});
