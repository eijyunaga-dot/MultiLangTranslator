/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WEB_API_BASE_URL?: string;
  readonly VITE_GAS_API_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
