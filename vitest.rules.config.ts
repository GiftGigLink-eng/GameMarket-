import { defineConfig } from 'vitest/config';

// Security-rules tests. They require the Firestore emulator (started by `npm run test:rules`
// through `firebase emulators:exec`, which also needs Java 21+).
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000
  }
});
