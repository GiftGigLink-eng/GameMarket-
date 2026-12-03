import { defineConfig } from 'vitest/config';

// Fast unit tests (pure logic). Firestore rules tests live in tests/rules and need the
// emulator: run them with `npm run test:rules`.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/rules/**', 'node_modules/**']
  }
});
