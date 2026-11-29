import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The whole game ships as one self-contained index.html.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: 'es2022' },
});
