import { describe, expect, it } from 'vitest';
import { clampHeight, RESIZE_MESSAGE, sizeReporter } from '../src/lib/widgets';

/** resize=1, the widget's side (lib/widgets.ts sizeReporter, used by components/embed/look.ts). */
describe('size reports', () => {
  const setup = () => {
    const sent: unknown[] = [];
    const queue: (() => void)[] = [];
    const report = sizeReporter((m) => sent.push(m), (fn) => queue.push(fn));
    const frame = () => queue.splice(0).forEach((fn) => fn());
    return { sent, queue, report, frame };
  };

  it('sends at most once per animation frame, the last height of that frame', () => {
    const { sent, queue, report, frame } = setup();
    report(100);
    report(150);
    report(180.2);
    expect(queue).toHaveLength(1);
    expect(sent).toEqual([]);
    frame();
    expect(sent).toEqual([{ type: RESIZE_MESSAGE, v: 1, height: 181 }]);
  });

  it('sends only when the height changed', () => {
    const { sent, report, frame } = setup();
    report(300);
    frame();
    report(300);
    frame();
    report(300.4);
    frame();
    report(320);
    frame();
    expect(sent.map((m) => (m as { height: number }).height)).toEqual([300, 301, 320]);
  });

  it('clamps to 60..2000 and sends integers only', () => {
    const { sent, report, frame } = setup();
    for (const h of [5, 99_999, Number.NaN, -1]) {
      report(h);
      frame();
    }
    expect(sent.map((m) => (m as { height: number }).height)).toEqual([60, 2000, 60]);
    for (const m of sent) expect(Number.isInteger((m as { height: number }).height)).toBe(true);
    expect([clampHeight('abc'), clampHeight(61.4), clampHeight(Infinity)]).toEqual([60, 61, 2000]);
  });
});
