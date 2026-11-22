// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/ui/App';
import { BootProgress, BROWSER_REQUIREMENT, STAGE_TEXT } from '../../src/ui/BootProgress';
import { createOverlayBus } from '../../src/overlayBus';

afterEach(cleanup);

describe('BootProgress', () => {
  it('marks the reported stage as current, earlier ones done, and says which step it is', () => {
    render(<BootProgress stage="seed" />);
    const steps = screen.getAllByRole('listitem');
    expect(steps.map((s) => s.getAttribute('aria-current'))).toEqual([null, null, null, 'step']);
    expect(steps[0]).toHaveTextContent(`${STAGE_TEXT.download} (done)`);
    expect(steps[3]).toHaveTextContent(`${STAGE_TEXT.seed} (in progress)`);
    expect(screen.getByRole('status')).toHaveTextContent(`Step 4 of 4: ${STAGE_TEXT.seed}.`);
  });

  it('a stage that does not move names the browser requirement', async () => {
    render(<BootProgress stage="download" stallMs={20} />);
    expect(await screen.findByTestId('boot-stalled')).toHaveTextContent(BROWSER_REQUIREMENT);
  });

  it('the app shows the stage boot reports, and a failed boot names the browser requirement', async () => {
    window.location.hash = '#/';
    let fail: (message: string) => void = () => {};
    const boot = (onStage?: (s: 'postgres') => void) => {
      onStage?.('postgres');
      return new Promise<{ kind: 'error'; message: string }>((resolve) => {
        fail = (message) => resolve({ kind: 'error', message });
      });
    };
    render(<App boot={boot} bus={createOverlayBus()} />);
    expect(await screen.findByTestId('boot')).toHaveAttribute('data-stage', 'postgres');
    fail('WebAssembly is not defined');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not open the jar');
    expect(screen.getByRole('alert')).toHaveTextContent('WebAssembly is not defined');
    expect(screen.getByTestId('browser-requirement')).toHaveTextContent(BROWSER_REQUIREMENT);
  });
});
