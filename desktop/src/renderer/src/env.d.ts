/// <reference types="vite/client" />

import type { GreenhouseAPI } from '../../shared/contracts';

declare global {
  interface Window {
    greenhouse: GreenhouseAPI;
    focusButler: GreenhouseAPI;
  }
}

export {};
