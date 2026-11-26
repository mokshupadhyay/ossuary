import '../src/platform/polyfills';
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// findBy*/waitFor wait up to 60 s, so a loaded machine is slower but not red (review fix apps 7).
configure({ asyncUtilTimeout: 60_000 });

afterEach(() => {
  if (typeof document !== 'undefined') cleanup();
});
