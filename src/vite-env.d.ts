/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** owner/name of the GitHub repo maps are submitted to. */
  readonly VITE_GITHUB_REPO?: string;
  /** Cloudflare Turnstile site key (public). */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
