import { defineConfig } from 'vitest/config';

// The tests read the kit in Spanish, its source language; `i18n.test.ts` covers the other two.
export default defineConfig({ test: { setupFiles: ['./src/i18n/testSetup.ts'] } });
