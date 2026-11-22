// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Runtime } from '../../src/runtime/runtime';
import { App } from '../../src/ui/App';
import { BootProgress, BROWSER_REQUIREMENT, STAGE_TEXT } from '../../src/ui/BootProgress';

describe('BootProgress', () => {
  it('marks the reported stage as current, earlier ones done, and says which step it is', () => {
    render(<BootProgress stage="migrate" />);
    const steps = screen.getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveTextContent(`${STAGE_TEXT.download} (done)`);
    expect(steps[1]).toHaveTextContent(`${STAGE_TEXT.postgres} (done)`);
    expect(steps[2]).toHaveAttribute('aria-current', 'step');
    expect(steps[2]).toHaveTextContent(`${STAGE_TEXT.migrate} (in progress)`);
    expect(steps[3]).not.toHaveTextContent('(');
    expect(screen.getByRole('status')).toHaveTextContent(`Step 3 of 4: ${STAGE_TEXT.migrate}.`);
    expect(screen.queryByTestId('boot-stalled')).toBeNull();
  });

  it('a stage that does not move names the browser requirement instead of spinning silently', async () => {
    render(<BootProgress stage="postgres" stallMs={20} />);
    expect(await screen.findByTestId('boot-stalled')).toHaveTextContent(BROWSER_REQUIREMENT);
  });

  it('the app shows the stage the runtime reports, and a failed start names the browser requirement', async () => {
    let fail: (e: Error) => void = () => {};
    const runtime: Runtime = {
      open: (onStage) => {
        onStage?.('postgres');
        return new Promise((_, reject) => {
          fail = reject;
        });
      },
      reset: () => Promise.reject(new Error('not used')),
    };
    render(<App runtime={runtime} />);
    expect(await screen.findByTestId('boot')).toHaveAttribute('data-stage', 'postgres');
    fail(new Error('WebAssembly is not defined'));
    expect(await screen.findByText('WebAssembly is not defined')).toBeVisible();
    expect(screen.getByTestId('browser-requirement')).toHaveTextContent(BROWSER_REQUIREMENT);
  });
});
