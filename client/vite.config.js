import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function parseAllowedHosts(rawValue, allowTryCloudflare) {
  const configured = (rawValue || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (allowTryCloudflare && !configured.includes('.trycloudflare.com')) {
    configured.push('.trycloudflare.com');
  }

  return Array.from(new Set(configured));
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const host = env.VITE_HOST?.trim() || '0.0.0.0';
  const port = Number(env.VITE_PORT) || 5173;
  const proxyTarget = env.VITE_API_PROXY_TARGET?.trim() || 'http://127.0.0.1:3000';
  const allowTryCloudflare =
    (env.VITE_ALLOW_TRYCLOUDFLARE?.trim() || 'true').toLowerCase() !== 'false';
  const allowedHosts = parseAllowedHosts(env.VITE_ALLOWED_HOSTS, allowTryCloudflare);
  const hmrClientPort = Number(env.VITE_HMR_CLIENT_PORT) || undefined;
  const hmrHost = env.VITE_HMR_HOST?.trim() || undefined;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host,
      port,
      strictPort: true,
      allowedHosts,
      ...(hmrClientPort || hmrHost
        ? {
            hmr: {
              ...(hmrClientPort ? { clientPort: hmrClientPort } : {}),
              ...(hmrHost ? { host: hmrHost } : {}),
            },
          }
        : {}),
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
