// Minimal ambient declarations so the project type-checks without pulling in
// extra type packages. Vite provides these values at build time.
interface ImportMeta {
  readonly env: {
    readonly BASE_URL: string;
    readonly MODE: string;
    readonly DEV: boolean;
  };
}

declare module '*.css';
