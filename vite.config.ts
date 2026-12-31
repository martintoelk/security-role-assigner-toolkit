import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * Fixes the HTML for PPTB: removes type="module" and crossorigin attributes, and moves script tags from the head to
 * the end of the body.
 */
function fixHtmlForPPTB(): Plugin {
    return {
        name: 'fix-html-for-pptb',
        enforce: 'post',
        transformIndexHtml(html) {
            html = html.replace(/\s*type="module"/g, '');
            html = html.replace(/\s*crossorigin/g, '');
            html = html.replace(/\s+>/g, '>');

            const scriptRegex = /(<script[^>]*src="[^"]*"[^>]*><\/script>)/g;
            const scripts: string[] = [];

            html = html.replace(scriptRegex, (match) => {
                scripts.push(match);
                return '';
            });

            if (scripts.length > 0) {
                const scriptsHtml = '\n  ' + scripts.join('\n  ');
                html = html.replace('</body>', scriptsHtml + '\n</body>');
            }

            return html;
        },
    };
}

export default defineConfig((configEnv) => {
    return {
        plugins: [react(), fixHtmlForPPTB()],
        base: './',
        build: {
            outDir: 'dist',
            assetsDir: 'assets',
            sourcemap: configEnv.mode === 'development',
            rollupOptions: {
                output: {
                    format: 'iife',
                    inlineDynamicImports: true,
                    manualChunks: undefined,
                },
            },
        },
    };
});
