// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishedText } from '../../src/tontine/stormView';
import { REPLAY_MS, StormStage } from '../../src/ui/StormStage';
import { result } from './reportFixture';

afterEach(() => {
  vi.useRealTimers();
});

const percent = (side: 'ossuary' | 'twin') => Number(screen.getByTestId(`gauge-${side}`).dataset['percent']);

describe('The storm stage', () => {
  it('while the storm runs, ghosts drift across both lanes and nothing is announced yet', () => {
    render(<StormStage running phase="ossuary" result={null} reduced={false} onFinished={() => undefined} />);
    expect(screen.getByTestId('storm-stage')).toHaveAttribute('data-state', 'storm');
    expect(screen.getByTestId('lane-ossuary').querySelectorAll('.sprite--brewing')).toHaveLength(4);
    expect(screen.getByTestId('lane-twin').querySelectorAll('.sprite--brewing')).toHaveLength(4);
    expect(screen.getByTestId('lane-twin')).toHaveAttribute('aria-hidden', 'true');
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toBeEmptyDOMElement();
  });

  it('replays the storm: Vibe Pay’s meter climbs red, Ossuary’s stays at zero, then it announces the drift', () => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    render(<StormStage running={false} phase={null} result={result} reduced={false} onFinished={onFinished} />);
    expect(screen.getByTestId('storm-stage')).toHaveAttribute('data-state', 'replay');
    expect(percent('twin')).toBe(0);

    act(() => vi.advanceTimersByTime(REPLAY_MS / 2));
    // Half way: u0002 (the double-tap that drifts on Vibe Pay) has crossed.
    expect(percent('twin')).toBe(100);
    expect(percent('ossuary')).toBe(0);
    expect(screen.getByTestId('stage-twin-through')).toHaveTextContent('1');
    expect(screen.getByTestId('stage-ossuary-through')).toHaveTextContent('0');
    expect(screen.getByTestId('lane-twin').querySelector('[data-fate="escaped"]')).not.toBeNull();
    expect(screen.getByTestId('lane-ossuary').querySelector('[data-fate="escaped"]')).toBeNull();
    expect(onFinished).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    act(() => vi.advanceTimersByTime(REPLAY_MS));
    expect(screen.getByTestId('storm-stage')).toHaveAttribute('data-state', 'done');
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Storm finished: drift 0.00 USDC on Ossuary, 65.38 USDC (lost 32.69 USDC + conjured 32.69 USDC; net 0.00 USDC) on Vibe Pay.',
    );
    // The announcement is visually hidden: the result's headline shows the same facts on screen.
    expect(screen.getByRole('status')).toHaveClass('sr-only');
    expect(screen.getByTestId('stage-ossuary-buried')).toHaveTextContent('2');
    // The lanes do not go blank: each rests with its graves and the same counts as its gauge.
    expect(screen.getByTestId('lane-ossuary')).toHaveClass('lane--rest');
    expect(screen.getByTestId('lane-ossuary')).toHaveTextContent(
      `${screen.getByTestId('stage-ossuary-buried').textContent} buried · ${screen.getByTestId('stage-ossuary-through').textContent} got through`,
    );
    expect(screen.getByTestId('lane-ossuary')).toHaveTextContent('2 buried · 0 got through');
    expect(screen.getByTestId('lane-twin')).toHaveTextContent(
      `${screen.getByTestId('stage-twin-buried').textContent} buried · ${screen.getByTestId('stage-twin-through').textContent} got through`,
    );
    expect(screen.getByTestId('lane-twin').textContent).toContain('💸');
    expect(screen.getByTestId('lane-ossuary').textContent).not.toContain('💸');
    expect(document.querySelectorAll('.sprite')).toHaveLength(0);
  });

  it('with reduced motion there are no moving ghosts: the final state and the announcement come at once', () => {
    const onFinished = vi.fn();
    render(<StormStage running={false} phase={null} result={result} reduced onFinished={onFinished} />);
    expect(screen.getByTestId('storm-stage')).toHaveAttribute('data-state', 'done');
    expect(document.querySelectorAll('.sprite')).toHaveLength(0);
    // A still picture of the end state: the resting lane, no moving ghosts.
    expect(screen.getByTestId('lane-twin')).toHaveClass('lane--rest');
    expect(screen.getByTestId('lane-twin')).toHaveTextContent(/^\S*🪦\S*💸\S*\d+ buried · [1-9]\d* got through/u);
    expect(percent('twin')).toBe(100);
    expect(percent('ossuary')).toBe(0);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(finishedText(result.ossuary, result.twin));
  });

  it('with reduced motion the running storm is a still picture too', () => {
    render(<StormStage running phase="twin" result={null} reduced onFinished={() => undefined} />);
    expect(document.querySelectorAll('.sprite')).toHaveLength(0);
    expect(screen.getByText('Ghosts are loose in Vibe Pay…')).toBeInTheDocument();
  });
});
