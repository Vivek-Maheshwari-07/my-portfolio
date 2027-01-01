import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 800, // one page, and three.js is most of it
    rolldownOptions: {
      // the look test stays a dev page (http://localhost:5173/look-test.html); only the site ships
      input: { main: 'index.html', v2: 'v2/index.html', v3: 'v3/index.html' },
    },
  },
});
