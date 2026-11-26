import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Tests run on Node with its real built-ins (no aliases): core is exercised exactly as in its own suite.
// Component tests opt into jsdom with a `// @vitest-environment jsdom` docblock.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.{ts,tsx}', 'tests/**/*.property.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // A busy machine is slower, never red (review fix apps 7): these only stop a hung test.
    // Testing Library waits are set to 60 s in tests/setup.ts; tests/unit/timeouts.test.ts checks both.
    testTimeout: 600_000,
    hookTimeout: 300_000,
  },
});
